import os
from flask import Flask, g, jsonify, request
from sqlalchemy import or_, text

from app.api.audit import audit_bp
from app.api.auth import auth_bp
from app.api.availability import availability_bp
from app.api.backups import backups_bp
from app.api.dashboard import dashboard_bp
from app.api.departments import departments_bp
from app.api.errors import register_error_handlers
from app.api.notifications import notifications_bp
from app.api.personnel import personnel_bp
from app.api.reports import reports_bp
from app.api.roles import roles_bp
from app.api.rules import rules_bp
from app.api.settings import settings_bp
from app.api.setup import setup_bp
from app.api.shifts import shifts_bp
from app.api.teams import teams_bp
from app.api.users import users_bp
from app.config import Config
from app.extensions import cors, db, jwt, limiter, migrate
from app.models import Department, Personnel, Team, User
from app.security import register_security_headers
from app.security.rbac import require_auth
from app.services.backup_service import start_backup_scheduler


def create_app(config_class=Config) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_class)

    os.makedirs(os.path.join(app.config["UPLOAD_FOLDER"], "avatars"), exist_ok=True)
    os.makedirs(app.config["BACKUP_FOLDER"], exist_ok=True)

    # Initialize extensions
    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)
    limiter.init_app(app)
    cors.init_app(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
    )

    register_security_headers(app)
    register_error_handlers(app, jwt)

    # Register blueprints
    for bp in (
        setup_bp,
        auth_bp,
        users_bp,
        roles_bp,
        departments_bp,
        teams_bp,
        personnel_bp,
        availability_bp,
        shifts_bp,
        rules_bp,
        dashboard_bp,
        reports_bp,
        notifications_bp,
        audit_bp,
        settings_bp,
        backups_bp,
    ):
        app.register_blueprint(bp)

    start_backup_scheduler(app)

    @app.get("/api/v1/health")
    def health():
        try:
            db.session.execute(text("SELECT 1"))
            db_ok = True
        except Exception:
            db_ok = False
        return jsonify({"status": "ok" if db_ok else "degraded", "database": db_ok}), (200 if db_ok else 503)

    @app.get("/api/v1/search")
    @require_auth
    def global_search():
        q_str = (request.args.get("q") or "").strip()
        if len(q_str) < 2:
            return jsonify({"personnel": [], "teams": [], "departments": [], "users": []})

        like = f"%{q_str}%"
        user = g.current_user
        result = {"personnel": [], "teams": [], "departments": [], "users": []}

        if user.has_permission("personnel.view"):
            people = (
                Personnel.query.filter(
                    or_(
                        Personnel.first_name.ilike(like),
                        Personnel.last_name.ilike(like),
                        Personnel.badge_number.ilike(like),
                        Personnel.rank.ilike(like),
                    )
                )
                .limit(6)
                .all()
            )
            result["personnel"] = [
                {"id": p.id, "label": p.full_name, "sublabel": f"{p.rank} · {p.badge_number}", "url": f"/personnel/{p.id}"}
                for p in people
            ]

        if user.has_permission("teams.view"):
            teams = Team.query.filter(or_(Team.name.ilike(like), Team.code.ilike(like))).limit(5).all()
            result["teams"] = [
                {"id": t.id, "label": t.name, "sublabel": t.code, "url": "/teams"}
                for t in teams
            ]

        if user.has_permission("departments.view"):
            depts = Department.query.filter(or_(Department.name.ilike(like), Department.code.ilike(like))).limit(5).all()
            result["departments"] = [
                {"id": d.id, "label": d.name, "sublabel": d.code, "url": "/departments"}
                for d in depts
            ]

        if user.has_permission("users.view"):
            users = User.query.filter(or_(User.full_name.ilike(like), User.username.ilike(like), User.email.ilike(like))).limit(5).all()
            result["users"] = [
                {"id": u.id, "label": u.full_name, "sublabel": f"@{u.username}", "url": "/users"}
                for u in users
            ]

        return jsonify(result)

    return app
