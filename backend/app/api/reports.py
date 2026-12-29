import json
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from flask import Blueprint, Response, jsonify, request

from app.extensions import db
from app.security.rbac import require_permission
from app.services.audit import log_audit
from app.services.reports import (
    export_report_csv,
    export_report_excel,
    export_report_pdf,
    export_personnel_schedule_pdf as build_personnel_schedule_pdf,
    export_monthly_roster_pdf as build_monthly_roster_pdf,
    generate_report_data,
)
from app.services.settings_helper import get_setting

reports_bp = Blueprint("reports", __name__, url_prefix="/api/v1/reports")


def _parse_report_params():
    tz = ZoneInfo(get_setting("timezone", "Europe/Bucharest"))
    today = datetime.now(tz).date()
    week_start = today - timedelta(days=today.weekday())

    report_type = (request.args.get("type") or "weekly_schedule").strip()
    start_str = request.args.get("start_date")
    end_str = request.args.get("end_date")

    if start_str:
        start_d = date.fromisoformat(start_str[:10])
    else:
        start_d = today if report_type == "daily_schedule" else (today.replace(day=1) if report_type == "monthly_schedule" else week_start)

    if end_str:
        end_d = date.fromisoformat(end_str[:10])
    else:
        if report_type == "daily_schedule":
            end_d = start_d
        elif report_type == "monthly_schedule":
            nxt = (start_d.replace(day=28) + timedelta(days=4)).replace(day=1)
            end_d = nxt - timedelta(days=1)
        else:
            end_d = start_d + timedelta(days=6)

    return (
        report_type,
        start_d,
        end_d,
        request.args.get("department_id", type=int),
        request.args.get("team_id", type=int),
        request.args.get("personnel_id", type=int),
    )


@reports_bp.get("/preview")
@require_permission("reports.view")
def preview_report():
    try:
        rtype, start_d, end_d, dept_id, team_id, person_id = _parse_report_params()
        data = generate_report_data(rtype, start_d, end_d, dept_id, team_id, person_id)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(data)


@reports_bp.get("/export")
@require_permission("reports.view")
def export_report():
    fmt = (request.args.get("format") or "pdf").strip().lower()
    if fmt not in {"pdf", "xlsx", "csv"}:
        return jsonify({"error": "Format de export invalid. Alegeți pdf, xlsx sau csv."}), 400

    try:
        rtype, start_d, end_d, dept_id, team_id, person_id = _parse_report_params()
        data = generate_report_data(rtype, start_d, end_d, dept_id, team_id, person_id)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    filename_base = f"raport_{rtype}_{start_d.strftime('%Y%m%d')}_{end_d.strftime('%Y%m%d')}"
    log_audit(
        action_type=f"report.export_{fmt}",
        entity_type="report",
        entity_label=f"{data['title']} ({data['period']})",
        new_value={"report_type": rtype, "format": fmt, "period": data["period"]},
    )
    db.session.commit()

    if fmt == "pdf":
        content = export_report_pdf(data)
        return Response(
            content,
            mimetype="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.pdf"'},
        )
    if fmt == "xlsx":
        content = export_report_excel(data)
        return Response(
            content,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.xlsx"'},
        )
    content = export_report_csv(data)
    return Response(
        content,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename_base}.csv"'},
    )


@reports_bp.get("/personnel-schedule-pdf")
@require_permission("reports.view")
def export_personnel_schedule():
    try:
        _, start_d, end_d, dept_id, team_id, person_id = _parse_report_params()
        content = build_personnel_schedule_pdf(start_d, end_d, dept_id, team_id, person_id)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    log_audit(
        action_type="report.export_personnel_schedule_pdf",
        entity_type="report",
        entity_label=f"Program ture personal ({start_d.isoformat()} – {end_d.isoformat()})",
        new_value={
            "format": "pdf",
            "report_type": "personnel_schedule",
            "start_date": start_d.isoformat(),
            "end_date": end_d.isoformat(),
            "department_id": dept_id,
            "team_id": team_id,
            "personnel_id": person_id,
        },
    )
    db.session.commit()

    filename = f"program_ture_personal_{start_d.strftime('%Y%m%d')}_{end_d.strftime('%Y%m%d')}.pdf"
    return Response(
        content,
        mimetype="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@reports_bp.get("/monthly-roster-pdf")
@require_permission("reports.view", "schedules.view", any_of=True)
def export_monthly_roster():
    tz = ZoneInfo(get_setting("timezone", "Europe/Bucharest"))
    today = datetime.now(tz).date()
    try:
        start_d = date.fromisoformat(request.args.get("start_date", today.replace(day=1).isoformat())[:10])
        end_d = date.fromisoformat(request.args.get("end_date", today.isoformat())[:10])
        department_id = request.args.get("department_id", type=int)
        team_id = request.args.get("team_id", type=int)
        raw_columns = request.args.get("columns")
        column_preferences = json.loads(raw_columns) if raw_columns else None
        content = build_monthly_roster_pdf(start_d, end_d, department_id, team_id, column_preferences)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    log_audit(
        action_type="report.export_monthly_roster_pdf",
        entity_type="report",
        entity_label=f"Grafic lunar de serviciu ({start_d.isoformat()} – {end_d.isoformat()})",
        new_value={
            "format": "pdf",
            "report_type": "monthly_roster",
            "start_date": start_d.isoformat(),
            "end_date": end_d.isoformat(),
            "department_id": department_id,
            "team_id": team_id,
        },
    )
    db.session.commit()

    filename = f"grafic_lunar_{start_d.strftime('%Y%m')}.pdf"
    return Response(
        content,
        mimetype="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
