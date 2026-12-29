from flask import Blueprint, jsonify, request
from sqlalchemy import or_

from app.extensions import db
from app.models.organization import Personnel, Team
from app.security.rbac import require_permission
from app.services.audit import log_audit

teams_bp = Blueprint("teams", __name__, url_prefix="/api/v1/teams")


@teams_bp.get("")
@require_permission("teams.view", "personnel.view", "schedules.view", any_of=True)
def list_teams():
    search = (request.args.get("search") or "").strip()
    department_id = request.args.get("department_id", type=int)
    active_only = request.args.get("active_only") == "true"

    q = Team.query
    if search:
        like = f"%{search}%"
        q = q.filter(or_(Team.name.ilike(like), Team.code.ilike(like)))
    if department_id:
        q = q.filter(Team.department_id == department_id)
    if active_only:
        q = q.filter(Team.is_active == True)  # noqa: E712

    items = q.order_by(Team.name.asc()).all()
    return jsonify({"items": [t.to_dict(include_members=True) for t in items]})


@teams_bp.post("")
@require_permission("teams.manage")
def create_team():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    code = (data.get("code") or "").strip().upper()
    if len(name) < 2 or len(code) < 2:
        return jsonify({"error": "Denumirea și codul echipei sunt obligatorii."}), 400
    if Team.query.filter_by(code=code).first():
        return jsonify({"error": "Există deja o echipă cu acest cod."}), 409

    team = Team(
        name=name,
        code=code,
        department_id=data.get("department_id") or None,
        leader_personnel_id=data.get("leader_personnel_id") or None,
        min_staff_per_shift=max(0, int(data.get("min_staff_per_shift", 2))),
        color=(data.get("color") or "#2878D0").strip()[:16],
        description=(data.get("description") or "").strip(),
        is_active=bool(data.get("is_active", True)),
    )
    db.session.add(team)
    db.session.flush()

    raw_member_ids = data.get("member_ids")
    assigned_member_ids: list[int] = []
    if isinstance(raw_member_ids, list) and raw_member_ids:
        parsed_ids = []
        for mid in raw_member_ids:
            try:
                parsed_ids.append(int(mid))
            except (TypeError, ValueError):
                continue
        if parsed_ids:
            members = Personnel.query.filter(Personnel.id.in_(parsed_ids)).all()
            for person in members:
                person.team_id = team.id
                if team.department_id and not person.department_id:
                    person.department_id = team.department_id
                assigned_member_ids.append(person.id)
            db.session.flush()

    team_dict = team.to_dict()
    audit_payload = {**team_dict, **({"assigned_member_ids": assigned_member_ids} if assigned_member_ids else {})}
    log_audit(
        action_type="team.create",
        entity_type="team",
        entity_id=team.id,
        entity_label=team.name,
        new_value=audit_payload,
    )
    db.session.commit()
    return (
        jsonify(
            {
                "message": (
                    f"Grupă creată cu {len(assigned_member_ids)} membri alocați."
                    if assigned_member_ids
                    else "Echipă creată."
                ),
                "item": team.to_dict(include_members=True),
                "assigned_count": len(assigned_member_ids),
            }
        ),
        201,
    )


@teams_bp.put("/<int:team_id>")
@require_permission("teams.manage")
def update_team(team_id: int):
    team = db.session.get(Team, team_id)
    if not team:
        return jsonify({"error": "Echipa nu a fost găsită."}), 404
    data = request.get_json(silent=True) or {}
    prev = team.to_dict()

    if "name" in data:
        name = (data["name"] or "").strip()
        if len(name) < 2:
            return jsonify({"error": "Denumirea echipei este obligatorie."}), 400
        team.name = name

    if "code" in data:
        code = (data["code"] or "").strip().upper()
        if len(code) < 2:
            return jsonify({"error": "Codul echipei este obligatoriu."}), 400
        if Team.query.filter(Team.code == code, Team.id != team.id).first():
            return jsonify({"error": "Codul echipei este deja utilizat."}), 409
        team.code = code

    if "department_id" in data:
        team.department_id = data["department_id"] or None
    if "leader_personnel_id" in data:
        team.leader_personnel_id = data["leader_personnel_id"] or None
    if "min_staff_per_shift" in data:
        team.min_staff_per_shift = max(0, int(data["min_staff_per_shift"]))
    if "color" in data:
        team.color = (data["color"] or "#2878D0").strip()[:16]
    if "description" in data:
        team.description = (data["description"] or "").strip()
    if "is_active" in data:
        team.is_active = bool(data["is_active"])

    updated_member_ids: list[int] | None = None
    if "member_ids" in data and isinstance(data["member_ids"], list):
        target_ids: set[int] = set()
        for mid in data["member_ids"]:
            try:
                target_ids.add(int(mid))
            except (TypeError, ValueError):
                continue
        # Remove members no longer in target_ids
        for current_member in team.members.all():
            if current_member.id not in target_ids:
                current_member.team_id = None
        # Assign all target_ids to this team
        if target_ids:
            selected_members = Personnel.query.filter(Personnel.id.in_(target_ids)).all()
            for person in selected_members:
                person.team_id = team.id
                if team.department_id and not person.department_id:
                    person.department_id = team.department_id
        db.session.flush()
        updated_member_ids = sorted(target_ids)

    new_dict = team.to_dict()
    audit_new = {
        **new_dict,
        **({"member_ids": updated_member_ids} if updated_member_ids is not None else {}),
    }
    log_audit(
        action_type="team.update",
        entity_type="team",
        entity_id=team.id,
        entity_label=team.name,
        previous_value=prev,
        new_value=audit_new,
    )
    db.session.commit()
    return jsonify({"message": "Echipă actualizată.", "item": team.to_dict(include_members=True)})


@teams_bp.delete("/<int:team_id>")
@require_permission("teams.manage")
def delete_team(team_id: int):
    team = db.session.get(Team, team_id)
    if not team:
        return jsonify({"error": "Echipa nu a fost găsită."}), 404
    prev = team.to_dict()
    db.session.delete(team)
    log_audit(
        action_type="team.delete",
        entity_type="team",
        entity_id=team_id,
        entity_label=prev["name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": "Echipă ștearsă."})
