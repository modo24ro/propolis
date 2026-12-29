from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from flask import Blueprint, g, jsonify

from app.models.organization import Personnel, PersonnelAvailability, Team
from app.models.scheduling import Shift, ShiftType
from app.models.system import AuditLog
from app.security.rbac import require_permission
from app.services.scheduling import NON_AVAILABLE_TYPES, analyze_schedule_range
from app.services.settings_helper import get_setting

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api/v1/dashboard")


@dashboard_bp.get("/overview")
@require_permission("dashboard.view")
def dashboard_overview():
    user = g.current_user
    tz_name = get_setting("timezone", "Europe/Bucharest")
    tz = ZoneInfo(tz_name)
    now_local = datetime.now(tz)
    now_utc = now_local.astimezone(timezone.utc)
    today = now_local.date()
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)

    can_personnel = user.has_permission("personnel.view")
    can_schedules = user.has_permission("schedules.view")
    can_audit = user.has_permission("audit.view")

    kpis = {
        "total_personnel": 0,
        "active_personnel": 0,
        "inactive_personnel": 0,
        "scheduled_now": 0,
        "unavailable_personnel": 0,
        "shifts_today": 0,
        "unassigned_shifts": 0,
        "scheduling_conflicts": 0,
    }

    team_distribution = []
    availability_summary = []

    if can_personnel:
        all_p = Personnel.query.all()
        kpis["total_personnel"] = len(all_p)
        kpis["active_personnel"] = sum(1 for p in all_p if p.employment_status == "active")
        kpis["inactive_personnel"] = sum(1 for p in all_p if p.employment_status == "inactive")
        status_unavail_ids = {p.id for p in all_p if p.employment_status in {"on_leave", "temporarily_unavailable"}}

        today_av = PersonnelAvailability.query.filter(
            PersonnelAvailability.status == "approved",
            PersonnelAvailability.availability_type.in_(NON_AVAILABLE_TYPES),
            PersonnelAvailability.start_date <= today,
            PersonnelAvailability.end_date >= today,
        ).all()
        for av in today_av:
            status_unavail_ids.add(av.personnel_id)
        kpis["unavailable_personnel"] = len(status_unavail_ids)

        upcoming_av = (
            PersonnelAvailability.query.filter(
                PersonnelAvailability.status.in_(["approved", "pending"]),
                PersonnelAvailability.end_date >= today,
            )
            .order_by(PersonnelAvailability.start_date.asc())
            .limit(8)
            .all()
        )
        availability_summary = [a.to_dict() for a in upcoming_av]

        teams = Team.query.filter_by(is_active=True).order_by(Team.name.asc()).all()
        for t in teams:
            team_distribution.append(
                {
                    "id": t.id,
                    "name": t.name,
                    "code": t.code,
                    "color": t.color,
                    "total": t.members.count(),
                    "active": t.members.filter_by(employment_status="active").count(),
                    "min_staff": t.min_staff_per_shift,
                }
            )

    today_schedule = []
    upcoming_shifts = []
    weekly_overview = []
    shift_distribution = []
    recent_conflicts = []

    if can_schedules:
        today_shifts = (
            Shift.query.filter(
                Shift.status != "cancelled",
                Shift.shift_date == today,
            )
            .order_by(Shift.start_datetime.asc())
            .all()
        )
        kpis["shifts_today"] = len(today_shifts)
        today_schedule = [s.to_dict(tz_name=tz_name) for s in today_shifts]

        # Personnel currently on duty right now OR scheduled today
        active_now_shifts = Shift.query.filter(
            Shift.status != "cancelled",
            Shift.personnel_id.isnot(None),
            Shift.start_datetime <= now_utc,
            Shift.end_datetime >= now_utc,
        ).all()
        scheduled_today_ids = {s.personnel_id for s in today_shifts if s.personnel_id}
        scheduled_now_ids = {s.personnel_id for s in active_now_shifts if s.personnel_id}
        kpis["scheduled_now"] = len(scheduled_now_ids) if scheduled_now_ids else len(scheduled_today_ids)
        kpis["scheduled_today_unique"] = len(scheduled_today_ids)

        week_shifts = (
            Shift.query.filter(
                Shift.status != "cancelled",
                Shift.shift_date >= week_start,
                Shift.shift_date <= week_end,
            )
            .order_by(Shift.start_datetime.asc())
            .all()
        )

        # Upcoming next 48h shifts
        up_rows = (
            Shift.query.filter(
                Shift.status != "cancelled",
                Shift.start_datetime >= now_utc,
                Shift.start_datetime <= now_utc + timedelta(days=3),
            )
            .order_by(Shift.start_datetime.asc())
            .limit(10)
            .all()
        )
        upcoming_shifts = [s.to_dict(tz_name=tz_name) for s in up_rows]

        analysis = analyze_schedule_range(week_start, week_end, tz_name=tz_name)
        kpis["unassigned_shifts"] = analysis["unassigned_count"]
        kpis["scheduling_conflicts"] = analysis["conflict_count"]
        recent_conflicts = analysis["conflicts"][:8]

        day_names_ro = ["Lun", "Mar", "Mie", "Joi", "Vin", "Sâm", "Dum"]
        for i in range(7):
            d = week_start + timedelta(days=i)
            day_s = [s for s in week_shifts if s.shift_date == d]
            weekly_overview.append(
                {
                    "date": d.isoformat(),
                    "label": f"{day_names_ro[i]} {d.strftime('%d.%m')}",
                    "total_shifts": len(day_s),
                    "assigned_shifts": sum(1 for s in day_s if s.personnel_id),
                    "unassigned_shifts": sum(1 for s in day_s if not s.personnel_id),
                    "total_hours": round(sum(s.duration_minutes for s in day_s) / 60.0, 1),
                }
            )

        st_map = {st.id: st for st in ShiftType.query.order_by(ShiftType.sort_order.asc()).all()}
        dist_counts: dict[int, int] = {}
        for s in week_shifts:
            dist_counts[s.shift_type_id] = dist_counts.get(s.shift_type_id, 0) + 1
        for st_id, st_obj in st_map.items():
            cnt = dist_counts.get(st_id, 0)
            if cnt > 0 or st_obj.is_active:
                shift_distribution.append(
                    {
                        "id": st_obj.id,
                        "name": st_obj.name,
                        "code": st_obj.code,
                        "color": st_obj.color,
                        "count": cnt,
                    }
                )

    recent_activity = []
    if can_audit:
        logs = AuditLog.query.order_by(AuditLog.created_at.desc()).limit(10).all()
        recent_activity = [a.to_dict() for a in logs]

    return jsonify(
        {
            "today": today.isoformat(),
            "week_start": week_start.isoformat(),
            "week_end": week_end.isoformat(),
            "kpis": kpis,
            "today_schedule": today_schedule,
            "upcoming_shifts": upcoming_shifts,
            "availability_summary": availability_summary,
            "weekly_overview": weekly_overview,
            "team_distribution": team_distribution,
            "shift_distribution": shift_distribution,
            "recent_conflicts": recent_conflicts,
            "recent_activity": recent_activity,
            "permissions_scope": {
                "personnel": can_personnel,
                "schedules": can_schedules,
                "audit": can_audit,
            },
        }
    )
