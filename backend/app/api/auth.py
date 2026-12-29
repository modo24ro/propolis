import hashlib
import secrets
import smtplib
from datetime import timedelta
from email.message import EmailMessage

from flask import Blueprint, current_app, g, jsonify, request
from flask_jwt_extended import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_jwt,
    get_jwt_identity,
    jwt_required,
    set_access_cookies,
    set_refresh_cookies,
    unset_jwt_cookies,
)
from sqlalchemy import or_

from app.extensions import db, limiter
from app.models.auth import LoginHistory, PasswordResetToken, User, UserSession
from app.models.base import utcnow
from app.security.passwords import (
    hash_password,
    needs_rehash,
    validate_password_strength,
    verify_password,
)
from app.security.rbac import require_auth
from app.services.audit import get_client_ip, get_user_agent, log_audit
from app.services.settings_helper import get_setting

auth_bp = Blueprint("auth", __name__, url_prefix="/api/v1/auth")


def _record_login_attempt(
    username_attempted: str,
    success: bool,
    user: User | None = None,
    failure_reason: str | None = None,
) -> None:
    db.session.add(
        LoginHistory(
            user_id=user.id if user else None,
            username_attempted=username_attempted[:180],
            success=success,
            failure_reason=failure_reason,
            ip_address=get_client_ip(),
            user_agent=get_user_agent(),
        )
    )


def _send_reset_email(to_email: str, full_name: str, reset_url: str) -> bool:
    host = current_app.config.get("SMTP_HOST")
    if not host:
        return False
    msg = EmailMessage()
    msg["Subject"] = f"[{get_setting('app_name', 'Police Staff Manager')}] Resetare parolă"
    msg["From"] = current_app.config.get("SMTP_FROM", "noreply@politie.local")
    msg["To"] = to_email
    msg.set_content(
        f"Bună ziua, {full_name},\n\n"
        f"Ați solicitat resetarea parolei contului dumneavoastră.\n"
        f"Accesați linkul de mai jos (valabil 30 de minute):\n{reset_url}\n\n"
        f"Dacă nu ați inițiat această cerere, ignorați acest mesaj.\n"
    )
    try:
        with smtplib.SMTP(host, current_app.config.get("SMTP_PORT", 587), timeout=10) as smtp:
            if current_app.config.get("SMTP_USE_TLS", True):
                smtp.starttls()
            user = current_app.config.get("SMTP_USER")
            pwd = current_app.config.get("SMTP_PASSWORD")
            if user and pwd:
                smtp.login(user, pwd)
            smtp.send_message(msg)
        return True
    except Exception as exc:
        current_app.logger.warning("SMTP send failed: %s", exc)
        return False


@auth_bp.post("/login")
@limiter.limit("10 per minute")
def login():
    data = request.get_json(silent=True) or {}
    identifier = (data.get("username") or data.get("identifier") or "").strip().lower()
    password = data.get("password") or ""

    if not identifier or not password:
        return jsonify({"error": "Introduceți numele de utilizator și parola."}), 400

    user = User.query.filter(
        or_(User.username == identifier, User.email == identifier)
    ).first()

    max_attempts = int(get_setting("max_failed_logins", 5))
    lockout_minutes = int(get_setting("lockout_minutes", 15))

    if not user:
        _record_login_attempt(identifier, False, None, "Utilizator inexistent")
        db.session.commit()
        return jsonify({"error": "Credențiale incorecte."}), 401

    if not user.is_active:
        _record_login_attempt(identifier, False, user, "Cont dezactivat")
        db.session.commit()
        return jsonify({"error": "Contul este dezactivat. Contactați administratorul."}), 403

    if user.is_locked():
        _record_login_attempt(identifier, False, user, "Cont blocat temporar")
        db.session.commit()
        return (
            jsonify(
                {
                    "error": f"Contul este blocat temporar din cauza încercărilor eșuate repetate. Reîncercați după {lockout_minutes} minute.",
                    "locked_until": user.locked_until.isoformat() if user.locked_until else None,
                }
            ),
            423,
        )

    if not verify_password(user.password_hash, password):
        user.failed_login_attempts += 1
        reason = "Parolă incorectă"
        if user.failed_login_attempts >= max_attempts:
            user.locked_until = utcnow() + timedelta(minutes=lockout_minutes)
            reason = "Cont blocat (prea multe încercări eșuate)"
            log_audit(
                action_type="auth.account_locked",
                entity_type="user",
                entity_id=user.id,
                entity_label=user.username,
                new_value={"failed_attempts": user.failed_login_attempts, "locked_until": user.locked_until.isoformat()},
                user=user,
            )
        _record_login_attempt(identifier, False, user, reason)
        db.session.commit()
        return jsonify({"error": "Credențiale incorecte."}), 401

    # Password verified — reset failed counters & rehash if parameters upgraded
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = utcnow()

    session_minutes = int(get_setting("session_timeout_minutes", 480))
    refresh_delta = timedelta(minutes=session_minutes)

    access_token = create_access_token(identity=str(user.id))
    refresh_token = create_refresh_token(identity=str(user.id), expires_delta=refresh_delta)

    access_decoded = decode_token(access_token)
    refresh_decoded = decode_token(refresh_token)

    session_obj = UserSession(
        user_id=user.id,
        jti=refresh_decoded["jti"],
        access_jti=access_decoded["jti"],
        ip_address=get_client_ip(),
        user_agent=get_user_agent(),
        expires_at=utcnow() + refresh_delta,
    )
    db.session.add(session_obj)
    _record_login_attempt(user.username, True, user, None)
    log_audit(
        action_type="auth.login",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        new_value={"session_id": session_obj.jti[:8]},
        user=user,
    )
    db.session.commit()

    resp = jsonify(
        {
            "message": "Autentificare reușită.",
            "user": user.to_dict(include_permissions=True),
        }
    )
    set_access_cookies(resp, access_token)
    set_refresh_cookies(resp, refresh_token)
    return resp, 200


@auth_bp.post("/refresh")
@jwt_required(refresh=True)
def refresh():
    identity = get_jwt_identity()
    jwt_data = get_jwt()
    refresh_jti = jwt_data.get("jti")

    user = db.session.get(User, int(identity))
    if not user or not user.is_active or user.is_locked():
        resp = jsonify({"error": "Sesiune invalidă."})
        unset_jwt_cookies(resp)
        return resp, 401

    session_obj = UserSession.query.filter_by(jti=refresh_jti).first()
    if not session_obj or session_obj.is_revoked:
        resp = jsonify({"error": "Sesiunea a fost revocată."})
        unset_jwt_cookies(resp)
        return resp, 401

    new_access_token = create_access_token(identity=str(user.id))
    access_decoded = decode_token(new_access_token)
    session_obj.access_jti = access_decoded["jti"]
    session_obj.last_active_at = utcnow()
    db.session.commit()

    resp = jsonify({"message": "Token reîmprospătat.", "user": user.to_dict(include_permissions=True)})
    set_access_cookies(resp, new_access_token)
    return resp, 200


@auth_bp.post("/logout")
@require_auth
def logout():
    user = g.current_user
    access_jti = g.current_jwt.get("jti")
    if access_jti:
        session_obj = UserSession.query.filter_by(access_jti=access_jti, user_id=user.id).first()
        if session_obj:
            session_obj.is_revoked = True
            session_obj.revoked_at = utcnow()

    log_audit(
        action_type="auth.logout",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        user=user,
    )
    db.session.commit()

    resp = jsonify({"message": "Deconectare reușită."})
    unset_jwt_cookies(resp)
    return resp, 200


@auth_bp.get("/me")
@require_auth
def me():
    return jsonify({"user": g.current_user.to_dict(include_permissions=True)})


@auth_bp.put("/profile")
@require_auth
def update_profile():
    user = g.current_user
    data = request.get_json(silent=True) or {}
    prev = {
        "full_name": user.full_name,
        "email": user.email,
        "preferred_language": user.preferred_language,
        "preferred_theme": user.preferred_theme,
    }

    if "full_name" in data:
        fn = (data["full_name"] or "").strip()
        if len(fn) < 3:
            return jsonify({"error": "Numele complet trebuie să aibă cel puțin 3 caractere."}), 400
        user.full_name = fn

    if "email" in data:
        em = (data["email"] or "").strip().lower()
        if "@" not in em:
            return jsonify({"error": "Adresă de email invalidă."}), 400
        existing = User.query.filter(User.email == em, User.id != user.id).first()
        if existing:
            return jsonify({"error": "Adresa de email este deja utilizată."}), 409
        user.email = em

    if data.get("preferred_language") in {"ro", "en"}:
        user.preferred_language = data["preferred_language"]

    if data.get("preferred_theme") in {"light", "dark"}:
        user.preferred_theme = data["preferred_theme"]

    log_audit(
        action_type="auth.profile_update",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        previous_value=prev,
        new_value={
            "full_name": user.full_name,
            "email": user.email,
            "preferred_language": user.preferred_language,
            "preferred_theme": user.preferred_theme,
        },
        user=user,
    )
    db.session.commit()
    return jsonify({"message": "Profil actualizat.", "user": user.to_dict(include_permissions=True)})


@auth_bp.post("/change-password")
@require_auth
def change_password():
    user = g.current_user
    data = request.get_json(silent=True) or {}
    current_password = data.get("current_password") or ""
    new_password = data.get("new_password") or ""
    confirm_password = data.get("confirm_password") or ""

    if not verify_password(user.password_hash, current_password):
        return jsonify({"error": "Parola curentă este incorectă."}), 400

    if new_password != confirm_password:
        return jsonify({"error": "Parola nouă și confirmarea nu coincid."}), 400

    ok, errs = validate_password_strength(new_password)
    if not ok:
        return jsonify({"error": " ".join(errs)}), 400

    user.password_hash = hash_password(new_password)
    user.password_changed_at = utcnow()

    # Revoke all other sessions on password change
    current_access_jti = g.current_jwt.get("jti")
    for s in UserSession.query.filter_by(user_id=user.id, is_revoked=False).all():
        if s.access_jti != current_access_jti:
            s.is_revoked = True
            s.revoked_at = utcnow()

    log_audit(
        action_type="auth.change_password",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        user=user,
    )
    db.session.commit()
    return jsonify({"message": "Parola a fost schimbată cu succes. Celelalte sesiuni active au fost revocate."})


@auth_bp.post("/forgot-password")
@limiter.limit("5 per 15 minutes")
def forgot_password():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    if not email:
        return jsonify({"error": "Introduceți adresa de email."}), 400

    user = User.query.filter_by(email=email, is_active=True).first()
    email_sent = False
    if user:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        db.session.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=utcnow() + timedelta(minutes=30),
            )
        )
        log_audit(
            action_type="auth.forgot_password_requested",
            entity_type="user",
            entity_id=user.id,
            entity_label=user.username,
            user=user,
        )
        db.session.commit()

        origin = request.headers.get("Origin") or request.host_url.rstrip("/")
        reset_url = f"{origin}/reset-password?token={raw_token}"
        email_sent = _send_reset_email(user.email, user.full_name, reset_url)
        if not email_sent:
            current_app.logger.info("Password reset requested for user %s (SMTP not configured).", user.username)

    # Always return generic message to avoid user enumeration
    return jsonify(
        {
            "message": "Dacă adresa de email există în sistem, au fost inițiate instrucțiunile de resetare. Dacă serverul de email nu este configurat, contactați administratorul de sistem pentru resetarea parolei.",
            "smtp_configured": bool(current_app.config.get("SMTP_HOST")),
        }
    )


@auth_bp.post("/reset-password")
@limiter.limit("10 per 15 minutes")
def reset_password():
    data = request.get_json(silent=True) or {}
    raw_token = (data.get("token") or "").strip()
    new_password = data.get("new_password") or ""
    confirm_password = data.get("confirm_password") or ""

    if not raw_token:
        return jsonify({"error": "Token de resetare lipsă."}), 400
    if new_password != confirm_password:
        return jsonify({"error": "Parolele nu coincid."}), 400
    ok, errs = validate_password_strength(new_password)
    if not ok:
        return jsonify({"error": " ".join(errs)}), 400

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    rec = PasswordResetToken.query.filter_by(token_hash=token_hash).first()
    now = utcnow()
    if not rec or rec.used_at is not None:
        return jsonify({"error": "Token invalid sau deja utilizat."}), 400
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=now.tzinfo)
    if exp < now:
        return jsonify({"error": "Tokenul de resetare a expirat."}), 400

    user = db.session.get(User, rec.user_id)
    if not user or not user.is_active:
        return jsonify({"error": "Cont invalid."}), 400

    user.password_hash = hash_password(new_password)
    user.password_changed_at = now
    user.failed_login_attempts = 0
    user.locked_until = None
    rec.used_at = now

    # Revoke active sessions
    for s in UserSession.query.filter_by(user_id=user.id, is_revoked=False).all():
        s.is_revoked = True
        s.revoked_at = now

    log_audit(
        action_type="auth.password_reset_completed",
        entity_type="user",
        entity_id=user.id,
        entity_label=user.username,
        user=user,
    )
    db.session.commit()
    return jsonify({"message": "Parola a fost resetată cu succes. Vă puteți autentifica acum."})


@auth_bp.get("/sessions")
@require_auth
def list_sessions():
    user = g.current_user
    current_access_jti = g.current_jwt.get("jti")
    sessions = (
        UserSession.query.filter_by(user_id=user.id, is_revoked=False)
        .order_by(UserSession.last_active_at.desc())
        .limit(20)
        .all()
    )
    return jsonify({"items": [s.to_dict(current_access_jti=current_access_jti) for s in sessions]})


@auth_bp.delete("/sessions/<int:session_id>")
@require_auth
def revoke_session(session_id: int):
    user = g.current_user
    s = UserSession.query.filter_by(id=session_id, user_id=user.id).first()
    if not s:
        return jsonify({"error": "Sesiunea nu a fost găsită."}), 404
    s.is_revoked = True
    s.revoked_at = utcnow()
    log_audit(
        action_type="auth.session_revoked",
        entity_type="user_session",
        entity_id=s.id,
        entity_label=user.username,
        user=user,
    )
    db.session.commit()
    return jsonify({"message": "Sesiunea a fost revocată."})


@auth_bp.post("/sessions/revoke-others")
@require_auth
def revoke_other_sessions():
    user = g.current_user
    current_access_jti = g.current_jwt.get("jti")
    now = utcnow()
    count = 0
    for s in UserSession.query.filter_by(user_id=user.id, is_revoked=False).all():
        if s.access_jti != current_access_jti:
            s.is_revoked = True
            s.revoked_at = now
            count += 1
    db.session.commit()
    return jsonify({"message": f"Au fost revocate {count} sesiuni active.", "revoked_count": count})


@auth_bp.get("/login-history")
@require_auth
def my_login_history():
    user = g.current_user
    rows = (
        LoginHistory.query.filter_by(user_id=user.id)
        .order_by(LoginHistory.created_at.desc())
        .limit(25)
        .all()
    )
    return jsonify({"items": [r.to_dict() for r in rows]})
