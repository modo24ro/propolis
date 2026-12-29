"""Enterprise Database Backup, Verification, Retention & Restore Service.

Supports:
- Native PostgreSQL compressed backups via `pg_dump` / `psql` (Docker / Production)
- Logical SQLAlchemy gzipped JSON snapshots as portable fallback (SQLite / Testing)
- SHA-256 checksum sidecar metadata (`.meta.json`) + gzip & content integrity checks
- Automatic pre-restore safety snapshots & transactional rollback on PostgreSQL restore errors
- Retention policy cleanup (days + max archive count)
- Lightweight cross-worker locked background scheduler for automated periodic backups
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import threading
import time
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from flask import Flask, current_app
from sqlalchemy import text
from sqlalchemy.engine.url import make_url

from app.extensions import db
from app.models.auth import User
from app.models.organization import Department, Personnel, PersonnelAvailability, Team
from app.models.rules import SchedulingRule
from app.models.scheduling import Shift
from app.models.system import AuditLog
from app.services.settings_helper import get_all_settings_dict, get_setting, set_setting

try:
    import fcntl  # POSIX cross-worker file lock
except ImportError:  # pragma: no cover - Windows local dev
    fcntl = None  # type: ignore

FILENAME_RE = re.compile(r"^[A-Za-z0-9._-]+\.(sql\.gz|sql|json\.gz)$")
VALID_FREQUENCIES = {"daily", "every_12h", "weekly", "manual"}
TIME_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

TRIGGER_LABELS = {
    "manual": "Manual",
    "scheduled": "Automat programat",
    "pre_restore": "Siguranță pre-restaurare",
    "cli": "Script CLI",
    "uploaded": "Încărcat manual",
}

_SCHEDULER_STARTED = False
_SCHEDULER_LOCK = threading.Lock()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def format_bytes(num_bytes: int) -> str:
    size = float(max(0, num_bytes))
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if size < 1024.0 or unit == "TB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.2f} {unit}"
        size /= 1024.0
    return f"{size:.2f} TB"


def get_backup_dir() -> str:
    """Resolve and ensure a writable backup directory."""
    configured = current_app.config.get("BACKUP_FOLDER") or os.path.join(
        os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "backups"
    )
    try:
        os.makedirs(configured, exist_ok=True)
        # Verify writability
        probe = os.path.join(configured, ".write_probe")
        with open(probe, "w", encoding="utf-8") as fh:
            fh.write("ok")
        os.remove(probe)
        return configured
    except OSError:
        fallback = os.path.join(current_app.config["UPLOAD_FOLDER"], "backups")
        os.makedirs(fallback, exist_ok=True)
        return fallback


def is_postgres() -> bool:
    uri = str(current_app.config.get("SQLALCHEMY_DATABASE_URI") or "")
    return uri.startswith("postgresql")


def _safe_backup_path(filename: str) -> str:
    if not filename or "/" in filename or "\\" in filename or ".." in filename:
        raise ValueError("Nume de fișier backup invalid.")
    if not FILENAME_RE.match(filename):
        raise ValueError("Extensia fișierului trebuie să fie .sql.gz, .sql sau .json.gz.")
    bdir = os.path.realpath(get_backup_dir())
    full = os.path.realpath(os.path.join(bdir, filename))
    if not full.startswith(bdir + os.sep):
        raise ValueError("Cale de fișier neautorizată.")
    return full


def _meta_path_for(backup_path: str) -> str:
    return f"{backup_path}.meta.json"


def _read_sidecar(backup_path: str) -> dict[str, Any]:
    mp = _meta_path_for(backup_path)
    if os.path.isfile(mp):
        try:
            with open(mp, "r", encoding="utf-8") as fh:
                data = json.load(fh)
                if isinstance(data, dict):
                    return data
        except Exception:
            pass
    return {}


def _write_sidecar(backup_path: str, meta: dict[str, Any]) -> None:
    mp = _meta_path_for(backup_path)
    tmp = f"{mp}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, mp)


def _compute_file_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _get_table_counts() -> dict[str, int]:
    return {
        "users": User.query.count(),
        "departments": Department.query.count(),
        "teams": Team.query.count(),
        "personnel": Personnel.query.count(),
        "shifts": Shift.query.count(),
        "availabilities": PersonnelAvailability.query.count(),
        "rules": SchedulingRule.query.count(),
        "audit_logs": AuditLog.query.count(),
    }


def get_backup_policy() -> dict[str, Any]:
    all_s = get_all_settings_dict()
    return {
        "backup_auto_enabled": bool(all_s.get("backup_auto_enabled", True)),
        "backup_frequency": str(all_s.get("backup_frequency", "daily")),
        "backup_schedule_time": str(all_s.get("backup_schedule_time", "02:00")),
        "backup_retention_days": int(all_s.get("backup_retention_days", 30)),
        "backup_max_count": int(all_s.get("backup_max_count", 30)),
        "backup_auto_prune": bool(all_s.get("backup_auto_prune", True)),
        "backup_include_pre_restore": bool(all_s.get("backup_include_pre_restore", True)),
    }


def update_backup_policy(payload: dict[str, Any], updated_by_id: int | None = None) -> dict[str, Any]:
    if "backup_frequency" in payload:
        freq = str(payload["backup_frequency"]).strip().lower()
        if freq not in VALID_FREQUENCIES:
            raise ValueError("Frecvența trebuie să fie daily, every_12h, weekly sau manual.")
        set_setting("backup_frequency", freq, updated_by_id=updated_by_id)

    if "backup_schedule_time" in payload:
        sched_time = str(payload["backup_schedule_time"]).strip()
        if not TIME_HHMM_RE.match(sched_time):
            raise ValueError("Ora programată trebuie să fie în format HH:MM (00:00–23:59).")
        set_setting("backup_schedule_time", sched_time, updated_by_id=updated_by_id)

    if "backup_retention_days" in payload:
        days = int(payload["backup_retention_days"])
        if days < 1 or days > 365:
            raise ValueError("Perioada de retenție trebuie să fie între 1 și 365 de zile.")
        set_setting("backup_retention_days", days, updated_by_id=updated_by_id)

    if "backup_max_count" in payload:
        max_c = int(payload["backup_max_count"])
        if max_c < 1 or max_c > 200:
            raise ValueError("Numărul maxim de arhive trebuie să fie între 1 și 200.")
        set_setting("backup_max_count", max_c, updated_by_id=updated_by_id)

    for bkey in ("backup_auto_enabled", "backup_auto_prune", "backup_include_pre_restore"):
        if bkey in payload:
            set_setting(bkey, "true" if bool(payload[bkey]) else "false", updated_by_id=updated_by_id)

    return get_backup_policy()


def compute_next_scheduled_run(policy: dict[str, Any], tz_name: str | None = None) -> dict[str, Any]:
    if not policy.get("backup_auto_enabled") or policy.get("backup_frequency") == "manual":
        return {"enabled": False, "next_run_at": None, "label": "Dezactivat (doar manual)"}

    tz_str = tz_name or str(get_setting("timezone", "Europe/Bucharest"))
    try:
        tz = ZoneInfo(tz_str)
    except Exception:
        tz = timezone.utc

    now_local = datetime.now(tz)
    hh, mm = (2, 0)
    m = TIME_HHMM_RE.match(str(policy.get("backup_schedule_time") or "02:00"))
    if m:
        hh, mm = int(m.group(1)), int(m.group(2))

    freq = policy.get("backup_frequency", "daily")
    candidate = now_local.replace(hour=hh, minute=mm, second=0, microsecond=0)

    if freq == "every_12h":
        second_slot = candidate + timedelta(hours=12)
        if candidate <= now_local:
            candidate = second_slot if second_slot > now_local else candidate + timedelta(days=1)
    elif freq == "weekly":
        # Sunday (weekday == 6)
        days_ahead = (6 - now_local.weekday()) % 7
        candidate = candidate + timedelta(days=days_ahead)
        if candidate <= now_local:
            candidate = candidate + timedelta(days=7)
    else:  # daily
        if candidate <= now_local:
            candidate = candidate + timedelta(days=1)

    return {
        "enabled": True,
        "next_run_at": candidate.astimezone(timezone.utc).isoformat(),
        "local_display": candidate.strftime("%d.%m.%Y %H:%M"),
        "timezone": tz_str,
    }


def get_database_telemetry() -> dict[str, Any]:
    table_counts = _get_table_counts()
    total_records = sum(table_counts.values())
    pg_dump_available = shutil.which("pg_dump") is not None
    psql_available = shutil.which("psql") is not None

    if is_postgres():
        try:
            ver_row = db.session.execute(text("SELECT version()")).scalar() or "PostgreSQL"
            # Shorten verbose version string e.g. "PostgreSQL 16.4 ..." -> "PostgreSQL 16.4"
            ver_short = " ".join(str(ver_row).split()[:2])
            db_size = int(db.session.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0)
            tables_total = int(
                db.session.execute(
                    text("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
                ).scalar()
                or 0
            )
            db_name = str(db.session.execute(text("SELECT current_database()")).scalar() or "police_staff_manager")
        except Exception:
            ver_short = "PostgreSQL"
            db_size = 0
            tables_total = 0
            db_name = "police_staff_manager"

        return {
            "engine": "postgresql",
            "engine_label": ver_short,
            "database_name": db_name,
            "size_bytes": db_size,
            "size_human": format_bytes(db_size),
            "tables_count": tables_total,
            "total_records": total_records,
            "table_counts": table_counts,
            "pg_dump_available": pg_dump_available,
            "psql_available": psql_available,
            "native_sql_mode": pg_dump_available and psql_available,
        }

    # SQLite telemetry
    try:
        ver = db.session.execute(text("SELECT sqlite_version()")).scalar() or "3"
        tables_total = int(
            db.session.execute(text("SELECT count(*) FROM sqlite_master WHERE type='table'")).scalar() or 0
        )
    except Exception:
        ver = "3"
        tables_total = 0

    url = make_url(str(current_app.config.get("SQLALCHEMY_DATABASE_URI") or ""))
    db_file = url.database if url.database and url.database != ":memory:" else None
    db_size = os.path.getsize(db_file) if (db_file and os.path.isfile(db_file)) else 0

    return {
        "engine": "sqlite",
        "engine_label": f"SQLite {ver}",
        "database_name": os.path.basename(db_file) if db_file else "in-memory",
        "size_bytes": db_size,
        "size_human": format_bytes(db_size) if db_size else "În memorie",
        "tables_count": tables_total,
        "total_records": total_records,
        "table_counts": table_counts,
        "pg_dump_available": pg_dump_available,
        "psql_available": psql_available,
        "native_sql_mode": False,
    }


def _infer_trigger_from_filename(filename: str) -> str:
    low = filename.lower()
    if low.startswith("pre_restore_"):
        return "pre_restore"
    if low.startswith("auto_") or low.startswith("scheduled_"):
        return "scheduled"
    if low.startswith("uploaded_"):
        return "uploaded"
    if low.startswith("manual_"):
        return "manual"
    return "cli"


def list_backups() -> list[dict[str, Any]]:
    bdir = get_backup_dir()
    policy = get_backup_policy()
    retention_days = max(1, int(policy["backup_retention_days"]))
    now = _utcnow()
    items: list[dict[str, Any]] = []

    for entry in os.listdir(bdir):
        if not FILENAME_RE.match(entry):
            continue
        full = os.path.join(bdir, entry)
        if not os.path.isfile(full):
            continue
        st = os.stat(full)
        meta = _read_sidecar(full)

        created_at_iso = meta.get("created_at")
        if created_at_iso:
            try:
                created_dt = datetime.fromisoformat(created_at_iso.replace("Z", "+00:00"))
                if created_dt.tzinfo is None:
                    created_dt = created_dt.replace(tzinfo=timezone.utc)
            except Exception:
                created_dt = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
        else:
            created_dt = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)

        age_days = max(0, int((now - created_dt).total_seconds() // 86400))
        expires_in_days = max(0, retention_days - age_days)
        trigger = meta.get("trigger") or _infer_trigger_from_filename(entry)
        fmt = "json.gz" if entry.endswith(".json.gz") else ("sql.gz" if entry.endswith(".sql.gz") else "sql")

        items.append(
            {
                "filename": entry,
                "format": fmt,
                "size_bytes": st.st_size,
                "size_human": format_bytes(st.st_size),
                "uncompressed_bytes": meta.get("uncompressed_bytes"),
                "uncompressed_human": format_bytes(meta["uncompressed_bytes"]) if meta.get("uncompressed_bytes") else None,
                "created_at": created_dt.isoformat(),
                "age_days": age_days,
                "expires_in_days": expires_in_days,
                "trigger": trigger,
                "trigger_label": TRIGGER_LABELS.get(trigger, trigger),
                "created_by": meta.get("created_by") or ("Sistem / CLI" if trigger in {"cli", "scheduled"} else "Administrator"),
                "note": meta.get("note") or "",
                "sha256": meta.get("sha256") or "",
                "sha256_short": (meta.get("sha256") or "")[:12],
                "integrity_verified": bool(meta.get("integrity_verified", bool(meta.get("sha256")))),
                "last_verified_at": meta.get("last_verified_at"),
                "db_engine": meta.get("db_engine") or ("postgresql" if fmt.startswith("sql") else "sqlite"),
                "db_version": meta.get("db_version") or "",
                "table_counts": meta.get("table_counts") or {},
            }
        )

    items.sort(key=lambda x: x["created_at"], reverse=True)
    return items


def get_storage_stats(backups: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    bdir = get_backup_dir()
    items = backups if backups is not None else list_backups()
    total_archive_bytes = sum(b["size_bytes"] for b in items)
    usage = shutil.disk_usage(bdir)
    used_pct = round((usage.used / usage.total) * 100, 1) if usage.total else 0.0
    return {
        "directory": bdir,
        "host_path": "./postgres/backups",
        "writable": os.access(bdir, os.W_OK),
        "archives_count": len(items),
        "archives_total_bytes": total_archive_bytes,
        "archives_total_human": format_bytes(total_archive_bytes),
        "disk_total_bytes": usage.total,
        "disk_total_human": format_bytes(usage.total),
        "disk_free_bytes": usage.free,
        "disk_free_human": format_bytes(usage.free),
        "disk_used_percent": used_pct,
    }


def _json_default(obj: Any) -> Any:
    if isinstance(obj, datetime):
        return {"__dt__": obj.isoformat()}
    if isinstance(obj, date):
        return {"__d__": obj.isoformat()}
    if isinstance(obj, Decimal):
        return float(obj)
    return str(obj)


def _decode_json_val(val: Any) -> Any:
    if isinstance(val, dict):
        if "__dt__" in val and len(val) == 1:
            dt = datetime.fromisoformat(val["__dt__"])
            return dt.replace(tzinfo=None) if dt.tzinfo else dt
        if "__d__" in val and len(val) == 1:
            return date.fromisoformat(val["__d__"])
    return val


def _pg_env_and_args() -> tuple[dict[str, str], list[str], str]:
    url = make_url(str(current_app.config["SQLALCHEMY_DATABASE_URI"]))
    env = os.environ.copy()
    if url.password:
        env["PGPASSWORD"] = str(url.password)
    args: list[str] = []
    if url.host:
        args.extend(["-h", str(url.host)])
    if url.port:
        args.extend(["-p", str(url.port)])
    if url.username:
        args.extend(["-U", str(url.username)])
    db_name = str(url.database or "police_staff_manager")
    args.extend(["-d", db_name])
    return env, args, db_name


def create_backup(
    *,
    trigger: str = "manual",
    created_by: str = "Administrator",
    note: str = "",
    apply_retention: bool = False,
) -> dict[str, Any]:
    """Create a compressed, checksummed database backup."""
    bdir = get_backup_dir()
    telemetry = get_database_telemetry()
    tz_name = str(get_setting("timezone", "Europe/Bucharest"))
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = timezone.utc

    stamp = datetime.now(tz).strftime("%Y%m%d_%H%M%S")
    prefix = {
        "manual": "manual",
        "scheduled": "auto",
        "pre_restore": "pre_restore",
    }.get(trigger, "manual")

    db_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", telemetry["database_name"] or "propolis")[:32]
    use_pg_native = is_postgres() and telemetry["pg_dump_available"]
    ext = "sql.gz" if use_pg_native else "json.gz"

    base_name = f"{prefix}_{db_slug}_{stamp}.{ext}"
    final_path = os.path.join(bdir, base_name)
    # Guarantee uniqueness even if two backups happen within the same second
    counter = 1
    while os.path.exists(final_path):
        base_name = f"{prefix}_{db_slug}_{stamp}_{counter}.{ext}"
        final_path = os.path.join(bdir, base_name)
        counter += 1

    tmp_path = f"{final_path}.tmp"
    uncompressed_bytes = 0

    try:
        if use_pg_native:
            env, conn_args, _ = _pg_env_and_args()
            cmd = [
                "pg_dump",
                *conn_args,
                "--clean",
                "--if-exists",
                "--no-owner",
                "--no-acl",
                "--format=plain",
            ]
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
            )
            assert proc.stdout is not None and proc.stderr is not None
            with gzip.open(tmp_path, "wb", compresslevel=9) as gz_out:
                for raw_line in proc.stdout:
                    # pg_dump 17 emits `SET transaction_timeout = 0;` which fails on PostgreSQL 16 servers
                    if raw_line.strip() == b"SET transaction_timeout = 0;":
                        continue
                    uncompressed_bytes += len(raw_line)
                    gz_out.write(raw_line)
            stderr_bytes = proc.stderr.read()
            ret = proc.wait(timeout=180)
            if ret != 0:
                err_msg = stderr_bytes.decode("utf-8", errors="replace").strip()
                raise RuntimeError(f"pg_dump a eșuat (cod {ret}): {err_msg or 'eroare necunoscută'}")
        else:
            # Portable logical gzipped JSON backup (SQLite / local dev / pytest)
            tables_payload: dict[str, list[dict[str, Any]]] = {}
            for table in db.metadata.sorted_tables:
                rows = db.session.execute(table.select()).mappings().all()
                tables_payload[table.name] = [dict(r) for r in rows]

            snapshot = {
                "schema": "propolis-logical-v1",
                "created_at": _utcnow().isoformat(),
                "engine": telemetry["engine"],
                "engine_label": telemetry["engine_label"],
                "database_name": telemetry["database_name"],
                "tables": tables_payload,
            }
            raw_bytes = json.dumps(snapshot, default=_json_default, ensure_ascii=False).encode("utf-8")
            uncompressed_bytes = len(raw_bytes)
            with gzip.open(tmp_path, "wb", compresslevel=9) as gz_out:
                gz_out.write(raw_bytes)

        os.replace(tmp_path, final_path)
        sha256_hex = _compute_file_sha256(final_path)
        size_bytes = os.path.getsize(final_path)
        now_iso = _utcnow().isoformat()

        meta = {
            "filename": base_name,
            "format": ext,
            "trigger": trigger,
            "created_at": now_iso,
            "created_by": created_by,
            "note": (note or "").strip()[:240],
            "sha256": sha256_hex,
            "size_bytes": size_bytes,
            "uncompressed_bytes": uncompressed_bytes,
            "integrity_verified": True,
            "last_verified_at": now_iso,
            "db_engine": telemetry["engine"],
            "db_version": telemetry["engine_label"],
            "table_counts": telemetry["table_counts"],
        }
        _write_sidecar(final_path, meta)

        pruned = []
        if apply_retention:
            pruned = prune_old_backups(keep_latest_filename=base_name)["deleted"]

        item = next((b for b in list_backups() if b["filename"] == base_name), None)
        return {"backup": item, "pruned_files": pruned}
    except Exception:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        raise


def verify_backup_file(filename: str) -> dict[str, Any]:
    """Verify gzip integrity, SQL/JSON structure, and SHA-256 checksum."""
    path = _safe_backup_path(filename)
    if not os.path.isfile(path):
        raise FileNotFoundError("Arhiva de backup nu a fost găsită.")

    actual_sha = _compute_file_sha256(path)
    meta = _read_sidecar(path)
    expected_sha = meta.get("sha256")
    checksum_matches = (expected_sha == actual_sha) if expected_sha else True

    uncompressed_bytes = 0
    is_valid_content = False
    details = ""
    create_table_count = 0
    logical_tables_count = 0

    try:
        if filename.endswith(".json.gz"):
            with gzip.open(path, "rb") as gz:
                raw = gz.read()
                uncompressed_bytes = len(raw)
            parsed = json.loads(raw.decode("utf-8"))
            if isinstance(parsed, dict) and parsed.get("schema") == "propolis-logical-v1" and isinstance(parsed.get("tables"), dict):
                is_valid_content = True
                logical_tables_count = len(parsed["tables"])
                details = f"Arhivă JSON logică validă ({logical_tables_count} tabele, {format_bytes(uncompressed_bytes)} necomprimat)."
            else:
                details = "Structura JSON nu corespunde formatului ProPolIS."
        else:
            opener = gzip.open if filename.endswith(".gz") else open
            head_sample = bytearray()
            with opener(path, "rb") as fh:
                while True:
                    chunk = fh.read(65536)
                    if not chunk:
                        break
                    uncompressed_bytes += len(chunk)
                    if len(head_sample) < 16384:
                        head_sample.extend(chunk[: 16384 - len(head_sample)])
                    create_table_count += chunk.count(b"CREATE TABLE")

            head_text = head_sample.decode("utf-8", errors="ignore")
            sql_markers = ("PostgreSQL database dump", "CREATE TABLE", "SET statement_timeout", "INSERT INTO", "COPY ")
            if uncompressed_bytes > 0 and any(m in head_text for m in sql_markers):
                is_valid_content = True
                details = (
                    f"Arhivă SQL PostgreSQL validă ({create_table_count} definiții de tabele, "
                    f"{format_bytes(uncompressed_bytes)} necomprimat)."
                )
            else:
                details = "Conținutul fișierului nu pare a fi un dump SQL PostgreSQL valid."
    except (gzip.BadGzipFile, EOFError, OSError, json.JSONDecodeError) as exc:
        return {
            "filename": filename,
            "valid": False,
            "checksum_matches": checksum_matches,
            "sha256": actual_sha,
            "uncompressed_bytes": uncompressed_bytes,
            "details": f"Arhivă coruptă sau trunchiată: {exc}",
            "verified_at": _utcnow().isoformat(),
        }

    valid = bool(is_valid_content and checksum_matches)
    now_iso = _utcnow().isoformat()
    meta["sha256"] = actual_sha
    meta["uncompressed_bytes"] = uncompressed_bytes
    meta["integrity_verified"] = valid
    meta["last_verified_at"] = now_iso
    if not meta.get("created_at"):
        meta["created_at"] = datetime.fromtimestamp(os.path.getmtime(path), tz=timezone.utc).isoformat()
    _write_sidecar(path, meta)

    return {
        "filename": filename,
        "valid": valid,
        "checksum_matches": checksum_matches,
        "sha256": actual_sha,
        "sha256_short": actual_sha[:12],
        "uncompressed_bytes": uncompressed_bytes,
        "uncompressed_human": format_bytes(uncompressed_bytes),
        "tables_detected": create_table_count or logical_tables_count,
        "details": details if checksum_matches else "ATENȚIE: Amprenta SHA-256 diferă față de cea înregistrată la creare!",
        "verified_at": now_iso,
    }


def delete_backup_file(filename: str) -> dict[str, Any]:
    path = _safe_backup_path(filename)
    if not os.path.isfile(path):
        raise FileNotFoundError("Arhiva de backup nu a fost găsită.")
    size_bytes = os.path.getsize(path)
    os.remove(path)
    mp = _meta_path_for(path)
    if os.path.isfile(mp):
        try:
            os.remove(mp)
        except OSError:
            pass
    return {"filename": filename, "freed_bytes": size_bytes, "freed_human": format_bytes(size_bytes)}


def prune_old_backups(keep_latest_filename: str | None = None) -> dict[str, Any]:
    """Delete archives exceeding retention_days or max_count while always preserving at least the newest archive."""
    policy = get_backup_policy()
    retention_days = max(1, int(policy["backup_retention_days"]))
    max_count = max(1, int(policy["backup_max_count"]))
    backups = list_backups()
    if len(backups) <= 1:
        return {"deleted": [], "deleted_count": 0, "freed_bytes": 0, "freed_human": "0 B"}

    cutoff = _utcnow() - timedelta(days=retention_days)
    deleted: list[str] = []
    freed_bytes = 0

    for idx, item in enumerate(backups):
        fname = item["filename"]
        # Always preserve the newest backup and any explicitly pinned filename
        if idx == 0 or (keep_latest_filename and fname == keep_latest_filename):
            continue
        created_dt = datetime.fromisoformat(item["created_at"].replace("Z", "+00:00"))
        over_count = idx >= max_count
        expired = created_dt < cutoff
        if over_count or expired:
            res = delete_backup_file(fname)
            deleted.append(fname)
            freed_bytes += res["freed_bytes"]

    return {
        "deleted": deleted,
        "deleted_count": len(deleted),
        "freed_bytes": freed_bytes,
        "freed_human": format_bytes(freed_bytes),
    }


def save_uploaded_backup(file_storage, *, uploaded_by: str, note: str = "") -> dict[str, Any]:
    orig_name = os.path.basename(file_storage.filename or "").strip()
    low = orig_name.lower()
    if low.endswith(".sql.gz"):
        ext = "sql.gz"
        stem = orig_name[:-7]
    elif low.endswith(".json.gz"):
        ext = "json.gz"
        stem = orig_name[:-8]
    elif low.endswith(".sql"):
        ext = "sql"
        stem = orig_name[:-4]
    else:
        raise ValueError("Format neacceptat. Încărcați un fișier .sql.gz, .sql sau .json.gz.")

    safe_stem = re.sub(r"[^A-Za-z0-9_-]", "_", stem).strip("_")[:48] or "backup"
    stamp = _utcnow().strftime("%Y%m%d_%H%M%S")
    filename = f"uploaded_{stamp}_{safe_stem}.{ext}"
    dest = _safe_backup_path(filename)
    file_storage.save(dest)

    max_mb = int(current_app.config.get("MAX_BACKUP_UPLOAD_MB", 50))
    if os.path.getsize(dest) > max_mb * 1024 * 1024:
        os.remove(dest)
        raise ValueError(f"Fișierul depășește limita maximă permisă de {max_mb} MB.")

    # Verify uploaded file structure immediately
    ver = verify_backup_file(filename)
    if not ver["valid"]:
        delete_backup_file(filename)
        raise ValueError(f"Fișierul încărcat a fost respins la validare: {ver['details']}")

    meta = _read_sidecar(dest)
    meta.update(
        {
            "filename": filename,
            "format": ext,
            "trigger": "uploaded",
            "created_by": uploaded_by,
            "note": (note or f"Încărcat din {orig_name}").strip()[:240],
            "size_bytes": os.path.getsize(dest),
        }
    )
    _write_sidecar(dest, meta)
    item = next((b for b in list_backups() if b["filename"] == filename), None)
    return {"backup": item, "verification": ver}


def restore_backup_file(filename: str, *, initiated_by: str) -> dict[str, Any]:
    """Safely restore database from a verified backup archive, taking a pre-restore safety snapshot first."""
    path = _safe_backup_path(filename)
    if not os.path.isfile(path):
        raise FileNotFoundError("Arhiva selectată pentru restaurare nu există.")

    verification = verify_backup_file(filename)
    if not verification["valid"]:
        raise ValueError(f"Restaurarea a fost anulată — arhiva nu a trecut verificarea de integritate: {verification['details']}")

    policy = get_backup_policy()
    safety_backup = None
    if policy.get("backup_include_pre_restore", True):
        safety_res = create_backup(
            trigger="pre_restore",
            created_by=initiated_by,
            note=f"Snapshot automat de siguranță înainte de restaurarea {filename}",
            apply_retention=False,
        )
        safety_backup = safety_res["backup"]

    if filename.endswith(".json.gz"):
        with gzip.open(path, "rb") as gz:
            payload = json.loads(gz.read().decode("utf-8"))
        tables_data = payload.get("tables") or {}
        sorted_tables = list(db.metadata.sorted_tables)
        try:
            for tbl in reversed(sorted_tables):
                db.session.execute(tbl.delete())
            for tbl in sorted_tables:
                rows = tables_data.get(tbl.name) or []
                if rows:
                    decoded_rows = [
                        {col: _decode_json_val(v) for col, v in row.items() if col in tbl.c}
                        for row in rows
                    ]
                    db.session.execute(tbl.insert(), decoded_rows)
            db.session.commit()
        except Exception:
            db.session.rollback()
            raise
    else:
        if not is_postgres() or shutil.which("psql") is None:
            raise RuntimeError("Restaurarea SQL necesită conexiune PostgreSQL și utilitarul psql instalat.")

        env, conn_args, db_name = _pg_env_and_args()

        # Read SQL into buffer (capped by backup size) and ensure PG 16 compatibility + clean schema if needed
        opener = gzip.open if filename.endswith(".gz") else open
        with opener(path, "rb") as fh:
            sql_bytes = fh.read()

        # Strip PostgreSQL 17-only GUC if restoring onto a PostgreSQL 16 server
        sql_bytes = sql_bytes.replace(b"SET transaction_timeout = 0;\r\n", b"").replace(
            b"SET transaction_timeout = 0;\n", b""
        )

        has_clean_drops = (b"DROP TABLE" in sql_bytes[:65536]) or (b"DROP SCHEMA" in sql_bytes[:65536])
        if not has_clean_drops:
            sql_bytes = b"DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n" + sql_bytes

        # Release SQLAlchemy pooled sessions so DROP TABLE / SCHEMA will not deadlock
        db.session.remove()
        db.engine.dispose()

        # Terminate other idle connections on the same DB cleanly
        try:
            import psycopg2

            url = make_url(str(current_app.config["SQLALCHEMY_DATABASE_URI"]))
            admin_conn = psycopg2.connect(
                host=url.host,
                port=url.port or 5432,
                user=url.username,
                password=url.password,
                dbname=db_name,
            )
            admin_conn.autocommit = True
            with admin_conn.cursor() as cur:
                cur.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = current_database() AND pid <> pg_backend_pid();"
                )
            admin_conn.close()
        except Exception:
            pass

        cmd = [
            "psql",
            *conn_args,
            "-v",
            "ON_ERROR_STOP=1",
            "--single-transaction",
            "-q",
        ]
        res = subprocess.run(
            cmd,
            input=sql_bytes,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
            timeout=180,
        )
        db.engine.dispose()
        if res.returncode != 0:
            err = res.stderr.decode("utf-8", errors="replace").strip()
            raise RuntimeError(
                f"Restaurarea PostgreSQL a eșuat și a fost anulată tranzacțional (baza de date a rămas intactă): {err}"
            )

    # Verify restored DB responds cleanly
    db.session.execute(text("SELECT 1"))
    telemetry_after = get_database_telemetry()
    return {
        "restored_from": filename,
        "safety_backup": safety_backup,
        "telemetry": telemetry_after,
    }


def _check_and_run_scheduled_backup(app: Flask) -> None:
    with app.app_context():
        policy = get_backup_policy()
        if not policy.get("backup_auto_enabled") or policy.get("backup_frequency") == "manual":
            return

        bdir = get_backup_dir()
        lock_path = os.path.join(bdir, ".scheduler.lock")
        lock_fh = None
        try:
            lock_fh = open(lock_path, "w", encoding="utf-8")
            if fcntl is not None:
                try:
                    fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    return

            tz_str = str(get_setting("timezone", "Europe/Bucharest"))
            try:
                tz = ZoneInfo(tz_str)
            except Exception:
                tz = timezone.utc

            now_local = datetime.now(tz)
            m = TIME_HHMM_RE.match(str(policy.get("backup_schedule_time") or "02:00"))
            hh, mm = (int(m.group(1)), int(m.group(2))) if m else (2, 0)
            freq = policy.get("backup_frequency", "daily")

            # Determine if we are past the current cycle slot and haven't backed up yet in this slot
            backups = list_backups()
            scheduled_backups = [b for b in backups if b["trigger"] == "scheduled"]
            last_auto_dt = None
            if scheduled_backups:
                last_auto_dt = datetime.fromisoformat(scheduled_backups[0]["created_at"].replace("Z", "+00:00")).astimezone(tz)

            slot_dt = now_local.replace(hour=hh, minute=mm, second=0, microsecond=0)
            due = False

            if freq == "daily":
                if now_local >= slot_dt and (last_auto_dt is None or last_auto_dt < slot_dt):
                    due = True
            elif freq == "every_12h":
                slot2 = slot_dt + timedelta(hours=12)
                latest_slot = slot2 if now_local >= slot2 else (slot_dt if now_local >= slot_dt else None)
                if latest_slot and (last_auto_dt is None or last_auto_dt < latest_slot):
                    due = True
            elif freq == "weekly":
                if now_local.weekday() == 6 and now_local >= slot_dt and (last_auto_dt is None or last_auto_dt < slot_dt):
                    due = True

            if due:
                create_backup(
                    trigger="scheduled",
                    created_by="Planificator Automat ProPolIS",
                    note=f"Backup automat ({freq}) conform politicii de retenție {policy['backup_retention_days']} zile",
                    apply_retention=bool(policy.get("backup_auto_prune", True)),
                )
        except Exception:
            app.logger.exception("Eroare în planificatorul automat de backup")
        finally:
            if lock_fh is not None:
                try:
                    if fcntl is not None:
                        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_UN)
                    lock_fh.close()
                except Exception:
                    pass


def start_backup_scheduler(app: Flask) -> None:
    """Start a lightweight background thread checking automated backup schedule every 60s."""
    global _SCHEDULER_STARTED
    if app.testing:
        return
    with _SCHEDULER_LOCK:
        if _SCHEDULER_STARTED:
            return
        _SCHEDULER_STARTED = True

    def _loop() -> None:
        # Initial delay so Gunicorn workers and migrations finish booting cleanly
        time.sleep(25)
        while True:
            _check_and_run_scheduled_backup(app)
            time.sleep(60)

    t = threading.Thread(target=_loop, name="propolis-backup-scheduler", daemon=True)
    t.start()
