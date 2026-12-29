import re
from zoneinfo import available_timezones
from flask import Blueprint, jsonify, request
from sqlalchemy import func

from app.extensions import db, limiter
from app.models.auth import User
from app.models.base import utcnow
from app.security.passwords import hash_password, validate_password_strength
from app.services.audit import log_audit
from app.services.seed import seed_demo_data, seed_rbac_and_defaults
from app.services.settings_helper import get_setting, set_setting

setup_bp = Blueprint("setup", __name__, url_prefix="/api/v1/setup")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,50}$")


def is_system_initialized() -> bool:
    return db.session.query(func.count(User.id)).scalar() > 0


@setup_bp.get("/status")
def setup_status():
    initialized = is_system_initialized()
    return jsonify(
        {
            "initialized": initialized,
            "app_name": get_setting("app_name", "Police Staff Manager"),
            "department_name": get_setting("department_name", "Secția 4 Poliție Iași"),
            "department_id": get_setting("department_id", "S4-IS-01"),
            "default_timezone": get_setting("timezone", "Europe/Bucharest"),
            "default_language": get_setting("language", "ro"),
        }
    )


@setup_bp.post("/initialize")
@limiter.limit("10 per hour")
def initialize_system():
    # Hard lock: once any user/admin exists, setup can NEVER be executed again
    if is_system_initialized():
        return (
            jsonify(
                {
                    "error": "Sistemul a fost deja inițializat. Crearea administratorului inițial este dezactivată permanent.",
                    "code": "ALREADY_INITIALIZED",
                }
            ),
            403,
        )

    data = request.get_json(silent=True) or {}

    app_name = (data.get("app_name") or "Police Staff Manager").strip()
    department_name = (data.get("department_name") or "").strip()
    department_id = (data.get("department_id") or "").strip()
    default_timezone = (data.get("default_timezone") or "Europe/Bucharest").strip()
    default_language = (data.get("default_language") or "ro").strip().lower()
    load_demo_data = bool(data.get("load_demo_data", False))

    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip().lower()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    password_confirm = data.get("password_confirm") or ""

    errors: dict[str, str] = {}
    if not app_name or len(app_name) < 2:
        errors["app_name"] = "Denumirea aplicației este obligatorie."
    if not department_name or len(department_name) < 2:
        errors["department_name"] = "Denumirea unității de poliție este obligatorie."
    if not department_id or len(department_id) < 2:
        errors["department_id"] = "Codul de identificare al unității este obligatoriu."
    if default_timezone not in available_timezones():
        errors["default_timezone"] = "Fus orar invalid."
    if default_language not in {"ro", "en"}:
        errors["default_language"] = "Limbă neacceptată (ro sau en)."
    if not full_name or len(full_name) < 3:
        errors["full_name"] = "Numele complet al administratorului este obligatoriu."
    if not USERNAME_RE.match(username):
        errors["username"] = "Numele de utilizator trebuie să aibă 3–50 caractere (litere, cifre, ., _, -)."
    if not EMAIL_RE.match(email):
        errors["email"] = "Adresa de email nu este validă."
    if password != password_confirm:
        errors["password_confirm"] = "Parolele nu coincid."

    pw_ok, pw_errors = validate_password_strength(password)
    if not pw_ok:
        errors["password"] = " ".join(pw_errors)

    if errors:
        return jsonify({"error": "Date invalide de configurare.", "fields": errors}), 400

    # Atomic initialization transaction
    try:
        if is_system_initialized():
            return jsonify({"error": "Sistemul a fost deja inițializat."}), 403

        seeded = seed_rbac_and_defaults()
        super_role = seeded["roles"]["super_admin"]

        admin = User(
            full_name=full_name,
            username=username,
            email=email,
            password_hash=hash_password(password),
            is_active=True,
            is_superadmin=True,
            password_changed_at=utcnow(),
            preferred_language=default_language,
            preferred_theme="light",
        )
        admin.roles.append(super_role)
        db.session.add(admin)
        db.session.flush()

        set_setting("app_name", app_name, updated_by_id=admin.id)
        set_setting("department_name", department_name, updated_by_id=admin.id)
        set_setting("department_id", department_id, updated_by_id=admin.id)
        set_setting("timezone", default_timezone, updated_by_id=admin.id)
        set_setting("language", default_language, updated_by_id=admin.id)

        if load_demo_data:
            seed_demo_data(created_by_id=admin.id, tz_name=default_timezone)

        log_audit(
            action_type="system.initialize",
            entity_type="system",
            entity_id=admin.id,
            entity_label=department_name,
            new_value={
                "app_name": app_name,
                "department_name": department_name,
                "department_id": department_id,
                "timezone": default_timezone,
                "language": default_language,
                "admin_username": username,
                "load_demo_data": load_demo_data,
            },
            user=admin,
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return (
        jsonify(
            {
                "message": "Sistemul a fost inițializat cu succes. Vă puteți autentifica cu contul de Super Administrator.",
                "initialized": True,
                "admin": admin.to_dict(),
            }
        ),
        201,
    )
