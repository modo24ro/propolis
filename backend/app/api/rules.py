from datetime import date
from flask import Blueprint, g, jsonify, request
from sqlalchemy import desc, or_

from app.extensions import db
from app.models.rules import (
    SchedulingRule,
    SchedulingRuleExecution,
    SchedulingRuleOverride,
)
from app.security.rbac import require_permission
from app.services.audit import log_audit
from app.services.scheduling import parse_shift_window
from app.services.scheduling_rules_engine import (
    RULE_TEMPLATES,
    detect_static_rule_conflicts,
    evaluate_scheduling_rules,
    get_rule_metadata,
    refresh_all_rule_conflict_flags,
    summarize_actions,
    summarize_condition_tree,
    sync_rule_normalized_tables,
    validate_rule_definition,
)
from app.services.settings_helper import get_setting

rules_bp = Blueprint("rules", __name__, url_prefix="/api/v1/rules")


@rules_bp.get("/metadata")
@require_permission("rules.view")
def rules_metadata():
    return jsonify(get_rule_metadata())


@rules_bp.get("")
@require_permission("rules.view")
def list_rules():
    search = (request.args.get("search") or "").strip()
    category = (request.args.get("category") or "").strip()
    status = (request.args.get("status") or "").strip()
    severity = (request.args.get("severity") or "").strip().upper()
    sort_by = (request.args.get("sort_by") or "priority").strip()
    sort_dir = (request.args.get("sort_dir") or "asc").strip().lower()
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(100, max(5, request.args.get("per_page", 20, type=int)))

    q = SchedulingRule.query
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                SchedulingRule.name.ilike(like),
                SchedulingRule.description.ilike(like),
                SchedulingRule.category.ilike(like),
            )
        )
    if category:
        q = q.filter(SchedulingRule.category == category)
    if status in {"active", "inactive", "draft"}:
        q = q.filter(SchedulingRule.status == status)
    if severity in {"INFO", "WARNING", "RESTRICTED", "BLOCKING"}:
        q = q.filter(SchedulingRule.severity == severity)

    if sort_by == "name":
        order_col = SchedulingRule.name.desc() if sort_dir == "desc" else SchedulingRule.name.asc()
        q = q.order_by(order_col)
    elif sort_by == "last_executed_at":
        order_col = (
            SchedulingRule.last_executed_at.desc()
            if sort_dir == "desc"
            else SchedulingRule.last_executed_at.asc()
        )
        q = q.order_by(order_col, SchedulingRule.priority.asc())
    elif sort_by == "updated_at":
        order_col = (
            SchedulingRule.updated_at.desc()
            if sort_dir == "desc"
            else SchedulingRule.updated_at.asc()
        )
        q = q.order_by(order_col)
    else:
        if sort_dir == "desc":
            q = q.order_by(SchedulingRule.priority.desc(), SchedulingRule.sort_order.desc(), SchedulingRule.id.desc())
        else:
            q = q.order_by(SchedulingRule.priority.asc(), SchedulingRule.sort_order.asc(), SchedulingRule.id.asc())

    pagination = q.paginate(page=page, per_page=per_page, error_out=False)

    # Dashboard summary statistics
    total_rules = SchedulingRule.query.count()
    active_rules = SchedulingRule.query.filter_by(status="active").count()
    inactive_rules = SchedulingRule.query.filter(SchedulingRule.status.in_(["inactive", "draft"])).count()
    conflicting_rules = SchedulingRule.query.filter_by(has_conflict=True).count()

    # Count rules executed in the most recent non-simulation scheduling batch
    latest_exec = (
        SchedulingRuleExecution.query.filter_by(is_simulation=False)
        .order_by(desc(SchedulingRuleExecution.executed_at))
        .first()
    )
    executed_last_op = 0
    if latest_exec:
        from datetime import timedelta

        window_start = latest_exec.executed_at - timedelta(seconds=5)
        executed_last_op = (
            SchedulingRuleExecution.query.filter(
                SchedulingRuleExecution.is_simulation == False,  # noqa: E712
                SchedulingRuleExecution.executed_at >= window_start,
            ).count()
        )

    return jsonify(
        {
            "items": [r.to_dict(include_summary=True) for r in pagination.items],
            "total": pagination.total,
            "page": pagination.page,
            "pages": pagination.pages,
            "per_page": per_page,
            "stats": {
                "total": total_rules,
                "active": active_rules,
                "inactive": inactive_rules,
                "with_conflicts": conflicting_rules,
                "executed_last_operation": executed_last_op,
            },
        }
    )


@rules_bp.get("/<int:rule_id>")
@require_permission("rules.view")
def get_rule(rule_id: int):
    rule = db.session.get(SchedulingRule, rule_id)
    if not rule:
        return jsonify({"error": "Regula nu a fost găsită."}), 404
    return jsonify({"item": rule.to_dict(include_summary=True)})


@rules_bp.post("/validate-definition")
@require_permission("rules.view")
def validate_definition_endpoint():
    data = request.get_json(silent=True) or {}
    ok, errors = validate_rule_definition(data)
    exclude_id = data.get("exclude_rule_id")
    conflicts = detect_static_rule_conflicts(data, exclude_rule_id=exclude_id) if ok else []
    summary = {
        "conditions_summary": summarize_condition_tree(data.get("condition_tree")),
        "actions_summary": summarize_actions(data.get("then_actions") or [], data.get("else_actions") or []),
    }
    return jsonify(
        {
            "valid": ok,
            "errors": errors,
            "conflicts": conflicts,
            "has_conflicts": len(conflicts) > 0,
            "summary": summary,
        }
    )


@rules_bp.post("")
@require_permission("rules.create")
def create_rule():
    data = request.get_json(silent=True) or {}
    status = (data.get("status") or "draft").strip()
    if status == "active" and not g.current_user.has_permission("rules.activate"):
        status = "draft"
    data["status"] = status

    ok, errors = validate_rule_definition(data)
    if not ok:
        return jsonify({"error": errors[0], "errors": errors}), 400

    max_sort = db.session.query(db.func.coalesce(db.func.max(SchedulingRule.sort_order), 0)).scalar() or 0
    rule = SchedulingRule(
        name=data["name"].strip(),
        description=(data.get("description") or "").strip(),
        category=(data.get("category") or "general").strip(),
        priority=int(data.get("priority", 3)),
        sort_order=int(max_sort) + 1,
        status=status,
        severity=(data.get("severity") or "WARNING").strip().upper(),
        version=1,
        condition_tree=data["condition_tree"],
        then_actions=data["then_actions"],
        else_actions=data.get("else_actions") or [],
        created_by_id=g.current_user.id,
        updated_by_id=g.current_user.id,
    )
    db.session.add(rule)
    db.session.flush()
    sync_rule_normalized_tables(rule)
    refresh_all_rule_conflict_flags()

    rule_dict = rule.to_dict(include_summary=True)
    log_audit(
        action_type="rule.create",
        entity_type="scheduling_rule",
        entity_id=rule.id,
        entity_label=rule.name,
        new_value=rule_dict,
    )
    db.session.commit()
    return jsonify({"message": f"Regula „{rule.name}” a fost creată.", "item": rule_dict}), 201


@rules_bp.post("/from-template/<string:template_id>")
@require_permission("rules.create")
def create_from_template(template_id: str):
    tpl = next((t for t in RULE_TEMPLATES if t["id"] == template_id), None)
    if not tpl:
        return jsonify({"error": "Șablonul solicitat nu există."}), 404

    data = request.get_json(silent=True) or {}
    status = (data.get("status") or "draft").strip()
    if status == "active" and not g.current_user.has_permission("rules.activate"):
        status = "draft"

    max_sort = db.session.query(db.func.coalesce(db.func.max(SchedulingRule.sort_order), 0)).scalar() or 0
    rule = SchedulingRule(
        name=(data.get("name") or tpl["name"]).strip(),
        description=(data.get("description") or tpl["description"]).strip(),
        category=tpl["category"],
        priority=int(data.get("priority", tpl["priority"])),
        sort_order=int(max_sort) + 1,
        status=status,
        severity=tpl["severity"],
        version=1,
        condition_tree=tpl["condition_tree"],
        then_actions=tpl["then_actions"],
        else_actions=tpl.get("else_actions") or [],
        created_by_id=g.current_user.id,
        updated_by_id=g.current_user.id,
    )
    db.session.add(rule)
    db.session.flush()
    sync_rule_normalized_tables(rule)
    refresh_all_rule_conflict_flags()

    rule_dict = rule.to_dict(include_summary=True)
    log_audit(
        action_type="rule.create",
        entity_type="scheduling_rule",
        entity_id=rule.id,
        entity_label=f"{rule.name} (din șablon)",
        new_value=rule_dict,
    )
    db.session.commit()
    return jsonify({"message": f"Regula „{rule.name}” a fost creată din șablon.", "item": rule_dict}), 201


@rules_bp.put("/<int:rule_id>")
@require_permission("rules.edit")
def update_rule(rule_id: int):
    rule = db.session.get(SchedulingRule, rule_id)
    if not rule:
        return jsonify({"error": "Regula nu a fost găsită."}), 404

    data = request.get_json(silent=True) or {}
    prev = rule.to_dict(include_summary=True)

    merged = {
        "name": data.get("name", rule.name),
        "description": data.get("description", rule.description),
        "category": data.get("category", rule.category),
        "priority": data.get("priority", rule.priority),
        "status": data.get("status", rule.status),
        "severity": data.get("severity", rule.severity),
        "condition_tree": data.get("condition_tree", rule.condition_tree),
        "then_actions": data.get("then_actions", rule.then_actions),
        "else_actions": data.get("else_actions", rule.else_actions),
    }

    if merged["status"] != rule.status and not g.current_user.has_permission("rules.activate"):
        return jsonify({"error": "Nu aveți permisiunea de a modifica starea regulii (rules.activate)."}), 403

    ok, errors = validate_rule_definition(merged)
    if not ok:
        return jsonify({"error": errors[0], "errors": errors}), 400

    logic_changed = (
        merged["condition_tree"] != rule.condition_tree
        or merged["then_actions"] != rule.then_actions
        or merged["else_actions"] != rule.else_actions
        or merged["severity"] != rule.severity
    )

    rule.name = merged["name"].strip()
    rule.description = (merged["description"] or "").strip()
    rule.category = merged["category"].strip()
    rule.priority = int(merged["priority"])
    rule.status = merged["status"].strip()
    rule.severity = merged["severity"].strip().upper()
    rule.condition_tree = merged["condition_tree"]
    rule.then_actions = merged["then_actions"]
    rule.else_actions = merged["else_actions"] or []
    rule.updated_by_id = g.current_user.id
    if logic_changed:
        rule.version = (rule.version or 1) + 1

    db.session.flush()
    sync_rule_normalized_tables(rule)
    refresh_all_rule_conflict_flags()

    updated = rule.to_dict(include_summary=True)
    log_audit(
        action_type="rule.update",
        entity_type="scheduling_rule",
        entity_id=rule.id,
        entity_label=f"{rule.name} (v{rule.version})",
        previous_value=prev,
        new_value=updated,
    )
    db.session.commit()
    return jsonify({"message": f"Regula „{rule.name}” a fost actualizată (v{rule.version}).", "item": updated})


@rules_bp.patch("/<int:rule_id>/status")
@require_permission("rules.activate")
def toggle_rule_status(rule_id: int):
    rule = db.session.get(SchedulingRule, rule_id)
    if not rule:
        return jsonify({"error": "Regula nu a fost găsită."}), 404

    data = request.get_json(silent=True) or {}
    next_status = (data.get("status") or "").strip()
    if next_status not in {"active", "inactive", "draft"}:
        next_status = "inactive" if rule.status == "active" else "active"

    prev_status = rule.status
    rule.status = next_status
    rule.updated_by_id = g.current_user.id
    db.session.flush()
    refresh_all_rule_conflict_flags()

    updated = rule.to_dict(include_summary=True)
    log_audit(
        action_type="rule.status_change",
        entity_type="scheduling_rule",
        entity_id=rule.id,
        entity_label=rule.name,
        previous_value={"status": prev_status},
        new_value={"status": next_status},
    )
    db.session.commit()
    status_ro = {"active": "activată", "inactive": "dezactivată", "draft": "mutată în ciornă"}[next_status]
    return jsonify({"message": f"Regula „{rule.name}” a fost {status_ro}.", "item": updated})


@rules_bp.post("/<int:rule_id>/duplicate")
@require_permission("rules.create")
def duplicate_rule(rule_id: int):
    src = db.session.get(SchedulingRule, rule_id)
    if not src:
        return jsonify({"error": "Regula sursă nu a fost găsită."}), 404

    max_sort = db.session.query(db.func.coalesce(db.func.max(SchedulingRule.sort_order), 0)).scalar() or 0
    copy_rule = SchedulingRule(
        name=f"{src.name} (Copie)",
        description=src.description,
        category=src.category,
        priority=src.priority,
        sort_order=int(max_sort) + 1,
        status="draft",
        severity=src.severity,
        version=1,
        condition_tree=src.condition_tree,
        then_actions=src.then_actions,
        else_actions=src.else_actions or [],
        created_by_id=g.current_user.id,
        updated_by_id=g.current_user.id,
    )
    db.session.add(copy_rule)
    db.session.flush()
    sync_rule_normalized_tables(copy_rule)

    item = copy_rule.to_dict(include_summary=True)
    log_audit(
        action_type="rule.duplicate",
        entity_type="scheduling_rule",
        entity_id=copy_rule.id,
        entity_label=copy_rule.name,
        new_value=item,
    )
    db.session.commit()
    return jsonify({"message": f"Regula a fost duplicată ca „{copy_rule.name}”.", "item": item}), 201


@rules_bp.delete("/<int:rule_id>")
@require_permission("rules.delete")
def delete_rule(rule_id: int):
    rule = db.session.get(SchedulingRule, rule_id)
    if not rule:
        return jsonify({"error": "Regula nu a fost găsită."}), 404

    prev = rule.to_dict(include_summary=True)
    db.session.delete(rule)
    db.session.flush()
    refresh_all_rule_conflict_flags()

    log_audit(
        action_type="rule.delete",
        entity_type="scheduling_rule",
        entity_id=rule_id,
        entity_label=prev["name"],
        previous_value=prev,
    )
    db.session.commit()
    return jsonify({"message": f"Regula „{prev['name']}” a fost ștearsă."})


@rules_bp.put("/priorities")
@require_permission("rules.manage_priorities")
def update_rule_priorities():
    data = request.get_json(silent=True) or {}
    items = data.get("items")
    if not isinstance(items, list) or not items:
        return jsonify({"error": "Lista de priorități este obligatorie."}), 400

    updated_count = 0
    for idx, entry in enumerate(items):
        if not isinstance(entry, dict) or not entry.get("id"):
            continue
        rule = db.session.get(SchedulingRule, int(entry["id"]))
        if not rule:
            continue
        if "priority" in entry:
            p = max(1, min(5, int(entry["priority"])))
            rule.priority = p
        rule.sort_order = int(entry.get("sort_order", idx + 1))
        rule.updated_by_id = g.current_user.id
        updated_count += 1

    log_audit(
        action_type="rule.priorities_update",
        entity_type="scheduling_rule",
        entity_label=f"Reordonare {updated_count} reguli",
        new_value={"items": items},
    )
    db.session.commit()
    return jsonify({"message": f"Ordinea și prioritățile pentru {updated_count} reguli au fost salvate."})


@rules_bp.post("/simulate")
@require_permission("rules.simulate")
def simulate_rules():
    """
    Simulate a single saved rule, an unsaved draft rule definition, or all active rules
    against real scheduling context WITHOUT modifying the database schedule.
    """
    data = request.get_json(silent=True) or {}
    tz_name = get_setting("timezone", "Europe/Bucharest")

    try:
        s_date, s_utc, e_utc, _ = parse_shift_window(
            shift_date_val=data.get("shift_date") or date.today().isoformat(),
            start_time_str=data.get("start_time") or "08:00",
            end_time_str=data.get("end_time") or "16:00",
            tz_name=tz_name,
        )
    except (ValueError, TypeError) as exc:
        return jsonify({"error": f"Interval orar invalid: {exc}"}), 400

    personnel_id = data.get("personnel_id") or None
    if personnel_id is not None and personnel_id != "":
        personnel_id = int(personnel_id)
    else:
        personnel_id = None

    shift_type_id = data.get("shift_type_id") or None
    if shift_type_id:
        shift_type_id = int(shift_type_id)

    team_id = data.get("team_id") or None
    if team_id:
        team_id = int(team_id)

    operation_type = (data.get("operation_type") or "simulation").strip()
    rules_override = None

    if data.get("draft_rule"):
        draft = data["draft_rule"]
        ok, errs = validate_rule_definition(draft)
        if not ok:
            return jsonify({"error": errs[0], "errors": errs}), 400
        rules_override = [draft]
        if data.get("include_active_rules"):
            active_others = (
                SchedulingRule.query.filter(SchedulingRule.status == "active")
                .order_by(SchedulingRule.priority.asc(), SchedulingRule.sort_order.asc())
                .all()
            )
            exclude_id = draft.get("id")
            rules_override.extend(
                r.to_dict() for r in active_others if not exclude_id or r.id != int(exclude_id)
            )
    elif data.get("rule_id"):
        rule = db.session.get(SchedulingRule, int(data["rule_id"]))
        if not rule:
            return jsonify({"error": "Regula selectată nu a fost găsită."}), 404
        rules_override = [rule.to_dict()]

    result = evaluate_scheduling_rules(
        personnel_id=personnel_id,
        shift_date=s_date,
        start_dt=s_utc,
        end_dt=e_utc,
        shift_type_id=shift_type_id,
        team_id=team_id,
        operation_type=operation_type,
        tz_name=tz_name,
        rules_override=rules_override,
        record_executions=False,
        is_simulation=True,
        dispatch_notifications=False,
    )
    return jsonify(result)


@rules_bp.get("/executions")
@require_permission("rules.view")
def list_rule_executions():
    search = (request.args.get("search") or "").strip()
    rule_id = request.args.get("rule_id", type=int)
    personnel_id = request.args.get("personnel_id", type=int)
    result_filter = (request.args.get("result") or "").strip().upper()
    matched_only = request.args.get("matched_only") == "true"
    page = max(1, request.args.get("page", 1, type=int))
    per_page = min(100, max(5, request.args.get("per_page", 25, type=int)))

    q = SchedulingRuleExecution.query.filter_by(is_simulation=False)
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                SchedulingRuleExecution.rule_name.ilike(like),
                SchedulingRuleExecution.personnel_name.ilike(like),
                SchedulingRuleExecution.triggered_by_username.ilike(like),
                SchedulingRuleExecution.explanation.ilike(like),
            )
        )
    if rule_id:
        q = q.filter(SchedulingRuleExecution.rule_id == rule_id)
    if personnel_id:
        q = q.filter(SchedulingRuleExecution.personnel_id == personnel_id)
    if result_filter in {"ALLOWED", "INFO", "WARNING", "RESTRICTED", "BLOCKED", "CONFLICT"}:
        q = q.filter(SchedulingRuleExecution.final_result == result_filter)
    if matched_only:
        q = q.filter(SchedulingRuleExecution.matched == True)  # noqa: E712

    pagination = q.order_by(desc(SchedulingRuleExecution.executed_at)).paginate(
        page=page, per_page=per_page, error_out=False
    )
    return jsonify(
        {
            "items": [ex.to_dict() for ex in pagination.items],
            "total": pagination.total,
            "page": pagination.page,
            "pages": pagination.pages,
            "per_page": per_page,
        }
    )


@rules_bp.get("/overrides")
@require_permission("rules.view")
def list_rule_overrides():
    items = (
        SchedulingRuleOverride.query.order_by(desc(SchedulingRuleOverride.created_at))
        .limit(100)
        .all()
    )
    return jsonify({"items": [o.to_dict() for o in items]})
