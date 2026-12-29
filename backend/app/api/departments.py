from flask import Blueprint, jsonify, request
from sqlalchemy import or_

from app.extensions import db
from app.models.organization import Department
from app.security.rbac import require_permission
from app.services.audit import log_audit

departments_bp = Blueprint("departments", __name__, url_prefix="/api/v1/departments")


@departments_bp.get("")
@require_permission("departments.view", "personnel.view", "schedules.view", any_of=True)
def list_departments():
    search = (request.args.get("search") or "").strip()
    active_only = request.args.get("active_only") == "true"

    q = Department.query
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                Department.name.ilike(like),
                Department.code.ilike(like),
                Department.head_name.ilike(like),
            )
        )
    if active_only:
        q = q.filter(Department.is_active == True)  # noqa: E712

    items = q.order_by(Department.name.asc()).all()
    return jsonify({"items": [d.to_dict() for d in items]})


@departments_bp.post("")
@require_permission("departments.manage")
def create_department():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    code = (data.get("code") or "").strip().upper()
    if len(name) < 2 or len(code) < 2:
        return jsonify({"error": "Denumirea și codul departamentului sunt obligatorii."}), 400
    if Department.query.filter(or_(Department.name == name, Department.code == code)).first():
        return jsonify({"error": "Există deja un departament cu această denumire sau cod."}), 409

    dept = Department(
        name=name,
        code=code,
        description=(data.get("description") or "").strip(),
        head_name=(data.get("head_name") or "").strip(),
        location=(data.get("location") or "").strip(),
        is_active=bool(data.get("is_active", True)),
    )
    db.session.add(dept)
    db.session.flush()
    log_audit(
        action_type="department.create",
        entity_type="department",
        entity_id=dept.id,
        entity_label=dept.name,
        new_value=dept.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Departament creat.", "item": dept.to_dict()}), 201


@departments_bp.put("/<int:dept_id>")
@require_permission("departments.manage")
def update_department(dept_id: int):
    dept = db.session.get(Department, dept_id)
    if not dept:
        return jsonify({"error": "Departamentul nu a fost găsit."}), 404
    data = request.get_json(silent=True) or {}
    prev = dept.to_dict()

    if "name" in data:
        name = (data["name"] or "").strip()
        if len(name) < 2:
            return jsonify({"error": "Denumirea este obligatorie."}), 400
        if Department.query.filter(Department.name == name, Department.id != dept.id).first():
            return jsonify({"error": "Denumirea departamentului este deja folosită."}), 409
        dept.name = name

    if "code" in data:
        code = (data["code"] or "").strip().upper()
        if len(code) < 2:
            return jsonify({"error": "Codul este obligatoriu."}), 400
        if Department.query.filter(Department.code == code, Department.id != dept.id).first():
            return jsonify({"error": "Codul departamentului este deja folosit."}), 409
        dept.code = code

    if "description" in data:
        dept.description = (data["description"] or "").strip()
    if "head_name" in data:
        dept.head_name = (data["head_name"] or "").strip()
    if "location" in data:
        dept.location = (data["location"] or "").strip()
    if "is_active" in data:
        dept.is_active = bool(data["is_active"])

    log_audit(
        action_type="department.update",
        entity_type="department",
        entity_id=dept.id,
        entity_label=dept.name,
        previous_value=prev,
        new_value=dept.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Departament actualizat.", "item": dept.to_dict()})


@departments_bp.delete("/<int:dept_id>")
@require_permission("departments.manage")
def delete_department(dept_id: int):
    dept = db.session.get(Department, dept_id)
    if not dept:
        return jsonify({"error": "Departamentul nu a fost găsit."}), 404
    prev = dept.to_dict()
    db.session.delete(dept)
    log_audit(
        action_type="department.delete",
        entity_type="department",
        entity_id=dept_id,
        entity_label=prev["name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Departament șters."})
