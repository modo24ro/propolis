from zoneinfo import available_timezones
from flask import Blueprint, g, jsonify, request

from app.extensions import db
from app.models.auth import User
from app.models.organization import Department, Personnel, PersonnelAvailability, Team
from app.models.scheduling import Shift, ShiftType
from app.models.system import Notification
from app.security.rbac import require_auth, require_permission, require_superadmin
from app.services.audit import log_audit
from app.services.seed import seed_demo_data
from app.services.settings_helper import DEFAULT_SETTINGS, get_all_settings_dict, get_setting, set_setting

settings_bp = Blueprint("settings", __name__, url_prefix="/api/v1/settings")


@settings_bp.get("/public")
@require_auth
def get_public_settings():
    all_s = get_all_settings_dict()
    return jsonify(
        {
            "app_name": all_s.get("app_name"),
            "department_name": all_s.get("department_name"),
            "department_id": all_s.get("department_id"),
            "timezone": all_s.get("timezone"),
            "language": all_s.get("language"),
            "min_rest_hours": all_s.get("min_rest_hours"),
            "max_shift_hours": all_s.get("max_shift_hours"),
            "max_weekly_hours": all_s.get("max_weekly_hours"),
        }
    )


@settings_bp.get("")
@require_permission("settings.manage")
def get_settings():
    shift_types = ShiftType.query.order_by(ShiftType.sort_order.asc(), ShiftType.name.asc()).all()
    return jsonify(
        {
            "settings": get_all_settings_dict(),
            "shift_types": [st.to_dict() for st in shift_types],
            "operational_counts": {
                "departments": Department.query.count(),
                "teams": Team.query.count(),
                "personnel": Personnel.query.count(),
                "shifts": Shift.query.count(),
                "availabilities": PersonnelAvailability.query.count(),
            },
        }
    )


@settings_bp.put("")
@require_permission("settings.manage")
def update_settings():
    data = request.get_json(silent=True) or {}
    prev = get_all_settings_dict()
    updated_keys = {}

    for key, val in data.items():
        if key not in DEFAULT_SETTINGS or key.startswith("backup_"):
            continue
        if key == "timezone" and str(val) not in available_timezones():
            return jsonify({"error": f"Fus orar invalid: {val}"}), 400
        if key == "language" and str(val) not in {"ro", "en"}:
            return jsonify({"error": "Limba acceptată este ro sau en."}), 400
        if key in {"min_rest_hours", "max_shift_hours", "max_weekly_hours", "max_failed_logins", "lockout_minutes", "session_timeout_minutes"}:
            try:
                num = int(val)
                if num < 1:
                    return jsonify({"error": f"Valoarea pentru {key} trebuie să fie pozitivă."}), 400
                val = num
            except (TypeError, ValueError):
                return jsonify({"error": f"Valoare numerică invalidă pentru {key}."}), 400

        set_setting(key, val, updated_by_id=g.current_user.id)
        updated_keys[key] = val

    log_audit(
        action_type="settings.update",
        entity_type="application_settings",
        entity_label="Configurare sistem",
        previous_value={k: prev.get(k) for k in updated_keys},
        new_value=updated_keys,
    )
    db.session.commit()
    return jsonify({"message": "Setările au fost salvate.", "settings": get_all_settings_dict()})


@settings_bp.post("/shift-types")
@require_permission("settings.manage")
def create_shift_type():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    code = (data.get("code") or "").strip().upper()
    if len(name) < 2 or len(code) < 2:
        return jsonify({"error": "Denumirea și codul tipului de tură sunt obligatorii."}), 400
    if ShiftType.query.filter((ShiftType.name == name) | (ShiftType.code == code)).first():
        return jsonify({"error": "Există deja un tip de tură cu această denumire sau cod."}), 409

    st = ShiftType(
        name=name,
        code=code,
        color=(data.get("color") or "#2878D0").strip()[:16],
        default_start_time=(data.get("default_start_time") or "").strip() or None,
        default_end_time=(data.get("default_end_time") or "").strip() or None,
        crosses_midnight=bool(data.get("crosses_midnight", False)),
        description=(data.get("description") or "").strip(),
        is_active=bool(data.get("is_active", True)),
        sort_order=int(data.get("sort_order", ShiftType.query.count() + 1)),
    )
    db.session.add(st)
    db.session.flush()
    log_audit(
        action_type="shift_type.create",
        entity_type="shift_type",
        entity_id=st.id,
        entity_label=st.name,
        new_value=st.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Tip de tură adăugat.", "item": st.to_dict()}), 201


@settings_bp.put("/shift-types/<int:st_id>")
@require_permission("settings.manage")
def update_shift_type(st_id: int):
    st = db.session.get(ShiftType, st_id)
    if not st:
        return jsonify({"error": "Tipul de tură nu a fost găsit."}), 404
    data = request.get_json(silent=True) or {}
    prev = st.to_dict()

    if "name" in data:
        st.name = (data["name"] or "").strip()
    if "color" in data:
        st.color = (data["color"] or "#2878D0").strip()[:16]
    if "default_start_time" in data:
        st.default_start_time = (data["default_start_time"] or "").strip() or None
    if "default_end_time" in data:
        st.default_end_time = (data["default_end_time"] or "").strip() or None
    if "crosses_midnight" in data:
        st.crosses_midnight = bool(data["crosses_midnight"])
    if "description" in data:
        st.description = (data["description"] or "").strip()
    if "is_active" in data:
        st.is_active = bool(data["is_active"])
    if "sort_order" in data:
        st.sort_order = int(data["sort_order"])

    log_audit(
        action_type="shift_type.update",
        entity_type="shift_type",
        entity_id=st.id,
        entity_label=st.name,
        previous_value=prev,
        new_value=st.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Tip de tură actualizat.", "item": st.to_dict()})


@settings_bp.delete("/shift-types/<int:st_id>")
@require_permission("settings.manage")
def delete_shift_type(st_id: int):
    st = db.session.get(ShiftType, st_id)
    if not st:
        return jsonify({"error": "Tipul de tură nu a fost găsit."}), 404
    if st.shifts.count() > 0:
        return jsonify({"error": "Nu se poate șterge un tip de tură utilizat în planificări. Dezactivați-l în schimb."}), 409
    prev = st.to_dict()
    db.session.delete(st)
    log_audit(
        action_type="shift_type.delete",
        entity_type="shift_type",
        entity_id=st_id,
        entity_label=prev["name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Tip de tură șters."})


def _clear_operational_data() -> dict:
    """Safely wipe operational records while preserving users, roles, settings, shift types, and audit logs."""
    counts_before = {
        "shifts": Shift.query.count(),
        "availabilities": PersonnelAvailability.query.count(),
        "personnel": Personnel.query.count(),
        "teams": Team.query.count(),
        "departments": Department.query.count(),
    }
    Shift.query.delete(synchronize_session=False)
    PersonnelAvailability.query.delete(synchronize_session=False)
    Team.query.update({Team.leader_personnel_id: None}, synchronize_session=False)
    User.query.update({User.personnel_id: None}, synchronize_session=False)
    Personnel.query.delete(synchronize_session=False)
    Team.query.delete(synchronize_session=False)
    Department.query.delete(synchronize_session=False)
    Notification.query.delete(synchronize_session=False)
    db.session.flush()
    return counts_before


@settings_bp.post("/demo-data/clear")
@require_superadmin
def clear_demo_data():
    try:
        removed = _clear_operational_data()
        log_audit(
            action_type="system.demo_data_cleared",
            entity_type="system",
            entity_label="Ștergere date demonstrative / operaționale",
            previous_value=removed,
            new_value={"departments": 0, "teams": 0, "personnel": 0, "shifts": 0, "availabilities": 0},
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify(
        {
            "message": "Datele demonstrative și operaționale au fost șterse. Conturile, rolurile, setările și jurnalul de audit au fost păstrate.",
            "removed": removed,
        }
    )


@settings_bp.post("/demo-data/reset")
@require_superadmin
def reset_demo_data():
    tz_name = get_setting("timezone", "Europe/Bucharest")
    try:
        removed = _clear_operational_data()
        seed_demo_data(created_by_id=g.current_user.id, tz_name=tz_name)
        counts_after = {
            "departments": Department.query.count(),
            "teams": Team.query.count(),
            "personnel": Personnel.query.count(),
            "shifts": Shift.query.count(),
            "availabilities": PersonnelAvailability.query.count(),
        }
        log_audit(
            action_type="system.demo_data_reset",
            entity_type="system",
            entity_label="Resetare și reîncărcare date demonstrative sintetice",
            previous_value=removed,
            new_value=counts_after,
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify(
        {
            "message": (
                f"Datele demonstrative au fost resetate și reîncărcate "
                f"({counts_after['personnel']} cadre, {counts_after['shifts']} ture, "
                f"{counts_after['availabilities']} concedii/disponibilități)."
            ),
            "counts": counts_after,
        }
    )
