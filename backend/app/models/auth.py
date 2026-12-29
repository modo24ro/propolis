from app.extensions import db
from app.models.base import TimestampMixin, utcnow


role_permissions = db.Table(
    "role_permissions",
    db.Column(
        "role_id",
        db.Integer,
        db.ForeignKey("roles.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    db.Column(
        "permission_id",
        db.Integer,
        db.ForeignKey("permissions.id", ondelete="CASCADE"),
        primary_key=True,
    ),
)

user_roles = db.Table(
    "user_roles",
    db.Column(
        "user_id",
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    db.Column(
        "role_id",
        db.Integer,
        db.ForeignKey("roles.id", ondelete="CASCADE"),
        primary_key=True,
    ),
)


class UserPermission(db.Model):
    __tablename__ = "user_permissions"

    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    permission_id = db.Column(
        db.Integer,
        db.ForeignKey("permissions.id", ondelete="CASCADE"),
        primary_key=True,
    )
    granted = db.Column(db.Boolean, default=True, nullable=False)

    permission = db.relationship("Permission")


class Permission(TimestampMixin, db.Model):
    __tablename__ = "permissions"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(100), unique=True, nullable=False, index=True)
    name = db.Column(db.String(150), nullable=False)
    module = db.Column(db.String(60), nullable=False, index=True)
    description = db.Column(db.String(255), default="", nullable=False)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "code": self.code,
            "name": self.name,
            "module": self.module,
            "description": self.description,
        }


class Role(TimestampMixin, db.Model):
    __tablename__ = "roles"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), unique=True, nullable=False)
    slug = db.Column(db.String(80), unique=True, nullable=False, index=True)
    description = db.Column(db.String(255), default="", nullable=False)
    is_system = db.Column(db.Boolean, default=False, nullable=False)
    priority = db.Column(db.Integer, default=10, nullable=False)

    permissions = db.relationship(
        "Permission",
        secondary=role_permissions,
        lazy="joined",
        backref=db.backref("roles", lazy="dynamic"),
    )

    def to_dict(self, include_permissions: bool = True) -> dict:
        data = {
            "id": self.id,
            "name": self.name,
            "slug": self.slug,
            "description": self.description,
            "is_system": self.is_system,
            "priority": self.priority,
            "user_count": self.users.count(),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_permissions:
            data["permissions"] = sorted([p.code for p in self.permissions])
        return data


class User(TimestampMixin, db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    full_name = db.Column(db.String(150), nullable=False)
    username = db.Column(db.String(80), unique=True, nullable=False, index=True)
    email = db.Column(db.String(180), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)

    is_active = db.Column(db.Boolean, default=True, nullable=False, index=True)
    is_superadmin = db.Column(db.Boolean, default=False, nullable=False)

    failed_login_attempts = db.Column(db.Integer, default=0, nullable=False)
    locked_until = db.Column(db.DateTime(timezone=True), nullable=True)
    last_login_at = db.Column(db.DateTime(timezone=True), nullable=True)
    password_changed_at = db.Column(db.DateTime(timezone=True), nullable=True)

    preferred_language = db.Column(db.String(10), default="ro", nullable=False)
    preferred_theme = db.Column(db.String(20), default="light", nullable=False)

    personnel_id = db.Column(
        db.Integer,
        db.ForeignKey("personnel.id", ondelete="SET NULL"),
        nullable=True,
    )

    roles = db.relationship(
        "Role",
        secondary=user_roles,
        lazy="joined",
        backref=db.backref("users", lazy="dynamic"),
    )
    direct_permissions = db.relationship(
        "UserPermission",
        cascade="all, delete-orphan",
        lazy="joined",
    )
    sessions = db.relationship(
        "UserSession",
        back_populates="user",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )

    def get_effective_permissions(self) -> set[str]:
        if self.is_superadmin or any(r.slug == "super_admin" for r in self.roles):
            return {p.code for p in Permission.query.all()}
        perms: set[str] = set()
        for role in self.roles:
            for perm in role.permissions:
                perms.add(perm.code)
        for up in self.direct_permissions:
            if up.permission:
                if up.granted:
                    perms.add(up.permission.code)
                else:
                    perms.discard(up.permission.code)
        return perms

    def has_permission(self, code: str) -> bool:
        if self.is_superadmin or any(r.slug == "super_admin" for r in self.roles):
            return True
        return code in self.get_effective_permissions()

    def is_locked(self) -> bool:
        if not self.locked_until:
            return False
        now = utcnow()
        lu = self.locked_until
        if lu.tzinfo is None:
            lu = lu.replace(tzinfo=now.tzinfo)
        return lu > now

    def to_dict(self, include_permissions: bool = False) -> dict:
        data = {
            "id": self.id,
            "full_name": self.full_name,
            "username": self.username,
            "email": self.email,
            "is_active": self.is_active,
            "is_superadmin": self.is_superadmin,
            "is_locked": self.is_locked(),
            "locked_until": self.locked_until.isoformat() if self.locked_until else None,
            "failed_login_attempts": self.failed_login_attempts,
            "last_login_at": self.last_login_at.isoformat() if self.last_login_at else None,
            "preferred_language": self.preferred_language,
            "preferred_theme": self.preferred_theme,
            "personnel_id": self.personnel_id,
            "roles": [
                {"id": r.id, "name": r.name, "slug": r.slug}
                for r in sorted(self.roles, key=lambda x: -x.priority)
            ],
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_permissions:
            data["permissions"] = sorted(self.get_effective_permissions())
            data["direct_permissions"] = [
                {
                    "code": up.permission.code,
                    "granted": up.granted,
                }
                for up in self.direct_permissions
                if up.permission
            ]
        return data


class UserSession(db.Model):
    __tablename__ = "user_sessions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    jti = db.Column(db.String(64), unique=True, nullable=False, index=True)
    access_jti = db.Column(db.String(64), nullable=True, index=True)
    ip_address = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(300), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    last_active_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=True)
    is_revoked = db.Column(db.Boolean, default=False, nullable=False, index=True)

    user = db.relationship("User", back_populates="sessions")

    def to_dict(self, current_access_jti: str | None = None) -> dict:
        return {
            "id": self.id,
            "ip_address": self.ip_address,
            "user_agent": self.user_agent,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "last_active_at": self.last_active_at.isoformat() if self.last_active_at else None,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "is_revoked": self.is_revoked,
            "is_current": bool(current_access_jti and self.access_jti == current_access_jti),
        }


class LoginHistory(db.Model):
    __tablename__ = "login_history"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    username_attempted = db.Column(db.String(180), nullable=False)
    success = db.Column(db.Boolean, nullable=False, index=True)
    failure_reason = db.Column(db.String(150), nullable=True)
    ip_address = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(300), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "username_attempted": self.username_attempted,
            "success": self.success,
            "failure_reason": self.failure_reason,
            "ip_address": self.ip_address,
            "user_agent": self.user_agent,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class PasswordResetToken(db.Model):
    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash = db.Column(db.String(128), unique=True, nullable=False, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
