from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import and_

from app.extensions import db
from app.models.organization import Personnel, PersonnelAvailability, Team
from app.models.scheduling import Shift
from app.services.settings_helper import get_setting

NON_AVAILABLE_TYPES = {
    "vacation",
    "medical_leave",
    "parental_leave",
    "training",
    "detached",
    "unavailable",
}

AVAILABILITY_LABELS_RO = {
    "vacation": "Concediu de odihnă",
    "medical_leave": "Concediu medical",
    "parental_leave": "Concediu maternal / paternal",
    "training": "Curs / Instruire",
    "detached": "Detașat",
    "unavailable": "Indisponibil temporar",
    "available": "Disponibil",
}


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def parse_shift_window(
    shift_date_val: date | str,
    start_time_str: str | None = None,
    end_time_str: str | None = None,
    start_datetime_str: str | None = None,
    end_datetime_str: str | None = None,
    tz_name: str | None = None,
) -> tuple[date, datetime, datetime, int]:
    """Parse local date + HH:MM (with cross-midnight support) or ISO datetimes into UTC bounds."""
    tz = ZoneInfo(tz_name or get_setting("timezone", "Europe/Bucharest"))

    if start_datetime_str and end_datetime_str:
        s_dt = datetime.fromisoformat(start_datetime_str.replace("Z", "+00:00"))
        e_dt = datetime.fromisoformat(end_datetime_str.replace("Z", "+00:00"))
        if s_dt.tzinfo is None:
            s_dt = s_dt.replace(tzinfo=tz)
        if e_dt.tzinfo is None:
            e_dt = e_dt.replace(tzinfo=tz)
        local_start = s_dt.astimezone(tz)
        s_utc = s_dt.astimezone(timezone.utc)
        e_utc = e_dt.astimezone(timezone.utc)
        s_date = local_start.date()
    else:
        if isinstance(shift_date_val, str):
            s_date = date.fromisoformat(shift_date_val[:10])
        else:
            s_date = shift_date_val
        if not start_time_str or not end_time_str:
            raise ValueError("Ora de început și ora de sfârșit sunt obligatorii.")
        sh, sm = map(int, start_time_str.strip().split(":")[:2])
        eh, em = map(int, end_time_str.strip().split(":")[:2])
        start_local = datetime.combine(s_date, time(sh, sm), tzinfo=tz)
        end_date = s_date + timedelta(days=1) if (eh, em) <= (sh, sm) else s_date
        end_local = datetime.combine(end_date, time(eh, em), tzinfo=tz)
        s_utc = start_local.astimezone(timezone.utc)
        e_utc = end_local.astimezone(timezone.utc)

    duration_minutes = int((e_utc - s_utc).total_seconds() // 60)
    return s_date, s_utc, e_utc, duration_minutes


def _attach_custom_rule_evaluation(
    *,
    errors: list[dict],
    warnings: list[dict],
    personnel_id: int | None,
    shift_date: date,
    start_utc: datetime,
    end_utc: datetime,
    shift_type_id: int | None,
    team_id: int | None,
    department_id: int | None,
    exclude_shift_id: int | None,
    operation_type: str,
    tz_name: str,
) -> dict | None:
    from app.services.scheduling_rules_engine import evaluate_scheduling_rules

    rule_eval = evaluate_scheduling_rules(
        personnel_id=personnel_id,
        shift_date=shift_date,
        start_dt=start_utc,
        end_dt=end_utc,
        shift_type_id=shift_type_id,
        team_id=team_id,
        department_id=department_id,
        exclude_shift_id=exclude_shift_id,
        operation_type=operation_type,
        tz_name=tz_name,
        record_executions=False,
        is_simulation=False,
        dispatch_notifications=False,
    )

    for b in rule_eval["blocking"]:
        errors.append(
            {
                "code": f"rule:{b['action_type']}",
                "severity": "error",
                "rule_id": b.get("rule_id"),
                "rule_name": b.get("rule_name"),
                "message": f"[Regulă: {b['rule_name']}] {b['message']}",
            }
        )
    for r_item in rule_eval["restricted"]:
        warnings.append(
            {
                "code": f"rule:{r_item['action_type']}",
                "severity": "warning",
                "rule_id": r_item.get("rule_id"),
                "rule_name": r_item.get("rule_name"),
                "message": f"[Regulă: {r_item['rule_name']}] {r_item['message']}",
            }
        )
    for conf in rule_eval["conflicts"]:
        warnings.append(
            {
                "code": "rule:conflict",
                "severity": "warning",
                "message": f"[Conflict reguli] {conf['message']}",
            }
        )
    for w_item in rule_eval["warnings"]:
        warnings.append(
            {
                "code": f"rule:{w_item['action_type']}",
                "severity": "warning",
                "rule_id": w_item.get("rule_id"),
                "rule_name": w_item.get("rule_name"),
                "message": f"[Regulă: {w_item['rule_name']}] {w_item['message']}",
            }
        )
    return rule_eval


def validate_shift_assignment(
    personnel_id: int | None,
    shift_date: date,
    start_dt: datetime,
    end_dt: datetime,
    exclude_shift_id: int | None = None,
    tz_name: str | None = None,
    shift_type_id: int | None = None,
    team_id: int | None = None,
    department_id: int | None = None,
    operation_type: str = "shift.validate",
    evaluate_custom_rules: bool = True,
) -> dict:
    """
    Validate a shift assignment against all scheduling rules:
    - Hard errors (blocking): invalid duration, overlapping shifts, inactive officer.
    - Overridable warnings: unavailable/on-leave status, insufficient rest, shift length > limit, weekly hours > limit.
    """
    tz = ZoneInfo(tz_name or get_setting("timezone", "Europe/Bucharest"))
    start_utc = _ensure_utc(start_dt)
    end_utc = _ensure_utc(end_dt)
    duration_minutes = int((end_utc - start_utc).total_seconds() // 60)

    errors: list[dict] = []
    warnings: list[dict] = []

    if duration_minutes <= 0:
        errors.append(
            {
                "code": "invalid_interval",
                "severity": "error",
                "message": "Ora de sfârșit trebuie să fie după ora de început.",
            }
        )
        return {
            "valid": False,
            "has_errors": True,
            "has_warnings": False,
            "errors": errors,
            "warnings": warnings,
            "duration_minutes": duration_minutes,
        }

    if duration_minutes > 24 * 60:
        errors.append(
            {
                "code": "exceeds_24h",
                "severity": "error",
                "message": "O singură tură nu poate depăși 24 de ore.",
            }
        )

    max_shift_hours = float(get_setting("max_shift_hours", 12))
    min_rest_hours = float(get_setting("min_rest_hours", 12))
    max_weekly_hours = float(get_setting("max_weekly_hours", 48))

    duration_hours = duration_minutes / 60.0
    if duration_hours > max_shift_hours:
        warnings.append(
            {
                "code": "max_shift_hours",
                "severity": "warning",
                "message": f"Durata turei ({duration_hours:.1f}h) depășește limita configurată de {max_shift_hours:.0f}h.",
                "meta": {"duration_hours": round(duration_hours, 2), "limit_hours": max_shift_hours},
            }
        )

    if personnel_id is None:
        rule_eval = (
            _attach_custom_rule_evaluation(
                errors=errors,
                warnings=warnings,
                personnel_id=None,
                shift_date=shift_date,
                start_utc=start_utc,
                end_utc=end_utc,
                shift_type_id=shift_type_id,
                team_id=team_id,
                department_id=department_id,
                exclude_shift_id=exclude_shift_id,
                operation_type=operation_type,
                tz_name=tz.key,
            )
            if evaluate_custom_rules
            else None
        )
        return {
            "valid": len(errors) == 0,
            "has_errors": len(errors) > 0,
            "has_warnings": len(warnings) > 0,
            "errors": errors,
            "warnings": warnings,
            "duration_minutes": duration_minutes,
            "rule_evaluation": rule_eval,
        }

    person = db.session.get(Personnel, personnel_id)
    if not person:
        errors.append(
            {
                "code": "personnel_not_found",
                "severity": "error",
                "message": "Membrul de personal selectat nu există.",
            }
        )
        return {
            "valid": False,
            "has_errors": True,
            "has_warnings": len(warnings) > 0,
            "errors": errors,
            "warnings": warnings,
            "duration_minutes": duration_minutes,
        }

    # Employment status checks
    if person.employment_status == "inactive":
        errors.append(
            {
                "code": "personnel_inactive",
                "severity": "error",
                "message": f"{person.full_name} are statusul Inactiv și nu poate fi planificat în ture.",
            }
        )
    elif person.employment_status in {"on_leave", "temporarily_unavailable"}:
        status_label = "În concediu" if person.employment_status == "on_leave" else "Indisponibil temporar"
        warnings.append(
            {
                "code": "personnel_status_unavailable",
                "severity": "warning",
                "message": f"{person.full_name} are statusul curent „{status_label}”.",
            }
        )

    # Check approved availability records covering start or end local date
    local_start_date = start_utc.astimezone(tz).date()
    local_end_date = (end_utc - timedelta(seconds=1)).astimezone(tz).date()
    unavail_rows = (
        PersonnelAvailability.query.filter(
            PersonnelAvailability.personnel_id == personnel_id,
            PersonnelAvailability.status == "approved",
            PersonnelAvailability.availability_type.in_(NON_AVAILABLE_TYPES),
            PersonnelAvailability.start_date <= local_end_date,
            PersonnelAvailability.end_date >= local_start_date,
        ).all()
    )
    for av in unavail_rows:
        av_label = AVAILABILITY_LABELS_RO.get(av.availability_type, av.availability_type)
        warnings.append(
            {
                "code": "personnel_unavailable",
                "severity": "warning",
                "message": (
                    f"{person.full_name} este înregistrat indisponibil ({av_label}) "
                    f"în perioada {av.start_date.strftime('%d.%m.%Y')} – {av.end_date.strftime('%d.%m.%Y')}."
                ),
                "meta": {"availability_id": av.id, "type": av.availability_type},
            }
        )

    # Query existing non-cancelled shifts for this person around the week/window
    week_start_date = shift_date - timedelta(days=shift_date.weekday())
    week_end_date = week_start_date + timedelta(days=6)
    search_start = min(start_utc - timedelta(hours=min_rest_hours + 24), datetime.combine(week_start_date, time.min, tzinfo=tz).astimezone(timezone.utc) - timedelta(days=1))
    search_end = max(end_utc + timedelta(hours=min_rest_hours + 24), datetime.combine(week_end_date, time.max, tzinfo=tz).astimezone(timezone.utc) + timedelta(days=1))

    q = Shift.query.filter(
        Shift.personnel_id == personnel_id,
        Shift.status != "cancelled",
        Shift.end_datetime >= search_start,
        Shift.start_datetime <= search_end,
    )
    if exclude_shift_id is not None:
        q = q.filter(Shift.id != exclude_shift_id)

    existing_shifts = q.order_by(Shift.start_datetime.asc()).all()

    weekly_minutes = duration_minutes

    for ex in existing_shifts:
        ex_s = _ensure_utc(ex.start_datetime)
        ex_e = _ensure_utc(ex.end_datetime)
        ex_local_s = ex_s.astimezone(tz)
        ex_local_e = ex_e.astimezone(tz)

        # 1. Exact overlap check (strictly forbidden!)
        if ex_s < end_utc and ex_e > start_utc:
            errors.append(
                {
                    "code": "overlap",
                    "severity": "error",
                    "message": (
                        f"Suprapunere tură pentru {person.full_name}: există deja o tură în intervalul "
                        f"{ex_local_s.strftime('%d.%m.%Y %H:%M')} – {ex_local_e.strftime('%d.%m.%Y %H:%M')}."
                    ),
                    "meta": {"conflicting_shift_id": ex.id},
                }
            )
            continue

        # 2. Rest interval before this shift
        if ex_e <= start_utc:
            gap_hours = (start_utc - ex_e).total_seconds() / 3600.0
            if gap_hours < min_rest_hours:
                warnings.append(
                    {
                        "code": "insufficient_rest",
                        "severity": "warning",
                        "message": (
                            f"Interval de odihnă insuficient ({gap_hours:.1f}h < {min_rest_hours:.0f}h) "
                            f"după tura încheiată la {ex_local_e.strftime('%d.%m.%Y %H:%M')}."
                        ),
                        "meta": {"gap_hours": round(gap_hours, 2), "min_rest_hours": min_rest_hours, "adjacent_shift_id": ex.id},
                    }
                )

        # 3. Rest interval after this shift
        if ex_s >= end_utc:
            gap_hours = (ex_s - end_utc).total_seconds() / 3600.0
            if gap_hours < min_rest_hours:
                warnings.append(
                    {
                        "code": "insufficient_rest",
                        "severity": "warning",
                        "message": (
                            f"Interval de odihnă insuficient ({gap_hours:.1f}h < {min_rest_hours:.0f}h) "
                            f"înainte de tura care începe la {ex_local_s.strftime('%d.%m.%Y %H:%M')}."
                        ),
                        "meta": {"gap_hours": round(gap_hours, 2), "min_rest_hours": min_rest_hours, "adjacent_shift_id": ex.id},
                    }
                )

        # 4. Accumulate weekly hours for same ISO week (Mon-Sun)
        if week_start_date <= ex.shift_date <= week_end_date:
            weekly_minutes += ex.duration_minutes

    weekly_hours = weekly_minutes / 60.0
    if weekly_hours > max_weekly_hours:
        warnings.append(
            {
                "code": "max_weekly_hours",
                "severity": "warning",
                "message": (
                    f"Totalul săptămânal pentru {person.full_name} ({weekly_hours:.1f}h) "
                    f"depășește limita configurată de {max_weekly_hours:.0f}h/săptămână."
                ),
                "meta": {"weekly_hours": round(weekly_hours, 2), "limit_hours": max_weekly_hours},
            }
        )

    rule_eval = (
        _attach_custom_rule_evaluation(
            errors=errors,
            warnings=warnings,
            personnel_id=personnel_id,
            shift_date=shift_date,
            start_utc=start_utc,
            end_utc=end_utc,
            shift_type_id=shift_type_id,
            team_id=team_id,
            department_id=department_id,
            exclude_shift_id=exclude_shift_id,
            operation_type=operation_type,
            tz_name=tz.key,
        )
        if evaluate_custom_rules
        else None
    )

    return {
        "valid": len(errors) == 0,
        "has_errors": len(errors) > 0,
        "has_warnings": len(warnings) > 0,
        "errors": errors,
        "warnings": warnings,
        "duration_minutes": duration_minutes,
        "rule_evaluation": rule_eval,
    }


def analyze_schedule_range(
    start_date: date,
    end_date: date,
    team_id: int | None = None,
    department_id: int | None = None,
    tz_name: str | None = None,
) -> dict:
    """Analyze a date range for conflicts, unassigned shifts, unscheduled personnel, and understaffed teams."""
    tz = ZoneInfo(tz_name or get_setting("timezone", "Europe/Bucharest"))
    min_rest_hours = float(get_setting("min_rest_hours", 12))
    max_shift_hours = float(get_setting("max_shift_hours", 12))
    max_weekly_hours = float(get_setting("max_weekly_hours", 48))

    q = Shift.query.filter(
        Shift.status != "cancelled",
        Shift.shift_date >= start_date,
        Shift.shift_date <= end_date,
    )
    if team_id:
        q = q.filter(Shift.team_id == team_id)
    if department_id:
        q = q.filter(Shift.department_id == department_id)

    shifts = q.order_by(Shift.start_datetime.asc()).all()

    unassigned_shifts: list[dict] = []
    conflicts: list[dict] = []
    by_person: dict[int, list[Shift]] = {}
    team_day_counts: dict[tuple[int, date], int] = {}

    for s in shifts:
        if s.personnel_id is None:
            unassigned_shifts.append(s.to_dict(tz_name=tz.key))
        else:
            by_person.setdefault(s.personnel_id, []).append(s)
        if s.team_id:
            key = (s.team_id, s.shift_date)
            team_day_counts[key] = team_day_counts.get(key, 0) + (1 if s.personnel_id else 0)

    # Load approved unavailabilities in range
    unavail_map: dict[int, list[PersonnelAvailability]] = {}
    av_rows = PersonnelAvailability.query.filter(
        PersonnelAvailability.status == "approved",
        PersonnelAvailability.availability_type.in_(NON_AVAILABLE_TYPES),
        PersonnelAvailability.start_date <= end_date,
        PersonnelAvailability.end_date >= start_date,
    ).all()
    for av in av_rows:
        unavail_map.setdefault(av.personnel_id, []).append(av)

    # Detect per-officer conflicts
    for pid, p_shifts in by_person.items():
        p_shifts.sort(key=lambda x: _ensure_utc(x.start_datetime))
        person = p_shifts[0].personnel
        pname = person.full_name if person else f"ID #{pid}"
        weekly_totals: dict[tuple[int, int], int] = {}

        for idx, s in enumerate(p_shifts):
            s_start = _ensure_utc(s.start_datetime)
            s_end = _ensure_utc(s.end_datetime)
            dur_h = s.duration_minutes / 60.0

            if dur_h > max_shift_hours:
                conflicts.append(
                    {
                        "type": "max_shift_hours",
                        "severity": "warning",
                        "shift_id": s.id,
                        "personnel_id": pid,
                        "personnel_name": pname,
                        "date": s.shift_date.isoformat(),
                        "message": f"Tură de {dur_h:.1f}h (limită {max_shift_hours:.0f}h) – {pname}.",
                    }
                )

            # Availability conflict
            for av in unavail_map.get(pid, []):
                if av.start_date <= s.shift_date <= av.end_date:
                    av_label = AVAILABILITY_LABELS_RO.get(av.availability_type, av.availability_type)
                    conflicts.append(
                        {
                            "type": "personnel_unavailable",
                            "severity": "warning",
                            "shift_id": s.id,
                            "personnel_id": pid,
                            "personnel_name": pname,
                            "date": s.shift_date.isoformat(),
                            "message": f"{pname} este planificat în timpul unei indisponibilități ({av_label}).",
                        }
                    )

            # Pairwise overlap & rest check with next shift
            if idx + 1 < len(p_shifts):
                nxt = p_shifts[idx + 1]
                n_start = _ensure_utc(nxt.start_datetime)
                if n_start < s_end:
                    conflicts.append(
                        {
                            "type": "overlap",
                            "severity": "error",
                            "shift_id": s.id,
                            "related_shift_id": nxt.id,
                            "personnel_id": pid,
                            "personnel_name": pname,
                            "date": s.shift_date.isoformat(),
                            "message": f"Suprapunere de ture pentru {pname} pe {s.shift_date.strftime('%d.%m.%Y')}.",
                        }
                    )
                else:
                    gap_h = (n_start - s_end).total_seconds() / 3600.0
                    if gap_h < min_rest_hours:
                        conflicts.append(
                            {
                                "type": "insufficient_rest",
                                "severity": "warning",
                                "shift_id": nxt.id,
                                "related_shift_id": s.id,
                                "personnel_id": pid,
                                "personnel_name": pname,
                                "date": nxt.shift_date.isoformat(),
                                "message": f"Odihnă insuficientă ({gap_h:.1f}h < {min_rest_hours:.0f}h) pentru {pname}.",
                            }
                        )

            iso_year, iso_week, _ = s.shift_date.isocalendar()
            weekly_totals[(iso_year, iso_week)] = weekly_totals.get((iso_year, iso_week), 0) + s.duration_minutes

        for (iy, iw), mins in weekly_totals.items():
            hrs = mins / 60.0
            if hrs > max_weekly_hours:
                conflicts.append(
                    {
                        "type": "max_weekly_hours",
                        "severity": "warning",
                        "shift_id": p_shifts[0].id,
                        "personnel_id": pid,
                        "personnel_name": pname,
                        "date": start_date.isoformat(),
                        "message": f"{pname} are {hrs:.1f}h în săptămâna {iw}/{iy} (limită {max_weekly_hours:.0f}h).",
                    }
                )

    # Identify active personnel without assigned shifts in range
    pq = Personnel.query.filter(Personnel.employment_status == "active")
    if team_id:
        pq = pq.filter(Personnel.team_id == team_id)
    if department_id:
        pq = pq.filter(Personnel.department_id == department_id)
    active_people = pq.order_by(Personnel.last_name.asc(), Personnel.first_name.asc()).all()
    unscheduled_personnel = [
        {
            "id": p.id,
            "full_name": p.full_name,
            "rank": p.rank,
            "badge_number": p.badge_number,
            "team_id": p.team_id,
            "team_name": p.team.name if p.team else None,
        }
        for p in active_people
        if p.id not in by_person
    ]

    # Identify understaffed teams per day (cap span at 31 days to stay fast)
    tq = Team.query.filter(Team.is_active == True)  # noqa: E712
    if team_id:
        tq = tq.filter(Team.id == team_id)
    if department_id:
        tq = tq.filter(Team.department_id == department_id)
    active_teams = tq.all()

    understaffed_teams: list[dict] = []
    span_days = min((end_date - start_date).days + 1, 31)
    for offset in range(span_days):
        cur_day = start_date + timedelta(days=offset)
        for t in active_teams:
            if t.min_staff_per_shift <= 0:
                continue
            assigned = team_day_counts.get((t.id, cur_day), 0)
            if assigned < t.min_staff_per_shift:
                understaffed_teams.append(
                    {
                        "date": cur_day.isoformat(),
                        "team_id": t.id,
                        "team_name": t.name,
                        "team_color": t.color,
                        "assigned_count": assigned,
                        "min_staff_per_shift": t.min_staff_per_shift,
                        "deficit": t.min_staff_per_shift - assigned,
                    }
                )

    return {
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "conflicts": conflicts,
        "conflict_count": len(conflicts),
        "unassigned_shifts": unassigned_shifts,
        "unassigned_count": len(unassigned_shifts),
        "unscheduled_personnel": unscheduled_personnel,
        "unscheduled_count": len(unscheduled_personnel),
        "understaffed_teams": understaffed_teams,
        "understaffed_count": len(understaffed_teams),
        "conflicting_shift_ids": sorted({c["shift_id"] for c in conflicts if c.get("shift_id")}),
    }
