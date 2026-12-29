import re
from flask import Blueprint, g, jsonify, request
from flask_jwt_extended import unset_jwt_cookies
from sqlalchemy import asc, desc, func, or_

from app.extensions import db
from app.models.auth import LoginHistory, Permission, Role, User, UserPermission, UserSession
from app.models.base import utcnow
from app.security.passwords import hash_password, validate_password_strength
from app.security.rbac import require_permission
from app.services.audit import log_audit

users_bp = Blueprint("users", __name__, url_prefix="/api/v1/users")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,50}$")


def _is_superadmin(user: User) -> bool:
    return bool(user.is_superadmin or any(r.slug == "super_admin" for r in user.roles))


@users_bp.get("")
@require_permission("users.view")
def list_users():
    search = (request.args.get("search") or "").strip()
    role_id = request.args.get("role_id", type=int)
    status = (request.args.get("status") or "").strip()
    sort_by = request.args.get("sort_by") or "created_at"
    sort_dir = request.args.get("sort_dir") or "desc"
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(100, max(5, request.args.get("per_page", 20, type=int)))

    q = User.query
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                User.full_name.ilike(like),
                User.username.ilike(like),
                User.email.ilike(like),
            )
        )
    if role_id:
        q = q.filter(User.roles.any(Role.id == role_id))
    if status == "active":
        q = q.filter(User.is_active == True)  # noqa: E712
    elif status == "inactive":
        q = q.filter(User.is_active == False)  # noqa: E712
    elif status == "locked":
        q = q.filter(User.locked_until.isnot(None), User.locked_until > utcnow())

    sort_cols = {
        "full_name": User.full_name,
        "username": User.username,
        "email": User.email,
        "last_login_at": User.last_login_at,
        "created_at": User.created_at,
    }
    col = sort_cols.get(sort_by, User.created_at)
    q = q.order_by(asc(col) if sort_dir == "asc" else desc(col))

    total = q.count()
    items = q.offset((page - 1) * per_page).limit(per_page).all()

    user_ids = [user.id for user in items]
    sessions_by_user: dict[int, list[UserSession]] = {}
    last_login_ip_by_user: dict[int, str | None] = {}
    if user_ids:
        now = utcnow()
        active_sessions = (
            UserSession.query.filter(
                UserSession.user_id.in_(user_ids),
                UserSession.is_revoked.is_(False),
                UserSession.expires_at > now,
            )
            .order_by(UserSession.last_active_at.desc())
            .all()
        )
        for session in active_sessions:
            sessions_by_user.setdefault(session.user_id, []).append(session)

        ranked_logins = (
            db.session.query(
                LoginHistory.user_id.label("user_id"),
                LoginHistory.ip_address.label("ip_address"),
                func.row_number()
                .over(
                    partition_by=LoginHistory.user_id,
                    order_by=(LoginHistory.created_at.desc(), LoginHistory.id.desc()),
                )
                .label("login_rank"),
            )
            .filter(
                LoginHistory.user_id.in_(user_ids),
                LoginHistory.success.is_(True),
            )
            .subquery()
        )
        latest_logins = db.session.query(ranked_logins).filter(ranked_logins.c.login_rank == 1).all()
        for login in latest_logins:
            last_login_ip_by_user[login.user_id] = login.ip_address

    user_items = []
    for user in items:
        user_sessions = sessions_by_user.get(user.id, [])
        item = user.to_dict(include_permissions=True)
        item.update(
            {
                "is_logged_in": bool(user_sessions) and user.is_active and not user.is_locked(),
                "active_sessions": [
                    {
                        "ip_address": session.ip_address,
                        "last_active_at": session.last_active_at.isoformat()
                        if session.last_active_at
                        else None,
                    }
                    for session in user_sessions
                ],
                "last_login_ip": last_login_ip_by_user.get(user.id),
            }
        )
        user_items.append(item)

    return jsonify(
        {
            "items": user_items,
            "total": total,
            "page": page,
            "per_page": per_page,
            "pages": (total + per_page - 1) // per_page,
        }
    )


@users_bp.post("")
@require_permission("users.create")
def create_user():
    actor = g.current_user
    data = request.get_json(silent=True) or {}

    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip().lower()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    role_ids = data.get("role_ids") or []
    is_active = bool(data.get("is_active", True))
    personnel_id = data.get("personnel_id")

    if len(full_name) < 3:
        return jsonify({"error": "Numele complet trebuie să aibă cel puțin 3 caractere."}), 400
    if not USERNAME_RE.match(username):
        return jsonify({"error": "Nume de utilizator invalid (3–50 caractere, litere/cifre/._-)."}), 400
    if not EMAIL_RE.match(email):
        return jsonify({"error": "Adresă de email invalidă."}), 400

    pw_ok, pw_errs = validate_password_strength(password)
    if not pw_ok:
        return jsonify({"error": " ".join(pw_errs)}), 400

    if User.query.filter_by(username=username).first():
        return jsonify({"error": "Numele de utilizator există deja."}), 409
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Adresa de email este deja înregistrată."}), 409

    roles = Role.query.filter(Role.id.in_(role_ids)).all() if role_ids else []
    if not roles:
        default_role = Role.query.filter_by(slug="viewer").first()
        if default_role:
            roles = [default_role]

    assigns_super = any(r.slug == "super_admin" for r in roles)
    if assigns_super and not _is_superadmin(actor):
        return jsonify({"error": "Doar un Super Administrator poate asigna rolul Super Administrator."}), 403

    user = User(
        full_name=full_name,
        username=username,
        email=email,
        password_hash=hash_password(password),
        is_active=is_active,
        is_superadmin=assigns_super,
        password_changed_at=utcnow(),
        personnel_id=personnel_id or None,
    )
    user.roles = roles
    db.session.add(user)
    db.session.flush()

    log_audit(
        action_type="user.create",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        new_value=user.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Utilizator creat cu succes.", "item": user.to_dict(include_permissions=True)}), 201


@users_bp.put("/<int:user_id>")
@require_permission("users.edit")
def update_user(user_id: int):
    actor = g.current_user
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Utilizatorul nu a fost găsit."}), 404

    if _is_superadmin(user) and not _is_superadmin(actor):
        return jsonify({"error": "Nu puteți modifica un cont de Super Administrator."}), 403

    data = request.get_json(silent=True) or {}
    prev = user.to_dict(include_permissions=True)

    if "full_name" in data:
        fn = (data["full_name"] or "").strip()
        if len(fn) < 3:
            return jsonify({"error": "Numele complet este prea scurt."}), 400
        user.full_name = fn

    if "email" in data:
        em = (data["email"] or "").strip().lower()
        if not EMAIL_RE.match(em):
            return jsonify({"error": "Adresă de email invalidă."}), 400
        if User.query.filter(User.email == em, User.id != user.id).first():
            return jsonify({"error": "Adresa de email este deja utilizată."}), 409
        user.email = em

    if "personnel_id" in data:
        user.personnel_id = data["personnel_id"] or None

    if "is_active" in data:
        new_active = bool(data["is_active"])
        if user.id == actor.id and not new_active:
            return jsonify({"error": "Nu vă puteți dezactiva propriul cont."}), 400
        if _is_superadmin(user) and not new_active:
            active_supers = User.query.filter_by(is_superadmin=True, is_active=True).count()
            if active_supers <= 1:
                return jsonify({"error": "Nu puteți dezactiva ultimul Super Administrator activ."}), 400
        user.is_active = new_active
        if not new_active:
            for s in UserSession.query.filter_by(user_id=user.id, is_revoked=False).all():
                s.is_revoked = True
                s.revoked_at = utcnow()

    if "role_ids" in data and isinstance(data["role_ids"], list):
        roles = Role.query.filter(Role.id.in_(data["role_ids"])).all()
        if not roles:
            return jsonify({"error": "Utilizatorul trebuie să aibă cel puțin un rol."}), 400
        assigns_super = any(r.slug == "super_admin" for r in roles)
        if assigns_super and not _is_superadmin(actor):
            return jsonify({"error": "Doar un Super Administrator poate acorda rolul Super Administrator."}), 403
        if _is_superadmin(user) and not assigns_super:
            active_supers = User.query.filter_by(is_superadmin=True, is_active=True).count()
            if active_supers <= 1:
                return jsonify({"error": "Trebuie să rămână cel puțin un Super Administrator în sistem."}), 400
        user.roles = roles
        user.is_superadmin = assigns_super

    if "direct_permissions" in data and isinstance(data["direct_permissions"], list):
        if not _is_superadmin(actor) and not actor.has_permission("roles.manage"):
            return jsonify({"error": "Nu aveți permisiunea de a modifica permisiunile individuale."}), 403
        UserPermission.query.filter_by(user_id=user.id).delete()
        perm_by_code = {p.code: p for p in Permission.query.all()}
        for item in data["direct_permissions"]:
            code = item.get("code")
            if code in perm_by_code:
                db.session.add(
                    UserPermission(
                        user_id=user.id,
                        permission_id=perm_by_code[code].id,
                        granted=bool(item.get("granted", True)),
                    )
                )

    if data.get("unlock"):
        user.failed_login_attempts = 0
        user.locked_until = None

    log_audit(
        action_type="user.update",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        previous_value=prev,
        new_value=user.to_dict(include_permissions=True),
    )
    db.session.commit()
    return jsonify({"message": "Utilizator actualizat.", "item": user.to_dict(include_permissions=True)})


@users_bp.post("/<int:user_id>/disconnect")
@require_permission("users.edit")
def disconnect_user(user_id: int):
    actor = g.current_user
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Utilizatorul nu a fost găsit."}), 404
    if _is_superadmin(user) and not _is_superadmin(actor):
        return jsonify({"error": "Nu puteți deconecta un cont de Super Administrator."}), 403

    now = utcnow()
    active_sessions = UserSession.query.filter(
        UserSession.user_id == user.id,
        UserSession.is_revoked.is_(False),
        UserSession.expires_at > now,
    ).all()
    for session in active_sessions:
        session.is_revoked = True
        session.revoked_at = now

    log_audit(
        action_type="user.disconnect",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        new_value={"revoked_sessions": len(active_sessions)},
    )
    db.session.commit()
    response = jsonify(
        {
            "message": f"Sesiunile active ale utilizatorului @{user.username} au fost închise.",
            "revoked_count": len(active_sessions),
        }
    )
    if user.id == actor.id:
        unset_jwt_cookies(response)
    return response


@users_bp.post("/<int:user_id>/reset-password")
@require_permission("users.edit")
def admin_reset_password(user_id: int):
    actor = g.current_user
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Utilizatorul nu a fost găsit."}), 404
    if _is_superadmin(user) and not _is_superadmin(actor):
        return jsonify({"error": "Nu puteți reseta parola unui Super Administrator."}), 403

    data = request.get_json(silent=True) or {}
    new_password = data.get("new_password") or ""
    ok, errs = validate_password_strength(new_password)
    if not ok:
        return jsonify({"error": " ".join(errs)}), 400

    user.password_hash = hash_password(new_password)
    user.password_changed_at = utcnow()
    user.failed_login_attempts = 0
    user.locked_until = None
    for s in UserSession.query.filter_by(user_id=user.id, is_revoked=False).all():
        s.is_revoked = True
        s.revoked_at = utcnow()

    log_audit(
        action_type="user.reset_password",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
    )
    db.session.commit()
    return jsonify({"message": "Parola utilizatorului a fost resetată și sesiunile active au fost revocate."})


@users_bp.get("/<int:user_id>/login-history")
@require_permission("users.view")
def user_login_history(user_id: int):
    rows = (
        LoginHistory.query.filter_by(user_id=user_id)
        .order_by(LoginHistory.created_at.desc())
        .limit(30)
        .all()
    )
    return jsonify({"items": [r.to_dict() for r in rows]})


@users_bp.delete("/<int:user_id>")
@require_permission("users.delete")
def delete_user(user_id: int):
    actor = g.current_user
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Utilizatorul nu a fost găsit."}), 404
    if user.id == actor.id:
        return jsonify({"error": "Nu vă puteți șterge propriul cont."}), 400
    if _is_superadmin(user):
        if not _is_superadmin(actor):
            return jsonify({"error": "Doar un Super Administrator poate șterge un alt Super Administrator."}), 403
        if User.query.filter_by(is_superadmin=True).count() <= 1:
            return jsonify({"error": "Nu puteți șterge ultimul Super Administrator."}), 400

    prev = user.to_dict()
    db.session.delete(user)
    log_audit(
        action_type="user.delete",
        entity_type="user",
        entity_id=user_id,
        entity_label=prev["username"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Utilizator șters cu succes."})
