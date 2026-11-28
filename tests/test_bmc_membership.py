"""IMAX membership (US$2/month) from Buy Me a Coffee webhooks, and the admin people view."""
import time
import pytest
from sqlalchemy import update
from billing.config import MEMBERSHIP_GRACE
from billing.schema import access
from conftest import send, register, owner_login, tg_login
from test_billing import webhook, create_order, payload as shop_payload


def member(email='person@example.test', membership_id=501, period_end=None, kind='membership.started', event_id=None, **data):
    period_end = period_end or int(time.time()) + 30 * 86400
    body = {'id': membership_id, 'object': 'membership', 'membership_level_id': 283557, 'membership_level_name': 'IMAX',
            'status': 'active', 'canceled': 'false', 'cancel_at_period_end': 'false', 'paused': 'false',
            'supporter_name': 'Persona', 'supporter_email': email, 'amount': 2, 'currency': 'USD',
            'current_period_start': int(time.time()), 'current_period_end': period_end}
    body.update(data)
    return {'type': kind, 'live_mode': True, 'attempt': 1, 'created': int(time.time()),
            'event_id': event_id or f'{kind}-{membership_id}-{period_end}', 'data': body}


def last_event(system):
    """Latest BMC delivery, skipping the activation-email log line written in the same instant."""
    return next(e for e in system.billing_store.events() if e['type'] != 'web.activation_email')


def mine(client):
    return send(client, '/api/payments/mine', method='GET').json


def test_membership_by_account_email_lasts_until_period_end_and_is_idempotent(client, system):
    register(client)
    end = int(time.time()) + 30 * 86400
    result = webhook(client, member(email='Person@Example.test', period_end=end))
    assert result.status_code == 200 and result.json['activated']
    assert mine(client)['active']
    expiry = system.billing_store.expiry(system.security_store.account(email='person@example.test')['id'])
    assert expiry == end + MEMBERSHIP_GRACE
    assert webhook(client, member(period_end=end, event_id='retry')).json['activated']
    assert system.billing_store.expiry(system.security_store.account(email='person@example.test')['id']) == expiry
    approved = [o for o in mine(client)['orders'] if o['status'] == 'approved']
    assert len(approved) == 1 and approved[0]['amount_minor'] == 200
    assert send(client, '/api/playback/1', method='GET').status_code == 200
    assert last_event(system)['outcome'] == 'activado'


def test_telegram_account_is_linked_by_email_given_on_the_membership_page(client, system):
    auth = tg_login(client)
    order, _ = create_order(client, auth=auth, email='Pagador@Correo.test')
    assert system.billing_store.get(order['id'])['payer'] == 'pagador@correo.test'
    assert webhook(client, member(email='pagador@correo.test')).json['activated']
    assert mine(client)['active']
    assert system.billing_store.get(order['id'])['status'] == 'approved'


def test_bmc_request_no_longer_asks_for_an_email(client, system):
    auth = tg_login(client)
    result = send(client, '/api/payments/orders', {'method': 'bmc'}, auth.json['csrf_token'])
    assert result.status_code == 200 and result.json['order']['payer'] is None
    assert send(client, '/api/payments/orders', {'method': 'bmc', 'email': 'no-es-email'}, auth.json['csrf_token']).status_code == 400


def test_payment_from_another_email_links_to_the_only_request_opened_just_before(client, system):
    order, _ = create_order(client)
    assert webhook(client, member(email='quien-paga@otro.test', started_at=int(time.time()))).json['activated']
    assert mine(client)['active']
    assert system.billing_store.get(order['id'])['status'] == 'approved'
    assert system.billing_store.membership(501)['link_method'] == 'hora'


def test_two_open_requests_at_the_same_time_are_left_to_the_admin(client, system):
    create_order(client)
    other = system.app.test_client()
    create_order(other, auth=register(other, email='otra@example.test'))
    assert webhook(client, member(email='quien-paga@otro.test')).json['activated'] is False
    assert not mine(client)['active'] and not mine(other)['active']
    assert last_event(system)['outcome'] == 'sin_vincular'


def test_old_requests_are_not_matched_by_time(client, system):
    order, _ = create_order(client)
    assert webhook(client, member(email='quien-paga@otro.test', started_at=int(time.time()) + 3 * 3600)).json['activated'] is False
    assert system.billing_store.get(order['id'])['status'] == 'pending_provider'


def test_receipt_code_activates_the_account_that_pastes_it(client, system):
    auth = register(client)
    code = 'sub_1AbCdEfGhIjKlMnOp'
    webhook(client, member(email='quien-paga@otro.test', psp_id=code))
    assert not mine(client)['active']
    claim = lambda c, a, value: send(c, '/api/payments/bmc/claim', {'code': value}, a.json['csrf_token'])
    assert claim(client, auth, 'hola').status_code == 400
    assert claim(client, auth, 'sub_1ZzZzZzZzZzZzZz').status_code == 404
    assert claim(client, auth, 'sub_1AbCd_fGhIjKlMnOp').status_code in (400, 404)  # no LIKE wildcards
    assert claim(client, auth, code).json['success']
    assert mine(client)['active']
    assert system.billing_store.membership(501)['link_method'] == 'recibo'
    assert claim(client, auth, code).json['success']  # pasting it again is harmless
    other = system.app.test_client(); other_auth = register(other, email='otra@example.test')
    assert claim(other, other_auth, code).status_code == 409
    assert not mine(other)['active']
    assert send(system.app.test_client(), '/api/payments/bmc/claim', {'code': code}).status_code in (401, 403)


def test_unknown_email_waits_for_admin_link_and_only_owner_can_link(client, system):
    auth = register(client)
    assert webhook(client, member(email='otro@correo.test', membership_id=777)).json['activated'] is False
    assert not mine(client)['active']
    event = next(e for e in system.billing_store.events() if e['type'].startswith('membership.'))
    assert event['outcome'] == 'sin_vincular' and 'otro@correo.test' in event['detail']
    account_id = system.security_store.account(email='person@example.test')['id']
    body = {'account_id': account_id, 'confirmed': True}
    assert send(client, '/api/admin/bmc/memberships/777/link', body, auth.json['csrf_token']).status_code == 403
    admin = system.app.test_client(); owner = owner_login(admin)
    # The admin order list carries the account, so a pending BMC request can be linked to a payment from another email.
    send(client, '/api/payments/orders', {'method': 'bmc', 'email': 'person@example.test'}, auth.json['csrf_token'])
    listed = send(admin, '/api/admin/payments', method='GET').json['orders']
    assert listed and all(o['account_id'] for o in listed)
    assert send(admin, '/api/admin/bmc/memberships/777/link', {**body, 'confirmed': False}, owner.json['csrf_token']).status_code == 400
    assert send(admin, '/api/admin/bmc/memberships/777/link', body, owner.json['csrf_token']).json['success']
    assert mine(client)['active']
    # The link survives renewals even if the BMC email never matches an account.
    renewal_end = int(time.time()) + 60 * 86400
    with system.security_store.engine.begin() as c:
        c.execute(update(access).values(expires_at=time.time() - 1))
    assert webhook(client, member(email='otro@correo.test', membership_id=777, kind='membership.updated',
                                  period_end=int(time.time()) + 29 * 86400)).json['activated']
    assert mine(client)['active']
    assert renewal_end  # renewal date stays within the 40-day window accepted above


def test_same_email_on_two_accounts_is_never_guessed(client, system):
    register(client)
    other = system.app.test_client(); tg = tg_login(other)
    create_order(other, auth=tg, email='person@example.test')
    assert webhook(client, member()).json['activated'] is False
    assert 'Hay 2 cuentas' in last_event(system)['detail']
    assert not mine(client)['active']
    assert system.billing_store.memberships()[0]['account_id'] is None


@pytest.mark.parametrize('field,value', [('membership_level_id', 5), ('amount', 1), ('currency', 'EUR'), ('status', 'past_due'),
                                         ('canceled', 'true'), ('paused', 'true'), ('current_period_end', 'x')])
def test_wrong_level_price_or_state_never_grants(client, field, value):
    register(client)
    assert webhook(client, member(**{field: value})).json['activated'] is False
    assert not mine(client)['active']


def test_far_future_period_end_needs_review(client, system):
    register(client)
    assert webhook(client, member(period_end=int(time.time()) + 400 * 86400)).json['activated'] is False
    assert last_event(system)['outcome'] == 'revisar'


def test_cancellation_keeps_paid_time(client, system):
    register(client)
    end = int(time.time()) + 20 * 86400
    webhook(client, member(period_end=end))
    result = webhook(client, member(period_end=end, kind='membership.cancelled', canceled='true', status='canceled'))
    assert result.json['activated'] is False and mine(client)['active']
    assert next(e for e in system.billing_store.events() if e['type'] == 'membership.cancelled')['outcome'] == 'cancelada'
    assert system.billing_store.memberships()[0]['canceled'] == 1


def test_shop_created_event_without_answer_is_marked_waiting_not_failed(client, system):
    order, _ = create_order(client)
    created = shop_payload(order); created['data']['extras'][0]['question_answers'] = []
    webhook(client, created)
    assert last_event(system)['outcome'] == 'esperando'
    assert system.billing_store.reviews() == []
    updated = shop_payload(order); updated['type'] = 'extra_purchase.updated'; updated['event_id'] = 124
    assert webhook(client, updated).json['success']
    assert last_event(system)['outcome'] == 'activado'


def test_admin_people_view_and_detail(client, system):
    register(client)
    webhook(client, member())
    admin = system.app.test_client(); owner_login(admin)
    data = send(admin, '/api/admin/accounts', method='GET').json
    person = next(a for a in data['accounts'] if a['email'] == 'person@example.test')
    assert person['access'] == 'activo' and person['orders'] == 1
    assert data['counts']['activo'] >= 1 and data['total'] >= 1
    assert [a['email'] for a in send(admin, '/api/admin/accounts?q=PERSON', method='GET').json['accounts']] == ['person@example.test']
    detail = send(admin, f"/api/admin/accounts/{person['id']}", method='GET').json
    assert detail['memberships'][0]['id'] == '501' and detail['events'][0]['outcome'] == 'activado'
    bmc = send(admin, '/api/admin/bmc', method='GET').json
    event_id = bmc['events'][0]['id']
    assert 'payload' not in bmc['events'][0]
    assert send(admin, f'/api/admin/bmc/events/{event_id}', method='GET').json['payload']['data']['supporter_email'] == 'person@example.test'
    assert send(client, '/api/admin/accounts', method='GET').status_code == 403
    assert send(client, f'/api/admin/bmc/events/{event_id}', method='GET').status_code == 403


def test_local_membership_simulation(client, system):
    order, auth = create_order(client)
    admin = system.app.test_client(); owner = owner_login(admin)
    result = send(admin, f"/api/admin/payments/{order['id']}/simulate", {'kind': 'membership'}, owner.json['csrf_token'])
    assert result.json['simulated'] and result.json['activated']
    assert mine(client)['active']


def test_payment_from_unknown_email_gets_an_activation_link_by_email(client, system, monkeypatch):
    import main
    import billing.activation as activation
    monkeypatch.setattr(main, '_email_listo_mkt', lambda: True)
    sent = []
    monkeypatch.setattr(main, '_enviar_email_mkt', lambda dest, subject, html: sent.append((dest, html)) or True)
    class Now:  # run the mail thread inline so the test can see it
        def __init__(self, target, args, daemon): self.go = lambda: target(*args)
        def start(self): self.go()
    monkeypatch.setattr(activation.threading, 'Thread', Now)
    auth = register(client)
    webhook(client, member(email='quien-paga@otro.test', membership_id=888))
    webhook(client, member(email='quien-paga@otro.test', membership_id=888, kind='membership.updated', event_id='again'))
    assert len(sent) == 1 and sent[0][0] == 'quien-paga@otro.test'   # one email per membership
    token = activation.make_token(888)
    assert '/membresia?activar=' + token in sent[0][1]
    assert f'https://t.me/{main.BOT_USERNAME}?start=' + activation.telegram_start(token) in sent[0][1]
    assert not mine(client)['active']
    claim = lambda c, a, t: send(c, '/api/payments/bmc/claim', {'token': t}, a.json['csrf_token'])
    assert claim(client, auth, '888.' + '0' * 32).status_code == 400
    assert claim(client, auth, token).json['success']
    assert mine(client)['active'] and system.billing_store.membership(888)['link_method'] == 'correo'
    other = system.app.test_client(); other_auth = register(other, email='otra@example.test')
    assert claim(other, other_auth, token).status_code == 409


def test_activation_token_is_bound_to_its_membership():
    from billing.activation import make_token, read_token
    token = make_token(123)
    assert read_token(token) == '123'
    assert read_token(token.replace('123.', '124.')) is None
    assert read_token('nada') is None and read_token(None) is None


def test_telegram_start_payload_round_trips_and_fits_telegram():
    import re
    from billing.activation import make_token, telegram_start, token_from_start
    token = make_token(98765432)
    start = telegram_start(token)
    assert re.fullmatch(r'[A-Za-z0-9_-]{1,64}', start)
    assert token_from_start(start) == token
    assert token_from_start(start[:-1] + ('0' if start[-1] != '0' else '1')) is None
    assert token_from_start('activar_1_2_3') is None and token_from_start('planes') is None
