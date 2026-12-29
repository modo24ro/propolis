import io
from tests.conftest import get_csrf_headers


def _init_and_login_superadmin(client):
    init = client.post(
        "/api/v1/setup/initialize",
        json={
            "app_name": "Police Staff Manager",
            "department_name": "Secția 4 Poliție Iași",
            "department_id": "S4-IS-01",
            "default_timezone": "Europe/Bucharest",
            "default_language": "ro",
            "full_name": "Comisar Șef Backup",
            "username": "admin_backup",
            "email": "backup@sectia4.local",
            "password": "StrongPassword!2026",
            "password_confirm": "StrongPassword!2026",
            "load_demo_data": True,
        },
    )
    assert init.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"username": "admin_backup", "password": "StrongPassword!2026"},
    )
    assert login.status_code == 200
    return get_csrf_headers(client)


def test_backup_create_verify_download_policy_restore_upload_and_rbac(client):
    headers = _init_and_login_superadmin(client)

    # 1. Initial overview: healthy telemetry, 0 backups yet
    ov = client.get("/api/v1/backups")
    assert ov.status_code == 200
    ov_data = ov.get_json()
    assert ov_data["health"]["status"] == "none"
    assert ov_data["telemetry"]["total_records"] > 0
    assert ov_data["policy"]["backup_retention_days"] == 30

    # 2. Update backup strategy policy
    pol = client.put(
        "/api/v1/backups/policy",
        headers=headers,
        json={
            "backup_auto_enabled": True,
            "backup_frequency": "every_12h",
            "backup_schedule_time": "03:30",
            "backup_retention_days": 14,
            "backup_max_count": 20,
            "backup_auto_prune": True,
            "backup_include_pre_restore": True,
        },
    )
    assert pol.status_code == 200
    assert pol.get_json()["policy"]["backup_retention_days"] == 14
    assert pol.get_json()["policy"]["backup_frequency"] == "every_12h"

    # Invalid policy time rejected
    bad_pol = client.put(
        "/api/v1/backups/policy",
        headers=headers,
        json={"backup_schedule_time": "99:99"},
    )
    assert bad_pol.status_code == 400

    # 3. Create manual backup #1
    c1 = client.post(
        "/api/v1/backups",
        headers=headers,
        json={"note": "Snapshot inițial cu date demo"},
    )
    assert c1.status_code == 201
    b1 = c1.get_json()["backup"]
    assert b1["filename"].endswith(".json.gz")
    assert b1["integrity_verified"] is True
    assert len(b1["sha256"]) == 64

    # 4. Verify integrity explicitly
    ver = client.post(f"/api/v1/backups/{b1['filename']}/verify", headers=headers)
    assert ver.status_code == 200
    assert ver.get_json()["verification"]["valid"] is True

    # 5. Download backup bytes
    dl = client.get(f"/api/v1/backups/{b1['filename']}/download")
    assert dl.status_code == 200
    downloaded_bytes = dl.data
    assert len(downloaded_bytes) > 100

    # Path traversal blocked
    assert client.get("/api/v1/backups/..%2F..%2Fetc%2Fpasswd/download").status_code == 400

    # 6. Clear operational demo data, then restore from b1!
    personnel_before = client.get("/api/v1/personnel?per_page=50").get_json()["total"]
    assert personnel_before > 0

    clr = client.post("/api/v1/settings/demo-data/clear", headers=headers)
    assert clr.status_code == 200
    assert client.get("/api/v1/personnel?per_page=50").get_json()["total"] == 0

    # Restore without exact RESTAUREAZA rejected
    bad_rest = client.post(
        f"/api/v1/backups/{b1['filename']}/restore",
        headers=headers,
        json={"confirmation_text": "WRONG"},
    )
    assert bad_rest.status_code == 400

    # Real restore succeeds, creates automatic pre_restore snapshot, restores all personnel!
    rest = client.post(
        f"/api/v1/backups/{b1['filename']}/restore",
        headers=headers,
        json={"confirmation_text": "RESTAUREAZA"},
    )
    assert rest.status_code == 200
    rest_data = rest.get_json()
    assert rest_data["safety_backup"]["trigger"] == "pre_restore"
    assert client.get("/api/v1/personnel?per_page=50").get_json()["total"] == personnel_before

    # 7. Upload downloaded archive back into library + reject invalid garbage upload
    bad_up = client.post(
        "/api/v1/backups/upload",
        headers=headers,
        data={
            "file": (io.BytesIO(b"not a valid gzip or sql file"), "corrupt.sql.gz"),
            "mode": "save_only",
        },
        content_type="multipart/form-data",
    )
    assert bad_up.status_code == 400

    good_up = client.post(
        "/api/v1/backups/upload",
        headers=headers,
        data={
            "file": (io.BytesIO(downloaded_bytes), "external_copy.json.gz"),
            "note": "Arhivă externă test",
            "mode": "save_only",
        },
        content_type="multipart/form-data",
    )
    assert good_up.status_code == 201
    uploaded_name = good_up.get_json()["backup"]["filename"]

    # 8. Delete uploaded backup & run retention prune
    del_res = client.delete(f"/api/v1/backups/{uploaded_name}", headers=headers)
    assert del_res.status_code == 200

    prune_res = client.post("/api/v1/backups/prune", headers=headers)
    assert prune_res.status_code == 200

    # 9. RBAC check: Viewer cannot access /api/v1/backups
    roles = client.get("/api/v1/roles").get_json()["items"]
    viewer_role = next(r for r in roles if r["slug"] == "viewer")
    u_resp = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "full_name": "Viewer Fără Backup",
            "username": "viewer_nobackup",
            "email": "vnb@sectia4.local",
            "password": "ViewerPassword!2026",
            "role_ids": [viewer_role["id"]],
        },
    )
    assert u_resp.status_code == 201
    client.post("/api/v1/auth/logout", headers=headers)

    client.post("/api/v1/auth/login", json={"username": "viewer_nobackup", "password": "ViewerPassword!2026"})
    v_headers = get_csrf_headers(client)
    assert client.get("/api/v1/backups").status_code == 403
    assert client.post("/api/v1/backups", headers=v_headers, json={}).status_code == 403
