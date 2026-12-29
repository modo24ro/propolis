from app.extensions import db
from app.models.system import ApplicationSetting

DEFAULT_SETTINGS: dict[str, tuple[str, str, str, str]] = {
    # key: (default_value, value_type, category, description)
    "app_name": ("Police Staff Manager", "string", "general", "Denumirea aplicației"),
    "department_name": ("Secția 4 Poliție Iași", "string", "general", "Denumirea unității de poliție"),
    "department_id": ("S4-IS-01", "string", "general", "Codul de identificare al unității"),
    "timezone": ("Europe/Bucharest", "string", "general", "Fusul orar implicit"),
    "language": ("ro", "string", "general", "Limba implicită a interfeței"),
    "min_rest_hours": ("12", "int", "scheduling", "Interval minim de odihnă între ture (ore)"),
    "max_shift_hours": ("12", "int", "scheduling", "Durata maximă recomandată a unei ture (ore)"),
    "max_weekly_hours": ("48", "int", "scheduling", "Limita săptămânală de ore lucrate"),
    "max_failed_logins": ("5", "int", "security", "Număr maxim de autentificări eșuate înainte de blocare"),
    "lockout_minutes": ("15", "int", "security", "Durata blocării temporare a contului (minute)"),
    "session_timeout_minutes": ("480", "int", "security", "Durata maximă de valabilitate a sesiunii (minute)"),
    # Backup Strategy Policy
    "backup_auto_enabled": ("true", "bool", "backup", "Activare backup automat programat al bazei de date"),
    "backup_frequency": ("daily", "string", "backup", "Frecvența backup-ului automat (daily, every_12h, weekly, manual)"),
    "backup_schedule_time": ("02:00", "string", "backup", "Ora execuției automate (HH:MM, fus orar sistem)"),
    "backup_retention_days": ("30", "int", "backup", "Perioada de retenție a arhivelor de backup (zile)"),
    "backup_max_count": ("30", "int", "backup", "Numărul maxim de arhive păstrate simultan"),
    "backup_auto_prune": ("true", "bool", "backup", "Curățare automată a arhivelor expirate după backup"),
    "backup_include_pre_restore": ("true", "bool", "backup", "Creare automată snapshot de siguranță înainte de restaurare"),
}


def get_setting(key: str, default=None):
    row = ApplicationSetting.query.filter_by(key=key).first()
    if row is not None:
        return row.typed_value()
    if key in DEFAULT_SETTINGS:
        raw_val, val_type, _, _ = DEFAULT_SETTINGS[key]
        if val_type == "int":
            return int(raw_val)
        if val_type == "float":
            return float(raw_val)
        if val_type == "bool":
            return raw_val.lower() in {"1", "true", "yes"}
        return raw_val
    return default


def set_setting(key: str, value, updated_by_id: int | None = None) -> ApplicationSetting:
    row = ApplicationSetting.query.filter_by(key=key).first()
    if row is None:
        meta = DEFAULT_SETTINGS.get(key, ("", "string", "general", ""))
        row = ApplicationSetting(
            key=key,
            value=str(value),
            value_type=meta[1],
            category=meta[2],
            description=meta[3],
            updated_by_id=updated_by_id,
        )
        db.session.add(row)
    else:
        row.value = str(value)
        if updated_by_id is not None:
            row.updated_by_id = updated_by_id
    return row


def get_all_settings_dict() -> dict:
    result = {}
    for key, (raw_val, val_type, _, _) in DEFAULT_SETTINGS.items():
        if val_type == "int":
            result[key] = int(raw_val)
        elif val_type == "bool":
            result[key] = raw_val.lower() in {"1", "true", "yes"}
        else:
            result[key] = raw_val
    for row in ApplicationSetting.query.all():
        result[row.key] = row.typed_value()
    return result
