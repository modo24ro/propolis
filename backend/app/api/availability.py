from datetime import date
from flask import Blueprint, g, jsonify, request

from app.extensions import db
from app.models.organization import Personnel, PersonnelAvailability
from app.models.scheduling import Shift
from app.security.rbac import require_permission
from app.services.audit import log_audit
from app.services.notifications import notify_users_by_permission
from app.services.scheduling import AVAILABILITY_LABELS_RO, NON_AVAILABLE_TYPES

availability_bp = Blueprint("availability", __name__, url_prefix="/api/v1/availability")

VALID_TYPES = {
    "vacation",
    "medical_leave",
    "parental_leave",
    "training",
    "detached",
    "unavailable",
    "available",
}
VALID_STATUSES = {"approved", "pending", "rejected"}


@availability_bp.get("")
@require_permission("availability.view", "schedules.view", any_of=True)
def list_availability():
    personnel_id = request.args.get("personnel_id", type=int)
    team_id = request.args.get("team_id", type=int)
    av_type = (request.args.get("type") or "").strip()
    status = (request.args.get("status") or "").strip()
    start_str = request.args.get("start_date")
    end_str = request.args.get("end_date")

    q = PersonnelAvailability.query.join(Personnel)
    if personnel_id:
        q = q.filter(PersonnelAvailability.personnel_id == personnel_id)
    if team_id:
        q = q.filter(Personnel.team_id == team_id)
    if av_type in VALID_TYPES:
        q = q.filter(PersonnelAvailability.availability_type == av_type)
    if status in VALID_STATUSES:
        q = q.filter(PersonnelAvailability.status == status)
    if start_str:
        q = q.filter(PersonnelAvailability.end_date >= date.fromisoformat(start_str[:10]))
    if end_str:
        q = q.filter(PersonnelAvailability.start_date <= date.fromisoformat(end_str[:10]))

    items = q.order_by(PersonnelAvailability.start_date.desc()).all()
    return jsonify({"items": [a.to_dict() for a in items]})


@availability_bp.post("")
@require_permission("availability.manage")
def create_availability():
    data = request.get_json(silent=True) or {}
    personnel_id = data.get("personnel_id")
    av_type = (data.get("availability_type") or "").strip()
    status = (data.get("status") or "approved").strip()
    start_str = data.get("start_date")
    end_str = data.get("end_date")

    if not personnel_id or av_type not in VALID_TYPES or status not in VALID_STATUSES or not start_str or not end_str:
        return jsonify({"error": "Personalul, tipul, statusul și intervalul de date sunt obligatorii."}), 400

    person = db.session.get(Personnel, int(personnel_id))
    if not person:
        return jsonify({"error": "Membrul de personal nu există."}), 404

    start_d = date.fromisoformat(start_str[:10])
    end_d = date.fromisoformat(end_str[:10])
    if end_d < start_d:
        return jsonify({"error": "Data de sfârșit nu poate fi anterioară datei de început."}), 400

    av = PersonnelAvailability(
        personnel_id=person.id,
        availability_type=av_type,
        start_date=start_d,
        end_date=end_d,
        status=status,
        reason=(data.get("reason") or "").strip(),
        created_by_id=g.current_user.id,
    )
    db.session.add(av)
    db.session.flush()

    # Check if this unavailability conflicts with already scheduled shifts
    conflicting_shifts = []
    if status == "approved" and av_type in NON_AVAILABLE_TYPES:
        conflicting_shifts = Shift.query.filter(
            Shift.personnel_id == person.id,
            Shift.status != "cancelled",
            Shift.shift_date >= start_d,
            Shift.shift_date <= end_d,
        ).all()
        if conflicting_shifts:
            notify_users_by_permission(
                permission_code="schedules.edit",
                notification_type="conflict_detected",
                severity="danger",
                title=f"Conflict disponibilitate: {person.full_name}",
                message=(
                    f"{person.full_name} are {len(conflicting_shifts)} ture planificate în intervalul de "
                    f"indisponibilitate {start_d.strftime('%d.%m.%Y')} – {end_d.strftime('%d.%m.%Y')}."
                ),
                entity_type="personnel_availability",
                entity_id=av.id,
                link_url="/schedule",
            )

    log_audit(
        action_type="availability.create",
        entity_type="personnel_availability",
        entity_id=av.id,
        entity_label=f"{person.full_name} ({AVAILABILITY_LABELS_RO.get(av_type, av_type)})",
        new_value=av.to_dict(),
    )
    db.session.commit()
    return (
        jsonify(
            {
                "message": "Disponibilitate înregistrată.",
                "item": av.to_dict(),
                "conflicting_shift_count": len(conflicting_shifts),
            }
        ),
        201,
    )


@availability_bp.put("/<int:av_id>")
@require_permission("availability.manage")
def update_availability(av_id: int):
    av = db.session.get(PersonnelAvailability, av_id)
    if not av:
        return jsonify({"error": "Înregistrarea nu a fost găsită."}), 404

    data = request.get_json(silent=True) or {}
    prev = av.to_dict()

    if "availability_type" in data and data["availability_type"] in VALID_TYPES:
        av.availability_type = data["availability_type"]
    if "status" in data and data["status"] in VALID_STATUSES:
        av.status = data["status"]
    if "start_date" in data and data["start_date"]:
        av.start_date = date.fromisoformat(data["start_date"][:10])
    if "end_date" in data and data["end_date"]:
        av.end_date = date.fromisoformat(data["end_date"][:10])
    if av.end_date < av.start_date:
        return jsonify({"error": "Data de sfârșit nu poate fi anterioară datei de început."}), 400
    if "reason" in data:
        av.reason = (data["reason"] or "").strip()

    log_audit(
        action_type="availability.update",
        entity_type="personnel_availability",
        entity_id=av.id,
        entity_label=av.personnel.full_name if av.personnel else str(av.id),
        previous_value=prev,
        new_value=av.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Disponibilitate actualizată.", "item": av.to_dict()})


@availability_bp.delete("/<int:av_id>")
@require_permission("availability.manage")
def delete_availability(av_id: int):
    av = db.session.get(PersonnelAvailability, av_id)
    if not av:
        return jsonify({"error": "Înregistrarea nu a fost găsită."}), 404
    prev = av.to_dict()
    db.session.delete(av)
    log_audit(
        action_type="availability.delete",
        entity_type="personnel_availability",
        entity_id=av_id,
        entity_label=prev.get("personnel_name") or str(av_id),
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Înregistrare ștearsă."})
