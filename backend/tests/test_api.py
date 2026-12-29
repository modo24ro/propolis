from datetime import date, timedelta
from tests.conftest import get_csrf_headers


def _init_system(client, load_demo_data: bool = True):
    return client.post(
        "/api/v1/setup/initialize",
        json={
            "app_name": "Police Staff Manager",
            "department_name": "Secția 4 Poliție Iași",
            "department_id": "S4-IS-01",
            "default_timezone": "Europe/Bucharest",
            "default_language": "ro",
            "full_name": "Comisar Șef Admin Test",
            "username": "admin_s4",
            "email": "admin@sectia4.local",
            "password": "StrongPassword!2026",
            "password_confirm": "StrongPassword!2026",
            "load_demo_data": load_demo_data,
        },
    )


def _login(client, username: str = "admin_s4", password: str = "StrongPassword!2026"):
    return client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )


def test_setup_wizard_and_permanent_lock(client):
    r = client.get("/api/v1/setup/status")
    assert r.status_code == 200
    assert r.get_json()["initialized"] is False

    # Weak password rejected
    bad = client.post(
        "/api/v1/setup/initialize",
        json={
            "app_name": "Police Staff Manager",
            "department_name": "Secția 4 Poliție Iași",
            "department_id": "S4-IS-01",
            "default_timezone": "Europe/Bucharest",
            "default_language": "ro",
            "full_name": "Admin",
            "username": "admin",
            "email": "admin@test.local",
            "password": "weak",
            "password_confirm": "weak",
        },
    )
    assert bad.status_code == 400

    # Valid initialization succeeds
    ok = _init_system(client, load_demo_data=True)
    assert ok.status_code == 201
    assert ok.get_json()["initialized"] is True

    # Subsequent setup attempt MUST be rejected permanently with 403
    again = _init_system(client, load_demo_data=False)
    assert again.status_code == 403
    assert again.get_json()["code"] == "ALREADY_INITIALIZED"


def test_auth_csrf_rbac_and_audit(client):
    _init_system(client, load_demo_data=True)

    # Login
    r = _login(client)
    assert r.status_code == 200
    user = r.get_json()["user"]
    assert user["username"] == "admin_s4"
    assert "users.create" in user["permissions"]

    # Mutating request WITHOUT CSRF token must be rejected
    no_csrf = client.post(
        "/api/v1/departments",
        json={"name": "Fără CSRF", "code": "NOCSRF"},
    )
    assert no_csrf.status_code in (401, 403, 422)

    # Create a Viewer user with valid CSRF token
    roles_resp = client.get("/api/v1/roles")
    assert roles_resp.status_code == 200
    viewer_role = next(r for r in roles_resp.get_json()["items"] if r["slug"] == "viewer")

    headers = get_csrf_headers(client)
    create_u = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "full_name": "Operator Vizualizator",
            "username": "viewer01",
            "email": "viewer@sectia4.local",
            "password": "ViewerPassword!2026",
            "role_ids": [viewer_role["id"]],
        },
    )
    assert create_u.status_code == 201

    # Logout admin
    out = client.post("/api/v1/auth/logout", headers=headers)
    assert out.status_code == 200

    # Login as viewer
    v_login = _login(client, "viewer01", "ViewerPassword!2026")
    assert v_login.status_code == 200
    v_headers = get_csrf_headers(client)

    # Viewer can view personnel & schedules
    assert client.get("/api/v1/personnel").status_code == 200
    assert client.get("/api/v1/shifts").status_code == 200

    # Viewer MUST be blocked on backend from creating personnel, editing schedules, viewing audit logs, or managing settings
    assert client.post(
        "/api/v1/personnel",
        headers=v_headers,
        json={
            "first_name": "Test",
            "last_name": "Denied",
            "badge_number": "DEN-01",
            "rank": "Agent",
            "position": "Agent",
        },
    ).status_code == 403
    assert client.get("/api/v1/audit-logs").status_code == 403
    assert client.get("/api/v1/settings").status_code == 403


def test_scheduling_conflicts_override_and_exports(client):
    _init_system(client, load_demo_data=True)
    _login(client)
    headers = get_csrf_headers(client)

    # Create fresh officer
    p_resp = client.post(
        "/api/v1/personnel",
        headers=headers,
        json={
            "first_name": "Dan",
            "last_name": "Ilie",
            "badge_number": "IS-S4-999",
            "rank": "Agent principal de poliție",
            "position": "Agent patrulare",
            "employment_status": "active",
        },
    )
    assert p_resp.status_code == 201
    pid = p_resp.get_json()["item"]["id"]

    st_list = client.get("/api/v1/shifts/types").get_json()["items"]
    night_st = next(s for s in st_list if s["code"] == "NIGHT")
    morning_st = next(s for s in st_list if s["code"] == "MORNING")

    target_day = (date.today() + timedelta(days=10)).isoformat()
    next_day = (date.today() + timedelta(days=11)).isoformat()

    # 1. Create cross-midnight night shift 22:00 -> 06:00 (+1)
    s1 = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": pid,
            "shift_type_id": night_st["id"],
            "shift_date": target_day,
            "start_time": "22:00",
            "end_time": "06:00",
            "location": "Sector 1",
        },
    )
    assert s1.status_code == 201
    s1_item = s1.get_json()["item"]
    assert s1_item["crosses_midnight"] is True
    assert s1_item["duration_minutes"] == 480

    # 2. Overlapping shift on next day 04:00 -> 12:00 MUST be strictly blocked (hard error, cannot override)
    overlap = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": pid,
            "shift_type_id": morning_st["id"],
            "shift_date": next_day,
            "start_time": "04:00",
            "end_time": "12:00",
            "override_warnings": True,
            "override_reason": "Attempting overlap",
        },
    )
    assert overlap.status_code == 409
    assert overlap.get_json()["code"] == "SCHEDULING_ERROR"

    # 3. Insufficient rest interval: next day 10:00 -> 18:00 (only 4h rest after 06:00) triggers warning requiring explicit override
    rest_warn = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": pid,
            "shift_type_id": morning_st["id"],
            "shift_date": next_day,
            "start_time": "10:00",
            "end_time": "18:00",
        },
    )
    assert rest_warn.status_code == 409
    assert rest_warn.get_json()["requires_override"] is True

    # 4. Explicit override with reason succeeds and creates audit log
    rest_ok = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "personnel_id": pid,
            "shift_type_id": morning_st["id"],
            "shift_date": next_day,
            "start_time": "10:00",
            "end_time": "18:00",
            "override_warnings": True,
            "override_reason": "Situație operativă urgentă aprobată de șeful secției.",
        },
    )
    assert rest_ok.status_code == 201
    assert rest_ok.get_json()["item"]["has_override"] is True

    # Verify audit log recorded schedule.override_warning
    audits = client.get("/api/v1/audit-logs?action_type=schedule.override_warning").get_json()["items"]
    assert len(audits) >= 1

    # 5. Verify Dashboard & Reports (PDF, XLSX, CSV)
    dash = client.get("/api/v1/dashboard/overview")
    assert dash.status_code == 200
    assert dash.get_json()["kpis"]["total_personnel"] >= 19

    for fmt, mime_prefix in [
        ("pdf", "application/pdf"),
        ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        ("csv", "text/csv"),
    ]:
        rep = client.get(f"/api/v1/reports/export?type=weekly_schedule&format={fmt}")
        assert rep.status_code == 200
        assert rep.mimetype.startswith(mime_prefix)
        assert len(rep.data) > 100

    # 6. Verify Demo Data Clear & Reset in Settings (preserves admin & audit logs)
    clr = client.post("/api/v1/settings/demo-data/clear", headers=headers)
    assert clr.status_code == 200
    assert client.get("/api/v1/personnel").get_json()["total"] == 0

    rst = client.post("/api/v1/settings/demo-data/reset", headers=headers)
    assert rst.status_code == 200
    assert rst.get_json()["counts"]["personnel"] == 18
    assert client.get("/api/v1/personnel").get_json()["total"] == 18
    assert client.get("/api/v1/audit-logs?action_type=system.demo_data_reset").get_json()["total"] >= 1
