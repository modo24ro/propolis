from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from flask import Blueprint, g, jsonify, request

from app.extensions import db
from app.models.organization import Personnel, Team
from app.models.scheduling import Shift, ShiftType
from app.security.rbac import require_permission
from app.services.audit import log_audit
from app.services.notifications import notify_users_by_permission
from app.services.scheduling import (
    analyze_schedule_range,
    parse_shift_window,
    validate_shift_assignment,
)
from app.services.scheduling_rules_engine import evaluate_scheduling_rules
from app.services.settings_helper import get_setting

shifts_bp = Blueprint("shifts", __name__, url_prefix="/api/v1/shifts")

VALID_SHIFT_STATUSES = {"draft", "published", "cancelled"}


def _lock_personnel_if_pg(personnel_id: int | None):
    """Acquire row lock on personnel record inside transaction to prevent concurrent overlap races."""
    if not personnel_id:
        return None
    dialect = db.engine.dialect.name
    q = Personnel.query.filter_by(id=personnel_id)
    if dialect == "postgresql":
        q = q.with_for_update()
    return q.first()


def _check_override_allowed(validation: dict, data: dict) -> tuple[bool, tuple | None]:
    """Enforce hard errors and explicit admin override with reason for warnings."""
    if validation["has_errors"]:
        return False, (
            jsonify(
                {
                    "error": validation["errors"][0]["message"],
                    "code": "SCHEDULING_ERROR",
                    "validation": validation,
                }
            ),
            409,
        )

    if validation["has_warnings"]:
        override = bool(data.get("override_warnings", False))
        override_reason = (data.get("override_reason") or "").strip()
        if not override:
            return False, (
                jsonify(
                    {
                        "error": "Au fost detectate avertismente de planificare. Este necesară confirmarea explicită.",
                        "code": "REQUIRES_OVERRIDE",
                        "requires_override": True,
                        "can_override": g.current_user.has_permission("schedules.override"),
                        "validation": validation,
                    }
                ),
                409,
            )
        if not g.current_user.has_permission("schedules.override"):
            return False, (
                jsonify(
                    {
                        "error": "Nu aveți permisiunea de a suprascrie avertismentele de planificare.",
                        "code": "OVERRIDE_FORBIDDEN",
                        "validation": validation,
                    }
                ),
                403,
            )
        if len(override_reason) < 5:
            return False, (
                jsonify(
                    {
                        "error": "Introduceți un motiv detaliat (minim 5 caractere) pentru suprascrierea avertismentelor.",
                        "code": "OVERRIDE_REASON_REQUIRED",
                        "requires_override": True,
                        "validation": validation,
                    }
                ),
                400,
            )
    return True, None


@shifts_bp.get("")
@require_permission("schedules.view")
def list_shifts():
    tz_name = get_setting("timezone", "Europe/Bucharest")
    tz = ZoneInfo(tz_name)
    today = datetime.now(tz).date()
    default_start = today - timedelta(days=today.weekday())
    default_end = default_start + timedelta(days=6)

    start_str = request.args.get("start_date")
    end_str = request.args.get("end_date")
    start_d = date.fromisoformat(start_str[:10]) if start_str else default_start
    end_d = date.fromisoformat(end_str[:10]) if end_str else default_end

    personnel_id = request.args.get("personnel_id", type=int)
    team_id = request.args.get("team_id", type=int)
    department_id = request.args.get("department_id", type=int)
    shift_type_id = request.args.get("shift_type_id", type=int)
    status = (request.args.get("status") or "").strip()
    include_cancelled = request.args.get("include_cancelled") == "true"

    # Fetch shifts whose date or cross-midnight span touches the range
    q = Shift.query.filter(
        Shift.shift_date >= start_d - timedelta(days=1),
        Shift.shift_date <= end_d + timedelta(days=1),
    )
    if not include_cancelled and status != "cancelled":
        q = q.filter(Shift.status != "cancelled")
    if status in VALID_SHIFT_STATUSES:
        q = q.filter(Shift.status == status)
    if personnel_id:
        q = q.filter(Shift.personnel_id == personnel_id)
    if team_id:
        q = q.filter(Shift.team_id == team_id)
    if department_id:
        q = q.filter(Shift.department_id == department_id)
    if shift_type_id:
        q = q.filter(Shift.shift_type_id == shift_type_id)

    shifts = q.order_by(Shift.start_datetime.asc()).all()
    analysis = analyze_schedule_range(
        start_date=start_d,
        end_date=end_d,
        team_id=team_id,
        department_id=department_id,
        tz_name=tz_name,
    )
    conflicting_ids = set(analysis["conflicting_shift_ids"])

    serialized = []
    for s in shifts:
        d = s.to_dict(tz_name=tz_name)
        d["has_conflict"] = s.id in conflicting_ids
        serialized.append(d)

    return jsonify({"items": serialized, "analysis": analysis})


@shifts_bp.get("/types")
@require_permission("schedules.view", "settings.manage", any_of=True)
def list_shift_types():
    include_inactive = request.args.get("include_inactive") == "true"
    q = ShiftType.query
    if not include_inactive:
        q = q.filter(ShiftType.is_active == True)  # noqa: E712
    items = q.order_by(ShiftType.sort_order.asc(), ShiftType.name.asc()).all()
    return jsonify({"items": [st.to_dict() for st in items]})


@shifts_bp.post("/validate")
@require_permission("schedules.view")
def validate_shift_endpoint():
    data = request.get_json(silent=True) or {}
    tz_name = get_setting("timezone", "Europe/Bucharest")
    try:
        s_date, s_utc, e_utc, _ = parse_shift_window(
            shift_date_val=data.get("shift_date") or date.today().isoformat(),
            start_time_str=data.get("start_time"),
            end_time_str=data.get("end_time"),
            start_datetime_str=data.get("start_datetime"),
            end_datetime_str=data.get("end_datetime"),
            tz_name=tz_name,
        )
    except (ValueError, TypeError) as exc:
        return jsonify({"error": str(exc)}), 400

    res = validate_shift_assignment(
        personnel_id=data.get("personnel_id") or None,
        shift_date=s_date,
        start_dt=s_utc,
        end_dt=e_utc,
        exclude_shift_id=data.get("exclude_shift_id"),
        tz_name=tz_name,
        shift_type_id=int(data["shift_type_id"]) if data.get("shift_type_id") else None,
        team_id=int(data["team_id"]) if data.get("team_id") else None,
        department_id=int(data["department_id"]) if data.get("department_id") else None,
        operation_type="shift.validate",
    )
    res["can_override"] = g.current_user.has_permission("schedules.override")
    return jsonify(res)


@shifts_bp.post("")
@require_permission("schedules.create")
def create_shift():
    data = request.get_json(silent=True) or {}
    tz_name = get_setting("timezone", "Europe/Bucharest")

    shift_type_id = data.get("shift_type_id")
    if not shift_type_id:
        default_st = ShiftType.query.filter_by(code="STANDARD").first() or ShiftType.query.first()
        shift_type_id = default_st.id if default_st else None
    if not shift_type_id or not db.session.get(ShiftType, int(shift_type_id)):
        return jsonify({"error": "Tipul de tură este obligatoriu."}), 400

    try:
        s_date, s_utc, e_utc, duration_minutes = parse_shift_window(
            shift_date_val=data.get("shift_date") or "",
            start_time_str=data.get("start_time"),
            end_time_str=data.get("end_time"),
            start_datetime_str=data.get("start_datetime"),
            end_datetime_str=data.get("end_datetime"),
            tz_name=tz_name,
        )
    except (ValueError, TypeError) as exc:
        return jsonify({"error": f"Interval orar invalid: {exc}"}), 400

    personnel_id = data.get("personnel_id") or None
    if personnel_id is not None:
        personnel_id = int(personnel_id)

    status = (data.get("status") or "published").strip()
    if status not in VALID_SHIFT_STATUSES:
        status = "published"
    if status == "published" and not g.current_user.has_permission("schedules.publish"):
        status = "draft"

    try:
        person = _lock_personnel_if_pg(personnel_id)
        team_id = data.get("team_id") or (person.team_id if person else None)
        department_id = data.get("department_id") or (person.department_id if person else None)
        if team_id and not department_id:
            t_obj = db.session.get(Team, int(team_id))
            if t_obj:
                department_id = t_obj.department_id

        validation = validate_shift_assignment(
            personnel_id=personnel_id,
            shift_date=s_date,
            start_dt=s_utc,
            end_dt=e_utc,
            tz_name=tz_name,
            shift_type_id=int(shift_type_id),
            team_id=int(team_id) if team_id else None,
            department_id=int(department_id) if department_id else None,
            operation_type="shift.create",
        )
        ok, err_resp = _check_override_allowed(validation, data)
        if not ok:
            db.session.rollback()
            return err_resp

        has_override = bool(validation["has_warnings"] and data.get("override_warnings"))
        override_reason = (data.get("override_reason") or "").strip() if has_override else None

        shift = Shift(
            personnel_id=personnel_id,
            team_id=int(team_id) if team_id else None,
            department_id=int(department_id) if department_id else None,
            shift_type_id=int(shift_type_id),
            shift_date=s_date,
            start_datetime=s_utc,
            end_datetime=e_utc,
            duration_minutes=duration_minutes,
            location=(data.get("location") or "").strip(),
            notes=(data.get("notes") or "").strip(),
            status=status,
            has_override=has_override,
            override_reason=override_reason,
            created_by_id=g.current_user.id,
            updated_by_id=g.current_user.id,
        )
        db.session.add(shift)
        db.session.flush()

        # Record rule execution history & dispatch rule notifications inside transaction
        if (validation.get("rule_evaluation") or {}).get("evaluated_count", 0) > 0:
            evaluate_scheduling_rules(
                personnel_id=personnel_id,
                shift_date=s_date,
                start_dt=s_utc,
                end_dt=e_utc,
                shift_type_id=int(shift_type_id),
                team_id=int(team_id) if team_id else None,
                department_id=int(department_id) if department_id else None,
                exclude_shift_id=shift.id,
                operation_type="shift.create",
                tz_name=tz_name,
                record_executions=True,
                shift_id_for_log=shift.id,
                override_requested=has_override,
                override_reason=override_reason,
                dispatch_notifications=True,
            )

        shift_dict = shift.to_dict(tz_name=tz_name)
        log_audit(
            action_type="shift.create",
            entity_type="shift",
            entity_id=shift.id,
            entity_label=f"{shift_dict['personnel_name'] or 'Nealocată'} ({shift_dict['shift_date']} {shift_dict['start_time']}–{shift_dict['end_time']})",
            new_value=shift_dict,
        )

        if has_override:
            log_audit(
                action_type="schedule.override_warning",
                entity_type="shift",
                entity_id=shift.id,
                entity_label=f"Suprascriere avertismente tură #{shift.id}",
                new_value={
                    "override_reason": override_reason,
                    "warnings": validation["warnings"],
                },
            )
            notify_users_by_permission(
                permission_code="schedules.override",
                notification_type="conflict_detected",
                severity="warning",
                title="Avertisment planificare suprascris",
                message=f"{g.current_user.full_name} a aprobat forțat o tură cu avertismente pentru {shift_dict['personnel_name'] or 'Nealocată'}. Motiv: {override_reason}",
                entity_type="shift",
                entity_id=shift.id,
                link_url="/schedule",
            )

        if personnel_id and status == "published":
            notify_users_by_permission(
                permission_code="schedules.view",
                notification_type="shift_assigned",
                severity="info",
                title=f"Tură alocată: {shift_dict['personnel_name']}",
                message=f"{shift_dict['shift_type_name']} pe {s_date.strftime('%d.%m.%Y')} ({shift_dict['start_time']}–{shift_dict['end_time']}).",
                entity_type="shift",
                entity_id=shift.id,
                link_url="/schedule",
                exclude_user_id=g.current_user.id,
            )

        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify({"message": "Tură creată cu succes.", "item": shift_dict, "validation": validation}), 201


@shifts_bp.put("/<int:shift_id>")
@require_permission("schedules.edit")
def update_shift(shift_id: int):
    shift = db.session.get(Shift, shift_id)
    if not shift:
        return jsonify({"error": "Tura nu a fost găsită."}), 404

    data = request.get_json(silent=True) or {}
    tz_name = get_setting("timezone", "Europe/Bucharest")
    prev = shift.to_dict(tz_name=tz_name)

    personnel_id = data["personnel_id"] if "personnel_id" in data else shift.personnel_id
    if personnel_id is not None:
        personnel_id = int(personnel_id) if personnel_id != "" else None

    if any(k in data for k in ("shift_date", "start_time", "end_time", "start_datetime", "end_datetime")):
        try:
            s_date, s_utc, e_utc, duration_minutes = parse_shift_window(
                shift_date_val=data.get("shift_date") or shift.shift_date.isoformat(),
                start_time_str=data.get("start_time") or prev["start_time"],
                end_time_str=data.get("end_time") or prev["end_time"],
                start_datetime_str=data.get("start_datetime"),
                end_datetime_str=data.get("end_datetime"),
                tz_name=tz_name,
            )
        except (ValueError, TypeError) as exc:
            return jsonify({"error": f"Interval orar invalid: {exc}"}), 400
    else:
        s_date = shift.shift_date
        s_utc = shift.start_datetime
        e_utc = shift.end_datetime
        duration_minutes = shift.duration_minutes

    new_status = (data.get("status") or shift.status).strip()
    if new_status not in VALID_SHIFT_STATUSES:
        return jsonify({"error": "Status tură invalid."}), 400
    if new_status == "published" and shift.status != "published" and not g.current_user.has_permission("schedules.publish"):
        return jsonify({"error": "Nu aveți permisiunea de publicare a planificării."}), 403

    try:
        person = _lock_personnel_if_pg(personnel_id)
        eff_shift_type_id = int(data["shift_type_id"]) if data.get("shift_type_id") else shift.shift_type_id
        eff_team_id = (
            (int(data["team_id"]) if data["team_id"] else None)
            if "team_id" in data
            else (shift.team_id or (person.team_id if person else None))
        )
        eff_dept_id = (
            (int(data["department_id"]) if data["department_id"] else None)
            if "department_id" in data
            else (shift.department_id or (person.department_id if person else None))
        )

        validation = {"valid": True, "has_errors": False, "has_warnings": False, "errors": [], "warnings": []}
        if new_status != "cancelled":
            validation = validate_shift_assignment(
                personnel_id=personnel_id,
                shift_date=s_date,
                start_dt=s_utc,
                end_dt=e_utc,
                exclude_shift_id=shift.id,
                tz_name=tz_name,
                shift_type_id=eff_shift_type_id,
                team_id=eff_team_id,
                department_id=eff_dept_id,
                operation_type="shift.update",
            )
            ok, err_resp = _check_override_allowed(validation, data)
            if not ok:
                db.session.rollback()
                return err_resp

        shift.personnel_id = personnel_id
        shift.shift_date = s_date
        shift.start_datetime = s_utc
        shift.end_datetime = e_utc
        shift.duration_minutes = duration_minutes
        shift.status = new_status
        shift.updated_by_id = g.current_user.id

        if "shift_type_id" in data and data["shift_type_id"]:
            shift.shift_type_id = int(data["shift_type_id"])
        if "team_id" in data:
            shift.team_id = int(data["team_id"]) if data["team_id"] else None
        elif person and not shift.team_id:
            shift.team_id = person.team_id
        if "department_id" in data:
            shift.department_id = int(data["department_id"]) if data["department_id"] else None
        elif person and not shift.department_id:
            shift.department_id = person.department_id
        if "location" in data:
            shift.location = (data["location"] or "").strip()
        if "notes" in data:
            shift.notes = (data["notes"] or "").strip()

        has_upd_override = bool(validation["has_warnings"] and data.get("override_warnings"))
        upd_override_reason = (data.get("override_reason") or "").strip() if has_upd_override else None
        if has_upd_override:
            shift.has_override = True
            shift.override_reason = upd_override_reason
            log_audit(
                action_type="schedule.override_warning",
                entity_type="shift",
                entity_id=shift.id,
                entity_label=f"Suprascriere avertismente tură #{shift.id}",
                new_value={
                    "override_reason": shift.override_reason,
                    "warnings": validation["warnings"],
                },
            )

        if new_status != "cancelled" and (validation.get("rule_evaluation") or {}).get("evaluated_count", 0) > 0:
            evaluate_scheduling_rules(
                personnel_id=personnel_id,
                shift_date=s_date,
                start_dt=s_utc,
                end_dt=e_utc,
                shift_type_id=eff_shift_type_id,
                team_id=eff_team_id,
                department_id=eff_dept_id,
                exclude_shift_id=shift.id,
                operation_type="shift.update",
                tz_name=tz_name,
                record_executions=True,
                shift_id_for_log=shift.id,
                override_requested=has_upd_override,
                override_reason=upd_override_reason,
                dispatch_notifications=True,
            )

        updated_dict = shift.to_dict(tz_name=tz_name)
        log_audit(
            action_type="shift.update",
            entity_type="shift",
            entity_id=shift.id,
            entity_label=f"{updated_dict['personnel_name'] or 'Nealocată'} ({updated_dict['shift_date']})",
            previous_value=prev,
            new_value=updated_dict,
        )

        if new_status == "cancelled" and prev["status"] != "cancelled":
            notify_users_by_permission(
                permission_code="schedules.view",
                notification_type="shift_cancelled",
                severity="warning",
                title=f"Tură anulată: {updated_dict['personnel_name'] or 'Nealocată'}",
                message=f"Tura din {s_date.strftime('%d.%m.%Y')} ({updated_dict['start_time']}–{updated_dict['end_time']}) a fost anulată.",
                entity_type="shift",
                entity_id=shift.id,
                link_url="/schedule",
                exclude_user_id=g.current_user.id,
            )
        else:
            notify_users_by_permission(
                permission_code="schedules.edit",
                notification_type="schedule_modified",
                severity="info",
                title=f"Planificare modificată: {updated_dict['personnel_name'] or 'Nealocată'}",
                message=f"Tura din {s_date.strftime('%d.%m.%Y')} ({updated_dict['start_time']}–{updated_dict['end_time']}) a fost actualizată.",
                entity_type="shift",
                entity_id=shift.id,
                link_url="/schedule",
                exclude_user_id=g.current_user.id,
            )

        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify({"message": "Tură actualizată cu succes.", "item": updated_dict, "validation": validation})


@shifts_bp.delete("/<int:shift_id>")
@require_permission("schedules.delete")
def delete_shift(shift_id: int):
    shift = db.session.get(Shift, shift_id)
    if not shift:
        return jsonify({"error": "Tura nu a fost găsită."}), 404
    tz_name = get_setting("timezone", "Europe/Bucharest")
    prev = shift.to_dict(tz_name=tz_name)
    db.session.delete(shift)
    log_audit(
        action_type="shift.delete",
        entity_type="shift",
        entity_id=shift_id,
        entity_label=f"{prev['personnel_name'] or 'Nealocată'} ({prev['shift_date']})",
        previous_value=prev,
    )
    notify_users_by_permission(
        permission_code="schedules.edit",
        notification_type="shift_cancelled",
        severity="warning",
        title=f"Tură ștearsă: {prev['personnel_name'] or 'Nealocată'}",
        message=f"Tura din {prev['shift_date']} ({prev['start_time']}–{prev['end_time']}) a fost eliminată.",
        entity_type="shift",
        entity_id=shift_id,
        link_url="/schedule",
        exclude_user_id=g.current_user.id,
    )
    db.session.commit()
    return jsonify({"message": "Tura a fost ștearsă."})


@shifts_bp.delete("/range")
@require_permission("schedules.delete")
def delete_shift_range():
    start_date_str = request.args.get("start_date", "").strip()
    end_date_str = request.args.get("end_date", "").strip()
    try:
        start_date = date.fromisoformat(start_date_str)
        end_date = date.fromisoformat(end_date_str)
    except ValueError:
        return jsonify({"error": "Intervalul de date este invalid."}), 400
    if start_date > end_date:
        return jsonify({"error": "Data de început trebuie să fie înaintea datei de sfârșit."}), 400

    query = Shift.query.filter(
        Shift.shift_date >= start_date,
        Shift.shift_date <= end_date,
        Shift.status != "cancelled",
    )
    department_id_raw = request.args.get("department_id", "").strip()
    team_id_raw = request.args.get("team_id", "").strip()
    try:
        department_id = int(department_id_raw) if department_id_raw else None
        team_id = int(team_id_raw) if team_id_raw else None
    except ValueError:
        return jsonify({"error": "Filtrele de departament sau echipă sunt invalide."}), 400
    if (department_id is not None and department_id <= 0) or (team_id is not None and team_id <= 0):
        return jsonify({"error": "Filtrele de departament sau echipă sunt invalide."}), 400
    if department_id:
        query = query.filter(Shift.department_id == department_id)
    if team_id:
        query = query.filter(Shift.team_id == team_id)

    shifts_to_delete = query.order_by(Shift.shift_date.asc(), Shift.id.asc()).all()
    tz_name = get_setting("timezone", "Europe/Bucharest")
    try:
        for shift in shifts_to_delete:
            previous = shift.to_dict(tz_name=tz_name)
            log_audit(
                action_type="shift.delete",
                entity_type="shift",
                entity_id=shift.id,
                entity_label=f"{previous['personnel_name'] or 'Nealocată'} ({previous['shift_date']})",
                previous_value=previous,
            )
            db.session.delete(shift)
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    deleted_count = len(shifts_to_delete)
    deleted_label = "tură ștearsă" if deleted_count == 1 else "ture șterse"
    return jsonify({
        "message": f"Programul a fost golit: {deleted_count} {deleted_label}.",
        "deleted_count": deleted_count,
    })


@shifts_bp.post("/<int:shift_id>/copy")
@require_permission("schedules.create")
def copy_shift(shift_id: int):
    src = db.session.get(Shift, shift_id)
    if not src:
        return jsonify({"error": "Tura sursă nu a fost găsită."}), 404

    data = request.get_json(silent=True) or {}
    target_date_str = data.get("target_date")
    target_personnel_id = data.get("personnel_id", src.personnel_id)
    if target_personnel_id == "":
        target_personnel_id = None
    if not target_date_str:
        return jsonify({"error": "Selectați data destinație."}), 400

    tz_name = get_setting("timezone", "Europe/Bucharest")
    src_dict = src.to_dict(tz_name=tz_name)
    s_date, s_utc, e_utc, dur = parse_shift_window(
        shift_date_val=target_date_str,
        start_time_str=src_dict["start_time"],
        end_time_str=src_dict["end_time"],
        tz_name=tz_name,
    )

    try:
        _lock_personnel_if_pg(target_personnel_id)
        validation = validate_shift_assignment(
            personnel_id=target_personnel_id,
            shift_date=s_date,
            start_dt=s_utc,
            end_dt=e_utc,
            tz_name=tz_name,
            shift_type_id=src.shift_type_id,
            team_id=src.team_id,
            department_id=src.department_id,
            operation_type="shift.copy",
        )
        ok, err_resp = _check_override_allowed(validation, data)
        if not ok:
            db.session.rollback()
            return err_resp

        new_shift = Shift(
            personnel_id=target_personnel_id,
            team_id=src.team_id,
            department_id=src.department_id,
            shift_type_id=src.shift_type_id,
            shift_date=s_date,
            start_datetime=s_utc,
            end_datetime=e_utc,
            duration_minutes=dur,
            location=src.location,
            notes=src.notes,
            status="draft" if not g.current_user.has_permission("schedules.publish") else src.status,
            has_override=bool(validation["has_warnings"] and data.get("override_warnings")),
            override_reason=(data.get("override_reason") or "").strip() or None,
            created_by_id=g.current_user.id,
            updated_by_id=g.current_user.id,
        )
        db.session.add(new_shift)
        db.session.flush()
        log_audit(
            action_type="shift.copy",
            entity_type="shift",
            entity_id=new_shift.id,
            entity_label=f"Copie tură #{src.id} -> {s_date.isoformat()}",
            new_value=new_shift.to_dict(tz_name=tz_name),
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return jsonify({"message": "Tura a fost copiată.", "item": new_shift.to_dict(tz_name=tz_name)}), 201


def _duplicate_shifts_window(
    source_start: date,
    source_end: date,
    delta_days: int,
    team_id: int | None,
    override_warnings: bool,
    override_reason: str,
) -> dict:
    tz_name = get_setting("timezone", "Europe/Bucharest")
    q = Shift.query.filter(
        Shift.status != "cancelled",
        Shift.shift_date >= source_start,
        Shift.shift_date <= source_end,
    )
    if team_id:
        q = q.filter(Shift.team_id == team_id)
    source_shifts = q.order_by(Shift.start_datetime.asc()).all()

    created_items: list[dict] = []
    skipped: list[dict] = []

    for src in source_shifts:
        src_d = src.to_dict(tz_name=tz_name)
        new_date = src.shift_date + timedelta(days=delta_days)
        s_date, s_utc, e_utc, dur = parse_shift_window(
            shift_date_val=new_date,
            start_time_str=src_d["start_time"],
            end_time_str=src_d["end_time"],
            tz_name=tz_name,
        )
        validation = validate_shift_assignment(
            personnel_id=src.personnel_id,
            shift_date=s_date,
            start_dt=s_utc,
            end_dt=e_utc,
            tz_name=tz_name,
            shift_type_id=src.shift_type_id,
            team_id=src.team_id,
            department_id=src.department_id,
            operation_type="schedule.duplicate",
        )
        if validation["has_errors"]:
            skipped.append(
                {
                    "source_shift_id": src.id,
                    "personnel_name": src_d["personnel_name"] or "Nealocată",
                    "target_date": new_date.isoformat(),
                    "reason": validation["errors"][0]["message"],
                }
            )
            continue

        if validation["has_warnings"] and not (override_warnings and g.current_user.has_permission("schedules.override") and len(override_reason) >= 5):
            skipped.append(
                {
                    "source_shift_id": src.id,
                    "personnel_name": src_d["personnel_name"] or "Nealocată",
                    "target_date": new_date.isoformat(),
                    "reason": validation["warnings"][0]["message"],
                    "requires_override": True,
                }
            )
            continue

        new_shift = Shift(
            personnel_id=src.personnel_id,
            team_id=src.team_id,
            department_id=src.department_id,
            shift_type_id=src.shift_type_id,
            shift_date=s_date,
            start_datetime=s_utc,
            end_datetime=e_utc,
            duration_minutes=dur,
            location=src.location,
            notes=src.notes,
            status="draft",
            has_override=bool(validation["has_warnings"] and override_warnings),
            override_reason=override_reason if (validation["has_warnings"] and override_warnings) else None,
            created_by_id=g.current_user.id,
            updated_by_id=g.current_user.id,
        )
        db.session.add(new_shift)
        db.session.flush()
        created_items.append(new_shift.to_dict(tz_name=tz_name))

    return {"created": created_items, "created_count": len(created_items), "skipped": skipped, "skipped_count": len(skipped)}


@shifts_bp.post("/duplicate-day")
@require_permission("schedules.create")
def duplicate_day():
    data = request.get_json(silent=True) or {}
    source_date_str = data.get("source_date")
    target_date_str = data.get("target_date")
    if not source_date_str or not target_date_str:
        return jsonify({"error": "Selectați ziua sursă și ziua destinație."}), 400

    src_d = date.fromisoformat(source_date_str[:10])
    tgt_d = date.fromisoformat(target_date_str[:10])
    if src_d == tgt_d:
        return jsonify({"error": "Ziua destinație trebuie să fie diferită de ziua sursă."}), 400

    delta = (tgt_d - src_d).days
    result = _duplicate_shifts_window(
        source_start=src_d,
        source_end=src_d,
        delta_days=delta,
        team_id=data.get("team_id") or None,
        override_warnings=bool(data.get("override_warnings", False)),
        override_reason=(data.get("override_reason") or "").strip(),
    )
    log_audit(
        action_type="schedule.duplicate_day",
        entity_type="schedule",
        entity_label=f"{src_d.strftime('%d.%m.%Y')} -> {tgt_d.strftime('%d.%m.%Y')}",
        new_value={"created_count": result["created_count"], "skipped_count": result["skipped_count"]},
    )
    db.session.commit()
    return jsonify({"message": f"Zi duplicată: {result['created_count']} ture create, {result['skipped_count']} omise din cauza conflictelor.", **result}), 201


@shifts_bp.post("/duplicate-week")
@require_permission("schedules.create")
def duplicate_week():
    data = request.get_json(silent=True) or {}
    source_week_start_str = data.get("source_week_start")
    target_week_start_str = data.get("target_week_start")
    if not source_week_start_str or not target_week_start_str:
        return jsonify({"error": "Selectați săptămâna sursă și săptămâna destinație."}), 400

    src_start = date.fromisoformat(source_week_start_str[:10])
    tgt_start = date.fromisoformat(target_week_start_str[:10])
    if src_start == tgt_start:
        return jsonify({"error": "Săptămâna destinație trebuie să fie diferită de săptămâna sursă."}), 400

    delta = (tgt_start - src_start).days
    result = _duplicate_shifts_window(
        source_start=src_start,
        source_end=src_start + timedelta(days=6),
        delta_days=delta,
        team_id=data.get("team_id") or None,
        override_warnings=bool(data.get("override_warnings", False)),
        override_reason=(data.get("override_reason") or "").strip(),
    )
    log_audit(
        action_type="schedule.duplicate_week",
        entity_type="schedule",
        entity_label=f"Săptămâna {src_start.strftime('%d.%m.%Y')} -> {tgt_start.strftime('%d.%m.%Y')}",
        new_value={"created_count": result["created_count"], "skipped_count": result["skipped_count"]},
    )
    db.session.commit()
    return jsonify({"message": f"Săptămână duplicată: {result['created_count']} ture create, {result['skipped_count']} omise.", **result}), 201


@shifts_bp.post("/publish")
@require_permission("schedules.publish")
def publish_schedule():
    data = request.get_json(silent=True) or {}
    start_str = data.get("start_date")
    end_str = data.get("end_date")
    team_id = data.get("team_id") or None
    if not start_str or not end_str:
        return jsonify({"error": "Specificați intervalul de publicare."}), 400

    start_d = date.fromisoformat(start_str[:10])
    end_d = date.fromisoformat(end_str[:10])

    q = Shift.query.filter(
        Shift.status == "draft",
        Shift.shift_date >= start_d,
        Shift.shift_date <= end_d,
    )
    if team_id:
        q = q.filter(Shift.team_id == int(team_id))

    drafts = q.all()
    tz_name = get_setting("timezone", "Europe/Bucharest")
    override_warnings = bool(data.get("override_warnings", False))
    override_reason = (data.get("override_reason") or "").strip()
    can_override_publish = (
        override_warnings
        and len(override_reason) >= 5
        and g.current_user.has_permission("schedules.override")
    )

    publish_blocks: list[dict] = []
    for s in drafts:
        rule_eval = evaluate_scheduling_rules(
            personnel_id=s.personnel_id,
            shift_date=s.shift_date,
            start_dt=s.start_datetime,
            end_dt=s.end_datetime,
            shift_type_id=s.shift_type_id,
            team_id=s.team_id,
            department_id=s.department_id,
            exclude_shift_id=s.id,
            operation_type="schedule.publish",
            tz_name=tz_name,
            record_executions=True,
            shift_id_for_log=s.id,
            override_requested=can_override_publish,
            override_reason=override_reason if can_override_publish else None,
            dispatch_notifications=False,
        )
        if rule_eval["publish_blockers"] or rule_eval["blocked"]:
            for blk in (rule_eval["publish_blockers"] or rule_eval["blocking"]):
                publish_blocks.append(
                    {
                        "shift_id": s.id,
                        "shift_date": s.shift_date.isoformat(),
                        "rule_name": blk.get("rule_name"),
                        "message": blk.get("message"),
                    }
                )

    if publish_blocks and not can_override_publish:
        db.session.commit()  # Commit recorded blocked rule executions for audit trail
        first = publish_blocks[0]
        return (
            jsonify(
                {
                    "error": f"Publicarea a fost blocată de regula „{first['rule_name']}”: {first['message']}",
                    "code": "PUBLISH_BLOCKED_BY_RULES",
                    "publish_blocks": publish_blocks,
                }
            ),
            409,
        )

    if publish_blocks and can_override_publish:
        log_audit(
            action_type="schedule.override_warning",
            entity_type="schedule",
            entity_label=f"Suprascriere publicare {start_d.strftime('%d.%m.%Y')} – {end_d.strftime('%d.%m.%Y')}",
            new_value={"override_reason": override_reason, "publish_blocks": publish_blocks},
        )

    for s in drafts:
        s.status = "published"
        s.updated_by_id = g.current_user.id

    log_audit(
        action_type="schedule.publish",
        entity_type="schedule",
        entity_label=f"{start_d.strftime('%d.%m.%Y')} – {end_d.strftime('%d.%m.%Y')}",
        new_value={"published_count": len(drafts), "team_id": team_id},
    )
    notify_users_by_permission(
        permission_code="schedules.view",
        notification_type="schedule_published",
        severity="success",
        title="Planificare nouă publicată",
        message=f"Au fost publicate {len(drafts)} ture pentru perioada {start_d.strftime('%d.%m.%Y')} – {end_d.strftime('%d.%m.%Y')}.",
        entity_type="schedule",
        link_url="/schedule",
    )
    db.session.commit()
    return jsonify({"message": f"Au fost publicate {len(drafts)} ture.", "published_count": len(drafts)})
