"""Isolated TV HTTP boundary; optional shared-account integration via tv.server."""
import hmac
import time
import ipaddress
from pathlib import Path
from urllib.parse import urlsplit
from flask import Flask, request, jsonify, send_from_directory, g
from werkzeug.exceptions import HTTPException
from tv.store import PairingStore
from tv.catalog import Catalog, KINDS
from security import password_ok, owner_access, COOKIE
from billing.store import BillingStore
from services.catalog_jobs import DurableQueue
from services.home import Home
from tv.discovery import Discovery, GENRES
from tv.metadata import public_item
from services.profiles import Profiles

ROOT = Path(__file__).resolve().parent
PHONE_COOKIE, TV_COOKIE, PAIR_COOKIE = 'qh_tv_phone_local', 'qh_tv_device_local', 'qh_tv_pair_local'
LIVE_TV_COOKIE, LIVE_PAIR_COOKIE = 'qh_tv_device', 'qh_tv_pair'


def private_lan(host):
    try:
        ip=ipaddress.ip_address(host)
        return any(ip in ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))
    except (ValueError, TypeError):
        return False


def create_app(database, security, origin='http://127.0.0.1:5020', *, lan_preview=False, integrated=False, legacy_expiry=None):
    parsed=urlsplit(origin)
    allowed_host=parsed.hostname in ('127.0.0.1','localhost') or (lan_preview and private_lan(parsed.hostname))
    valid_mode=(allowed_host and parsed.scheme=='http') if security.local else (integrated and parsed.scheme=='https' and bool(parsed.hostname) and not lan_preview)
    if not valid_mode or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
        raise RuntimeError('TV de prueba requiere base aislada y loopback, o una IP privada LAN explícita.')
    device_cookie=LIVE_TV_COOKIE if integrated else TV_COOKIE
    pair_cookie=LIVE_PAIR_COOKIE if integrated else PAIR_COOKIE
    phone_cookie=COOKIE if integrated else PHONE_COOKIE
    app=Flask(__name__,static_folder=str(ROOT/'static'),static_url_path='/tv/assets')
    app.config.update(MAX_CONTENT_LENGTH=8192)
    pairing, catalog, billing = PairingStore(security), Catalog(database), BillingStore(security)
    discovery = Discovery(database)
    # Same composed home as the web, without download or trailer information.
    composed = Home(DurableQueue(security), database, present=lambda row, logos: {**public_item(row), 'logo_url': logos.get(str(row['id'])) or None})
    profiles = Profiles(security)
    app.extensions.update(tv_pairing=pairing,tv_catalog=catalog)

    def error(text,status):return jsonify(error=text),status
    def active(account):return bool(account and (owner_access(account) or billing.expiry(account['id'])>time.time() or (legacy_expiry and legacy_expiry(account['id'])>time.time())))
    def cookie(response,name,value,age):
        response.set_cookie(name,value,max_age=age,httponly=True,samesite='Strict',secure=not security.local,path='/tv')
        return response
    def limit(key,count,seconds=60):return security.allow_attempt('tv:'+key+':'+(request.remote_addr or ''),count,seconds)

    @app.before_request
    def boundary():
        if request.host != parsed.netloc:return error('Origen no permitido.',403)
        if lan_preview and request.remote_addr not in ('127.0.0.1','::1') and not private_lan(request.remote_addr):return error('Solo disponible en la red local.',403)
        needs_device=request.path in ('/tv/api/me','/tv/api/play','/tv/api/list','/tv/api/unlink') or request.path.startswith('/tv/api/title/')
        g.device=pairing.session(request.cookies.get(device_cookie)) if needs_device else None
        g.phone=security.session(request.cookies.get(phone_cookie)) if request.path.startswith('/tv/api/phone/') else None
        if request.method not in ('GET','HEAD'):
            if request.headers.get('Origin')!=origin or not request.is_json or not isinstance(request.get_json(silent=True),dict):
                return error('Solicitud no permitida.',403)
        if request.path.startswith('/tv/api/phone/') and request.path not in ('/tv/api/phone/login','/tv/api/phone/me'):
            if not g.phone:return error('Inicia sesión desde tu celular.',401)
            if request.method=='POST' and not hmac.compare_digest(request.headers.get('X-CSRF-Token',''),g.phone['csrf']):
                return error('Actualiza la sesión del celular.',403)
        if request.path in ('/tv/api/play','/tv/api/unlink','/tv/api/list'):
            if not g.device:return error('Vincula tu cuenta para continuar.',401)
            if request.method=='POST' and not hmac.compare_digest(request.headers.get('X-CSRF-Token',''),g.device['csrf']):return error('Actualiza la sesión del televisor.',403)

    @app.after_request
    def harden(r):
        r.headers['Cache-Control']='no-store'
        r.headers['Referrer-Policy']='origin'
        r.headers['X-Content-Type-Options']='nosniff'
        r.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://image.tmdb.org https://static.wixstatic.com; connect-src 'self'; frame-src https://videoapi.la https://ok.ru; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        r.headers['Permissions-Policy']='camera=(), microphone=(), geolocation=()'
        if integrated and request.path=='/tv/vincular':
            r.headers['Content-Security-Policy']=r.headers['Content-Security-Policy'].replace("script-src 'self'", "script-src 'self' https://telegram.org").replace("frame-ancestors 'none'", "frame-ancestors 'self' https://web.telegram.org")
        if not security.local:r.headers['Strict-Transport-Security']='max-age=31536000'
        return r

    @app.errorhandler(Exception)
    def safe_error(exc):
        if isinstance(exc,HTTPException):return error('Página no disponible.',exc.code)
        app.logger.error('TV request failed: %s',type(exc).__name__)
        return error('No pudimos completar la solicitud. Inténtalo de nuevo.',503)

    @app.get('/tv')
    @app.get('/tv/')
    def home():return send_from_directory(ROOT/'static','index.html')
    @app.get('/tv/vincular')
    def phone_page():
        if not integrated:return send_from_directory(ROOT/'static','link.html')
        html=(ROOT/'static'/'link-account.html').read_text(encoding='utf8')
        if security.local:html=html.replace('https://telegram.org/js/telegram-web-app.js','/static/telegram-local.js')
        return html
    @app.get('/tv/brand')
    def brand():return send_from_directory(ROOT.parent/'static','logo-que-hay-live.png')
    @app.get('/tv/api/me')
    def me():
        account=g.device['account'] if g.device else None
        return jsonify(linked=bool(account),name=account['name'] if account else None,active=active(account),permanent=owner_access(account),csrf=g.device['csrf'] if account else None)

    @app.post('/tv/api/pair/start')
    def start():
        if not limit('start',10,600):return error('Espera unos minutos antes de generar otro código.',429)
        token,code,expiry=pairing.start(request.cookies.get(pair_cookie))
        return cookie(jsonify(code=code,expires_at=expiry,url=origin+'/tv/vincular',demo=not integrated),pair_cookie,token,600)
    @app.post('/tv/api/pair/poll')
    def poll():
        if not limit('poll',40):return error('Espera unos segundos.',429)
        state,token=pairing.poll(request.cookies.get(pair_cookie))
        r=jsonify(state=state)
        if token:
            cookie(r,device_cookie,token,604800)
            r.delete_cookie(pair_cookie,path='/tv',secure=not security.local,httponly=True,samesite='Strict')
        return r
    @app.post('/tv/api/unlink')
    def unlink():
        pairing.revoke(request.cookies.get(device_cookie));r=jsonify(success=True);r.delete_cookie(device_cookie,path='/tv',secure=not security.local,httponly=True,samesite='Strict');return r

    @app.post('/tv/api/phone/login')
    def login():
        if integrated:return error('Usa el inicio de sesión de tu cuenta Qué Hay.',404)
        if not limit('login',8,900):return error('Demasiados intentos. Espera unos minutos.',429)
        body=request.get_json();email=str(body.get('email','')).strip().lower()
        account=security.account(email=email)
        if not account or not password_ok(body.get('password'),account.get('password_hash')):return error('Correo o contraseña incorrectos.',401)
        token,csrf=security.new_session(account['id'],3600,old_token=request.cookies.get(PHONE_COOKIE))
        return cookie(jsonify(name=account['name'],csrf=csrf),PHONE_COOKIE,token,3600)
    @app.get('/tv/api/phone/me')
    def phone_me():return jsonify(name=g.phone['account']['name'] if g.phone else None,csrf=g.phone['csrf'] if g.phone else None)
    @app.post('/tv/api/phone/confirm')
    def confirm():
        if not limit('confirm',10,600):return error('Demasiados intentos. Espera unos minutos.',429)
        if not pairing.approve(request.get_json().get('code',''),g.phone['account']['id']):return error('Código vencido, utilizado o incorrecto.',400)
        return jsonify(success=True)
    @app.post('/tv/api/phone/revoke')
    def revoke():pairing.revoke_account(g.phone['account']['id']);return jsonify(success=True)

    @app.get('/tv/api/home')
    def feed():return jsonify({k:v for k,v in composed.get().items() if k != 'banners'})
    @app.get('/tv/api/catalog')
    def search():
        kind=request.args.get('kind') or None;page=request.args.get('page',1,type=int)
        if kind not in (None,*KINDS) or page is None or not 1<=page<=500:return error('Página no válida.',400)
        genre=request.args.get('genre','');order=request.args.get('sort','recent');form=request.args.get('format','')
        if genre not in ('',*GENRES) or order not in ('recent','rating','az') or form not in ('','movies','series') or (form and kind!='biblico'):
            return error('Filtro no válido.',400)
        return jsonify(discovery.browse(kind,request.args.get('q','')[:80],genre,order,form,page))
    @app.get('/tv/api/title/<int:cid>')
    def title(cid):
        result=catalog.details(cid)
        if result:result['saved']=bool(g.device and profiles.is_saved(g.device['account_id'],cid))
        return jsonify(result) if result else error('Título no disponible.',404)

    @app.get('/tv/api/list')
    def saved_list():
        page=request.args.get('page',1,type=int)
        if page is None or not 1<=page<=17:return error('Página no válida.',400)
        ids=profiles.snapshot(g.device['account_id'])['saved_ids']
        return jsonify(catalog.saved_titles(ids,page))

    @app.post('/tv/api/list')
    def save_title():
        if not limit('list',60):return error('Espera unos segundos antes de cambiar tu lista.',429)
        body=request.get_json();cid=body.get('id');saved=body.get('saved')
        if type(cid) is not int or cid<=0 or type(saved) is not bool:return error('Título no válido.',400)
        if saved and not catalog.item(cid):return error('Título no disponible.',404)
        try:profiles.mutate(g.device['account_id'],items=[(cid,saved)])
        except ValueError as exc:return error(str(exc),400)
        return jsonify(saved=saved)
    @app.get('/tv/api/episodes/<int:cid>/<int:sid>')
    def episodes(cid,sid):
        page=request.args.get('page',1,type=int)
        if page is None or not 1<=page<=1000:return error('Página no válida.',400)
        result=catalog.episodes(cid,sid,page)
        return jsonify(result) if result else error('Temporada no disponible.',404)
    @app.post('/tv/api/play')
    def play():
        if not active(g.device['account']):return error('Tu cuenta no tiene acceso activo. Revísala desde tu celular.',403)
        body=request.get_json();cid=body.get('id');eid=body.get('episode')
        if type(cid) is not int or (eid is not None and type(eid) is not int):return error('Título o episodio no válido.',400)
        source=catalog.source(cid,eid)
        if not source:return error('Este video todavía no está disponible en TV.',404)
        return jsonify(**source,next=catalog.next_episode(cid,eid) if eid else None)
    from services.releases import install as install_release_notice
    install_release_notice(app, tv=True)
    return app
