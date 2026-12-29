import csv
import io
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from flask import Blueprint, Response, jsonify, request
from sqlalchemy import or_

from app.models.system import AuditLog
from app.security.rbac import require_permission
from app.services.settings_helper import get_setting

audit_bp = Blueprint("audit", __name__, url_prefix="/api/v1/audit-logs")


def _build_audit_query():
    search = (request.args.get("search") or "").strip()
    action_type = (request.args.get("action_type") or "").strip()
    entity_type = (request.args.get("entity_type") or "").strip()
    username = (request.args.get("username") or "").strip()
    start_str = request.args.get("start_date")
    end_str = request.args.get("end_date")

    tz = ZoneInfo(get_setting("timezone", "Europe/Bucharest"))
    q = AuditLog.query

    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                AuditLog.action_type.ilike(like),
                AuditLog.entity_label.ilike(like),
                AuditLog.username_snapshot.ilike(like),
                AuditLog.ip_address.ilike(like),
            )
        )
    if action_type:
        q = q.filter(AuditLog.action_type == action_type)
    if entity_type:
        q = q.filter(AuditLog.entity_type == entity_type)
    if username:
        q = q.filter(AuditLog.username_snapshot.ilike(f"%{username}%"))
    if start_str:
        d = datetime.fromisoformat(start_str[:10]).date()
        q = q.filter(AuditLog.created_at >= datetime.combine(d, time.min, tzinfo=tz).astimezone(timezone.utc))
    if end_str:
        d = datetime.fromisoformat(end_str[:10]).date()
        q = q.filter(AuditLog.created_at <= datetime.combine(d, time.max, tzinfo=tz).astimezone(timezone.utc))

    return q.order_by(AuditLog.created_at.desc())


@audit_bp.get("")
@require_permission("audit.view")
def list_audit_logs():
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(100, max(10, request.args.get("per_page", 30, type=int)))

    q = _build_audit_query()
    total = q.count()
    items = q.offset((page - 1) * per_page).limit(per_page).all()

    entity_types = sorted({r[0] for r in AuditLog.query.with_entities(AuditLog.entity_type).distinct().all() if r[0]})
    action_types = sorted({r[0] for r in AuditLog.query.with_entities(AuditLog.action_type).distinct().all() if r[0]})

    return jsonify(
        {
            "items": [a.to_dict() for a in items],
            "total": total,
            "page": page,
            "per_page": per_page,
            "pages": (total + per_page - 1) // per_page,
            "entity_types": entity_types,
            "action_types": action_types,
        }
    )


@audit_bp.get("/export")
@require_permission("audit.view")
def export_audit_logs():
    tz = ZoneInfo(get_setting("timezone", "Europe/Bucharest"))
    rows = _build_audit_query().limit(5000).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Data / Ora", "Utilizator", "Acțiune", "Entitate", "ID Entitate", "Descriere", "Adresă IP"])
    for a in rows:
        dt = a.created_at
        if dt and dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        dt_str = dt.astimezone(tz).strftime("%d.%m.%Y %H:%M:%S") if dt else ""
        writer.writerow(
            [a.id, dt_str, a.username_snapshot, a.action_type, a.entity_type, a.entity_id or "", a.entity_label, a.ip_address or ""]
        )

    return Response(
        ("\ufeff" + buf.getvalue()).encode("utf-8"),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="jurnal_audit.csv"'},
    )
