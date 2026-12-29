from __future__ import annotations

import os
from flask import Blueprint, g, jsonify, request, send_file

from app.extensions import db
from app.security.rbac import require_permission, require_superadmin
from app.services.audit import log_audit
from app.services.backup_service import (
    _safe_backup_path,
    compute_next_scheduled_run,
    create_backup,
    delete_backup_file,
    get_backup_policy,
    get_database_telemetry,
    get_storage_stats,
    list_backups,
    prune_old_backups,
    restore_backup_file,
    save_uploaded_backup,
    update_backup_policy,
    verify_backup_file,
)
from app.services.settings_helper import get_setting

backups_bp = Blueprint("backups", __name__, url_prefix="/api/v1/backups")


def _build_overview() -> dict:
    policy = get_backup_policy()
    tz_name = str(get_setting("timezone", "Europe/Bucharest"))
    backups = list_backups()
    telemetry = get_database_telemetry()
    storage = get_storage_stats(backups)
    next_run = compute_next_scheduled_run(policy, tz_name=tz_name)
    last_backup = backups[0] if backups else None

    # Compute overall protection health status
    if not last_backup:
        health_status = "none"
        health_label = "Niciun backup realizat"
    elif last_backup["age_days"] <= 1 and last_backup["integrity_verified"]:
        health_status = "healthy"
        health_label = "Protecție activă"
    elif last_backup["age_days"] <= 7:
        health_status = "warning"
        health_label = f"Ultimul backup acum {last_backup['age_days']} zile"
    else:
        health_status = "stale"
        health_label = f"Backup învechit ({last_backup['age_days']} zile)"

    # Build dynamic cron expression matching configured policy
    hh, mm = (policy["backup_schedule_time"] or "02:00").split(":")
    freq = policy["backup_frequency"]
    if freq == "every_12h":
        h2 = (int(hh) + 12) % 24
        cron_expr = f"{int(mm)} {int(hh)},{h2} * * *"
    elif freq == "weekly":
        cron_expr = f"{int(mm)} {int(hh)} * * 0"
    else:
        cron_expr = f"{int(mm)} {int(hh)} * * *"

    return {
        "health": {
            "status": health_status,
            "label": health_label,
            "last_backup": last_backup,
            "next_scheduled": next_run,
        },
        "telemetry": telemetry,
        "storage": storage,
        "policy": policy,
        "backups": backups,
        "cli_commands": {
            "backup_now": f"BACKUP_RETENTION_DAYS={policy['backup_retention_days']} ./postgres/backup.sh",
            "restore_example": f"./postgres/restore.sh postgres/backups/{last_backup['filename'] if last_backup else 'police_staff_manager_YYYYMMDD_HHMMSS.sql.gz'}",
            "cron_line": f"{cron_expr} cd /opt/propolis && BACKUP_RETENTION_DAYS={policy['backup_retention_days']} ./postgres/backup.sh >> /var/log/propolis-backup.log 2>&1",
        },
    }


@backups_bp.get("")
@require_permission("settings.manage")
def backups_overview():
    return jsonify(_build_overview())


@backups_bp.post("")
@require_permission("settings.manage")
def create_manual_backup():
    data = request.get_json(silent=True) or {}
    note = (data.get("note") or "").strip()
    policy = get_backup_policy()
    apply_retention = bool(data.get("apply_retention", policy.get("backup_auto_prune", True)))

    try:
        res = create_backup(
            trigger="manual",
            created_by=g.current_user.full_name or g.current_user.username,
            note=note,
            apply_retention=apply_retention,
        )
    except Exception as exc:
        return jsonify({"error": f"Crearea backup-ului a eșuat: {exc}"}), 500

    b = res["backup"]
    log_audit(
        action_type="backup.create",
        entity_type="database_backup",
        entity_label=b["filename"] if b else "Backup manual",
        new_value={
            "filename": b["filename"] if b else None,
            "size_human": b["size_human"] if b else None,
            "sha256_short": b["sha256_short"] if b else None,
            "note": note,
            "pruned_count": len(res.get("pruned_files") or []),
        },
    )
    db.session.commit()

    return (
        jsonify(
            {
                "message": f"Backup creat cu succes: {b['filename']} ({b['size_human']}).",
                "backup": b,
                "pruned_files": res.get("pruned_files") or [],
            }
        ),
        201,
    )


@backups_bp.put("/policy")
@require_permission("settings.manage")
def save_backup_policy():
    data = request.get_json(silent=True) or {}
    prev = get_backup_policy()
    try:
        updated = update_backup_policy(data, updated_by_id=g.current_user.id)
    except (ValueError, TypeError) as exc:
        db.session.rollback()
        return jsonify({"error": str(exc)}), 400

    log_audit(
        action_type="backup.policy_update",
        entity_type="database_backup",
        entity_label="Politică backup bază de date",
        previous_value=prev,
        new_value=updated,
    )
    db.session.commit()
    return jsonify(
        {
            "message": "Politica de backup și retenție a fost actualizată.",
            "policy": updated,
            "next_scheduled": compute_next_scheduled_run(updated),
        }
    )


@backups_bp.post("/prune")
@require_permission("settings.manage")
def run_retention_prune():
    res = prune_old_backups()
    log_audit(
        action_type="backup.prune",
        entity_type="database_backup",
        entity_label="Curățare arhive expirate",
        new_value=res,
    )
    db.session.commit()
    msg = (
        f"Au fost eliminate {res['deleted_count']} arhive expirate ({res['freed_human']} eliberați)."
        if res["deleted_count"] > 0
        else "Toate arhivele existente se încadrează în politica activă de retenție."
    )
    return jsonify({"message": msg, **res})


@backups_bp.post("/<path:filename>/verify")
@require_permission("settings.manage")
def verify_backup(filename: str):
    try:
        res = verify_backup_file(filename)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404

    log_audit(
        action_type="backup.verify",
        entity_type="database_backup",
        entity_label=filename,
        new_value={"valid": res["valid"], "checksum_matches": res["checksum_matches"], "sha256_short": res.get("sha256_short")},
    )
    db.session.commit()
    return jsonify(
        {
            "message": "Integritate confirmată cu succes." if res["valid"] else res["details"],
            "verification": res,
        }
    )


@backups_bp.get("/<path:filename>/download")
@require_permission("settings.manage")
def download_backup(filename: str):
    try:
        path = _safe_backup_path(filename)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    if not os.path.isfile(path):
        return jsonify({"error": "Arhiva de backup nu a fost găsită."}), 404

    log_audit(
        action_type="backup.download",
        entity_type="database_backup",
        entity_label=filename,
        new_value={"filename": filename, "size_bytes": os.path.getsize(path)},
    )
    db.session.commit()

    mimetype = "application/gzip" if filename.endswith(".gz") else "application/sql"
    return send_file(path, as_attachment=True, download_name=os.path.basename(path), mimetype=mimetype)


@backups_bp.delete("/<path:filename>")
@require_superadmin
def delete_backup(filename: str):
    try:
        res = delete_backup_file(filename)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404

    log_audit(
        action_type="backup.delete",
        entity_type="database_backup",
        entity_label=filename,
        previous_value=res,
    )
    db.session.commit()
    return jsonify({"message": f"Arhiva „{filename}” a fost ștearsă ({res['freed_human']} eliberați).", **res})


@backups_bp.post("/<path:filename>/restore")
@require_superadmin
def restore_backup(filename: str):
    data = request.get_json(silent=True) or {}
    confirmation = (data.get("confirmation_text") or "").strip().upper()
    if confirmation != "RESTAUREAZA":
        return (
            jsonify(
                {
                    "error": "Pentru confirmarea restaurării bazei de date, introduceți exact cuvântul RESTAUREAZA."
                }
            ),
            400,
        )

    actor_name = g.current_user.full_name or g.current_user.username
    try:
        res = restore_backup_file(filename, initiated_by=actor_name)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"error": f"Restaurarea a eșuat: {exc}"}), 500

    # Re-log audit entry in restored DB (best effort if current user exists in restored snapshot)
    try:
        log_audit(
            action_type="backup.restore",
            entity_type="database_backup",
            entity_label=filename,
            new_value={
                "restored_from": filename,
                "safety_backup": res["safety_backup"]["filename"] if res.get("safety_backup") else None,
            },
        )
        db.session.commit()
    except Exception:
        db.session.rollback()

    return jsonify(
        {
            "message": f"Baza de date a fost restaurată cu succes din arhiva „{filename}”.",
            **res,
        }
    )


@backups_bp.post("/upload")
@require_superadmin
def upload_backup():
    if "file" not in request.files:
        return jsonify({"error": "Selectați un fișier de backup (.sql.gz, .sql sau .json.gz)."}), 400

    uploaded = request.files["file"]
    if not uploaded or not uploaded.filename:
        return jsonify({"error": "Fișierul lipsește."}), 400

    note = (request.form.get("note") or "").strip()
    mode = (request.form.get("mode") or "save_only").strip().lower()
    confirmation = (request.form.get("confirmation_text") or "").strip().upper()

    if mode == "restore" and confirmation != "RESTAUREAZA":
        return (
            jsonify(
                {
                    "error": "Pentru restaurare imediată după încărcare, introduceți exact cuvântul RESTAUREAZA."
                }
            ),
            400,
        )

    actor_name = g.current_user.full_name or g.current_user.username
    try:
        saved = save_uploaded_backup(uploaded, uploaded_by=actor_name, note=note)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Încărcarea arhivei a eșuat: {exc}"}), 500

    backup_item = saved["backup"]
    log_audit(
        action_type="backup.upload",
        entity_type="database_backup",
        entity_label=backup_item["filename"],
        new_value={
            "filename": backup_item["filename"],
            "size_human": backup_item["size_human"],
            "mode": mode,
        },
    )
    db.session.commit()

    if mode == "restore":
        try:
            restore_res = restore_backup_file(backup_item["filename"], initiated_by=actor_name)
        except Exception as exc:
            return jsonify({"error": f"Arhiva a fost salvată, dar restaurarea a eșuat: {exc}", "backup": backup_item}), 500
        try:
            log_audit(
                action_type="backup.restore",
                entity_type="database_backup",
                entity_label=backup_item["filename"],
                new_value={
                    "restored_from": backup_item["filename"],
                    "uploaded": True,
                    "safety_backup": restore_res["safety_backup"]["filename"] if restore_res.get("safety_backup") else None,
                },
            )
            db.session.commit()
        except Exception:
            db.session.rollback()
        return jsonify(
            {
                "message": f"Arhiva „{backup_item['filename']}” a fost încărcată, verificată și restaurată cu succes.",
                "backup": backup_item,
                "restore": restore_res,
            }
        )

    return (
        jsonify(
            {
                "message": f"Arhiva „{backup_item['filename']}” a fost încărcată și verificată cu succes.",
                "backup": backup_item,
                "verification": saved["verification"],
            }
        ),
        201,
    )
