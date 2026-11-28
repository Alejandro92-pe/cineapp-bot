"""Activation link for IMAX payments that arrive from an email no account uses.

Buy Me a Coffee's own receipt only says thanks, so the web emails the payer a signed link. Opening it while
signed in links that membership to the account. If someone paid for another person, they forward the email.
"""
import hashlib
import hmac
import html
import os
import threading


def _secret():
    secret = os.getenv("BMC_WEBHOOK_SECRET", "")
    return secret.encode() if len(secret) >= 16 else None


def make_token(membership_id):
    secret = _secret()
    if not secret:
        return None
    mid = str(membership_id)
    return mid + "." + hmac.new(secret, b"bmc-activate:" + mid.encode(), hashlib.sha256).hexdigest()[:32]


def read_token(token):
    """The membership id inside a valid link token, or None."""
    if not isinstance(token, str) or token.count(".") != 1 or len(token) > 80:
        return None
    mid, _ = token.split(".")
    expected = make_token(mid)
    return mid if mid.isdigit() and expected and hmac.compare_digest(expected, token) else None


def telegram_start(token):
    """Bot /start payload for a token. Telegram only allows letters, digits, _ and - (max 64)."""
    return "activar_" + token.replace(".", "_")


def token_from_start(arg):
    if not isinstance(arg, str) or not arg.startswith("activar_") or arg.count("_") != 2:
        return None
    _, mid, sig = arg.split("_")
    return read_token(f"{mid}.{sig}") and f"{mid}.{sig}"


def _email(name, link, telegram_link=None):
    hello = f"Hola {html.escape(name)}," if name and name.lower() != "someone" else "Hola,"
    return (
        "<html><body style='margin:0;background:#080f19;font-family:Arial,sans-serif;color:#eef3fa'>"
        "<div style='max-width:460px;margin:0 auto;padding:28px 20px'>"
        "<p style='color:#e8c581;font-weight:bold;letter-spacing:2px;font-size:12px'>QUEHAY CINE · IMAX</p>"
        f"<p style='font-size:16px'>{hello}</p>"
        "<p style='font-size:16px;line-height:1.6'>Recibimos tu pago. Toca el botón para activar tu acceso.</p>"
        f"<p style='margin:26px 0'><a href='{html.escape(link)}' style='background:#e8c581;color:#211c12;"
        "padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block'>"
        "Activar mi acceso</a></p>"
        + (f"<p style='font-size:14px;color:#c9d4e3;margin:0 0 22px'>¿Usas QueHay desde Telegram? "
           f"<a href='{html.escape(telegram_link)}' style='color:#e8c581;font-weight:bold'>Actívalo en Telegram</a></p>"
           if telegram_link else "") +
        "<p style='font-size:13px;color:#9fb0c6;line-height:1.6'>¿Pagaste para otra persona? Reenvíale este correo.</p>"
        "</div></body></html>")


def activation_mailer(store, origin, send, ready=True, telegram_bot=None):
    """notify(membership_id, email, name) for the webhook. Sends one email per membership, never blocking BMC."""
    origin = (origin or "").rstrip("/")

    def notify(membership_id, email, name=None):
        token = make_token(membership_id)
        if not ready or not token or not email or "@" not in email or not origin:
            return False
        if not store.first_time(f"mail-{membership_id}", "web.activation_email", "correo",
                                f"Enviamos a {email} un enlace para activar el acceso.",
                                object_id=membership_id, email=email, name=name):
            return False
        link = f"{origin}/membresia?activar={token}"
        telegram_link = f"https://t.me/{telegram_bot}?start={telegram_start(token)}" if telegram_bot else None
        threading.Thread(target=send, args=(email, "Activa tu acceso IMAX · QueHay Cine", _email(name, link, telegram_link)),
                         daemon=True).start()
        return True

    return notify
