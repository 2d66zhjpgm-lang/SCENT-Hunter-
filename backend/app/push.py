"""Web Push (VAPID). Keys are generated once and stored in DATA_DIR. No third-party account needed."""
import base64
import json
import logging
import time

from .config import settings
from .db import connect

log = logging.getLogger(__name__)
KEY_FILE = settings.data_dir / "vapid_private.pem"


def _derived_pem() -> bytes | None:
    """On hosts with a temporary disk the key file would be lost on every restart, which silently breaks
    existing iPhone subscriptions. With ACCESS_TOKEN set we derive the key from it, so it is stable."""
    if not settings.access_token:
        return None
    import hashlib

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    n = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551  # P-256 order
    seed = int.from_bytes(hashlib.sha256(b"scent-hunter-vapid:" + settings.access_token.encode()).digest(), "big")
    key = ec.derive_private_key(seed % (n - 1) + 1, ec.SECP256R1())
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                             serialization.NoEncryption())


def _vapid():
    from py_vapid import Vapid01

    pem = _derived_pem()
    if pem is not None:
        if not KEY_FILE.exists() or KEY_FILE.read_bytes() != pem:
            KEY_FILE.write_bytes(pem)
    elif not KEY_FILE.exists():
        v = Vapid01()
        v.generate_keys()
        v.save_key(str(KEY_FILE))
    return Vapid01.from_file(str(KEY_FILE))


def public_key() -> str:
    from cryptography.hazmat.primitives import serialization

    v = _vapid()
    raw = v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


async def subscribe(device_id: str, sub: dict) -> None:
    async with connect() as db:
        await db.execute("INSERT OR REPLACE INTO push_subscriptions VALUES (?,?,?,?,?)",
                         (sub["endpoint"], device_id, sub["keys"]["p256dh"], sub["keys"]["auth"], time.time()))
        await db.commit()


async def send_to_device(device_id: str, payload: dict) -> int:
    from pywebpush import WebPushException, webpush

    _vapid()  # make sure the key file exists (fresh disk after a restart)

    async with connect() as db:
        subs = await (await db.execute("SELECT * FROM push_subscriptions WHERE device_id=?", (device_id,))).fetchall()
    sent = 0
    for s in subs:
        try:
            webpush({"endpoint": s["endpoint"], "keys": {"p256dh": s["p256dh"], "auth": s["auth"]}},
                    json.dumps(payload), vapid_private_key=str(KEY_FILE),
                    vapid_claims={"sub": settings.vapid_subject})
            sent += 1
        except WebPushException as e:
            log.info("push failed: %s", e)
            if e.response is not None and e.response.status_code in (404, 410):
                async with connect() as db:
                    await db.execute("DELETE FROM push_subscriptions WHERE endpoint=?", (s["endpoint"],))
                    await db.commit()
    return sent
