"""Add Advanced Scheduling Rules Engine tables and RBAC permissions

Revision ID: 0002_scheduling_rules
Revises: 0001_initial_schema
Create Date: 2026-12-29 15:30:00.000000
"""
from datetime import datetime, timezone
from alembic import op
import sqlalchemy as sa

revision = "0002_scheduling_rules"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade():
    # 1. scheduling_rules
    op.create_table(
        "scheduling_rules",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("category", sa.String(length=60), nullable=False, server_default="general"),
        sa.Column("priority", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="draft"),
        sa.Column("severity", sa.String(length=30), nullable=False, server_default="WARNING"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("condition_tree", sa.JSON(), nullable=False),
        sa.Column("then_actions", sa.JSON(), nullable=False),
        sa.Column("else_actions", sa.JSON(), nullable=False),
        sa.Column("has_conflict", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("conflict_details", sa.JSON(), nullable=True),
        sa.Column("last_executed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("execution_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("uuid", name="uq_scheduling_rules_uuid"),
    )
    op.create_index("ix_scheduling_rules_uuid", "scheduling_rules", ["uuid"])
    op.create_index("ix_scheduling_rules_name", "scheduling_rules", ["name"])
    op.create_index("ix_scheduling_rules_category", "scheduling_rules", ["category"])
    op.create_index("ix_scheduling_rules_priority", "scheduling_rules", ["priority"])
    op.create_index("ix_scheduling_rules_status", "scheduling_rules", ["status"])
    op.create_index("ix_scheduling_rules_has_conflict", "scheduling_rules", ["has_conflict"])

    # 2. scheduling_rule_condition_groups
    op.create_table(
        "scheduling_rule_condition_groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("rule_id", sa.Integer(), sa.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "parent_group_id",
            sa.Integer(),
            sa.ForeignKey("scheduling_rule_condition_groups.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("client_key", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("logical_operator", sa.String(length=10), nullable=False, server_default="AND"),
        sa.Column("is_negated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_srcg_rule_id", "scheduling_rule_condition_groups", ["rule_id"])
    op.create_index("ix_srcg_parent_group_id", "scheduling_rule_condition_groups", ["parent_group_id"])

    # 3. scheduling_rule_conditions
    op.create_table(
        "scheduling_rule_conditions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("rule_id", sa.Integer(), sa.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "group_id",
            sa.Integer(),
            sa.ForeignKey("scheduling_rule_condition_groups.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("client_key", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("field", sa.String(length=80), nullable=False),
        sa.Column("operator", sa.String(length=40), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=True),
        sa.Column("is_negated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_src_rule_id", "scheduling_rule_conditions", ["rule_id"])
    op.create_index("ix_src_group_id", "scheduling_rule_conditions", ["group_id"])

    # 4. scheduling_rule_actions
    op.create_table(
        "scheduling_rule_actions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("rule_id", sa.Integer(), sa.ForeignKey("scheduling_rules.id", ondelete="CASCADE"), nullable=False),
        sa.Column("branch", sa.String(length=10), nullable=False, server_default="THEN"),
        sa.Column("action_type", sa.String(length=80), nullable=False),
        sa.Column("severity", sa.String(length=30), nullable=False, server_default="WARNING"),
        sa.Column("params_json", sa.JSON(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False, server_default=""),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_sra_rule_id", "scheduling_rule_actions", ["rule_id"])

    # 5. scheduling_rule_executions
    op.create_table(
        "scheduling_rule_executions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("rule_id", sa.Integer(), sa.ForeignKey("scheduling_rules.id", ondelete="SET NULL"), nullable=True),
        sa.Column("rule_uuid", sa.String(length=36), nullable=False, server_default=""),
        sa.Column("rule_name", sa.String(length=200), nullable=False),
        sa.Column("rule_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("rule_priority", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("operation_type", sa.String(length=50), nullable=False, server_default="shift.validate"),
        sa.Column("is_simulation", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("triggered_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("triggered_by_username", sa.String(length=100), nullable=False, server_default="system"),
        sa.Column("personnel_id", sa.Integer(), sa.ForeignKey("personnel.id", ondelete="SET NULL"), nullable=True),
        sa.Column("personnel_name", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("shift_id", sa.Integer(), sa.ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("target_date", sa.Date(), nullable=True),
        sa.Column("matched", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("conditions_evaluated", sa.JSON(), nullable=False),
        sa.Column("actions_executed", sa.JSON(), nullable=False),
        sa.Column("final_result", sa.String(length=40), nullable=False, server_default="ALLOWED"),
        sa.Column("severity", sa.String(length=30), nullable=False, server_default="INFO"),
        sa.Column("explanation", sa.Text(), nullable=False, server_default=""),
        sa.Column("override_requested", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("override_reason", sa.Text(), nullable=True),
        sa.Column("executed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sre_rule_id", "scheduling_rule_executions", ["rule_id"])
    op.create_index("ix_sre_rule_uuid", "scheduling_rule_executions", ["rule_uuid"])
    op.create_index("ix_sre_operation_type", "scheduling_rule_executions", ["operation_type"])
    op.create_index("ix_sre_is_simulation", "scheduling_rule_executions", ["is_simulation"])
    op.create_index("ix_sre_triggered_by_id", "scheduling_rule_executions", ["triggered_by_id"])
    op.create_index("ix_sre_personnel_id", "scheduling_rule_executions", ["personnel_id"])
    op.create_index("ix_sre_shift_id", "scheduling_rule_executions", ["shift_id"])
    op.create_index("ix_sre_target_date", "scheduling_rule_executions", ["target_date"])
    op.create_index("ix_sre_matched", "scheduling_rule_executions", ["matched"])
    op.create_index("ix_sre_final_result", "scheduling_rule_executions", ["final_result"])
    op.create_index("ix_sre_executed_at", "scheduling_rule_executions", ["executed_at"])

    # 6. scheduling_rule_overrides
    op.create_table(
        "scheduling_rule_overrides",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "execution_id",
            sa.Integer(),
            sa.ForeignKey("scheduling_rule_executions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("rule_id", sa.Integer(), sa.ForeignKey("scheduling_rules.id", ondelete="SET NULL"), nullable=True),
        sa.Column("rule_name", sa.String(length=200), nullable=False),
        sa.Column("shift_id", sa.Integer(), sa.ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("personnel_id", sa.Integer(), sa.ForeignKey("personnel.id", ondelete="SET NULL"), nullable=True),
        sa.Column("authorized_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("authorized_by_username", sa.String(length=100), nullable=False, server_default=""),
        sa.Column("overridden_severity", sa.String(length=30), nullable=False, server_default="RESTRICTED"),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sro_execution_id", "scheduling_rule_overrides", ["execution_id"])
    op.create_index("ix_sro_rule_id", "scheduling_rule_overrides", ["rule_id"])
    op.create_index("ix_sro_shift_id", "scheduling_rule_overrides", ["shift_id"])
    op.create_index("ix_sro_personnel_id", "scheduling_rule_overrides", ["personnel_id"])
    op.create_index("ix_sro_authorized_by_id", "scheduling_rule_overrides", ["authorized_by_id"])
    op.create_index("ix_sro_created_at", "scheduling_rule_overrides", ["created_at"])

    # Idempotently seed the 7 new rules.* permissions for already-initialized databases
    conn = op.get_bind()
    now = datetime.now(timezone.utc)
    new_perms = [
        ("rules.view", "Vizualizare Reguli de Programare", "rules", "Vizualizarea regulilor de programare și a istoricului de execuție"),
        ("rules.create", "Creare Reguli de Programare", "rules", "Crearea de reguli noi și utilizarea șabloanelor de programare"),
        ("rules.edit", "Editare Reguli de Programare", "rules", "Modificarea condițiilor, acțiunilor și parametrilor regulilor"),
        ("rules.delete", "Ștergere Reguli de Programare", "rules", "Ștergerea regulilor de programare configurate"),
        ("rules.activate", "Activare / Dezactivare Reguli", "rules", "Activarea sau dezactivarea regulilor de programare"),
        ("rules.simulate", "Simulare și Testare Reguli", "rules", "Testarea regulilor în simulator fără modificarea programului real"),
        ("rules.manage_priorities", "Gestionare Priorități Reguli", "rules", "Reordonarea priorităților și a ordinii de evaluare a regulilor"),
    ]
    perm_ids = {}
    for code, name, module, desc in new_perms:
        row = conn.execute(sa.text("SELECT id FROM permissions WHERE code = :code"), {"code": code}).fetchone()
        if row:
            perm_ids[code] = row[0]
        else:
            conn.execute(
                sa.text(
                    "INSERT INTO permissions (code, name, module, description, created_at, updated_at) "
                    "VALUES (:code, :name, :module, :desc, :now, :now)"
                ),
                {"code": code, "name": name, "module": module, "desc": desc, "now": now},
            )
            row = conn.execute(sa.text("SELECT id FROM permissions WHERE code = :code"), {"code": code}).fetchone()
            if row:
                perm_ids[code] = row[0]

    role_grants = {
        "super_admin": list(perm_ids.keys()),
        "administrator": list(perm_ids.keys()),
        "supervisor": ["rules.view", "rules.simulate"],
    }
    for slug, codes in role_grants.items():
        role_row = conn.execute(sa.text("SELECT id FROM roles WHERE slug = :slug"), {"slug": slug}).fetchone()
        if not role_row:
            continue
        role_id = role_row[0]
        for code in codes:
            pid = perm_ids.get(code)
            if not pid:
                continue
            exists = conn.execute(
                sa.text("SELECT 1 FROM role_permissions WHERE role_id = :rid AND permission_id = :pid"),
                {"rid": role_id, "pid": pid},
            ).fetchone()
            if not exists:
                conn.execute(
                    sa.text("INSERT INTO role_permissions (role_id, permission_id) VALUES (:rid, :pid)"),
                    {"rid": role_id, "pid": pid},
                )


def downgrade():
    op.drop_table("scheduling_rule_overrides")
    op.drop_table("scheduling_rule_executions")
    op.drop_table("scheduling_rule_actions")
    op.drop_table("scheduling_rule_conditions")
    op.drop_table("scheduling_rule_condition_groups")
    op.drop_table("scheduling_rules")
