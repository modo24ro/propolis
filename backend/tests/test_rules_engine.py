from datetime import date, timedelta
from tests.conftest import get_csrf_headers


def _init_and_login(client):
    init = client.post(
        "/api/v1/setup/initialize",
        json={
            "app_name": "Police Staff Manager",
            "department_name": "Secția 4 Poliție Iași",
            "department_id": "S4-IS-01",
            "default_timezone": "Europe/Bucharest",
            "default_language": "ro",
            "full_name": "Comisar Șef Admin",
            "username": "admin_rules",
            "email": "admin@sectia4.local",
            "password": "StrongPassword!2026",
            "password_confirm": "StrongPassword!2026",
            "load_demo_data": True,
        },
    )
    assert init.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"username": "admin_rules", "password": "StrongPassword!2026"},
    )
    assert login.status_code == 200
    return get_csrf_headers(client)


def test_rules_crud_nested_logic_simulation_and_authorization(client):
    headers = _init_and_login(client)

    # 1. Metadata & templates endpoint works
    meta_resp = client.get("/api/v1/rules/metadata")
    assert meta_resp.status_code == 200
    meta = meta_resp.get_json()
    assert len(meta["templates"]) == 7
    assert any(f["id"] == "hours.weekly" for f in meta["fields"])

    # 2. Invalid/whitelisted field injection MUST be rejected
    bad_rule = client.post(
        "/api/v1/rules",
        headers=headers,
        json={
            "name": "Regulă invalidă",
            "category": "general",
            "priority": 1,
            "severity": "BLOCKING",
            "status": "active",
            "condition_tree": {
                "id": "root",
                "type": "group",
                "operator": "AND",
                "negated": False,
                "items": [
                    {"id": "c1", "type": "condition", "field": "__import__('os')", "operator": "eq", "value": "x", "negated": False}
                ],
            },
            "then_actions": [{"action_type": "block_assignment", "severity": "BLOCKING", "message": "x"}],
        },
    )
    assert bad_rule.status_code == 400

    # Pick an active officer & shift types
    people = client.get("/api/v1/personnel?per_page=50").get_json()["items"]
    officer = next(p for p in people if p["employment_status"] == "active" and p["team_id"])
    st_list = client.get("/api/v1/shifts/types").get_json()["items"]
    night_st = next(s for s in st_list if s["code"] == "NIGHT")
    std_st = next(s for s in st_list if s["code"] == "STANDARD")

    # 3. Create rule with nested (A AND B) OR (C AND NOT D)
    nested_rule_payload = {
        "name": "Blocare tură noapte pentru ofițer selectat (logică imbricată)",
        "description": "Test AND / OR / NOT imbricat",
        "category": "weekend_night",
        "priority": 1,
        "severity": "BLOCKING",
        "status": "active",
        "condition_tree": {
            "id": "root",
            "type": "group",
            "operator": "OR",
            "negated": False,
            "items": [
                {
                    "id": "g1",
                    "type": "group",
                    "operator": "AND",
                    "negated": False,
                    "items": [
                        {"id": "c1", "type": "condition", "field": "personnel.id", "operator": "eq", "value": officer["id"], "negated": False},
                        {"id": "c2", "type": "condition", "field": "shift.shift_type_code", "operator": "eq", "value": "NIGHT", "negated": False},
                    ],
                },
                {
                    "id": "g2",
                    "type": "group",
                    "operator": "AND",
                    "negated": False,
                    "items": [
                        {"id": "c3", "type": "condition", "field": "shift.duration_hours", "operator": "gt", "value": 14, "negated": False},
                        {"id": "c4", "type": "condition", "field": "personnel.employment_status", "operator": "eq", "value": "active", "negated": True},
                    ],
                },
            ],
        },
        "then_actions": [
            {
                "action_type": "block_assignment",
                "severity": "BLOCKING",
                "message": "Ofițerul nu poate fi planificat pe tura de noapte conform regulii.",
                "params": {},
            }
        ],
        "else_actions": [
            {
                "action_type": "allow_assignment",
                "severity": "INFO",
                "message": "Planificare permisă normal.",
                "params": {},
            }
        ],
    }

    created = client.post("/api/v1/rules", headers=headers, json=nested_rule_payload)
    assert created.status_code == 201
    rule_id = created.get_json()["item"]["id"]

    # 4. Simulate rule (MUST NOT modify shifts count!)
    target_day = (date.today() + timedelta(days=18)).isoformat()
    before_shifts = len(client.get(f"/api/v1/shifts?start_date={target_day}&end_date={target_day}").get_json()["items"])

    sim = client.post(
        "/api/v1/rules/simulate",
        headers=headers,
        json={
            "rule_id": rule_id,
            "personnel_id": officer["id"],
            "shift_date": target_day,
            "start_time": "22:00",
            "end_time": "06:00",
            "shift_type_id": night_st["id"],
        },
    )
    assert sim.status_code == 200
    sim_data = sim.get_json()
    assert sim_data["final_decision"] == "BLOCKED"
    assert sim_data["evaluated_rules"][0]["matched"] is True

    after_shifts = len(client.get(f"/api/v1/shifts?start_date={target_day}&end_date={target_day}").get_json()["items"])
    assert after_shifts == before_shifts

    # 5. Live shift creation MUST be blocked by active blocking rule!
    blocked_shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": officer["id"],
            "shift_type_id": night_st["id"],
            "shift_date": target_day,
            "start_time": "22:00",
            "end_time": "06:00",
        },
    )
    assert blocked_shift.status_code == 409
    assert blocked_shift.get_json()["code"] == "SCHEDULING_ERROR"

    # 6. Deactivate rule -> shift creation now succeeds!
    deact = client.patch(
        f"/api/v1/rules/{rule_id}/status",
        headers=headers,
        json={"status": "inactive"},
    )
    assert deact.status_code == 200
    assert deact.get_json()["item"]["status"] == "inactive"

    ok_shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": officer["id"],
            "shift_type_id": night_st["id"],
            "shift_date": target_day,
            "start_time": "22:00",
            "end_time": "06:00",
        },
    )
    assert ok_shift.status_code == 201

    # 7. Conflicting rules (permissive vs blocking) -> blocking takes precedence & conflict flagged
    react = client.patch(f"/api/v1/rules/{rule_id}/status", headers=headers, json={"status": "active"})
    assert react.status_code == 200

    allow_rule = client.post(
        "/api/v1/rules",
        headers=headers,
        json={
            "name": "Permite tura de noapte pentru ofițer (contradictorie)",
            "category": "weekend_night",
            "priority": 2,
            "severity": "INFO",
            "status": "active",
            "condition_tree": {
                "id": "root",
                "type": "group",
                "operator": "AND",
                "negated": False,
                "items": [
                    {"id": "c1", "type": "condition", "field": "personnel.id", "operator": "eq", "value": officer["id"], "negated": False},
                    {"id": "c2", "type": "condition", "field": "shift.shift_type_code", "operator": "eq", "value": "NIGHT", "negated": False},
                ],
            },
            "then_actions": [
                {"action_type": "allow_assignment", "severity": "INFO", "message": "Permis explicit."}
            ],
            "else_actions": [],
        },
    )
    assert allow_rule.status_code == 201
    allow_id = allow_rule.get_json()["item"]["id"]

    sim_conflict = client.post(
        "/api/v1/rules/simulate",
        headers=headers,
        json={
            "personnel_id": officer["id"],
            "shift_date": (date.today() + timedelta(days=20)).isoformat(),
            "start_time": "22:00",
            "end_time": "06:00",
            "shift_type_id": night_st["id"],
        },
    )
    assert sim_conflict.status_code == 200
    sc = sim_conflict.get_json()
    assert sc["final_decision"] == "BLOCKED"
    assert len(sc["conflicts"]) >= 1

    # 8. Priority reordering & Warning rule + execution history check
    prio = client.put(
        "/api/v1/rules/priorities",
        headers=headers,
        json={"items": [{"id": allow_id, "priority": 3, "sort_order": 2}, {"id": rule_id, "priority": 1, "sort_order": 1}]},
    )
    assert prio.status_code == 200

    # Create a standard shift that passes ELSE branch -> records execution history
    std_day = (date.today() + timedelta(days=22)).isoformat()
    std_shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": officer["id"],
            "shift_type_id": std_st["id"],
            "shift_date": std_day,
            "start_time": "08:00",
            "end_time": "16:00",
        },
    )
    assert std_shift.status_code == 201

    execs = client.get("/api/v1/rules/executions").get_json()
    assert execs["total"] >= 1

    # 8b. Template instantiation + publish prevention + override audit trail
    tpl = client.post(
        "/api/v1/rules/from-template/tpl_min_night_composition",
        headers=headers,
        json={"status": "active"},
    )
    assert tpl.status_code == 201
    tpl_rule = tpl.get_json()["item"]
    assert tpl_rule["status"] == "active"

    # Create a publish-blocking rule for understaffed shifts (< 3 assigned)
    pub_day = (date.today() + timedelta(days=25)).isoformat()
    pub_shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": officer["id"],
            "shift_type_id": std_st["id"],
            "shift_date": pub_day,
            "start_time": "08:00",
            "end_time": "16:00",
            "status": "draft",
        },
    )
    assert pub_shift.status_code == 201

    pub_rule = client.post(
        "/api/v1/rules",
        headers=headers,
        json={
            "name": "Blocare publicare efectiv insuficient (<3)",
            "category": "team_composition",
            "priority": 1,
            "severity": "BLOCKING",
            "status": "active",
            "condition_tree": {
                "id": "root",
                "type": "group",
                "operator": "AND",
                "negated": False,
                "items": [
                    {"id": "c1", "type": "condition", "field": "shift.assigned_count", "operator": "lt", "value": 3, "negated": False},
                ],
            },
            "then_actions": [
                {"action_type": "prevent_schedule_publication", "severity": "BLOCKING", "message": "Efectiv sub minimul de 3 persoane."}
            ],
            "else_actions": [],
        },
    )
    assert pub_rule.status_code == 201

    pub_blocked = client.post(
        "/api/v1/shifts/publish",
        headers=headers,
        json={"start_date": pub_day, "end_date": pub_day},
    )
    assert pub_blocked.status_code == 409
    assert pub_blocked.get_json()["code"] == "PUBLISH_BLOCKED_BY_RULES"

    # Override with reason -> succeeds and records override
    pub_override = client.post(
        "/api/v1/shifts/publish",
        headers=headers,
        json={
            "start_date": pub_day,
            "end_date": pub_day,
            "override_warnings": True,
            "override_reason": "Aprobare operativă șef secție pentru tura de rezervă.",
        },
    )
    assert pub_override.status_code == 200
    assert pub_override.get_json()["published_count"] >= 1
    overrides = client.get("/api/v1/rules/overrides").get_json()
    assert len(overrides["items"]) >= 1

    # 9. Backend RBAC: Viewer user MUST get 403 on all /api/v1/rules endpoints!
    roles = client.get("/api/v1/roles").get_json()["items"]
    viewer_role = next(r for r in roles if r["slug"] == "viewer")
    u_resp = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "full_name": "Viewer Fără Reguli",
            "username": "viewer_norules",
            "email": "vnr@sectia4.local",
            "password": "ViewerPassword!2026",
            "role_ids": [viewer_role["id"]],
        },
    )
    assert u_resp.status_code == 201
    client.post("/api/v1/auth/logout", headers=headers)

    client.post("/api/v1/auth/login", json={"username": "viewer_norules", "password": "ViewerPassword!2026"})
    v_headers = get_csrf_headers(client)
    assert client.get("/api/v1/rules").status_code == 403
    assert client.post("/api/v1/rules/simulate", headers=v_headers, json={}).status_code == 403
    assert client.post("/api/v1/rules", headers=v_headers, json=nested_rule_payload).status_code == 403
