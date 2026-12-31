"""One composed home for web, Telegram, Android and TV.

A plan (only ids) is chosen once per Lima day and stored, so every visitor sees the
same home and a restart does not reshuffle it. Within a plan no title appears twice.
Cards are read again on every refresh: hidden titles disappear at once.
"""
import hashlib
import json
import re
import threading
import time
from sqlalchemy import select
from services.catalog_jobs import cache
from services.popularity import Popularity
from tv.discovery import genre_keys

DAY = 86400
LIMA_OFFSET = 5 * 3600
FRESH = 180          # seconds a composed answer is reused
INDEX = 'id,titulo,tipo,genero,rating,año,backdrop_url,imagen_url,trailer_url'
CARD = 'id,titulo,tipo,genero,año,rating,sinopsis,imagen_url,backdrop_url,trailer_url,descarga,tmdb_media'
LOGOS = 'visual:logos:v1'
KINDS = ('pelicula', 'serie', 'anime', 'biblico')
ROW, HERO, TOP = 14, 6, 10


def _in(kind=None, *genres):
    return lambda r: (not kind or r['tipo'] == kind) and (not genres or bool(r['_g'].intersection(genres)))


# key, title, subtitle, layout, who belongs, and where "Ver todo" leads.
# FIXED rows are always there; the rest take turns so each day looks different.
FIXED = [
    ('maraton', 'Un capítulo más', 'Series para quedarse el fin de semana.', 'poster', _in('serie'), ('serie', '')),
    ('anime', 'El universo del anime', 'Otros mundos, a un episodio de distancia.', 'wide', _in('anime'), ('anime', '')),
    ('inspira', 'Historias que inspiran', 'Relatos bíblicos en películas y series.', 'wide', _in('biblico'), ('biblico', '')),
]
THEMES = [
    ('joyas', 'Joyas imperdibles', 'Las mejor puntuadas del catálogo.', 'poster',
     lambda r: r['tipo'] == 'pelicula' and 7.8 <= r['_r'] <= 9.2, ('pelicula', '')),
    ('terror', 'Apaga la luz', 'Terror para ver acompañado.', 'poster', _in('pelicula', 'terror'), ('pelicula', 'terror')),
    ('accion', 'Adrenalina pura', 'Acción de principio a fin.', 'wide', _in('pelicula', 'accion'), ('pelicula', 'accion')),
    ('comedia', 'Para reír un buen rato', 'Comedias que alegran el día.', 'wide', _in('pelicula', 'comedia'), ('pelicula', 'comedia')),
    ('scifi', 'Más allá de este mundo', 'Ciencia ficción y fantasía.', 'wide',
     _in('pelicula', 'ciencia-ficcion', 'fantasia'), ('pelicula', 'ciencia-ficcion')),
    ('crimen', 'Crímenes y secretos', 'Suspenso que no te suelta.', 'poster',
     _in('pelicula', 'crimen', 'misterio', 'suspenso'), ('pelicula', 'crimen')),
    ('romance', 'Historias de amor', 'Para ver de a dos.', 'poster', _in('pelicula', 'romance'), ('pelicula', 'romance')),
    ('familia', 'Para ver en familia', 'Aventuras para todas las edades.', 'wide', _in('pelicula', 'familia'), ('pelicula', 'familia')),
    ('clasicos', 'Clásicos que no envejecen', 'El cine que marcó una época.', 'poster',
     lambda r: r['tipo'] == 'pelicula' and r['_y'] and r['_y'] <= 2000 and r['_r'] >= 7, ('pelicula', '')),
    ('real', 'Historias reales', 'Documentales para mirar distinto.', 'wide', _in('pelicula', 'documental'), ('pelicula', 'documental')),
    ('intriga', 'Series con misterio', 'Un final de capítulo que te obliga a seguir.', 'wide',
     _in('serie', 'crimen', 'misterio'), ('serie', 'misterio')),
]
THEMES_PER_DAY = 5
TILES = [('accion', 'Acción'), ('comedia', 'Comedia'), ('terror', 'Terror'), ('drama', 'Drama'),
         ('ciencia-ficcion', 'Ciencia ficción'), ('romance', 'Romance'), ('animacion', 'Animación'),
         ('crimen', 'Crimen'), ('aventura', 'Aventura'), ('documental', 'Documental')]


def lima_day(now):
    return int((now - LIMA_OFFSET) // DAY)


def shuffled(rows, *salt):
    """Stable for the same day and row; different the next day."""
    text = ':'.join(map(str, salt))
    return sorted(rows, key=lambda r: hashlib.sha256(f"{text}:{r['id']}".encode()).digest())


def prepare(row):
    try:
        rating = float(row.get('rating') or 0)
    except (TypeError, ValueError):
        rating = 0
    year = row.get('año')
    return {**row, '_g': genre_keys(row), '_r': rating, '_y': year if isinstance(year, int) else 0}


def choose(rows, day, spotlight=()):
    """Pure selection: which ids go where. `spotlight` are the popular titles of the moment."""
    # A title without Latin letters is still in the catalogue, but does not lead the home.
    rows = [prepare(r) for r in rows if r.get('imagen_url') and re.search('[A-Za-z]', r.get('titulo') or '')]
    art = [r for r in rows if r.get('backdrop_url') and r['tipo'] in KINDS]
    used = set()

    def take(pool, count, *salt):
        picked = []
        for row in shuffled([r for r in pool if r['id'] not in used], day, *salt)[:count]:
            used.add(row['id'])
            picked.append(row['id'])
        return picked

    def best(pool, count, *salt):
        """Well rated first; relax only when the catalogue is small."""
        picked = []
        for floor in (6.5, 5, 0):
            picked += take([r for r in pool if r['_r'] >= floor and r['_r'] < 9.6], count-len(picked), *salt)
        return picked

    by_id = {r['id']: r for r in art}
    hero = [cid for cid in dict.fromkeys(spotlight) if cid in by_id][:2]
    used.update(hero)
    good = [r for r in art if 7 <= r['_r'] <= 9.2]
    trailers = [r for r in good if r.get('trailer_url')]
    for kind, count in (('serie', 2), ('pelicula', 1 + 2-len(hero)), ('anime', 1)):
        own = take([r for r in trailers if r['tipo'] == kind], count, 'hero')
        own += take([r for r in good if r['tipo'] == kind], count-len(own), 'hero')
        hero += own
    hero += best(art, HERO-len(hero), 'hero')
    # Alternate film / series / anime instead of showing them in blocks.
    groups = [[c for c in hero if by_id[c]['tipo'] == k] for k in KINDS]
    hero = [g[i] for i in range(HERO) for g in groups if i < len(g)]

    banners = take([r for r in trailers if r['tipo'] in ('pelicula', 'serie')], 2, 'banner')
    banners += best(art, 2-len(banners), 'banner') if len(art) > 40 else []
    # A trailer in Spanish is the best hint we have that a title had a wide release.
    top = [cid for cid in dict.fromkeys(spotlight) if cid in by_id and cid not in used]
    used.update(top)
    strong = [r for r in art if r['tipo'] in ('pelicula', 'serie') and r['_y'] >= 2010 and r['_r'] >= 7.5]
    top += best([r for r in strong if r.get('trailer_url')], TOP-len(top), 'top')
    top += best(strong, TOP-len(top), 'top')

    themes = shuffled([{'id': t[0], 'theme': t} for t in THEMES], day, 'themes')
    shelves, picked = [], 0
    for recipe in [t['theme'] for t in themes]:
        if picked == THEMES_PER_DAY:
            break
        pool = [r for r in art if recipe[4](r) and r['id'] not in used]
        if len(pool) < ROW:
            continue
        picked += 1
        shelves.append({'key': recipe[0], 'ids': best(pool, ROW, recipe[0])})
    fixed = []
    for recipe in FIXED:
        ids = best([r for r in art if recipe[4](r)], ROW, recipe[0])
        if ids:
            fixed.append({'key': recipe[0], 'ids': ids})
    # Fixed rows are spread between the day's themes.
    ordered = []
    while shelves or fixed:
        if fixed:
            ordered.append(fixed.pop(0))
        ordered += [shelves.pop(0) for _ in range(min(2, len(shelves)))]
    tiles = []
    for key, _ in TILES:
        cover = best([r for r in art if r['tipo'] == 'pelicula' and key in r['_g']], 1, 'tile')
        if cover:
            tiles.append({'key': key, 'id': cover[0]})
    return {'hero': hero, 'banners': banners, 'top': top, 'rows': ordered, 'tiles': tiles if len(tiles) > 3 else []}


def media_of(row):
    return row.get('tmdb_media') or {'pelicula': 'movie', 'Peliculas anime': 'movie', 'serie': 'tv', 'anime': 'tv'}.get(row.get('tipo'), '')


class Home:
    def __init__(self, queue, catalog, clock=time.time, present=None):
        # `present` lets the television expose its own, smaller set of fields.
        self.present = present or self.public
        self.queue, self.catalog, self.clock = queue, catalog, clock
        self.popularity = Popularity(queue)
        self._lock, self._answer, self._building = threading.Lock(), None, False

    # ---- stored plan ----
    def _stored(self, *keys):
        with self.queue.engine.connect() as c:
            found = c.execute(select(cache.c.key, cache.c.payload).where(cache.c.key.in_(keys))).all()
        return {key: json.loads(payload) for key, payload in found}

    def _index(self):
        rows = []
        while True:
            batch = (self.catalog.table('contenido').select(INDEX).eq('disponible', True)
                     .order('id').limit(1000).offset(len(rows)).execute().data)
            rows += batch
            if len(batch) < 1000:
                return rows

    def build(self, day):
        popular = self._stored('visual:landing:v1').get('visual:landing:v1') or {}
        plan = choose(self._index(), day, [r['id'] for r in popular.get('items', [])])
        if not plan['hero']:
            return plan  # Do not freeze an empty catalogue for a whole day.
        with self.queue.engine.begin() as c:
            # Concurrent first visitors share the winning plan.
            c.execute(self.queue.insert(cache).values(key=f'home:v1:{day}', payload=json.dumps(plan),
                expires=(day+3)*DAY+LIMA_OFFSET).on_conflict_do_nothing(index_elements=['key']))
        return self._stored(f'home:v1:{day}')[f'home:v1:{day}']

    def plan(self):
        day = lima_day(self.clock())
        today, before = f'home:v1:{day}', f'home:v1:{day-1}'
        stored = self._stored(today, before)
        if today in stored:
            return stored[today]
        if before not in stored:
            return self.build(day)
        # Nobody waits for the change of day: yesterday's home is shown meanwhile.
        if not self._building:
            self._building = True

            def work():
                try:
                    self.build(day)
                finally:
                    self._building = False
            threading.Thread(target=work, daemon=True).start()
        return stored[before]

    # ---- cards ----
    def _cards(self, ids):
        rows = []
        ids = list(dict.fromkeys(ids))
        for start in range(0, len(ids), 150):
            rows += self.catalog.table('contenido').select(CARD).eq('disponible', True).in_('id', ids[start:start+150]).execute().data
        return {r['id']: r for r in rows}

    def _newest(self, taken):
        """Latest arrivals, taking turns by type so one import does not fill the row."""
        groups = []
        for kind in KINDS:
            rows = (self.catalog.table('contenido').select(CARD).eq('disponible', True).eq('tipo', kind)
                    .order('id', desc=True).limit(ROW+10).execute().data)
            groups.append([r for r in rows if r['id'] not in taken and r.get('imagen_url')])
        mixed = [g[i] for i in range(ROW) for g, limit in zip(groups, (ROW, ROW, ROW, 1)) if i < min(len(g), limit)]
        return mixed[:ROW]

    def compose(self):
        plan = self.plan()
        logos = self._stored(LOGOS).get(LOGOS, {})
        ranked = [s['content_id'] for s in self.popularity.ranking()][:TOP]
        names = {t[0]: t for t in FIXED+THEMES}
        tiles = dict(TILES)
        planned = plan['hero']+plan['banners']+plan['top']+[i for r in plan['rows'] for i in r['ids']]+[t['id'] for t in plan['tiles']]
        cards = self._cards(planned+ranked)
        seen = set()

        def card(cid):
            row = cards.get(cid)
            if not row or cid in seen:
                return None
            seen.add(cid)
            return self.present(row, logos)

        def many(ids, count=99):
            result = []
            for cid in ids:
                item = card(cid) if len(result) < count else None
                if item:
                    result.append(item)
            return result

        hero = many(plan['hero'])
        community = [cid for cid in ranked if cid in cards]
        for cid in community:
            seen.discard(cid)  # A title people are watching keeps its place in the ranking.
        top = many(community+plan['top'], TOP)
        banners = many(plan['banners'])
        recent = self._newest(seen | set(planned))
        rows = [{'key': 'nuevos', 'title': 'Recién llegados', 'subtitle': 'Lo último que se sumó al catálogo.',
                 'layout': 'wide', 'kind': '', 'genre': '', 'items': [self.present(r, logos) for r in recent]}] if recent else []
        seen.update(r['id'] for r in recent)
        for shelf in plan['rows']:
            if shelf['key'] not in names:
                continue
            _, title, subtitle, layout, _, (kind, genre) = names[shelf['key']]
            items = many(shelf['ids'])
            if len(items) > 3 or (items and shelf['key'] in {f[0] for f in FIXED}):
                rows.append({'key': shelf['key'], 'title': title, 'subtitle': subtitle, 'layout': layout,
                             'kind': kind, 'genre': genre, 'items': items})
        covers = [{'genre': t['key'], 'label': tiles[t['key']], 'image': cards[t['id']]['backdrop_url']}
                  for t in plan['tiles'] if t['key'] in tiles and t['id'] in cards]
        full = len(community) >= TOP
        return {'hero': hero, 'rows': rows, 'banners': banners, 'genres': covers,
                'top10': {'items': top, 'title': 'Top 10 de la semana' if full else 'Top 10 en Qué Hay',
                          'subtitle': 'Lo más visto por nuestra comunidad.' if full else 'Lo más visto y lo mejor puntuado.'}}

    @staticmethod
    def public(row, logos):
        """Explicit public fields: no download or playback link leaves the server here."""
        text = (row.get('sinopsis') or '').strip()
        if len(text) > 320:
            text = text[:320].rsplit(' ', 1)[0]+'…'
        return {**{k: row.get(k) for k in ('id', 'titulo', 'tipo', 'genero', 'año', 'rating', 'imagen_url', 'backdrop_url', 'trailer_url')},
                'sinopsis': text, 'logo_url': logos.get(str(row['id'])) or None, 'has_download': bool(row.get('descarga'))}

    def get(self):
        now = self.clock()
        ready = self._answer
        if ready and ready[0] > now:
            return ready[1]
        # One refresh at a time; the others keep the previous answer.
        if not self._lock.acquire(blocking=ready is None):
            return ready[1]
        try:
            if self._answer and self._answer[0] > now:
                return self._answer[1]
            try:
                answer = self.compose()
            except Exception:
                if ready is None:
                    raise
                answer = ready[1]
            if answer['hero']:
                self._answer = (now+FRESH, answer)
            return answer
        finally:
            self._lock.release()

    # ---- title artwork (cron only) ----
    def refresh_logos(self, tmdb, limit=4):
        """Transparent title artwork for the large pictures; a missing one falls back to text."""
        plan = self.plan()
        wanted = plan['hero']+plan['banners']
        known = self._stored(LOGOS).get(LOGOS, {})
        logos = {k: v for k, v in list(known.items())[-150:]}
        pending = [cid for cid in wanted if str(cid) not in logos][:limit]
        if not pending:
            return {'waiting': True}
        rows = self.catalog.table('contenido').select('id,tipo,tmdb_id,tmdb_media').in_('id', pending).execute().data
        for row in rows:
            media = media_of(row)
            logos[str(row['id'])] = tmdb.title_logo(media, row['tmdb_id']) if media and row.get('tmdb_id') else ''
        payload, expires = json.dumps(logos), self.clock()+400*DAY
        statement = self.queue.insert(cache).values(key=LOGOS, payload=payload, expires=expires)
        with self.queue.engine.begin() as c:
            c.execute(statement.on_conflict_do_update(index_elements=['key'], set_={'payload': payload, 'expires': expires}))
        return {'checked': len(rows)}
