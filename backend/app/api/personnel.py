import csv
import io
import os
import uuid
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from flask import Blueprint, Response, current_app, g, jsonify, request, send_from_directory
from PIL import Image
from sqlalchemy import asc, desc, or_

from app.extensions import db
from app.models.organization import Department, Personnel, PersonnelAvailability, Team
from app.models.scheduling import Shift
from app.models.system import AuditLog
from app.security.rbac import require_permission
from app.services.audit import log_audit
from app.services.notifications import notify_users_by_permission
from app.services.settings_helper import get_setting

personnel_bp = Blueprint("personnel", __name__, url_prefix="/api/v1/personnel")

VALID_STATUSES = {"active", "inactive", "on_leave", "temporarily_unavailable"}
STATUS_LABELS_RO = {
    "active": "Activ",
    "inactive": "Inactiv",
    "on_leave": "În concediu",
    "temporarily_unavailable": "Indisponibil temporar",
}
ALLOWED_IMAGE_EXTS = {"png", "jpg", "jpeg", "webp"}


def _parse_date(val: str | None) -> date | None:
    if not val:
        return None
    s = str(val).strip()
    if not s:
        return None
    if "." in s:
        parts = s.split(".")
        if len(parts) == 3:
            return date(int(parts[2]), int(parts[1]), int(parts[0]))
    return date.fromisoformat(s[:10])


@personnel_bp.get("")
@require_permission("personnel.view", "schedules.view", any_of=True)
def list_personnel():
    search = (request.args.get("search") or "").strip()
    rank = (request.args.get("rank") or "").strip()
    team_id = request.args.get("team_id", type=int)
    department_id = request.args.get("department_id", type=int)
    status = (request.args.get("status") or "").strip()
    sort_by = request.args.get("sort_by") or "last_name"
    sort_dir = request.args.get("sort_dir") or "asc"
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(200, max(5, request.args.get("per_page", 25, type=int)))

    q = Personnel.query
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                Personnel.first_name.ilike(like),
                Personnel.last_name.ilike(like),
                (Personnel.last_name + " " + Personnel.first_name).ilike(like),
                (Personnel.first_name + " " + Personnel.last_name).ilike(like),
                Personnel.badge_number.ilike(like),
                Personnel.position.ilike(like),
                Personnel.rank.ilike(like),
            )
        )
    if rank:
        q = q.filter(Personnel.rank == rank)
    if team_id:
        q = q.filter(Personnel.team_id == team_id)
    if department_id:
        q = q.filter(Personnel.department_id == department_id)
    if status in VALID_STATUSES:
        q = q.filter(Personnel.employment_status == status)

    sort_map = {
        "last_name": Personnel.last_name,
        "first_name": Personnel.first_name,
        "badge_number": Personnel.badge_number,
        "rank": Personnel.rank,
        "employment_status": Personnel.employment_status,
        "hire_date": Personnel.hire_date,
        "created_at": Personnel.created_at,
    }
    col = sort_map.get(sort_by, Personnel.last_name)
    order = asc(col) if sort_dir == "asc" else desc(col)
    q = q.order_by(order, Personnel.first_name.asc())

    total = q.count()
    items = q.offset((page - 1) * per_page).limit(per_page).all()

    # Compute assigned schedule summary for current week + next shift
    tz_name = get_setting("timezone", "Europe/Bucharest")
    tz = ZoneInfo(tz_name)
    now_utc = datetime.now(timezone.utc)
    today = datetime.now(tz).date()
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)

    person_ids = [p.id for p in items]
    week_hours_map: dict[int, float] = {}
    week_count_map: dict[int, int] = {}
    next_shift_map: dict[int, dict] = {}

    if person_ids:
        week_shifts = Shift.query.filter(
            Shift.personnel_id.in_(person_ids),
            Shift.status != "cancelled",
            Shift.shift_date >= week_start,
            Shift.shift_date <= week_end,
        ).all()
        for s in week_shifts:
            week_hours_map[s.personnel_id] = week_hours_map.get(s.personnel_id, 0.0) + s.duration_minutes / 60.0
            week_count_map[s.personnel_id] = week_count_map.get(s.personnel_id, 0) + 1

        upcoming = (
            Shift.query.filter(
                Shift.personnel_id.in_(person_ids),
                Shift.status != "cancelled",
                Shift.end_datetime >= now_utc,
            )
            .order_by(Shift.start_datetime.asc())
            .all()
        )
        for s in upcoming:
            if s.personnel_id not in next_shift_map:
                sd = s.to_dict(tz_name=tz_name)
                next_shift_map[s.personnel_id] = {
                    "id": s.id,
                    "shift_date": sd["shift_date"],
                    "start_time": sd["start_time"],
                    "end_time": sd["end_time"],
                    "shift_type_name": sd["shift_type_name"],
                    "shift_type_color": sd["shift_type_color"],
                }

    serialized = []
    for p in items:
        d = p.to_dict()
        d["schedule_summary"] = {
            "weekly_shifts": week_count_map.get(p.id, 0),
            "weekly_hours": round(week_hours_map.get(p.id, 0.0), 1),
            "next_shift": next_shift_map.get(p.id),
        }
        serialized.append(d)

    # Distinct ranks for filter dropdown
    ranks = [r[0] for r in db.session.query(Personnel.rank).distinct().order_by(Personnel.rank.asc()).all() if r[0]]

    return jsonify(
        {
            "items": serialized,
            "total": total,
            "page": page,
            "per_page": per_page,
            "pages": (total + per_page - 1) // per_page,
            "ranks": ranks,
        }
    )


@personnel_bp.get("/<int:person_id>")
@require_permission("personnel.view")
def get_personnel(person_id: int):
    person = db.session.get(Personnel, person_id)
    if not person:
        return jsonify({"error": "Membrul de personal nu a fost găsit."}), 404

    tz_name = get_setting("timezone", "Europe/Bucharest")
    tz = ZoneInfo(tz_name)
    today = datetime.now(tz).date()
    month_start = today.replace(day=1)

    recent_shifts = (
        Shift.query.filter(
            Shift.personnel_id == person.id,
            Shift.status != "cancelled",
        )
        .order_by(Shift.start_datetime.desc())
        .limit(40)
        .all()
    )

    month_minutes = sum(
        s.duration_minutes for s in recent_shifts if s.shift_date >= month_start and s.shift_date.month == today.month
    )
    availabilities = (
        PersonnelAvailability.query.filter_by(personnel_id=person.id)
        .order_by(PersonnelAvailability.start_date.desc())
        .limit(25)
        .all()
    )
    audit_entries = []
    if g.current_user.has_permission("audit.view"):
        audit_entries = [
            a.to_dict()
            for a in AuditLog.query.filter_by(entity_type="personnel", entity_id=str(person.id))
            .order_by(AuditLog.created_at.desc())
            .limit(20)
            .all()
        ]

    data = person.to_dict()
    data["stats"] = {
        "month_hours": round(month_minutes / 60.0, 1),
        "total_recorded_shifts": person.shifts.filter(Shift.status != "cancelled").count(),
    }
    data["shifts"] = [s.to_dict(tz_name=tz_name) for s in recent_shifts]
    data["availabilities"] = [a.to_dict() for a in availabilities]
    data["audit_history"] = audit_entries
    return jsonify({"item": data})


@personnel_bp.post("")
@require_permission("personnel.create")
def create_personnel():
    data = request.get_json(silent=True) or {}
    first_name = (data.get("first_name") or "").strip()
    last_name = (data.get("last_name") or "").strip()
    badge_number = (data.get("badge_number") or "").strip().upper()
    rank = (data.get("rank") or "").strip()
    position = (data.get("position") or "").strip()
    status = (data.get("employment_status") or "active").strip()

    if not first_name or not last_name or not badge_number or not rank or not position:
        return jsonify({"error": "Prenumele, numele, numărul de identificare, gradul și funcția sunt obligatorii."}), 400
    if status not in VALID_STATUSES:
        return jsonify({"error": "Status de angajare invalid."}), 400
    if Personnel.query.filter_by(badge_number=badge_number).first():
        return jsonify({"error": f"Numărul de identificare {badge_number} este deja înregistrat."}), 409

    try:
        hire_date = _parse_date(data.get("hire_date"))
    except ValueError:
        return jsonify({"error": "Dată de angajare invalidă."}), 400

    person = Personnel(
        first_name=first_name,
        last_name=last_name,
        badge_number=badge_number,
        rank=rank,
        position=position,
        department_id=data.get("department_id") or None,
        team_id=data.get("team_id") or None,
        phone=(data.get("phone") or "").strip(),
        email=(data.get("email") or "").strip().lower(),
        employment_status=status,
        hire_date=hire_date,
        notes=(data.get("notes") or "").strip(),
    )
    db.session.add(person)
    db.session.flush()

    log_audit(
        action_type="personnel.create",
        entity_type="personnel",
        entity_id=person.id,
        entity_label=person.full_name,
        new_value=person.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Persoană înregistrată cu succes.", "item": person.to_dict()}), 201


@personnel_bp.put("/<int:person_id>")
@require_permission("personnel.edit")
def update_personnel(person_id: int):
    person = db.session.get(Personnel, person_id)
    if not person:
        return jsonify({"error": "Membrul de personal nu a fost găsit."}), 404

    data = request.get_json(silent=True) or {}
    prev = person.to_dict()
    old_status = person.employment_status

    if "first_name" in data:
        v = (data["first_name"] or "").strip()
        if not v:
            return jsonify({"error": "Prenumele este obligatoriu."}), 400
        person.first_name = v
    if "last_name" in data:
        v = (data["last_name"] or "").strip()
        if not v:
            return jsonify({"error": "Numele este obligatoriu."}), 400
        person.last_name = v
    if "badge_number" in data:
        bn = (data["badge_number"] or "").strip().upper()
        if not bn:
            return jsonify({"error": "Numărul de identificare este obligatoriu."}), 400
        if Personnel.query.filter(Personnel.badge_number == bn, Personnel.id != person.id).first():
            return jsonify({"error": f"Numărul de identificare {bn} este deja folosit."}), 409
        person.badge_number = bn
    if "rank" in data:
        person.rank = (data["rank"] or "").strip()
    if "position" in data:
        person.position = (data["position"] or "").strip()
    if "department_id" in data:
        person.department_id = data["department_id"] or None
    if "team_id" in data:
        person.team_id = data["team_id"] or None
    if "phone" in data:
        person.phone = (data["phone"] or "").strip()
    if "email" in data:
        person.email = (data["email"] or "").strip().lower()
    if "employment_status" in data:
        if data["employment_status"] not in VALID_STATUSES:
            return jsonify({"error": "Status invalid."}), 400
        person.employment_status = data["employment_status"]
    if "hire_date" in data:
        try:
            person.hire_date = _parse_date(data.get("hire_date"))
        except ValueError:
            return jsonify({"error": "Dată de angajare invalidă."}), 400
    if "notes" in data:
        person.notes = (data["notes"] or "").strip()

    log_audit(
        action_type="personnel.update",
        entity_type="personnel",
        entity_id=person.id,
        entity_label=person.full_name,
        previous_value=prev,
        new_value=person.to_dict(),
    )

    if old_status != person.employment_status:
        old_lbl = STATUS_LABELS_RO.get(old_status, old_status)
        new_lbl = STATUS_LABELS_RO.get(person.employment_status, person.employment_status)
        notify_users_by_permission(
            permission_code="schedules.edit",
            notification_type="personnel_status_changed",
            severity="warning" if person.employment_status != "active" else "info",
            title=f"Status personal modificat: {person.full_name}",
            message=f"Statusul pentru {person.rank} {person.full_name} a fost modificat din „{old_lbl}” în „{new_lbl}”.",
            entity_type="personnel",
            entity_id=person.id,
            link_url=f"/personnel/{person.id}",
        )

    db.session.commit()
    return jsonify({"message": "Fișa de personal a fost actualizată.", "item": person.to_dict()})


@personnel_bp.delete("/<int:person_id>")
@require_permission("personnel.delete")
def delete_personnel(person_id: int):
    person = db.session.get(Personnel, person_id)
    if not person:
        return jsonify({"error": "Membrul de personal nu a fost găsit."}), 404

    prev = person.to_dict()
    if person.photo_filename:
        photo_path = os.path.join(current_app.config["UPLOAD_FOLDER"], "avatars", person.photo_filename)
        if os.path.exists(photo_path):
            try:
                os.remove(photo_path)
            except OSError:
                pass

    db.session.delete(person)
    log_audit(
        action_type="personnel.delete",
        entity_type="personnel",
        entity_id=person_id,
        entity_label=prev["full_name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Fișa de personal a fost ștearsă."})


@personnel_bp.post("/<int:person_id>/photo")
@require_permission("personnel.edit")
def upload_personnel_photo(person_id: int):
    person = db.session.get(Personnel, person_id)
    if not person:
        return jsonify({"error": "Membrul de personal nu a fost găsit."}), 404

    file = request.files.get("photo")
    if not file or not file.filename:
        return jsonify({"error": "Selectați un fișier imagine (PNG, JPG, WEBP)."}), 400

    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else ""
    if ext not in ALLOWED_IMAGE_EXTS:
        return jsonify({"error": "Format de imagine neacceptat. Folosiți PNG, JPG sau WEBP."}), 400

    try:
        img = Image.open(file.stream)
        img.verify()
        file.stream.seek(0)
        img = Image.open(file.stream).convert("RGB")
        img.thumbnail((512, 512))
    except Exception:
        return jsonify({"error": "Fișierul încărcat nu este o imagine validă."}), 400

    avatars_dir = os.path.join(current_app.config["UPLOAD_FOLDER"], "avatars")
    os.makedirs(avatars_dir, exist_ok=True)
    new_filename = f"officer_{person.id}_{uuid.uuid4().hex[:12]}.jpg"
    save_path = os.path.join(avatars_dir, new_filename)
    img.save(save_path, format="JPEG", quality=88)

    if person.photo_filename:
        old_path = os.path.join(avatars_dir, person.photo_filename)
        if os.path.exists(old_path):
            try:
                os.remove(old_path)
            except OSError:
                pass

    person.photo_filename = new_filename
    log_audit(
        action_type="personnel.photo_upload",
        entity_type="personnel",
        entity_id=person.id,
        entity_label=person.full_name,
    )
    db.session.commit()
    return jsonify({"message": "Fotografia de profil a fost încărcată.", "photo_url": f"/api/v1/personnel/{person.id}/photo"})


@personnel_bp.get("/<int:person_id>/photo")
@require_permission("personnel.view", "schedules.view", any_of=True)
def get_personnel_photo(person_id: int):
    person = db.session.get(Personnel, person_id)
    if not person or not person.photo_filename:
        return jsonify({"error": "Fotografia nu există."}), 404
    avatars_dir = os.path.join(current_app.config["UPLOAD_FOLDER"], "avatars")
    return send_from_directory(avatars_dir, person.photo_filename)


@personnel_bp.post("/bulk")
@require_permission("personnel.edit")
def bulk_action_personnel():
    data = request.get_json(silent=True) or {}
    ids = data.get("ids") or []
    action = data.get("action") or ""

    if not ids or not isinstance(ids, list):
        return jsonify({"error": "Selectați cel puțin o persoană."}), 400

    people = Personnel.query.filter(Personnel.id.in_(ids)).all()
    if not people:
        return jsonify({"error": "Nu au fost găsite înregistrări."}), 404

    if action == "delete":
        if not g.current_user.has_permission("personnel.delete"):
            return jsonify({"error": "Nu aveți permisiunea de ștergere personal."}), 403
        for p in people:
            db.session.delete(p)
        log_audit(
            action_type="personnel.bulk_delete",
            entity_type="personnel",
            entity_label=f"{len(people)} înregistrări",
            previous_value={"ids": ids},
        )
        db.session.commit()
        return jsonify({"message": f"Au fost șterse {len(people)} înregistrări."})

    if action == "set_status":
        new_status = data.get("employment_status")
        if new_status not in VALID_STATUSES:
            return jsonify({"error": "Status invalid."}), 400
        for p in people:
            p.employment_status = new_status
        log_audit(
            action_type="personnel.bulk_status",
            entity_type="personnel",
            entity_label=f"{len(people)} -> {new_status}",
            new_value={"ids": ids, "employment_status": new_status},
        )
        db.session.commit()
        return jsonify({"message": f"Status actualizat pentru {len(people)} persoane."})

    if action == "set_team":
        team_id = data.get("team_id") or None
        for p in people:
            p.team_id = team_id
        log_audit(
            action_type="personnel.bulk_team",
            entity_type="personnel",
            entity_label=f"{len(people)} în echipa {team_id}",
            new_value={"ids": ids, "team_id": team_id},
        )
        db.session.commit()
        return jsonify({"message": f"Echipă actualizată pentru {len(people)} persoane."})

    return jsonify({"error": "Acțiune bulk necunoscută."}), 400


@personnel_bp.get("/export-csv")
@require_permission("personnel.view")
def export_personnel_csv():
    people = Personnel.query.order_by(Personnel.last_name.asc(), Personnel.first_name.asc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "badge_number",
            "last_name",
            "first_name",
            "rank",
            "position",
            "department_code",
            "team_code",
            "phone",
            "email",
            "employment_status",
            "hire_date",
            "notes",
        ]
    )
    for p in people:
        writer.writerow(
            [
                p.badge_number,
                p.last_name,
                p.first_name,
                p.rank,
                p.position,
                p.department.code if p.department else "",
                p.team.code if p.team else "",
                p.phone,
                p.email,
                p.employment_status,
                p.hire_date.strftime("%d.%m.%Y") if p.hire_date else "",
                p.notes,
            ]
        )

    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        csv_bytes,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="personal_export.csv"'},
    )


@personnel_bp.post("/import-csv")
@require_permission("personnel.create")
def import_personnel_csv():
    file = request.files.get("file")
    if not file:
        return jsonify({"error": "Încărcați un fișier CSV."}), 400

    try:
        raw = file.read().decode("utf-8-sig")
    except UnicodeDecodeError:
        return jsonify({"error": "Fișierul CSV trebuie codificat UTF-8."}), 400

    reader = csv.DictReader(io.StringIO(raw))
    dept_by_code = {d.code.upper(): d.id for d in Department.query.all()}
    team_by_code = {t.code.upper(): t.id for t in Team.query.all()}

    created = 0
    updated = 0
    row_errors: list[dict] = []

    for idx, row in enumerate(reader, start=2):
        badge = (row.get("badge_number") or row.get("matricola") or "").strip().upper()
        first_name = (row.get("first_name") or row.get("prenume") or "").strip()
        last_name = (row.get("last_name") or row.get("nume") or "").strip()
        rank = (row.get("rank") or row.get("grad") or "").strip()
        position = (row.get("position") or row.get("functie") or "").strip()

        if not badge or not first_name or not last_name or not rank or not position:
            row_errors.append({"row": idx, "error": "Lipsesc câmpuri obligatorii (badge_number, last_name, first_name, rank, position)."})
            continue

        status = (row.get("employment_status") or "active").strip()
        if status not in VALID_STATUSES:
            status = "active"

        try:
            hire_date = _parse_date(row.get("hire_date"))
        except ValueError:
            row_errors.append({"row": idx, "error": "Format dată invalid pentru hire_date (folosiți DD.MM.YYYY sau YYYY-MM-DD)."})
            continue

        dept_id = dept_by_code.get((row.get("department_code") or "").strip().upper())
        team_id = team_by_code.get((row.get("team_code") or "").strip().upper())

        existing = Personnel.query.filter_by(badge_number=badge).first()
        if existing:
            existing.first_name = first_name
            existing.last_name = last_name
            existing.rank = rank
            existing.position = position
            if dept_id is not None:
                existing.department_id = dept_id
            if team_id is not None:
                existing.team_id = team_id
            existing.phone = (row.get("phone") or existing.phone or "").strip()
            existing.email = (row.get("email") or existing.email or "").strip().lower()
            existing.employment_status = status
            if hire_date:
                existing.hire_date = hire_date
            if row.get("notes") is not None:
                existing.notes = (row.get("notes") or "").strip()
            updated += 1
        else:
            db.session.add(
                Personnel(
                    badge_number=badge,
                    first_name=first_name,
                    last_name=last_name,
                    rank=rank,
                    position=position,
                    department_id=dept_id,
                    team_id=team_id,
                    phone=(row.get("phone") or "").strip(),
                    email=(row.get("email") or "").strip().lower(),
                    employment_status=status,
                    hire_date=hire_date,
                    notes=(row.get("notes") or "").strip(),
                )
            )
            created += 1

    log_audit(
        action_type="personnel.import_csv",
        entity_type="personnel",
        entity_label=f"Import CSV (+{created} noi, {updated} actualizați)",
        new_value={"created": created, "updated": updated, "errors": len(row_errors)},
    )
    db.session.commit()
    return jsonify(
        {
            "message": f"Import finalizat: {created} adăugați, {updated} actualizați.",
            "created": created,
            "updated": updated,
            "errors": row_errors,
        }
    )
