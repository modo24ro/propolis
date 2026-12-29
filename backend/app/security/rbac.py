from functools import wraps
from flask import g, jsonify
from flask_jwt_extended import get_jwt, get_jwt_identity, verify_jwt_in_request

from app.extensions import db
from app.models.auth import User, UserSession
from app.models.base import utcnow

# Canonical Granular Permissions Registry
DEFAULT_PERMISSIONS: list[tuple[str, str, str, str]] = [
    # Dashboard
    ("dashboard.view", "Vizualizare Tablou de Bord", "dashboard", "Acces la tabloul de bord operațional"),
    # Users
    ("users.view", "Vizualizare Utilizatori", "users", "Vizualizarea listei de conturi utilizator"),
    ("users.create", "Creare Utilizatori", "users", "Crearea de conturi noi de utilizator"),
    ("users.edit", "Editare Utilizatori", "users", "Modificarea datelor, rolurilor și stării utilizatorilor"),
    ("users.delete", "Ștergere Utilizatori", "users", "Ștergerea conturilor de utilizator"),
    # Roles & Permissions
    ("roles.view", "Vizualizare Roluri și Permisiuni", "roles", "Vizualizarea rolurilor și matricei de permisiuni"),
    ("roles.manage", "Administrare Roluri și Permisiuni", "roles", "Crearea, editarea și configurarea permisiunilor rolurilor"),
    # Personnel
    ("personnel.view", "Vizualizare Personal", "personnel", "Vizualizarea registrului de personal și profilelor"),
    ("personnel.create", "Adăugare Personal", "personnel", "Înregistrarea și importul de personal nou"),
    ("personnel.edit", "Editare Personal", "personnel", "Modificarea datelor și stării personalului"),
    ("personnel.delete", "Ștergere Personal", "personnel", "Ștergerea fișelor de personal"),
    # Departments
    ("departments.view", "Vizualizare Departamente", "departments", "Vizualizarea structurii de departamente"),
    ("departments.manage", "Administrare Departamente", "departments", "Crearea, editarea și dezactivarea departamentelor"),
    # Teams
    ("teams.view", "Vizualizare Echipe", "teams", "Vizualizarea echipelor și grupelor de lucru"),
    ("teams.manage", "Administrare Echipe", "teams", "Crearea, editarea și configurarea echipelor"),
    # Availability
    ("availability.view", "Vizualizare Disponibilitate", "availability", "Vizualizarea concediilor și indisponibilităților"),
    ("availability.manage", "Administrare Disponibilitate", "availability", "Înregistrarea și aprobarea perioadelor de disponibilitate"),
    # Schedules & Shifts
    ("schedules.view", "Vizualizare Planificări", "schedules", "Vizualizarea calendarului și turelor planificate"),
    ("schedules.create", "Creare Ture", "schedules", "Crearea de ture noi și duplicarea programelor"),
    ("schedules.edit", "Editare Ture", "schedules", "Modificarea, mutarea și redimensionarea turelor"),
    ("schedules.delete", "Ștergere Ture", "schedules", "Anularea și ștergerea turelor"),
    ("schedules.publish", "Publicare Planificări", "schedules", "Publicarea planificărilor către personal și notificarea echipelor"),
    ("schedules.override", "Forțare Avertismente Planificare", "schedules", "Suprascrierea avertismentelor de odihnă/ore cu confirmare și audit"),
    # Scheduling Rules Engine
    ("rules.view", "Vizualizare Reguli de Programare", "rules", "Vizualizarea regulilor de programare și a istoricului de execuție"),
    ("rules.create", "Creare Reguli de Programare", "rules", "Crearea de reguli noi și utilizarea șabloanelor de programare"),
    ("rules.edit", "Editare Reguli de Programare", "rules", "Modificarea condițiilor, acțiunilor și parametrilor regulilor"),
    ("rules.delete", "Ștergere Reguli de Programare", "rules", "Ștergerea regulilor de programare configurate"),
    ("rules.activate", "Activare / Dezactivare Reguli", "rules", "Activarea sau dezactivarea regulilor de programare"),
    ("rules.simulate", "Simulare și Testare Reguli", "rules", "Testarea regulilor în simulator fără modificarea programului real"),
    ("rules.manage_priorities", "Gestionare Priorități Reguli", "rules", "Reordonarea priorităților și a ordinii de evaluare a regulilor"),
    # Reports
    ("reports.view", "Vizualizare și Export Rapoarte", "reports", "Generarea și exportul rapoartelor PDF, Excel și CSV"),
    # Notifications
    ("notifications.view", "Vizualizare Notificări", "notifications", "Acces la centrul intern de notificări"),
    # Audit Logs
    ("audit.view", "Vizualizare Jurnal Audit", "audit", "Vizualizarea și exportul jurnalului de audit"),
    # Settings
    ("settings.manage", "Administrare Setări Sistem", "settings", "Configurarea parametrilor sistemului, tipurilor de ture și securității"),
]

ALL_PERM_CODES = [p[0] for p in DEFAULT_PERMISSIONS]

DEFAULT_ROLES: list[dict] = [
    {
        "name": "Super Administrator",
        "slug": "super_admin",
        "description": "Acces complet neîngrădit la toate modulele, administratorii, permisiunile și setările sistemului.",
        "is_system": True,
        "priority": 100,
        "permissions": ALL_PERM_CODES,
    },
    {
        "name": "Administrator",
        "slug": "administrator",
        "description": "Administrare personal, planificări, echipe, departamente, rapoarte și conturi utilizator conform permisiunilor.",
        "is_system": True,
        "priority": 80,
        "permissions": [
            "dashboard.view",
            "users.view",
            "users.create",
            "users.edit",
            "roles.view",
            "personnel.view",
            "personnel.create",
            "personnel.edit",
            "personnel.delete",
            "departments.view",
            "departments.manage",
            "teams.view",
            "teams.manage",
            "availability.view",
            "availability.manage",
            "schedules.view",
            "schedules.create",
            "schedules.edit",
            "schedules.delete",
            "schedules.publish",
            "schedules.override",
            "rules.view",
            "rules.create",
            "rules.edit",
            "rules.delete",
            "rules.activate",
            "rules.simulate",
            "rules.manage_priorities",
            "reports.view",
            "notifications.view",
            "audit.view",
        ],
    },
    {
        "name": "Supervisor / Coordinator",
        "slug": "supervisor",
        "description": "Coordonare personal asignat, creare și modificare planificări, gestionare disponibilitate și ture operaționale.",
        "is_system": True,
        "priority": 60,
        "permissions": [
            "dashboard.view",
            "personnel.view",
            "personnel.edit",
            "departments.view",
            "teams.view",
            "availability.view",
            "availability.manage",
            "schedules.view",
            "schedules.create",
            "schedules.edit",
            "schedules.delete",
            "schedules.publish",
            "rules.view",
            "rules.simulate",
            "reports.view",
            "notifications.view",
        ],
    },
    {
        "name": "Operator",
        "slug": "operator",
        "description": "Consultare planificări, personal, disponibilitate și echipe conform nivelului de acces.",
        "is_system": True,
        "priority": 40,
        "permissions": [
            "dashboard.view",
            "personnel.view",
            "departments.view",
            "teams.view",
            "availability.view",
            "schedules.view",
            "notifications.view",
        ],
    },
    {
        "name": "Viewer",
        "slug": "viewer",
        "description": "Acces exclusiv în citire (read-only) la secțiunile autorizate.",
        "is_system": True,
        "priority": 20,
        "permissions": [
            "dashboard.view",
            "schedules.view",
            "personnel.view",
            "teams.view",
            "departments.view",
            "notifications.view",
        ],
    },
]


def load_authenticated_user() -> tuple[User | None, tuple | None]:
    """Verify JWT, validate active session & active user account."""
    verify_jwt_in_request()
    identity = get_jwt_identity()
    jwt_data = get_jwt()
    access_jti = jwt_data.get("jti")

    try:
        user_id = int(identity)
    except (TypeError, ValueError):
        return None, (jsonify({"error": "Token invalid."}), 401)

    user = db.session.get(User, user_id)
    if not user or not user.is_active:
        return None, (jsonify({"error": "Cont inactiv sau inexistent."}), 401)

    if user.is_locked():
        return None, (jsonify({"error": "Contul este blocat temporar."}), 403)

    if access_jti:
        session_obj = UserSession.query.filter_by(access_jti=access_jti).first()
        if session_obj and session_obj.is_revoked:
            return None, (jsonify({"error": "Sesiunea a fost revocată. Autentificați-vă din nou."}), 401)
        if session_obj:
            session_obj.last_active_at = utcnow()
            db.session.commit()

    g.current_user = user
    g.current_jwt = jwt_data
    return user, None


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user, err = load_authenticated_user()
        if err:
            return err
        return fn(*args, **kwargs)

    return wrapper


def require_permission(*required_codes: str, any_of: bool = False):
    """Backend-enforced RBAC decorator. Never trust frontend visibility alone."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user, err = load_authenticated_user()
            if err:
                return err

            if user.is_superadmin or any(r.slug == "super_admin" for r in user.roles):
                return fn(*args, **kwargs)

            user_perms = user.get_effective_permissions()
            if any_of:
                allowed = any(code in user_perms for code in required_codes)
            else:
                allowed = all(code in user_perms for code in required_codes)

            if not allowed:
                return (
                    jsonify(
                        {
                            "error": "Nu aveți permisiunile necesare pentru această acțiune.",
                            "code": "FORBIDDEN",
                            "required_permissions": list(required_codes),
                        }
                    ),
                    403,
                )
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def require_superadmin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user, err = load_authenticated_user()
        if err:
            return err
        if not (user.is_superadmin or any(r.slug == "super_admin" for r in user.roles)):
            return (
                jsonify(
                    {
                        "error": "Această operațiune necesită rolul Super Administrator.",
                        "code": "FORBIDDEN",
                    }
                ),
                403,
            )
        return fn(*args, **kwargs)

    return wrapper
