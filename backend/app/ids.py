"""Opaque identifiers and invite codes (contract: IDs are opaque strings)."""
import secrets
import uuid

INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


def new_invite_code() -> str:
    return "TP-" + "".join(secrets.choice(INVITE_ALPHABET) for _ in range(4))
