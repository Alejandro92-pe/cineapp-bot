"""Gmail failures must reach the admin with a reason, not as «Error desconocido»."""
import smtplib
import marketing


def test_auth_failure_explains_what_to_check(monkeypatch):
    monkeypatch.setattr(marketing, 'BREVO_API_KEY', '')
    monkeypatch.setattr(marketing, 'GMAIL_USER', 'cuenta@example.test')
    monkeypatch.setattr(marketing, 'GMAIL_PASSWORD', 'abcdefghijklmnop')
    class Rejecting:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def login(self, *a): raise smtplib.SMTPAuthenticationError(535, b'Username and Password not accepted')
    monkeypatch.setattr(marketing.smtplib, 'SMTP_SSL', Rejecting)
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is False
    assert '535' in marketing.ultimo_error_email['motivo'] and 'contraseña de aplicación' in marketing.ultimo_error_email['motivo']


def test_missing_configuration_is_reported(monkeypatch):
    monkeypatch.setattr(marketing, 'BREVO_API_KEY', '')
    monkeypatch.setattr(marketing, 'GMAIL_PASSWORD', '')
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is False
    assert 'no está configurado' in marketing.ultimo_error_email['motivo']


def test_app_password_with_spaces_or_dashes_is_normalised():
    assert marketing._app_password('abcd efgh-ijkl mnop') == 'abcdefghijklmnop'


class Reply:
    def __init__(self, code, body=None): self.status_code, self.body = code, body or {}
    def json(self): return self.body


def test_brevo_is_used_when_configured(monkeypatch):
    calls = []
    monkeypatch.setattr(marketing, 'BREVO_API_KEY', 'xkeysib-prueba')
    monkeypatch.setattr(marketing, 'BREVO_SENDER', 'cuenta@example.test')
    monkeypatch.setattr(marketing.smtplib, 'SMTP_SSL', lambda *a, **k: (_ for _ in ()).throw(AssertionError('no SMTP')))
    monkeypatch.setattr(marketing.requests, 'post', lambda url, **kw: calls.append((url, kw)) or Reply(201, {'messageId': 'x'}))
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is True
    url, kw = calls[0]
    assert url == 'https://api.brevo.com/v3/smtp/email' and kw['headers']['api-key'] == 'xkeysib-prueba'
    assert kw['json']['to'] == [{'email': 'persona@example.test'}] and kw['json']['sender']['email'] == 'cuenta@example.test'
    assert marketing.email_listo()


def test_brevo_rejection_explains_what_to_check(monkeypatch):
    monkeypatch.setattr(marketing, 'BREVO_API_KEY', 'xkeysib-prueba')
    monkeypatch.setattr(marketing, 'BREVO_SENDER', 'cuenta@example.test')
    monkeypatch.setattr(marketing.requests, 'post', lambda url, **kw: Reply(401, {'message': 'Key not found'}))
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is False
    assert 'BREVO_API_KEY' in marketing.ultimo_error_email['motivo']
    monkeypatch.setattr(marketing.requests, 'post', lambda url, **kw: Reply(400, {'message': 'Sender is not valid'}))
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is False
    assert 'Senders' in marketing.ultimo_error_email['motivo'] and '400' in marketing.ultimo_error_email['motivo']
