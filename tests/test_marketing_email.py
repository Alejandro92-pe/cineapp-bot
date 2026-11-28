"""Gmail failures must reach the admin with a reason, not as «Error desconocido»."""
import smtplib
import marketing


def test_auth_failure_explains_what_to_check(monkeypatch):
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
    monkeypatch.setattr(marketing, 'GMAIL_PASSWORD', '')
    assert marketing.enviar_email('persona@example.test', 'Hola', '<p>x</p>') is False
    assert 'no está configurado' in marketing.ultimo_error_email['motivo']


def test_app_password_with_spaces_or_dashes_is_normalised():
    assert marketing._app_password('abcd efgh-ijkl mnop') == 'abcdefghijklmnop'
