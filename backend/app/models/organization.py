from app.extensions import db
from app.models.base import TimestampMixin


class Department(TimestampMixin, db.Model):
    __tablename__ = "departments"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(150), unique=True, nullable=False)
    code = db.Column(db.String(40), unique=True, nullable=False, index=True)
    description = db.Column(db.Text, default="", nullable=False)
    head_name = db.Column(db.String(150), default="", nullable=False)
    location = db.Column(db.String(200), default="", nullable=False)
    is_active = db.Column(db.Boolean, default=True, nullable=False, index=True)

    teams = db.relationship("Team", back_populates="department", lazy="dynamic")
    personnel = db.relationship("Personnel", back_populates="department", lazy="dynamic")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "code": self.code,
            "description": self.description,
            "head_name": self.head_name,
            "location": self.location,
            "is_active": self.is_active,
            "team_count": self.teams.count(),
            "personnel_count": self.personnel.count(),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }


class Team(TimestampMixin, db.Model):
    __tablename__ = "teams"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(150), nullable=False)
    code = db.Column(db.String(40), unique=True, nullable=False, index=True)
    department_id = db.Column(
        db.Integer,
        db.ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    leader_personnel_id = db.Column(
        db.Integer,
        db.ForeignKey(
            "personnel.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_teams_leader_personnel",
        ),
        nullable=True,
    )
    min_staff_per_shift = db.Column(db.Integer, default=2, nullable=False)
    color = db.Column(db.String(16), default="#2878D0", nullable=False)
    description = db.Column(db.Text, default="", nullable=False)
    is_active = db.Column(db.Boolean, default=True, nullable=False, index=True)

    department = db.relationship("Department", back_populates="teams")
    members = db.relationship(
        "Personnel",
        back_populates="team",
        foreign_keys="Personnel.team_id",
        lazy="dynamic",
    )
    leader = db.relationship(
        "Personnel",
        foreign_keys=[leader_personnel_id],
        post_update=True,
    )

    def to_dict(self, include_members: bool = False) -> dict:
        data = {
            "id": self.id,
            "name": self.name,
            "code": self.code,
            "department_id": self.department_id,
            "department_name": self.department.name if self.department else None,
            "leader_personnel_id": self.leader_personnel_id,
            "leader_name": self.leader.full_name if self.leader else None,
            "min_staff_per_shift": self.min_staff_per_shift,
            "color": self.color,
            "description": self.description,
            "is_active": self.is_active,
            "member_count": self.members.count(),
            "active_member_count": self.members.filter_by(employment_status="active").count(),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_members:
            ordered = self.members.order_by(
                Personnel.last_name.asc(),
                Personnel.first_name.asc(),
            ).all()
            data["members"] = [
                {
                    "id": m.id,
                    "full_name": m.full_name,
                    "rank": m.rank,
                    "position": m.position,
                    "badge_number": m.badge_number,
                    "employment_status": m.employment_status,
                    "photo_url": f"/api/v1/personnel/{m.id}/photo" if m.photo_filename else None,
                }
                for m in ordered
            ]
        return data


class Personnel(TimestampMixin, db.Model):
    __tablename__ = "personnel"

    id = db.Column(db.Integer, primary_key=True)
    first_name = db.Column(db.String(100), nullable=False, index=True)
    last_name = db.Column(db.String(100), nullable=False, index=True)
    badge_number = db.Column(db.String(60), unique=True, nullable=False, index=True)
    rank = db.Column(db.String(120), nullable=False, index=True)
    position = db.Column(db.String(150), nullable=False)
    department_id = db.Column(
        db.Integer,
        db.ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    team_id = db.Column(
        db.Integer,
        db.ForeignKey("teams.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    phone = db.Column(db.String(40), default="", nullable=False)
    email = db.Column(db.String(180), default="", nullable=False)
    employment_status = db.Column(
        db.String(40),
        default="active",
        nullable=False,
        index=True,
    )  # active, inactive, on_leave, temporarily_unavailable
    hire_date = db.Column(db.Date, nullable=True)
    notes = db.Column(db.Text, default="", nullable=False)
    photo_filename = db.Column(db.String(255), nullable=True)

    department = db.relationship("Department", back_populates="personnel")
    team = db.relationship(
        "Team",
        back_populates="members",
        foreign_keys=[team_id],
    )
    availabilities = db.relationship(
        "PersonnelAvailability",
        back_populates="personnel",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )
    shifts = db.relationship(
        "Shift",
        back_populates="personnel",
        lazy="dynamic",
    )

    @property
    def full_name(self) -> str:
        return f"{self.last_name} {self.first_name}".strip()

    def to_dict(self, include_schedule_summary: bool = False) -> dict:
        data = {
            "id": self.id,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "full_name": self.full_name,
            "badge_number": self.badge_number,
            "rank": self.rank,
            "position": self.position,
            "department_id": self.department_id,
            "department_name": self.department.name if self.department else None,
            "team_id": self.team_id,
            "team_name": self.team.name if self.team else None,
            "team_color": self.team.color if self.team else None,
            "phone": self.phone,
            "email": self.email,
            "employment_status": self.employment_status,
            "hire_date": self.hire_date.isoformat() if self.hire_date else None,
            "notes": self.notes,
            "has_photo": bool(self.photo_filename),
            "photo_url": f"/api/v1/personnel/{self.id}/photo" if self.photo_filename else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_schedule_summary:
            data["schedule_summary"] = None
        return data


class PersonnelAvailability(TimestampMixin, db.Model):
    __tablename__ = "personnel_availability"
    __table_args__ = (
        db.CheckConstraint("end_date >= start_date", name="ck_availability_date_range"),
    )

    id = db.Column(db.Integer, primary_key=True)
    personnel_id = db.Column(
        db.Integer,
        db.ForeignKey("personnel.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    availability_type = db.Column(
        db.String(40),
        nullable=False,
        index=True,
    )  # vacation, medical_leave, parental_leave, training, detached, unavailable, available
    start_date = db.Column(db.Date, nullable=False, index=True)
    end_date = db.Column(db.Date, nullable=False, index=True)
    status = db.Column(
        db.String(30),
        default="approved",
        nullable=False,
        index=True,
    )  # approved, pending, rejected
    reason = db.Column(db.Text, default="", nullable=False)
    created_by_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    personnel = db.relationship("Personnel", back_populates="availabilities")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "personnel_id": self.personnel_id,
            "personnel_name": self.personnel.full_name if self.personnel else None,
            "personnel_rank": self.personnel.rank if self.personnel else None,
            "personnel_badge": self.personnel.badge_number if self.personnel else None,
            "team_name": self.personnel.team.name if (self.personnel and self.personnel.team) else None,
            "availability_type": self.availability_type,
            "start_date": self.start_date.isoformat(),
            "end_date": self.end_date.isoformat(),
            "status": self.status,
            "reason": self.reason,
            "created_by_id": self.created_by_id,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
