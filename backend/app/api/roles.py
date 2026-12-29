import re
from flask import Blueprint, jsonify, request

from app.extensions import db
from app.models.auth import Permission, Role
from app.security.rbac import require_permission
from app.services.audit import log_audit

roles_bp = Blueprint("roles", __name__, url_prefix="/api/v1/roles")


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    return slug[:70] or "custom_role"


@roles_bp.get("")
@require_permission("roles.view", "users.view", any_of=True)
def list_roles():
    roles = Role.query.order_by(Role.priority.desc(), Role.name.asc()).all()
    return jsonify({"items": [r.to_dict(include_permissions=True) for r in roles]})


@roles_bp.get("/permissions")
@require_permission("roles.view", "users.view", any_of=True)
def list_permissions():
    perms = Permission.query.order_by(Permission.module.asc(), Permission.code.asc()).all()
    grouped: dict[str, list[dict]] = {}
    for p in perms:
        grouped.setdefault(p.module, []).append(p.to_dict())
    return jsonify({"items": [p.to_dict() for p in perms], "grouped": grouped})


@roles_bp.post("")
@require_permission("roles.manage")
def create_role():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    description = (data.get("description") or "").strip()
    priority = int(data.get("priority", 30))
    perm_codes = data.get("permissions") or []

    if len(name) < 2:
        return jsonify({"error": "Denumirea rolului este obligatorie."}), 400
    if Role.query.filter_by(name=name).first():
        return jsonify({"error": "Există deja un rol cu această denumire."}), 409

    slug = _slugify(name)
    if Role.query.filter_by(slug=slug).first():
        slug = f"{slug}_{Role.query.count() + 1}"

    perms = Permission.query.filter(Permission.code.in_(perm_codes)).all() if perm_codes else []
    role = Role(
        name=name,
        slug=slug,
        description=description,
        is_system=False,
        priority=min(max(priority, 1), 95),
        permissions=perms,
    )
    db.session.add(role)
    db.session.flush()

    log_audit(
        action_type="role.create",
        entity_type="role",
        entity_id=role.id,
        entity_label=role.name,
        new_value=role.to_dict(include_permissions=True),
    )
    db.session.commit()
    return jsonify({"message": "Rol creat cu succes.", "item": role.to_dict(include_permissions=True)}), 201


@roles_bp.put("/<int:role_id>")
@require_permission("roles.manage")
def update_role(role_id: int):
    role = db.session.get(Role, role_id)
    if not role:
        return jsonify({"error": "Rolul nu a fost găsit."}), 404

    data = request.get_json(silent=True) or {}
    prev = role.to_dict(include_permissions=True)

    if role.slug == "super_admin":
        # Super Administrator always retains full permissions
        if "description" in data:
            role.description = (data["description"] or "").strip()
        db.session.commit()
        return jsonify(
            {
                "message": "Rolul Super Administrator păstrează întotdeauna toate permisiunile.",
                "item": role.to_dict(include_permissions=True),
            }
        )

    if "name" in data and not role.is_system:
        name = (data["name"] or "").strip()
        if len(name) < 2:
            return jsonify({"error": "Denumirea rolului este prea scurtă."}), 400
        if Role.query.filter(Role.name == name, Role.id != role.id).first():
            return jsonify({"error": "Există deja un rol cu această denumire."}), 409
        role.name = name

    if "description" in data:
        role.description = (data["description"] or "").strip()

    if "priority" in data and not role.is_system:
        role.priority = min(max(int(data["priority"]), 1), 95)

    if "permissions" in data and isinstance(data["permissions"], list):
        perms = Permission.query.filter(Permission.code.in_(data["permissions"])).all()
        role.permissions = perms

    log_audit(
        action_type="role.update",
        entity_type="role",
        entity_id=role.id,
        entity_label=role.name,
        previous_value=prev,
        new_value=role.to_dict(include_permissions=True),
    )
    db.session.commit()
    return jsonify({"message": "Permisiunile rolului au fost actualizate.", "item": role.to_dict(include_permissions=True)})


@roles_bp.delete("/<int:role_id>")
@require_permission("roles.manage")
def delete_role(role_id: int):
    role = db.session.get(Role, role_id)
    if not role:
        return jsonify({"error": "Rolul nu a fost găsit."}), 404
    if role.is_system:
        return jsonify({"error": "Rolurile implicite de sistem nu pot fi șterse."}), 400
    if role.users.count() > 0:
        return jsonify({"error": "Nu puteți șterge un rol asignat unor utilizatori activi."}), 409

    prev = role.to_dict(include_permissions=True)
    db.session.delete(role)
    log_audit(
        action_type="role.delete",
        entity_type="role",
        entity_id=role_id,
        entity_label=prev["name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Rol șters cu succes."})
