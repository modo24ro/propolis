from app.extensions import db
from app.models.base import TimestampMixin


class ShiftType(TimestampMixin, db.Model):
    __tablename__ = "shift_types"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), unique=True, nullable=False)
    code = db.Column(db.String(40), unique=True, nullable=False, index=True)
    color = db.Column(db.String(16), default="#2878D0", nullable=False)
    default_start_time = db.Column(db.String(5), nullable=True)  # HH:MM
    default_end_time = db.Column(db.String(5), nullable=True)  # HH:MM
    crosses_midnight = db.Column(db.Boolean, default=False, nullable=False)
    description = db.Column(db.String(255), default="", nullable=False)
    is_active = db.Column(db.Boolean, default=True, nullable=False)
    sort_order = db.Column(db.Integer, default=0, nullable=False)

    shifts = db.relationship("Shift", back_populates="shift_type", lazy="dynamic")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "code": self.code,
            "color": self.color,
            "default_start_time": self.default_start_time,
            "default_end_time": self.default_end_time,
            "crosses_midnight": self.crosses_midnight,
            "description": self.description,
            "is_active": self.is_active,
            "sort_order": self.sort_order,
        }


class Shift(TimestampMixin, db.Model):
    __tablename__ = "shifts"
    __table_args__ = (
        db.CheckConstraint("end_datetime > start_datetime", name="ck_shift_end_after_start"),
        db.Index("ix_shifts_personnel_window", "personnel_id", "start_datetime", "end_datetime"),
        db.Index("ix_shifts_date_status", "shift_date", "status"),
    )

    id = db.Column(db.Integer, primary_key=True)
    personnel_id = db.Column(
        db.Integer,
        db.ForeignKey("personnel.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    team_id = db.Column(
        db.Integer,
        db.ForeignKey("teams.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    department_id = db.Column(
        db.Integer,
        db.ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    shift_type_id = db.Column(
        db.Integer,
        db.ForeignKey("shift_types.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    shift_date = db.Column(db.Date, nullable=False, index=True)
    start_datetime = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    end_datetime = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    duration_minutes = db.Column(db.Integer, nullable=False)

    location = db.Column(db.String(200), default="", nullable=False)
    notes = db.Column(db.Text, default="", nullable=False)
    status = db.Column(
        db.String(30),
        default="published",
        nullable=False,
        index=True,
    )  # draft, published, cancelled

    has_override = db.Column(db.Boolean, default=False, nullable=False)
    override_reason = db.Column(db.Text, nullable=True)

    created_by_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_by_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    personnel = db.relationship("Personnel", back_populates="shifts")
    team = db.relationship("Team")
    department = db.relationship("Department")
    shift_type = db.relationship("ShiftType", back_populates="shifts")

    def to_dict(self, tz_name: str = "Europe/Bucharest") -> dict:
        from zoneinfo import ZoneInfo

        tz = ZoneInfo(tz_name)
        start_dt = self.start_datetime
        end_dt = self.end_datetime
        if start_dt.tzinfo is None:
            from datetime import timezone as _tz
            start_dt = start_dt.replace(tzinfo=_tz.utc)
        if end_dt.tzinfo is None:
            from datetime import timezone as _tz
            end_dt = end_dt.replace(tzinfo=_tz.utc)

        local_start = start_dt.astimezone(tz)
        local_end = end_dt.astimezone(tz)

        return {
            "id": self.id,
            "personnel_id": self.personnel_id,
            "personnel_name": self.personnel.full_name if self.personnel else None,
            "personnel_rank": self.personnel.rank if self.personnel else None,
            "personnel_badge": self.personnel.badge_number if self.personnel else None,
            "team_id": self.team_id,
            "team_name": self.team.name if self.team else None,
            "team_color": self.team.color if self.team else None,
            "department_id": self.department_id,
            "department_name": self.department.name if self.department else None,
            "shift_type_id": self.shift_type_id,
            "shift_type_name": self.shift_type.name if self.shift_type else None,
            "shift_type_code": self.shift_type.code if self.shift_type else None,
            "shift_type_color": self.shift_type.color if self.shift_type else "#2878D0",
            "shift_date": self.shift_date.isoformat(),
            "start_datetime": local_start.isoformat(),
            "end_datetime": local_end.isoformat(),
            "start_time": local_start.strftime("%H:%M"),
            "end_time": local_end.strftime("%H:%M"),
            "crosses_midnight": local_end.date() > local_start.date(),
            "duration_minutes": self.duration_minutes,
            "duration_hours": round(self.duration_minutes / 60.0, 2),
            "location": self.location,
            "notes": self.notes,
            "status": self.status,
            "has_override": self.has_override,
            "override_reason": self.override_reason,
            "created_by_id": self.created_by_id,
            "updated_by_id": self.updated_by_id,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
