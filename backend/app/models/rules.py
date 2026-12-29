import uuid
from app.extensions import db
from app.models.base import TimestampMixin, utcnow


class SchedulingRule(TimestampMixin, db.Model):
    __tablename__ = "scheduling_rules"

    id = db.Column(db.Integer, primary_key=True)
    uuid = db.Column(
        db.String(36),
        unique=True,
        nullable=False,
        default=lambda: str(uuid.uuid4()),
        index=True,
    )
    name = db.Column(db.String(200), nullable=False, index=True)
    description = db.Column(db.Text, default="", nullable=False)
    category = db.Column(db.String(60), default="general", nullable=False, index=True)
    priority = db.Column(db.Integer, default=3, nullable=False, index=True)  # 1 (Highest) .. 5 (Info)
    sort_order = db.Column(db.Integer, default=0, nullable=False)
    status = db.Column(db.String(30), default="draft", nullable=False, index=True)  # active, inactive, draft
    severity = db.Column(db.String(30), default="WARNING", nullable=False)  # INFO, WARNING, RESTRICTED, BLOCKING
    version = db.Column(db.Integer, default=1, nullable=False)

    # Canonical validated JSON snapshots (kept in sync with normalized child tables)
    condition_tree = db.Column(db.JSON, nullable=False)
    then_actions = db.Column(db.JSON, nullable=False)
    else_actions = db.Column(db.JSON, default=list, nullable=False)

    has_conflict = db.Column(db.Boolean, default=False, nullable=False, index=True)
    conflict_details = db.Column(db.JSON, nullable=True)

    last_executed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    execution_count = db.Column(db.Integer, default=0, nullable=False)

    created_by_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    condition_groups = db.relationship(
        "SchedulingRuleConditionGroup",
        back_populates="rule",
        cascade="all, delete-orphan",
        order_by="SchedulingRuleConditionGroup.sort_order.asc()",
    )
    conditions = db.relationship(
        "SchedulingRuleCondition",
        back_populates="rule",
        cascade="all, delete-orphan",
        order_by="SchedulingRuleCondition.sort_order.asc()",
    )
    actions = db.relationship(
        "SchedulingRuleAction",
        back_populates="rule",
        cascade="all, delete-orphan",
        order_by="SchedulingRuleAction.sort_order.asc()",
    )
    created_by = db.relationship("User", foreign_keys=[created_by_id])
    updated_by = db.relationship("User", foreign_keys=[updated_by_id])

    def to_dict(self, include_summary: bool = False) -> dict:
        data = {
            "id": self.id,
            "uuid": self.uuid,
            "name": self.name,
            "description": self.description,
            "category": self.category,
            "priority": self.priority,
            "sort_order": self.sort_order,
            "status": self.status,
            "severity": self.severity,
            "version": self.version,
            "condition_tree": self.condition_tree,
            "then_actions": self.then_actions or [],
            "else_actions": self.else_actions or [],
            "has_conflict": self.has_conflict,
            "conflict_details": self.conflict_details or [],
            "last_executed_at": self.last_executed_at.isoformat() if self.last_executed_at else None,
            "execution_count": self.execution_count,
            "created_by_id": self.created_by_id,
            "created_by_name": self.created_by.full_name if self.created_by else None,
            "updated_by_id": self.updated_by_id,
            "updated_by_name": self.updated_by.full_name if self.updated_by else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_summary:
            from app.services.scheduling_rules_engine import (
                summarize_actions,
                summarize_condition_tree,
            )

            data["conditions_summary"] = summarize_condition_tree(self.condition_tree)
            data["actions_summary"] = summarize_actions(self.then_actions or [], self.else_actions or [])
        return data


class SchedulingRuleConditionGroup(db.Model):
    __tablename__ = "scheduling_rule_condition_groups"

    id = db.Column(db.Integer, primary_key=True)
    rule_id = db.Column(
        db.Integer, db.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_group_id = db.Column(
        db.Integer,
        db.ForeignKey("scheduling_rule_condition_groups.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    client_key = db.Column(db.String(64), default="", nullable=False)
    logical_operator = db.Column(db.String(10), default="AND", nullable=False)  # AND, OR
    is_negated = db.Column(db.Boolean, default=False, nullable=False)
    sort_order = db.Column(db.Integer, default=0, nullable=False)

    rule = db.relationship("SchedulingRule", back_populates="condition_groups")
    conditions = db.relationship(
        "SchedulingRuleCondition",
        back_populates="group",
        cascade="all, delete-orphan",
    )


class SchedulingRuleCondition(db.Model):
    __tablename__ = "scheduling_rule_conditions"

    id = db.Column(db.Integer, primary_key=True)
    rule_id = db.Column(
        db.Integer, db.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False, index=True
    )
    group_id = db.Column(
        db.Integer,
        db.ForeignKey("scheduling_rule_condition_groups.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_key = db.Column(db.String(64), default="", nullable=False)
    field = db.Column(db.String(80), nullable=False)
    operator = db.Column(db.String(40), nullable=False)
    value_json = db.Column(db.JSON, nullable=True)
    is_negated = db.Column(db.Boolean, default=False, nullable=False)
    sort_order = db.Column(db.Integer, default=0, nullable=False)

    rule = db.relationship("SchedulingRule", back_populates="conditions")
    group = db.relationship("SchedulingRuleConditionGroup", back_populates="conditions")


class SchedulingRuleAction(db.Model):
    __tablename__ = "scheduling_rule_actions"

    id = db.Column(db.Integer, primary_key=True)
    rule_id = db.Column(
        db.Integer, db.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch = db.Column(db.String(10), default="THEN", nullable=False)  # THEN, ELSE
    action_type = db.Column(db.String(80), nullable=False)
    severity = db.Column(db.String(30), default="WARNING", nullable=False)
    params_json = db.Column(db.JSON, nullable=True)
    message = db.Column(db.Text, default="", nullable=False)
    sort_order = db.Column(db.Integer, default=0, nullable=False)

    rule = db.relationship("SchedulingRule", back_populates="actions")


class SchedulingRuleExecution(db.Model):
    """Immutable historical record of every scheduling rule evaluation."""

    __tablename__ = "scheduling_rule_executions"

    id = db.Column(db.Integer, primary_key=True)
    rule_id = db.Column(
        db.Integer, db.ForeignKey("scheduling_rules.id", ondelete="SET NULL"), nullable=True, index=True
    )
    rule_uuid = db.Column(db.String(36), default="", nullable=False, index=True)
    rule_name = db.Column(db.String(200), nullable=False)
    rule_version = db.Column(db.Integer, default=1, nullable=False)
    rule_priority = db.Column(db.Integer, default=3, nullable=False)

    operation_type = db.Column(db.String(50), default="shift.validate", nullable=False, index=True)
    is_simulation = db.Column(db.Boolean, default=False, nullable=False, index=True)

    triggered_by_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    triggered_by_username = db.Column(db.String(100), default="system", nullable=False)

    personnel_id = db.Column(
        db.Integer, db.ForeignKey("personnel.id", ondelete="SET NULL"), nullable=True, index=True
    )
    personnel_name = db.Column(db.String(200), default="", nullable=False)

    shift_id = db.Column(
        db.Integer, db.ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    target_date = db.Column(db.Date, nullable=True, index=True)

    matched = db.Column(db.Boolean, default=False, nullable=False, index=True)
    conditions_evaluated = db.Column(db.JSON, nullable=False)
    actions_executed = db.Column(db.JSON, nullable=False)
    final_result = db.Column(db.String(40), default="ALLOWED", nullable=False, index=True)
    severity = db.Column(db.String(30), default="INFO", nullable=False)
    explanation = db.Column(db.Text, default="", nullable=False)

    override_requested = db.Column(db.Boolean, default=False, nullable=False)
    override_reason = db.Column(db.Text, nullable=True)

    executed_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "rule_id": self.rule_id,
            "rule_uuid": self.rule_uuid,
            "rule_name": self.rule_name,
            "rule_version": self.rule_version,
            "rule_priority": self.rule_priority,
            "operation_type": self.operation_type,
            "is_simulation": self.is_simulation,
            "triggered_by_id": self.triggered_by_id,
            "triggered_by_username": self.triggered_by_username,
            "personnel_id": self.personnel_id,
            "personnel_name": self.personnel_name,
            "shift_id": self.shift_id,
            "target_date": self.target_date.isoformat() if self.target_date else None,
            "matched": self.matched,
            "conditions_evaluated": self.conditions_evaluated or [],
            "actions_executed": self.actions_executed or [],
            "final_result": self.final_result,
            "severity": self.severity,
            "explanation": self.explanation,
            "override_requested": self.override_requested,
            "override_reason": self.override_reason,
            "executed_at": self.executed_at.isoformat() if self.executed_at else None,
        }


class SchedulingRuleOverride(db.Model):
    """Immutable record of authorized overrides of scheduling rule restrictions."""

    __tablename__ = "scheduling_rule_overrides"

    id = db.Column(db.Integer, primary_key=True)
    execution_id = db.Column(
        db.Integer,
        db.ForeignKey("scheduling_rule_executions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    rule_id = db.Column(
        db.Integer, db.ForeignKey("scheduling_rules.id", ondelete="SET NULL"), nullable=True, index=True
    )
    rule_name = db.Column(db.String(200), nullable=False)
    shift_id = db.Column(
        db.Integer, db.ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    personnel_id = db.Column(
        db.Integer, db.ForeignKey("personnel.id", ondelete="SET NULL"), nullable=True, index=True
    )
    authorized_by_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    authorized_by_username = db.Column(db.String(100), default="", nullable=False)
    overridden_severity = db.Column(db.String(30), default="RESTRICTED", nullable=False)
    reason = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "execution_id": self.execution_id,
            "rule_id": self.rule_id,
            "rule_name": self.rule_name,
            "shift_id": self.shift_id,
            "personnel_id": self.personnel_id,
            "authorized_by_id": self.authorized_by_id,
            "authorized_by_username": self.authorized_by_username,
            "overridden_severity": self.overridden_severity,
            "reason": self.reason,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
