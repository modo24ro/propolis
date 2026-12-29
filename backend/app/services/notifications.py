from app.extensions import db
from app.models.auth import User
from app.models.system import Notification


def create_notification(
    user_id: int,
    notification_type: str,
    title: str,
    message: str,
    severity: str = "info",
    entity_type: str | None = None,
    entity_id: int | None = None,
    link_url: str | None = None,
) -> Notification:
    notif = Notification(
        user_id=user_id,
        notification_type=notification_type,
        severity=severity,
        title=title[:200],
        message=message,
        entity_type=entity_type,
        entity_id=entity_id,
        link_url=link_url,
    )
    db.session.add(notif)
    return notif


def notify_users_by_permission(
    permission_code: str,
    notification_type: str,
    title: str,
    message: str,
    severity: str = "info",
    entity_type: str | None = None,
    entity_id: int | None = None,
    link_url: str | None = None,
    exclude_user_id: int | None = None,
    include_user_ids: list[int] | None = None,
) -> int:
    """Create internal notifications for all active users with a permission (plus optional direct recipients)."""
    target_ids: set[int] = set(include_user_ids or [])
    active_users = User.query.filter_by(is_active=True).all()
    for user in active_users:
        if user.has_permission(permission_code):
            target_ids.add(user.id)

    if exclude_user_id is not None and len(target_ids) > 1:
        target_ids.discard(exclude_user_id)

    count = 0
    for uid in target_ids:
        create_notification(
            user_id=uid,
            notification_type=notification_type,
            title=title,
            message=message,
            severity=severity,
            entity_type=entity_type,
            entity_id=entity_id,
            link_url=link_url,
        )
        count += 1
    return count
