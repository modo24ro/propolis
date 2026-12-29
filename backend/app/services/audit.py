from flask import g, has_request_context, request
from app.extensions import db
from app.models.system import AuditLog


def get_client_ip() -> str | None:
    if not has_request_context():
        return None
    # The edge proxy may see a Docker bridge address as X-Real-IP while an
    # upstream proxy has already supplied the original client in X-Forwarded-For.
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        client_ip = forwarded.split(",", 1)[0].strip()
        if client_ip:
            return client_ip[:64]
    real_ip = request.headers.get("X-Real-IP")
    if real_ip:
        return real_ip.strip()[:64] or None
    return (request.remote_addr or "")[:64] or None


def get_user_agent() -> str | None:
    if not has_request_context():
        return None
    ua = request.headers.get("User-Agent", "")
    return ua[:300] if ua else None


def log_audit(
    action_type: str,
    entity_type: str,
    entity_id: str | int | None = None,
    entity_label: str = "",
    previous_value: dict | list | None = None,
    new_value: dict | list | None = None,
    user=None,
) -> AuditLog:
    actor = user
    if actor is None and has_request_context():
        actor = getattr(g, "current_user", None)

    entry = AuditLog(
        user_id=actor.id if actor else None,
        username_snapshot=actor.username if actor else "system",
        action_type=action_type,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        entity_label=(entity_label or "")[:200],
        previous_value=previous_value,
        new_value=new_value,
        ip_address=get_client_ip(),
        user_agent=get_user_agent(),
    )
    db.session.add(entry)
    return entry
