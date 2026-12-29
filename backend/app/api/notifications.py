from flask import Blueprint, g, jsonify, request

from app.extensions import db
from app.models.base import utcnow
from app.models.system import Notification
from app.security.rbac import require_auth

notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/v1/notifications")


@notifications_bp.get("")
@require_auth
def list_notifications():
    user = g.current_user
    unread_only = request.args.get("unread_only") == "true"
    notif_type = (request.args.get("type") or "").strip()
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(100, max(5, request.args.get("per_page", 30, type=int)))

    q = Notification.query.filter_by(user_id=user.id)
    if unread_only:
        q = q.filter_by(is_read=False)
    if notif_type:
        q = q.filter_by(notification_type=notif_type)

    total = q.count()
    items = q.order_by(Notification.created_at.desc()).offset((page - 1) * per_page).limit(per_page).all()
    unread_count = Notification.query.filter_by(user_id=user.id, is_read=False).count()

    return jsonify(
        {
            "items": [n.to_dict() for n in items],
            "total": total,
            "unread_count": unread_count,
            "page": page,
            "per_page": per_page,
        }
    )


@notifications_bp.post("/<int:notif_id>/read")
@require_auth
def mark_read(notif_id: int):
    notif = Notification.query.filter_by(id=notif_id, user_id=g.current_user.id).first()
    if not notif:
        return jsonify({"error": "Notificarea nu a fost găsită."}), 404
    notif.is_read = True
    notif.read_at = utcnow()
    db.session.commit()
    return jsonify({"message": "Notificare marcată ca citită.", "item": notif.to_dict()})


@notifications_bp.post("/read-all")
@require_auth
def mark_all_read():
    now = utcnow()
    updated = (
        Notification.query.filter_by(user_id=g.current_user.id, is_read=False)
        .update({"is_read": True, "read_at": now})
    )
    db.session.commit()
    return jsonify({"message": f"{updated} notificări marcate ca citite.", "updated_count": updated})


@notifications_bp.delete("/<int:notif_id>")
@require_auth
def delete_notification(notif_id: int):
    notif = Notification.query.filter_by(id=notif_id, user_id=g.current_user.id).first()
    if not notif:
        return jsonify({"error": "Notificarea nu a fost găsită."}), 404
    db.session.delete(notif)
    db.session.commit()
    return jsonify({"message": "Notificare ștearsă."})
