"""
ProPolIS – Advanced Scheduling Rules Engine (Deterministic & Whitelist-Validated).

SECURITY GUARANTEE:
Never executes Python code, JavaScript, SQL, eval(), exec(), or arbitrary expressions
originating from the frontend. All fields, operators, and actions are validated against
strict server-side whitelists.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from flask import g

from app.extensions import db
from app.models.base import utcnow
from app.models.organization import Department, Personnel, PersonnelAvailability, Team
from app.models.rules import (
    SchedulingRule,
    SchedulingRuleAction,
    SchedulingRuleCondition,
    SchedulingRuleConditionGroup,
    SchedulingRuleExecution,
    SchedulingRuleOverride,
)
from app.models.scheduling import Shift, ShiftType
from app.services.notifications import notify_users_by_permission
from app.services.settings_helper import get_setting

NON_AVAILABLE_TYPES = {
    "vacation",
    "medical_leave",
    "parental_leave",
    "training",
    "detached",
    "unavailable",
}

WEEKDAY_LABELS_RO = {
    0: "Luni",
    1: "Marți",
    2: "Miercuri",
    3: "Joi",
    4: "Vineri",
    5: "Sâmbătă",
    6: "Duminică",
}

RULE_CATEGORIES: list[dict[str, str]] = [
    {"id": "rest_hours", "label": "Odihnă și recuperare"},
    {"id": "working_hours", "label": "Limite ore de lucru"},
    {"id": "team_composition", "label": "Componență echipe și efectiv"},
    {"id": "personnel_combination", "label": "Combinații de personal"},
    {"id": "availability", "label": "Disponibilitate și concedii"},
    {"id": "weekend_night", "label": "Ture de noapte și weekend"},
    {"id": "publishing", "label": "Validare și publicare"},
    {"id": "general", "label": "Reguli generale"},
]

SEVERITY_LEVELS: list[dict[str, Any]] = [
    {"id": "INFO", "label": "Informativ", "rank": 1, "description": "Mesaj informativ fără blocare"},
    {"id": "WARNING", "label": "Avertisment", "rank": 2, "description": "Alocare permisă cu atenționare"},
    {"id": "RESTRICTED", "label": "Restricționat", "rank": 3, "description": "Necesită confirmare sau autorizare explicită"},
    {"id": "BLOCKING", "label": "Blocant", "rank": 4, "description": "Alocarea este împiedicată"},
]
SEVERITY_RANK = {s["id"]: s["rank"] for s in SEVERITY_LEVELS}

PRIORITY_LEVELS: list[dict[str, Any]] = [
    {"value": 1, "label": "Prioritate 1 – Critică (Maximă)"},
    {"value": 2, "label": "Prioritate 2 – Ridicată"},
    {"value": 3, "label": "Prioritate 3 – Normală"},
    {"value": 4, "label": "Prioritate 4 – Scăzută"},
    {"value": 5, "label": "Prioritate 5 – Informativă"},
]

# Controlled whitelist of condition fields across all 5 categories
FIELD_CATALOG: list[dict[str, Any]] = [
    # 1. Personnel
    {"id": "personnel.first_name", "label": "Prenume", "category": "personnel", "category_label": "Personal", "type": "text"},
    {"id": "personnel.last_name", "label": "Nume de familie", "category": "personnel", "category_label": "Personal", "type": "text"},
    {"id": "personnel.id", "label": "Cadru de poliție", "category": "personnel", "category_label": "Personal", "type": "personnel_select"},
    {"id": "personnel.badge_number", "label": "Număr matricol / ID intern", "category": "personnel", "category_label": "Personal", "type": "text"},
    {"id": "personnel.rank", "label": "Grad profesional", "category": "personnel", "category_label": "Personal", "type": "text"},
    {"id": "personnel.position", "label": "Funcție", "category": "personnel", "category_label": "Personal", "type": "text"},
    {"id": "personnel.team_id", "label": "Echipa cadrului", "category": "personnel", "category_label": "Personal", "type": "team_select"},
    {"id": "personnel.department_id", "label": "Departamentul cadrului", "category": "personnel", "category_label": "Personal", "type": "department_select"},
    {"id": "personnel.employment_status", "label": "Status angajare", "category": "personnel", "category_label": "Personal", "type": "employment_status"},
    {"id": "personnel.availability_status", "label": "Status disponibilitate", "category": "personnel", "category_label": "Personal", "type": "availability_status"},
    # 2. Scheduling
    {"id": "shift.date", "label": "Data alocată", "category": "scheduling", "category_label": "Planificare", "type": "date"},
    {"id": "shift.day_of_week", "label": "Ziua săptămânii", "category": "scheduling", "category_label": "Planificare", "type": "weekday"},
    {"id": "shift.start_time", "label": "Ora de început", "category": "scheduling", "category_label": "Planificare", "type": "time"},
    {"id": "shift.end_time", "label": "Ora de sfârșit", "category": "scheduling", "category_label": "Planificare", "type": "time"},
    {"id": "shift.time_interval", "label": "Interval orar tură", "category": "scheduling", "category_label": "Planificare", "type": "time_interval"},
    {"id": "shift.duration_hours", "label": "Durata turei (ore)", "category": "scheduling", "category_label": "Planificare", "type": "number"},
    {"id": "shift.shift_type_code", "label": "Tip tură", "category": "scheduling", "category_label": "Planificare", "type": "shift_type_select"},
    {"id": "shift.team_id", "label": "Echipa turei", "category": "scheduling", "category_label": "Planificare", "type": "team_select"},
    {"id": "shift.assigned_count", "label": "Număr personal alocat pe tură", "category": "scheduling", "category_label": "Planificare", "type": "number"},
    {"id": "shift.consecutive_working_days", "label": "Zile lucrătoare consecutive", "category": "scheduling", "category_label": "Planificare", "type": "number"},
    {"id": "shift.previous_shift_type", "label": "Tip tură anterioară", "category": "scheduling", "category_label": "Planificare", "type": "shift_type_select"},
    {"id": "shift.next_shift_type", "label": "Tip tură următoare", "category": "scheduling", "category_label": "Planificare", "type": "shift_type_select"},
    # 3. Working hours
    {"id": "hours.daily", "label": "Ore lucrate zilnic", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.weekly", "label": "Ore lucrate săptămânal", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.monthly", "label": "Ore lucrate lunar", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.last_7_days", "label": "Ore lucrate în ultimele 7 zile", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.rest_between_shifts", "label": "Ore de odihnă între ture", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.night_shifts_month", "label": "Număr ture de noapte (lună)", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    {"id": "hours.weekend_shifts_month", "label": "Număr ture de weekend (lună)", "category": "working_hours", "category_label": "Ore de lucru", "type": "number"},
    # 4. Personnel combinations
    {"id": "combo.person_a_assigned", "label": "Persoana A este alocată pe tură", "category": "combinations", "category_label": "Combinații personal", "type": "personnel_presence"},
    {"id": "combo.person_b_assigned", "label": "Persoana B este alocată pe tură", "category": "combinations", "category_label": "Combinații personal", "type": "personnel_presence"},
    {"id": "combo.pair_assigned_together", "label": "Persoanele A și B sunt alocate împreună", "category": "combinations", "category_label": "Combinații personal", "type": "personnel_pair"},
    {"id": "combo.team_assigned_count", "label": "Număr persoane dintr-o echipă pe tură", "category": "combinations", "category_label": "Combinații personal", "type": "team_count"},
    {"id": "combo.rank_assigned_count", "label": "Număr persoane cu un grad specific pe tură", "category": "combinations", "category_label": "Combinații personal", "type": "rank_count"},
    # 5. Availability
    {"id": "availability.is_available", "label": "Este persoana disponibilă?", "category": "availability", "category_label": "Disponibilitate", "type": "boolean"},
    {"id": "availability.is_on_leave", "label": "Este persoana în concediu?", "category": "availability", "category_label": "Disponibilitate", "type": "boolean"},
    {"id": "availability.is_unavailable_interval", "label": "Este indisponibilă în intervalul selectat?", "category": "availability", "category_label": "Disponibilitate", "type": "boolean"},
    {"id": "availability.has_existing_assignment", "label": "Are deja o tură suprapusă / alocată?", "category": "availability", "category_label": "Disponibilitate", "type": "boolean"},
    {"id": "availability.pair_unavailable_same_day", "label": "Două cadre indisponibile în aceeași zi", "category": "availability", "category_label": "Disponibilitate", "type": "personnel_pair"},
]
FIELD_MAP = {f["id"]: f for f in FIELD_CATALOG}

# Controlled whitelist of operators per field type
OPERATORS_BY_TYPE: dict[str, list[dict[str, str]]] = {
    "text": [
        {"id": "eq", "label": "Este egal cu"},
        {"id": "neq", "label": "Nu este egal cu"},
        {"id": "contains", "label": "Conține"},
        {"id": "not_contains", "label": "Nu conține"},
        {"id": "starts_with", "label": "Începe cu"},
    ],
    "number": [
        {"id": "eq", "label": "Este egal cu (=)"},
        {"id": "neq", "label": "Nu este egal cu (≠)"},
        {"id": "gt", "label": "Mai mare decât (>)"},
        {"id": "lt", "label": "Mai mic decât (<)"},
        {"id": "gte", "label": "Mai mare sau egal (≥)"},
        {"id": "lte", "label": "Mai mic sau egal (≤)"},
        {"id": "between", "label": "Între (interval)"},
    ],
    "date": [
        {"id": "date_is", "label": "Este data"},
        {"id": "date_before", "label": "Este înainte de"},
        {"id": "date_after", "label": "Este după"},
        {"id": "date_between", "label": "Este între datele"},
        {"id": "date_weekday", "label": "Este ziua săptămânii"},
    ],
    "boolean": [
        {"id": "is_true", "label": "Este adevărat (DA)"},
        {"id": "is_false", "label": "Este fals (NU)"},
    ],
    "time": [
        {"id": "time_starts_before", "label": "Începe înainte de"},
        {"id": "time_ends_after", "label": "Se termină după"},
        {"id": "time_within_interval", "label": "Se află în intervalul"},
        {"id": "time_overlaps", "label": "Se suprapune cu intervalul"},
    ],
    "time_interval": [
        {"id": "time_overlaps", "label": "Se suprapune cu intervalul"},
        {"id": "time_starts_before", "label": "Începe înainte de"},
        {"id": "time_ends_after", "label": "Se termină după"},
        {"id": "time_within_interval", "label": "Este în intervalul"},
        {"id": "duration_gt", "label": "Durată mai mare de (ore)"},
        {"id": "duration_lt", "label": "Durată mai mică de (ore)"},
    ],
    "weekday": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "personnel_select": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "team_select": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "department_select": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "shift_type_select": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "employment_status": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "availability_status": [
        {"id": "eq", "label": "Este"},
        {"id": "neq", "label": "Nu este"},
    ],
    "personnel_presence": [
        {"id": "is_true", "label": "Este alocat(ă)"},
        {"id": "is_false", "label": "Nu este alocat(ă)"},
    ],
    "personnel_pair": [
        {"id": "is_true", "label": "Este adevărat (DA)"},
        {"id": "is_false", "label": "Este fals (NU)"},
    ],
    "team_count": [
        {"id": "eq", "label": "Este egal cu (=)"},
        {"id": "gt", "label": "Mai mare decât (>)"},
        {"id": "lt", "label": "Mai mic decât (<)"},
        {"id": "gte", "label": "Mai mare sau egal (≥)"},
        {"id": "lte", "label": "Mai mic sau egal (≤)"},
    ],
    "rank_count": [
        {"id": "eq", "label": "Este egal cu (=)"},
        {"id": "gt", "label": "Mai mare decât (>)"},
        {"id": "lt", "label": "Mai mic decât (<)"},
        {"id": "gte", "label": "Mai mare sau egal (≥)"},
        {"id": "lte", "label": "Mai mic sau egal (≤)"},
    ],
}

ALL_OPERATOR_LABELS: dict[str, str] = {}
for _ops in OPERATORS_BY_TYPE.values():
    for _op in _ops:
        ALL_OPERATOR_LABELS[_op["id"]] = _op["label"]

# Controlled whitelist of THEN / ELSE actions across all 4 categories
ACTION_CATALOG: list[dict[str, Any]] = [
    # Scheduling restrictions
    {"id": "block_assignment", "label": "Blochează alocarea", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": ["target_personnel_id"]},
    {"id": "prevent_overlapping_shifts", "label": "Previne suprapunerea turelor", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": []},
    {"id": "prevent_during_rest_interval", "label": "Previne alocarea în intervalul de odihnă", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": ["min_rest_hours"]},
    {"id": "prevent_beyond_hour_limit", "label": "Previne depășirea limitei de ore lucrate", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": ["max_hours"]},
    {"id": "prevent_specific_shift", "label": "Previne alocarea pe un tip specific de tură", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": ["shift_type_code"]},
    {"id": "restrict_to_team", "label": "Restricționează alocarea doar la o echipă", "category": "restrictions", "category_label": "Restricții planificare", "default_severity": "BLOCKING", "effect": "block", "params": ["team_id"]},
    # Scheduling operations
    {"id": "suggest_another_person", "label": "Sugerează alt cadru disponibil", "category": "operations", "category_label": "Operațiuni planificare", "default_severity": "WARNING", "effect": "suggest", "params": []},
    {"id": "suggest_another_shift", "label": "Sugerează alt tip de tură", "category": "operations", "category_label": "Operațiuni planificare", "default_severity": "WARNING", "effect": "suggest", "params": ["suggested_shift_type_code"]},
    {"id": "suggest_move_date", "label": "Sugerează mutarea pe altă dată", "category": "operations", "category_label": "Operațiuni planificare", "default_severity": "INFO", "effect": "suggest", "params": ["days_offset"]},
    {"id": "mark_understaffed", "label": "Marchează tura ca sub-acoperită", "category": "operations", "category_label": "Operațiuni planificare", "default_severity": "WARNING", "effect": "warn", "params": ["min_required"]},
    {"id": "mark_invalid", "label": "Marchează alocarea ca invalidă", "category": "operations", "category_label": "Operațiuni planificare", "default_severity": "BLOCKING", "effect": "block", "params": []},
    # Notifications
    {"id": "display_warning", "label": "Afișează avertisment", "category": "notifications", "category_label": "Notificări și mesaje", "default_severity": "WARNING", "effect": "warn", "params": []},
    {"id": "display_error", "label": "Afișează eroare blocantă", "category": "notifications", "category_label": "Notificări și mesaje", "default_severity": "BLOCKING", "effect": "block", "params": []},
    {"id": "notify_administrator", "label": "Notifică administratorul", "category": "notifications", "category_label": "Notificări și mesaje", "default_severity": "WARNING", "effect": "notify", "params": []},
    {"id": "notify_supervisor", "label": "Notifică supervizorul / coordonatorul", "category": "notifications", "category_label": "Notificări și mesaje", "default_severity": "WARNING", "effect": "notify", "params": []},
    {"id": "add_schedule_explanation", "label": "Adaugă explicație în planificare", "category": "notifications", "category_label": "Notificări și mesaje", "default_severity": "INFO", "effect": "info", "params": []},
    # Validation
    {"id": "allow_assignment", "label": "Permite alocarea normală", "category": "validation", "category_label": "Validare", "default_severity": "INFO", "effect": "allow", "params": []},
    {"id": "require_admin_confirmation", "label": "Necesită confirmare administrator", "category": "validation", "category_label": "Validare", "default_severity": "RESTRICTED", "effect": "restrict", "params": []},
    {"id": "prevent_schedule_publication", "label": "Previne publicarea programului", "category": "validation", "category_label": "Validare", "default_severity": "BLOCKING", "effect": "block_publish", "params": []},
    {"id": "require_manual_review", "label": "Necesită verificare manuală", "category": "validation", "category_label": "Validare", "default_severity": "RESTRICTED", "effect": "restrict", "params": []},
]
ACTION_MAP = {a["id"]: a for a in ACTION_CATALOG}

# 7 Predefined Configurable Rule Templates (Section 7)
RULE_TEMPLATES: list[dict[str, Any]] = [
    {
        "id": "tpl_min_rest_after_night",
        "name": "Perioadă minimă de odihnă după tură de noapte",
        "description": "Blochează alocarea unei ture noi dacă tura anterioară a fost de noapte și intervalul de odihnă este sub pragul configurat.",
        "category": "rest_hours",
        "priority": 1,
        "severity": "BLOCKING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "shift.previous_shift_type", "operator": "eq", "value": "NIGHT", "negated": False},
                {"id": "c2", "type": "condition", "field": "hours.rest_between_shifts", "operator": "lt", "value": 24, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "prevent_during_rest_interval",
                "severity": "BLOCKING",
                "message": "Intervalul minim de odihnă după tura de noapte (24h) nu este respectat.",
                "params": {"min_rest_hours": 24},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_max_weekly_hours",
        "name": "Limită maximă ore lucrate săptămânal",
        "description": "Blochează alocarea suplimentară atunci când totalul orelor săptămânale depășește limita configurată (ex. 48 ore).",
        "category": "working_hours",
        "priority": 1,
        "severity": "BLOCKING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "hours.weekly", "operator": "gt", "value": 48, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "prevent_beyond_hour_limit",
                "severity": "BLOCKING",
                "message": "Cadrul depășește limita maximă configurată de 48 ore lucrate pe săptămână.",
                "params": {"max_hours": 48},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_personnel_combination",
        "name": "Restricție combinație de personal pe aceeași tură",
        "description": "Dacă persoana A și persoana B sunt deja alocate pe aceeași tură, blochează alocarea persoanei C.",
        "category": "personnel_combination",
        "priority": 2,
        "severity": "BLOCKING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "combo.pair_assigned_together", "operator": "is_true", "value": {"person_a_id": None, "person_b_id": None}, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "block_assignment",
                "severity": "BLOCKING",
                "message": "Combinația selectată de personal nu este permisă pe aceeași tură.",
                "params": {"target_personnel_id": None},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_min_night_composition",
        "name": "Efectiv minim pe tura de noapte",
        "description": "Afișează avertisment și marchează sub-acoperire dacă numărul de cadre alocate pe tura de noapte este sub minimul configurat (3).",
        "category": "team_composition",
        "priority": 2,
        "severity": "WARNING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "shift.shift_type_code", "operator": "eq", "value": "NIGHT", "negated": False},
                {"id": "c2", "type": "condition", "field": "shift.assigned_count", "operator": "lt", "value": 3, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "mark_understaffed",
                "severity": "WARNING",
                "message": "Efectiv insuficient pentru această tură (minim 3 cadre pe tura de noapte).",
                "params": {"min_required": 3},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_team_restriction",
        "name": "Restricție alocare exclusivă pe echipa proprie",
        "description": "Dacă un cadru aparține unei echipe configurate, permite alocarea doar pe turele care aparțin acelei echipe.",
        "category": "team_composition",
        "priority": 2,
        "severity": "BLOCKING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "personnel.team_id", "operator": "eq", "value": "", "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "restrict_to_team",
                "severity": "BLOCKING",
                "message": "Personalul selectat poate fi alocat doar pe turele echipei proprii.",
                "params": {"team_id": "personnel_team"},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_consecutive_days",
        "name": "Limită zile lucrătoare consecutive",
        "description": "Previne alocări suplimentare dacă numărul de zile lucrătoare consecutive depășește pragul configurat (ex. 5 zile).",
        "category": "rest_hours",
        "priority": 2,
        "severity": "RESTRICTED",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {"id": "c1", "type": "condition", "field": "shift.consecutive_working_days", "operator": "gt", "value": 5, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "require_admin_confirmation",
                "severity": "RESTRICTED",
                "message": "Cadrul depășește 5 zile lucrătoare consecutive. Este necesară confirmarea administratorului.",
                "params": {},
            }
        ],
        "else_actions": [],
    },
    {
        "id": "tpl_weekend_distribution",
        "name": "Distribuție echitabilă ture de weekend",
        "description": "Dacă un cadru a atins deja limita de ture de weekend în luna curentă, sugerează alt cadru disponibil.",
        "category": "weekend_night",
        "priority": 3,
        "severity": "WARNING",
        "condition_tree": {
            "id": "grp_root",
            "type": "group",
            "operator": "AND",
            "negated": False,
            "items": [
                {
                    "id": "grp_wknd",
                    "type": "group",
                    "operator": "OR",
                    "negated": False,
                    "items": [
                        {"id": "c1", "type": "condition", "field": "shift.day_of_week", "operator": "eq", "value": 5, "negated": False},
                        {"id": "c2", "type": "condition", "field": "shift.day_of_week", "operator": "eq", "value": 6, "negated": False},
                    ],
                },
                {"id": "c3", "type": "condition", "field": "hours.weekend_shifts_month", "operator": "gte", "value": 4, "negated": False},
            ],
        },
        "then_actions": [
            {
                "id": "a1",
                "action_type": "suggest_another_person",
                "severity": "WARNING",
                "message": "Cadrul a atins limita configurată de ture de weekend în această lună. Se recomandă alt cadru disponibil.",
                "params": {},
            }
        ],
        "else_actions": [],
    },
]


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _normalize_text(val: Any) -> str:
    return str(val or "").strip().lower()


def _parse_hhmm_to_minutes(val: str | None) -> int | None:
    if not val or ":" not in str(val):
        return None
    parts = str(val).strip().split(":")
    try:
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 24 and 0 <= m <= 59:
            return h * 60 + m
    except (TypeError, ValueError):
        return None
    return None


def get_rule_metadata() -> dict[str, Any]:
    return {
        "categories": RULE_CATEGORIES,
        "severities": SEVERITY_LEVELS,
        "priorities": PRIORITY_LEVELS,
        "fields": FIELD_CATALOG,
        "operators_by_type": OPERATORS_BY_TYPE,
        "actions": ACTION_CATALOG,
        "templates": RULE_TEMPLATES,
        "weekdays": [{"value": k, "label": v} for k, v in WEEKDAY_LABELS_RO.items()],
    }


# ---------------------------------------------------------------------------
# 1. Strict Whitelist Validation & Human-Readable Summaries
# ---------------------------------------------------------------------------
def validate_rule_definition(payload: dict[str, Any]) -> tuple[bool, list[str]]:
    """Validate a rule payload strictly against server-side whitelists."""
    errors: list[str] = []

    name = (payload.get("name") or "").strip()
    if len(name) < 3:
        errors.append("Denumirea regulii trebuie să conțină cel puțin 3 caractere.")

    category = (payload.get("category") or "general").strip()
    valid_cats = {c["id"] for c in RULE_CATEGORIES}
    if category not in valid_cats:
        errors.append(f"Categorie invalidă: {category}.")

    try:
        priority = int(payload.get("priority", 3))
        if priority < 1 or priority > 5:
            errors.append("Prioritatea trebuie să fie între 1 (maximă) și 5 (informativă).")
    except (TypeError, ValueError):
        errors.append("Prioritatea trebuie să fie un număr întreg între 1 și 5.")

    status = (payload.get("status") or "draft").strip()
    if status not in {"active", "inactive", "draft"}:
        errors.append("Status invalid (permis: active, inactive, draft).")

    severity = (payload.get("severity") or "WARNING").strip().upper()
    if severity not in SEVERITY_RANK:
        errors.append("Nivel de severitate invalid (INFO, WARNING, RESTRICTED, BLOCKING).")

    tree = payload.get("condition_tree")
    cond_count = 0

    def _validate_node(node: Any, depth: int = 0) -> None:
        nonlocal cond_count
        if depth > 8:
            errors.append("Nivelul maxim de imbricare a grupurilor de condiții (8) a fost depășit.")
            return
        if not isinstance(node, dict):
            errors.append("Structură invalidă în arborele de condiții.")
            return
        ntype = node.get("type")
        if ntype == "group" or ("items" in node and "field" not in node):
            op = str(node.get("operator") or "AND").upper()
            if op not in {"AND", "OR"}:
                errors.append(f"Operator logic invalid pentru grup: {op}.")
            items = node.get("items")
            if not isinstance(items, list):
                errors.append("Lista de elemente din grup trebuie să fie un array.")
                return
            for child in items:
                _validate_node(child, depth + 1)
        else:
            cond_count += 1
            field_id = str(node.get("field") or "")
            if field_id not in FIELD_MAP:
                errors.append(f"Câmp nepermis în condiție: {field_id}.")
                return
            fmeta = FIELD_MAP[field_id]
            op_id = str(node.get("operator") or "")
            allowed_ops = {o["id"] for o in OPERATORS_BY_TYPE.get(fmeta["type"], [])}
            if op_id not in allowed_ops:
                errors.append(f"Operatorul „{op_id}” nu este valid pentru câmpul „{fmeta['label']}”.")

    if not isinstance(tree, dict):
        errors.append("Arborele de condiții (condition_tree) este obligatoriu.")
    else:
        _validate_node(tree, 0)
        if cond_count == 0:
            errors.append("Adăugați cel puțin o condiție în regulă.")

    then_actions = payload.get("then_actions")
    if not isinstance(then_actions, list) or len(then_actions) == 0:
        errors.append("Definiți cel puțin o acțiune în ramura ATUNCI (THEN).")
    else:
        for idx, act in enumerate(then_actions):
            if not isinstance(act, dict) or act.get("action_type") not in ACTION_MAP:
                errors.append(f"Acțiune invalidă în ramura THEN la poziția #{idx + 1}.")
            elif act.get("severity") and str(act.get("severity")).upper() not in SEVERITY_RANK:
                errors.append(f"Severitate invalidă în acțiunea #{idx + 1}.")

    else_actions = payload.get("else_actions") or []
    if not isinstance(else_actions, list):
        errors.append("Ramura ALTFEL (ELSE) trebuie să fie o listă.")
    else:
        for idx, act in enumerate(else_actions):
            if not isinstance(act, dict) or act.get("action_type") not in ACTION_MAP:
                errors.append(f"Acțiune invalidă în ramura ELSE la poziția #{idx + 1}.")

    return len(errors) == 0, errors


def _format_value_summary(field_type: str, op: str, val: Any) -> str:
    if op in {"is_true", "is_false"} and field_type == "boolean":
        return ""
    if field_type == "weekday" or op == "date_weekday":
        try:
            return WEEKDAY_LABELS_RO.get(int(val), str(val))
        except (TypeError, ValueError):
            return str(val or "—")
    if isinstance(val, dict):
        if "min" in val or "max" in val:
            return f"{val.get('min', '?')} – {val.get('max', '?')}"
        if "start" in val or "end" in val:
            return f"{val.get('start', '?')} – {val.get('end', '?')}"
        if "person_a_id" in val or "person_b_id" in val:
            pa = val.get("person_a_name") or (f"#{val.get('person_a_id')}" if val.get("person_a_id") else "?")
            pb = val.get("person_b_name") or (f"#{val.get('person_b_id')}" if val.get("person_b_id") else "?")
            return f"({pa} & {pb})"
        if "team_id" in val and "count" in val:
            return f"echipa #{val.get('team_id')} : {val.get('count')}"
        if "rank" in val and "count" in val:
            return f"grad „{val.get('rank')}” : {val.get('count')}"
        return str(val)
    if val is None or val == "":
        return "—"
    return str(val)


def summarize_condition_tree(tree: dict[str, Any] | None) -> str:
    if not isinstance(tree, dict):
        return "Fără condiții"

    def _render(node: dict[str, Any], is_root: bool = False) -> str:
        if node.get("type") == "group" or ("items" in node and "field" not in node):
            items = node.get("items") or []
            if not items:
                return "(gol)"
            op_label = " ȘI " if str(node.get("operator", "AND")).upper() == "AND" else " SAU "
            joined = op_label.join(_render(child, False) for child in items if isinstance(child, dict))
            prefix = "NU " if node.get("negated") else ""
            return f"{prefix}({joined})" if (not is_root or node.get("negated")) else joined
        fmeta = FIELD_MAP.get(str(node.get("field") or ""), {"label": str(node.get("field") or "?"), "type": "text"})
        op_id = str(node.get("operator") or "")
        op_txt = ALL_OPERATOR_LABELS.get(op_id, op_id)
        val_txt = _format_value_summary(fmeta["type"], op_id, node.get("value"))
        neg = "NU " if node.get("negated") else ""
        return f"{neg}{fmeta['label']} {op_txt}{(' ' + val_txt) if val_txt else ''}".strip()

    return _render(tree, True)


def summarize_actions(then_actions: list[dict[str, Any]], else_actions: list[dict[str, Any]] | None = None) -> str:
    def _fmt(acts: list[dict[str, Any]]) -> str:
        parts = []
        for a in acts:
            meta = ACTION_MAP.get(str(a.get("action_type") or ""))
            parts.append(meta["label"] if meta else str(a.get("action_type") or ""))
        return ", ".join(parts)

    res = _fmt(then_actions or []) or "Nicio acțiune"
    if else_actions:
        res += f" | ALTFEL: {_fmt(else_actions)}"
    return res


def sync_rule_normalized_tables(rule: SchedulingRule) -> None:
    """Persist condition groups, conditions, and actions into normalized relational tables."""
    SchedulingRuleCondition.query.filter_by(rule_id=rule.id).delete(synchronize_session=False)
    SchedulingRuleConditionGroup.query.filter_by(rule_id=rule.id).delete(synchronize_session=False)
    SchedulingRuleAction.query.filter_by(rule_id=rule.id).delete(synchronize_session=False)
    db.session.flush()

    def _insert_group(node: dict[str, Any], parent_id: int | None, sort_idx: int) -> None:
        grp = SchedulingRuleConditionGroup(
            rule_id=rule.id,
            parent_group_id=parent_id,
            client_key=str(node.get("id") or f"grp_{sort_idx}")[:64],
            logical_operator=str(node.get("operator") or "AND").upper(),
            is_negated=bool(node.get("negated", False)),
            sort_order=sort_idx,
        )
        db.session.add(grp)
        db.session.flush()

        for c_idx, child in enumerate(node.get("items") or []):
            if not isinstance(child, dict):
                continue
            if child.get("type") == "group" or ("items" in child and "field" not in child):
                _insert_group(child, grp.id, c_idx)
            else:
                db.session.add(
                    SchedulingRuleCondition(
                        rule_id=rule.id,
                        group_id=grp.id,
                        client_key=str(child.get("id") or f"cond_{c_idx}")[:64],
                        field=str(child.get("field") or ""),
                        operator=str(child.get("operator") or ""),
                        value_json=child.get("value"),
                        is_negated=bool(child.get("negated", False)),
                        sort_order=c_idx,
                    )
                )

    if isinstance(rule.condition_tree, dict):
        _insert_group(rule.condition_tree, None, 0)

    for idx, act in enumerate(rule.then_actions or []):
        db.session.add(
            SchedulingRuleAction(
                rule_id=rule.id,
                branch="THEN",
                action_type=str(act.get("action_type") or ""),
                severity=str(act.get("severity") or rule.severity or "WARNING").upper(),
                params_json=act.get("params") or {},
                message=str(act.get("message") or ""),
                sort_order=idx,
            )
        )
    for idx, act in enumerate(rule.else_actions or []):
        db.session.add(
            SchedulingRuleAction(
                rule_id=rule.id,
                branch="ELSE",
                action_type=str(act.get("action_type") or ""),
                severity=str(act.get("severity") or "INFO").upper(),
                params_json=act.get("params") or {},
                message=str(act.get("message") or ""),
                sort_order=idx,
            )
        )
    db.session.flush()


# ---------------------------------------------------------------------------
# 2. Static Rule Conflict Detection
# ---------------------------------------------------------------------------
def _extract_action_polarity(actions: list[dict[str, Any]]) -> set[str]:
    pols: set[str] = set()
    for a in actions or []:
        meta = ACTION_MAP.get(str(a.get("action_type") or ""))
        if not meta:
            continue
        eff = meta["effect"]
        if eff in {"block", "block_publish", "restrict"}:
            pols.add("restrictive")
        elif eff == "allow":
            pols.add("permissive")
    return pols


def _canonical_condition_signature(tree: dict[str, Any] | None) -> frozenset[tuple[str, str, str, bool]]:
    sig: set[tuple[str, str, str, bool]] = set()
    if not isinstance(tree, dict):
        return frozenset()

    def _walk(node: dict[str, Any]) -> None:
        if node.get("type") == "group" or ("items" in node and "field" not in node):
            for ch in node.get("items") or []:
                if isinstance(ch, dict):
                    _walk(ch)
        else:
            sig.add(
                (
                    str(node.get("field") or ""),
                    str(node.get("operator") or ""),
                    str(node.get("value")),
                    bool(node.get("negated", False)),
                )
            )

    _walk(tree)
    return frozenset(sig)


def detect_static_rule_conflicts(
    candidate_payload: dict[str, Any],
    exclude_rule_id: int | None = None,
) -> list[dict[str, Any]]:
    """Detect direct contradictions between a candidate rule and existing active rules."""
    conflicts: list[dict[str, Any]] = []
    cand_sig = _canonical_condition_signature(candidate_payload.get("condition_tree"))
    cand_pol = _extract_action_polarity(candidate_payload.get("then_actions") or [])
    if not cand_sig or not cand_pol:
        return conflicts

    q = SchedulingRule.query.filter(SchedulingRule.status == "active")
    if exclude_rule_id:
        q = q.filter(SchedulingRule.id != exclude_rule_id)

    for other in q.all():
        other_sig = _canonical_condition_signature(other.condition_tree)
        other_pol = _extract_action_polarity(other.then_actions or [])
        if not other_sig or not other_pol:
            continue

        # Direct contradiction: overlapping/identical conditions with permissive vs restrictive actions
        if (cand_sig == other_sig or cand_sig.issubset(other_sig) or other_sig.issubset(cand_sig)):
            if ("permissive" in cand_pol and "restrictive" in other_pol) or (
                "restrictive" in cand_pol and "permissive" in other_pol
            ):
                conflicts.append(
                    {
                        "other_rule_id": other.id,
                        "other_rule_name": other.name,
                        "other_rule_priority": other.priority,
                        "reason": (
                            f"Conflict potențial cu regula activă „{other.name}” (Prioritate {other.priority}): "
                            f"condiții suprapuse cu acțiuni contradictorii (permisiv vs. restrictiv/blocant)."
                        ),
                    }
                )
    return conflicts


def refresh_all_rule_conflict_flags() -> None:
    """Recompute static conflict flags for all active rules cleanly."""
    active_rules = SchedulingRule.query.filter_by(status="active").all()
    for rule in active_rules:
        confs = detect_static_rule_conflicts(rule.to_dict(), exclude_rule_id=rule.id)
        rule.has_conflict = len(confs) > 0
        rule.conflict_details = confs
    for inactive in SchedulingRule.query.filter(SchedulingRule.status != "active").all():
        inactive.has_conflict = False
        inactive.conflict_details = []
    db.session.flush()


# ---------------------------------------------------------------------------
# 3. Context Builder (Computes real DB facts for a proposed shift)
# ---------------------------------------------------------------------------
def build_evaluation_context(
    *,
    personnel_id: int | None,
    shift_date: date,
    start_dt: datetime,
    end_dt: datetime,
    shift_type_id: int | None = None,
    team_id: int | None = None,
    department_id: int | None = None,
    exclude_shift_id: int | None = None,
    operation_type: str = "shift.validate",
    tz_name: str | None = None,
) -> dict[str, Any]:
    tz = ZoneInfo(tz_name or get_setting("timezone", "Europe/Bucharest"))
    start_utc = _ensure_utc(start_dt)
    end_utc = _ensure_utc(end_dt)
    local_start = start_utc.astimezone(tz)
    local_end = end_utc.astimezone(tz)
    duration_minutes = max(0, int((end_utc - start_utc).total_seconds() // 60))
    duration_hours = round(duration_minutes / 60.0, 2)

    person = db.session.get(Personnel, int(personnel_id)) if personnel_id else None
    shift_type = db.session.get(ShiftType, int(shift_type_id)) if shift_type_id else None
    resolved_team_id = team_id or (person.team_id if person else None)
    resolved_dept_id = department_id or (person.department_id if person else None)

    # Shifts overlapping the exact same shift slot/window (for team count, rank count, pair combinations)
    same_window_q = Shift.query.filter(
        Shift.status != "cancelled",
        Shift.start_datetime < end_utc,
        Shift.end_datetime > start_utc,
    )
    if exclude_shift_id:
        same_window_q = same_window_q.filter(Shift.id != exclude_shift_id)
    same_window_shifts = same_window_q.all()

    # If shift_type is specified, also consider shifts on the same date with same shift_type_id
    if shift_type:
        same_slot_shifts = [
            s for s in same_window_shifts if s.shift_type_id == shift_type.id or s.shift_date == shift_date
        ]
    else:
        same_slot_shifts = same_window_shifts

    assigned_personnel_ids: set[int] = {s.personnel_id for s in same_slot_shifts if s.personnel_id}
    if person:
        assigned_personnel_ids.add(person.id)

    assigned_people = (
        Personnel.query.filter(Personnel.id.in_(assigned_personnel_ids)).all()
        if assigned_personnel_ids
        else []
    )
    assigned_count_total = len(assigned_personnel_ids)

    team_counts: dict[int, int] = {}
    rank_counts: dict[str, int] = {}
    for ap in assigned_people:
        if ap.team_id:
            team_counts[ap.team_id] = team_counts.get(ap.team_id, 0) + 1
        r_key = _normalize_text(ap.rank)
        rank_counts[r_key] = rank_counts.get(r_key, 0) + 1

    # Availability records on shift_date across all personnel (needed for pair_unavailable_same_day)
    local_start_date = local_start.date()
    local_end_date = (end_utc - timedelta(seconds=1)).astimezone(tz).date() if duration_minutes > 0 else shift_date

    day_unavail_rows = PersonnelAvailability.query.filter(
        PersonnelAvailability.status == "approved",
        PersonnelAvailability.availability_type.in_(NON_AVAILABLE_TYPES),
        PersonnelAvailability.start_date <= local_end_date,
        PersonnelAvailability.end_date >= local_start_date,
    ).all()
    unavailable_personnel_today: set[int] = {av.personnel_id for av in day_unavail_rows}

    # Per-officer historical/weekly/monthly metrics
    daily_hours = duration_hours
    weekly_hours = duration_hours
    monthly_hours = duration_hours
    last_7_days_hours = duration_hours
    rest_between_shifts: float | None = None
    previous_shift_type_code: str | None = None
    next_shift_type_code: str | None = None
    consecutive_working_days = 1
    night_shifts_month = 1 if (shift_type and shift_type.code == "NIGHT") else 0
    weekend_shifts_month = 1 if shift_date.weekday() in (5, 6) else 0
    has_existing_assignment = False
    is_on_leave = False
    is_unavailable_interval = False
    is_available = True
    availability_status = "available"

    if person:
        # Availability status for this person
        person_unavails = [av for av in day_unavail_rows if av.personnel_id == person.id]
        if person_unavails:
            is_unavailable_interval = True
            is_available = False
            availability_status = person_unavails[0].availability_type
            if any(av.availability_type in {"vacation", "medical_leave", "parental_leave"} for av in person_unavails):
                is_on_leave = True
        if person.employment_status == "on_leave":
            is_on_leave = True
            is_available = False
            availability_status = "on_leave"
        elif person.employment_status in {"temporarily_unavailable", "inactive"}:
            is_unavailable_interval = True
            is_available = False
            availability_status = person.employment_status

        month_start = shift_date.replace(day=1)
        next_month = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1)
        month_end = next_month - timedelta(days=1)
        week_start = shift_date - timedelta(days=shift_date.weekday())
        week_end = week_start + timedelta(days=6)
        seven_days_ago = shift_date - timedelta(days=6)
        window_start = min(month_start, week_start, shift_date - timedelta(days=14))
        window_end = max(month_end, week_end, shift_date + timedelta(days=14))

        p_shifts_q = Shift.query.filter(
            Shift.personnel_id == person.id,
            Shift.status != "cancelled",
            Shift.shift_date >= window_start,
            Shift.shift_date <= window_end,
        )
        if exclude_shift_id:
            p_shifts_q = p_shifts_q.filter(Shift.id != exclude_shift_id)
        p_shifts = p_shifts_q.order_by(Shift.start_datetime.asc()).all()

        prev_shift: Shift | None = None
        next_shift: Shift | None = None
        worked_dates: set[date] = {shift_date}

        for ex in p_shifts:
            ex_s = _ensure_utc(ex.start_datetime)
            ex_e = _ensure_utc(ex.end_datetime)
            ex_hours = ex.duration_minutes / 60.0
            worked_dates.add(ex.shift_date)

            if ex_s < end_utc and ex_e > start_utc:
                has_existing_assignment = True

            if ex.shift_date == shift_date:
                daily_hours += ex_hours
            if week_start <= ex.shift_date <= week_end:
                weekly_hours += ex_hours
            if month_start <= ex.shift_date <= month_end:
                monthly_hours += ex_hours
                if ex.shift_type and ex.shift_type.code == "NIGHT":
                    night_shifts_month += 1
                if ex.shift_date.weekday() in (5, 6):
                    weekend_shifts_month += 1
            if seven_days_ago <= ex.shift_date <= shift_date:
                last_7_days_hours += ex_hours

            if ex_e <= start_utc:
                if prev_shift is None or _ensure_utc(ex.end_datetime) > _ensure_utc(prev_shift.end_datetime):
                    prev_shift = ex
            if ex_s >= end_utc:
                if next_shift is None or _ensure_utc(ex.start_datetime) < _ensure_utc(next_shift.start_datetime):
                    next_shift = ex

        if prev_shift:
            previous_shift_type_code = prev_shift.shift_type.code if prev_shift.shift_type else None
            gap_before = (start_utc - _ensure_utc(prev_shift.end_datetime)).total_seconds() / 3600.0
            rest_between_shifts = round(gap_before, 2)
        if next_shift:
            next_shift_type_code = next_shift.shift_type.code if next_shift.shift_type else None
            gap_after = (_ensure_utc(next_shift.start_datetime) - end_utc).total_seconds() / 3600.0
            if rest_between_shifts is None or gap_after < rest_between_shifts:
                rest_between_shifts = round(gap_after, 2)

        # Count consecutive working days streak including shift_date
        streak = 1
        back = shift_date - timedelta(days=1)
        while back in worked_dates:
            streak += 1
            back -= timedelta(days=1)
        fwd = shift_date + timedelta(days=1)
        while fwd in worked_dates:
            streak += 1
            fwd += timedelta(days=1)
        consecutive_working_days = streak

    return {
        "operation_type": operation_type,
        "tz_name": tz.key,
        "person": person,
        "shift_type": shift_type,
        "shift_date": shift_date,
        "start_utc": start_utc,
        "end_utc": end_utc,
        "start_hm": local_start.strftime("%H:%M"),
        "end_hm": local_end.strftime("%H:%M"),
        "duration_hours": duration_hours,
        "team_id": resolved_team_id,
        "department_id": resolved_dept_id,
        "assigned_personnel_ids": assigned_personnel_ids,
        "assigned_count": assigned_count_total,
        "team_counts": team_counts,
        "rank_counts": rank_counts,
        "unavailable_personnel_today": unavailable_personnel_today,
        "values": {
            # Personnel
            "personnel.first_name": person.first_name if person else "",
            "personnel.last_name": person.last_name if person else "",
            "personnel.id": person.id if person else None,
            "personnel.badge_number": person.badge_number if person else "",
            "personnel.rank": person.rank if person else "",
            "personnel.position": person.position if person else "",
            "personnel.team_id": person.team_id if person else None,
            "personnel.department_id": person.department_id if person else None,
            "personnel.employment_status": person.employment_status if person else "",
            "personnel.availability_status": availability_status,
            # Scheduling
            "shift.date": shift_date.isoformat(),
            "shift.day_of_week": shift_date.weekday(),
            "shift.start_time": local_start.strftime("%H:%M"),
            "shift.end_time": local_end.strftime("%H:%M"),
            "shift.time_interval": {
                "start": local_start.strftime("%H:%M"),
                "end": local_end.strftime("%H:%M"),
                "duration_hours": duration_hours,
            },
            "shift.duration_hours": duration_hours,
            "shift.shift_type_code": shift_type.code if shift_type else "",
            "shift.team_id": resolved_team_id,
            "shift.assigned_count": assigned_count_total,
            "shift.consecutive_working_days": consecutive_working_days,
            "shift.previous_shift_type": previous_shift_type_code or "",
            "shift.next_shift_type": next_shift_type_code or "",
            # Working hours
            "hours.daily": round(daily_hours, 2),
            "hours.weekly": round(weekly_hours, 2),
            "hours.monthly": round(monthly_hours, 2),
            "hours.last_7_days": round(last_7_days_hours, 2),
            "hours.rest_between_shifts": rest_between_shifts,
            "hours.night_shifts_month": night_shifts_month,
            "hours.weekend_shifts_month": weekend_shifts_month,
            # Availability
            "availability.is_available": is_available,
            "availability.is_on_leave": is_on_leave,
            "availability.is_unavailable_interval": is_unavailable_interval,
            "availability.has_existing_assignment": has_existing_assignment,
        },
    }


# ---------------------------------------------------------------------------
# 4. Deterministic Condition & Tree Evaluator
# ---------------------------------------------------------------------------
def _compare_numeric(actual: float | None, op: str, expected: Any) -> bool:
    if actual is None:
        return False
    if op == "between":
        if isinstance(expected, dict):
            lo = expected.get("min")
            hi = expected.get("max")
        elif isinstance(expected, (list, tuple)) and len(expected) == 2:
            lo, hi = expected
        else:
            return False
        try:
            return float(lo) <= float(actual) <= float(hi)
        except (TypeError, ValueError):
            return False
    try:
        target = float(expected)
    except (TypeError, ValueError):
        return False
    if op == "eq":
        return abs(actual - target) < 1e-6
    if op == "neq":
        return abs(actual - target) >= 1e-6
    if op == "gt":
        return actual > target
    if op == "lt":
        return actual < target
    if op == "gte":
        return actual >= target
    if op == "lte":
        return actual <= target
    return False


def _evaluate_time_op(start_hm: str, end_hm: str, duration_hours: float, op: str, expected: Any) -> bool:
    s_min = _parse_hhmm_to_minutes(start_hm)
    e_min = _parse_hhmm_to_minutes(end_hm)
    if s_min is None or e_min is None:
        return False
    if e_min <= s_min:
        e_min += 1440

    if op == "duration_gt":
        try:
            return duration_hours > float(expected)
        except (TypeError, ValueError):
            return False
    if op == "duration_lt":
        try:
            return duration_hours < float(expected)
        except (TypeError, ValueError):
            return False
    if op == "time_starts_before":
        t_min = _parse_hhmm_to_minutes(str(expected))
        return t_min is not None and s_min < t_min
    if op == "time_ends_after":
        t_min = _parse_hhmm_to_minutes(str(expected))
        return t_min is not None and (e_min % 1440 > t_min or e_min > 1440)
    if op in {"time_overlaps", "time_within_interval"}:
        if not isinstance(expected, dict):
            return False
        rs = _parse_hhmm_to_minutes(expected.get("start"))
        re = _parse_hhmm_to_minutes(expected.get("end"))
        if rs is None or re is None:
            return False
        if re <= rs:
            re += 1440
        if op == "time_overlaps":
            return s_min < re and e_min > rs
        return s_min >= rs and e_min <= re
    return False


def evaluate_condition(cond: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    field_id = str(cond.get("field") or "")
    op = str(cond.get("operator") or "")
    expected = cond.get("value")
    negated = bool(cond.get("negated", False))
    fmeta = FIELD_MAP.get(field_id, {"label": field_id, "type": "text"})
    ftype = fmeta["type"]

    raw_actual: Any = ctx["values"].get(field_id)
    matched = False

    if ftype == "text":
        a_str = _normalize_text(raw_actual)
        e_str = _normalize_text(expected)
        if op == "eq":
            matched = a_str == e_str
        elif op == "neq":
            matched = a_str != e_str
        elif op == "contains":
            matched = e_str in a_str
        elif op == "not_contains":
            matched = e_str not in a_str
        elif op == "starts_with":
            matched = a_str.startswith(e_str)

    elif ftype == "number":
        matched = _compare_numeric(
            float(raw_actual) if raw_actual is not None else None, op, expected
        )

    elif ftype == "date":
        actual_d = ctx["shift_date"]
        if op == "date_weekday":
            try:
                matched = actual_d.weekday() == int(expected)
            except (TypeError, ValueError):
                matched = False
        elif op == "date_between" and isinstance(expected, dict):
            try:
                d1 = date.fromisoformat(str(expected.get("start"))[:10])
                d2 = date.fromisoformat(str(expected.get("end"))[:10])
                matched = d1 <= actual_d <= d2
            except (TypeError, ValueError):
                matched = False
        else:
            try:
                target_d = date.fromisoformat(str(expected)[:10])
                if op == "date_is":
                    matched = actual_d == target_d
                elif op == "date_before":
                    matched = actual_d < target_d
                elif op == "date_after":
                    matched = actual_d > target_d
            except (TypeError, ValueError):
                matched = False

    elif ftype == "boolean":
        b_val = bool(raw_actual)
        matched = b_val if op == "is_true" else (not b_val)

    elif ftype in {"time", "time_interval"}:
        matched = _evaluate_time_op(
            ctx["start_hm"], ctx["end_hm"], ctx["duration_hours"], op, expected
        )

    elif ftype in {"weekday", "personnel_select", "team_select", "department_select"}:
        a_norm = "" if raw_actual is None else str(raw_actual)
        e_norm = "" if expected is None else str(expected)
        matched = (a_norm == e_norm) if op == "eq" else (a_norm != e_norm)

    elif ftype in {"shift_type_select", "employment_status", "availability_status"}:
        a_norm = _normalize_text(raw_actual)
        e_norm = _normalize_text(expected)
        matched = (a_norm == e_norm) if op == "eq" else (a_norm != e_norm)

    elif ftype == "personnel_presence":
        try:
            pid = int(expected.get("personnel_id") if isinstance(expected, dict) else expected)
            is_present = pid in ctx["assigned_personnel_ids"]
            raw_actual = is_present
            matched = is_present if op == "is_true" else (not is_present)
        except (TypeError, ValueError):
            raw_actual = False
            matched = False

    elif ftype == "personnel_pair":
        if isinstance(expected, dict):
            try:
                pa = int(expected.get("person_a_id"))
                pb = int(expected.get("person_b_id"))
                if field_id == "availability.pair_unavailable_same_day":
                    both = pa in ctx["unavailable_personnel_today"] and pb in ctx["unavailable_personnel_today"]
                else:
                    both = pa in ctx["assigned_personnel_ids"] and pb in ctx["assigned_personnel_ids"]
                raw_actual = both
                matched = both if op == "is_true" else (not both)
            except (TypeError, ValueError):
                raw_actual = False
                matched = False

    elif ftype == "team_count":
        if isinstance(expected, dict):
            try:
                tid = int(expected.get("team_id"))
                cnt = ctx["team_counts"].get(tid, 0)
                raw_actual = cnt
                matched = _compare_numeric(float(cnt), op, expected.get("count"))
            except (TypeError, ValueError):
                raw_actual = 0
                matched = False

    elif ftype == "rank_count":
        if isinstance(expected, dict):
            rk = _normalize_text(expected.get("rank"))
            cnt = ctx["rank_counts"].get(rk, 0)
            raw_actual = cnt
            matched = _compare_numeric(float(cnt), op, expected.get("count"))

    final_result = (not matched) if negated else matched
    return {
        "type": "condition",
        "id": cond.get("id") or "",
        "field": field_id,
        "field_label": fmeta["label"],
        "operator": op,
        "operator_label": ALL_OPERATOR_LABELS.get(op, op),
        "expected": expected,
        "actual": raw_actual,
        "negated": negated,
        "raw_result": matched,
        "result": final_result,
    }


def evaluate_condition_tree(tree: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(tree, dict):
        return {"type": "group", "operator": "AND", "negated": False, "result": False, "items": []}

    if tree.get("type") != "group" and "field" in tree:
        return evaluate_condition(tree, ctx)

    op = str(tree.get("operator") or "AND").upper()
    negated = bool(tree.get("negated", False))
    items_raw = tree.get("items") or []
    evaluated_items = [
        evaluate_condition_tree(ch, ctx) for ch in items_raw if isinstance(ch, dict)
    ]

    if not evaluated_items:
        raw_res = False
    elif op == "OR":
        raw_res = any(it["result"] for it in evaluated_items)
    else:
        raw_res = all(it["result"] for it in evaluated_items)

    final_res = (not raw_res) if negated else raw_res
    return {
        "type": "group",
        "id": tree.get("id") or "root",
        "operator": op,
        "negated": negated,
        "raw_result": raw_res,
        "result": final_res,
        "items": evaluated_items,
    }


# ---------------------------------------------------------------------------
# 5. Smart Operational Suggestions (Available Alternative Officers / Dates)
# ---------------------------------------------------------------------------
def _suggest_alternative_personnel(ctx: dict[str, Any], limit: int = 3) -> list[dict[str, Any]]:
    person = ctx.get("person")
    exclude_ids = set(ctx["assigned_personnel_ids"]) | set(ctx["unavailable_personnel_today"])
    if person:
        exclude_ids.add(person.id)

    q = Personnel.query.filter(Personnel.employment_status == "active")
    if ctx.get("team_id"):
        same_team = q.filter(Personnel.team_id == ctx["team_id"]).all()
        others = q.filter((Personnel.team_id != ctx["team_id"]) | (Personnel.team_id.is_(None))).all()
        candidates = same_team + others
    else:
        candidates = q.order_by(Personnel.last_name.asc()).all()

    suggestions: list[dict[str, Any]] = []
    min_rest = float(get_setting("min_rest_hours", 12))
    start_utc = ctx["start_utc"]
    end_utc = ctx["end_utc"]

    for cand in candidates:
        if cand.id in exclude_ids:
            continue
        # Ensure candidate has no overlapping shift or rest violation
        nearby = Shift.query.filter(
            Shift.personnel_id == cand.id,
            Shift.status != "cancelled",
            Shift.end_datetime >= start_utc - timedelta(hours=min_rest),
            Shift.start_datetime <= end_utc + timedelta(hours=min_rest),
        ).first()
        if nearby:
            continue
        suggestions.append(
            {
                "personnel_id": cand.id,
                "full_name": cand.full_name,
                "rank": cand.rank,
                "badge_number": cand.badge_number,
                "team_name": cand.team.name if cand.team else None,
            }
        )
        if len(suggestions) >= limit:
            break
    return suggestions


# ---------------------------------------------------------------------------
# 6. Main Rule Engine Evaluation (Single Rule, Draft Rule, or All Active Rules)
# ---------------------------------------------------------------------------
def evaluate_scheduling_rules(
    *,
    personnel_id: int | None,
    shift_date: date,
    start_dt: datetime,
    end_dt: datetime,
    shift_type_id: int | None = None,
    team_id: int | None = None,
    department_id: int | None = None,
    exclude_shift_id: int | None = None,
    operation_type: str = "shift.validate",
    tz_name: str | None = None,
    rules_override: list[dict[str, Any]] | None = None,
    record_executions: bool = False,
    is_simulation: bool = False,
    shift_id_for_log: int | None = None,
    override_requested: bool = False,
    override_reason: str | None = None,
    dispatch_notifications: bool = False,
) -> dict[str, Any]:
    """
    Evaluate all active scheduling rules (or explicit rules_override for simulation)
    deterministically by priority (1..5) and sort_order.
    """
    ctx = build_evaluation_context(
        personnel_id=personnel_id,
        shift_date=shift_date,
        start_dt=start_dt,
        end_dt=end_dt,
        shift_type_id=shift_type_id,
        team_id=team_id,
        department_id=department_id,
        exclude_shift_id=exclude_shift_id,
        operation_type=operation_type,
        tz_name=tz_name,
    )

    if rules_override is not None:
        rule_entries: list[tuple[SchedulingRule | None, dict[str, Any]]] = [
            (None, r) for r in sorted(rules_override, key=lambda x: (int(x.get("priority", 3)), int(x.get("sort_order", 0))))
        ]
    else:
        db_rules = (
            SchedulingRule.query.filter_by(status="active")
            .order_by(
                SchedulingRule.priority.asc(),
                SchedulingRule.sort_order.asc(),
                SchedulingRule.id.asc(),
            )
            .all()
        )
        rule_entries = [(r, r.to_dict()) for r in db_rules]

    person = ctx["person"]
    current_user = getattr(g, "current_user", None)
    username = current_user.username if current_user else "system"
    user_id = current_user.id if current_user else None

    evaluated_rules: list[dict[str, Any]] = []
    triggered_rules: list[dict[str, Any]] = []
    blocking_items: list[dict[str, Any]] = []
    restricted_items: list[dict[str, Any]] = []
    warning_items: list[dict[str, Any]] = []
    info_items: list[dict[str, Any]] = []
    suggestions: list[dict[str, Any]] = []
    publish_blockers: list[dict[str, Any]] = []
    permissive_triggers: list[dict[str, Any]] = []
    restrictive_triggers: list[dict[str, Any]] = []
    created_execution_ids: list[int] = []

    for db_rule, rdict in rule_entries:
        trace = evaluate_condition_tree(rdict.get("condition_tree") or {}, ctx)
        matched = bool(trace["result"])
        branch = "THEN" if matched else "ELSE"
        branch_actions = (rdict.get("then_actions") or []) if matched else (rdict.get("else_actions") or [])

        executed_actions: list[dict[str, Any]] = []
        rule_max_severity = "INFO"

        for act in branch_actions:
            atype = str(act.get("action_type") or "")
            ameta = ACTION_MAP.get(atype)
            if not ameta:
                continue
            params = act.get("params") or {}

            # Action-specific guard checks (e.g. target person C, team restriction, specific shift)
            if atype == "block_assignment" and params.get("target_personnel_id"):
                try:
                    if not person or person.id != int(params["target_personnel_id"]):
                        continue
                except (TypeError, ValueError):
                    pass

            if atype == "restrict_to_team":
                req_team = params.get("team_id")
                target_tid = person.team_id if req_team == "personnel_team" and person else None
                if target_tid is None and req_team not in (None, "", "personnel_team"):
                    try:
                        target_tid = int(req_team)
                    except (TypeError, ValueError):
                        target_tid = None
                if target_tid is not None and ctx.get("team_id") == target_tid:
                    # Compliant with team restriction; do not block!
                    continue

            if atype == "prevent_specific_shift" and params.get("shift_type_code"):
                st = ctx.get("shift_type")
                if st and st.code.upper() != str(params["shift_type_code"]).upper():
                    continue

            if atype == "prevent_during_rest_interval" and params.get("min_rest_hours"):
                try:
                    min_r = float(params["min_rest_hours"])
                    actual_r = ctx["values"].get("hours.rest_between_shifts")
                    if actual_r is not None and float(actual_r) >= min_r:
                        continue
                except (TypeError, ValueError):
                    pass

            sev = str(act.get("severity") or rdict.get("severity") or ameta["default_severity"]).upper()
            if sev not in SEVERITY_RANK:
                sev = ameta["default_severity"]
            if SEVERITY_RANK[sev] > SEVERITY_RANK[rule_max_severity]:
                rule_max_severity = sev

            msg = (act.get("message") or "").strip() or f"{rdict['name']}: {ameta['label']}"
            action_record = {
                "branch": branch,
                "action_type": atype,
                "action_label": ameta["label"],
                "effect": ameta["effect"],
                "severity": sev,
                "message": msg,
                "params": params,
                "rule_id": rdict.get("id"),
                "rule_name": rdict.get("name"),
                "rule_priority": rdict.get("priority", 3),
            }

            # Generate actionable suggestions
            if atype == "suggest_another_person":
                alts = _suggest_alternative_personnel(ctx, limit=3)
                action_record["suggested_personnel"] = alts
                suggestions.append(
                    {
                        "type": "personnel",
                        "rule_name": rdict.get("name"),
                        "message": msg,
                        "candidates": alts,
                    }
                )
            elif atype == "suggest_another_shift":
                alt_code = params.get("suggested_shift_type_code") or "STANDARD"
                suggestions.append(
                    {
                        "type": "shift_type",
                        "rule_name": rdict.get("name"),
                        "message": msg,
                        "suggested_shift_type_code": alt_code,
                    }
                )
            elif atype == "suggest_move_date":
                offset = int(params.get("days_offset") or 1)
                new_d = shift_date + timedelta(days=offset)
                suggestions.append(
                    {
                        "type": "move_date",
                        "rule_name": rdict.get("name"),
                        "message": f"{msg} (Dată sugerată: {new_d.strftime('%d.%m.%Y')})",
                        "suggested_date": new_d.isoformat(),
                    }
                )

            # Dispatch real notifications only during real mutations (never simulations!)
            if dispatch_notifications and not is_simulation:
                if atype == "notify_administrator":
                    notify_users_by_permission(
                        permission_code="settings.manage",
                        notification_type="conflict_detected",
                        severity="warning" if sev != "BLOCKING" else "danger",
                        title=f"Regulă declanșată: {rdict['name']}",
                        message=f"{person.full_name if person else 'Tură nealocată'} ({shift_date.strftime('%d.%m.%Y')}): {msg}",
                        entity_type="scheduling_rule",
                        entity_id=rdict.get("id"),
                        link_url="/rules",
                    )
                elif atype == "notify_supervisor":
                    notify_users_by_permission(
                        permission_code="schedules.edit",
                        notification_type="conflict_detected",
                        severity="warning",
                        title=f"Atenționare regulă: {rdict['name']}",
                        message=f"{person.full_name if person else 'Tură nealocată'} ({shift_date.strftime('%d.%m.%Y')}): {msg}",
                        entity_type="scheduling_rule",
                        entity_id=rdict.get("id"),
                        link_url="/schedule",
                    )

            executed_actions.append(action_record)

            # Bucket by effect & severity
            if ameta["effect"] == "block_publish":
                publish_blockers.append(action_record)
                if operation_type == "schedule.publish":
                    blocking_items.append(action_record)
                    restrictive_triggers.append(action_record)
                else:
                    warning_items.append(action_record)
            elif ameta["effect"] == "allow":
                permissive_triggers.append(action_record)
                info_items.append(action_record)
            elif sev == "BLOCKING" or ameta["effect"] == "block":
                blocking_items.append(action_record)
                restrictive_triggers.append(action_record)
            elif sev == "RESTRICTED" or ameta["effect"] == "restrict":
                restricted_items.append(action_record)
                restrictive_triggers.append(action_record)
            elif sev == "WARNING":
                warning_items.append(action_record)
            else:
                info_items.append(action_record)

        rule_final = "ALLOWED"
        if any(a["severity"] == "BLOCKING" or a["effect"] == "block" for a in executed_actions):
            rule_final = "BLOCKED"
        elif any(a["severity"] == "RESTRICTED" or a["effect"] == "restrict" for a in executed_actions):
            rule_final = "RESTRICTED"
        elif any(a["severity"] == "WARNING" for a in executed_actions):
            rule_final = "WARNING"
        elif executed_actions:
            rule_final = "INFO"

        explanation = (
            "; ".join(a["message"] for a in executed_actions)
            if executed_actions
            else ("Condițiile nu au fost îndeplinite." if not matched else "Regulă evaluată fără restricții.")
        )

        eval_entry = {
            "rule_id": rdict.get("id"),
            "rule_uuid": rdict.get("uuid") or "",
            "rule_name": rdict.get("name") or "Regulă simulată",
            "rule_version": rdict.get("version", 1),
            "rule_priority": rdict.get("priority", 3),
            "rule_category": rdict.get("category", "general"),
            "matched": matched,
            "branch": branch if executed_actions else None,
            "conditions_trace": trace,
            "actions_executed": executed_actions,
            "severity": rule_max_severity,
            "final_result": rule_final,
            "explanation": explanation,
        }
        evaluated_rules.append(eval_entry)
        if executed_actions:
            triggered_rules.append(eval_entry)

        # Persist immutable execution record when requested (real scheduling operations)
        if record_executions and not is_simulation:
            overridable_finals = {"RESTRICTED", "WARNING"}
            if operation_type == "schedule.publish":
                overridable_finals.add("BLOCKED")
            was_overridden = bool(override_requested and override_reason and rule_final in overridable_finals)
            exec_row = SchedulingRuleExecution(
                rule_id=db_rule.id if db_rule else None,
                rule_uuid=db_rule.uuid if db_rule else "",
                rule_name=rdict.get("name") or "",
                rule_version=rdict.get("version", 1),
                rule_priority=rdict.get("priority", 3),
                operation_type=operation_type,
                is_simulation=False,
                triggered_by_id=user_id,
                triggered_by_username=username,
                personnel_id=person.id if person else None,
                personnel_name=person.full_name if person else "Tură nealocată",
                shift_id=shift_id_for_log,
                target_date=shift_date,
                matched=matched,
                conditions_evaluated=trace,
                actions_executed=executed_actions,
                final_result=rule_final,
                severity=rule_max_severity,
                explanation=explanation,
                override_requested=was_overridden,
                override_reason=override_reason if was_overridden else None,
                executed_at=utcnow(),
            )
            db.session.add(exec_row)
            db.session.flush()
            created_execution_ids.append(exec_row.id)

            if db_rule:
                db_rule.last_executed_at = utcnow()
                db_rule.execution_count = (db_rule.execution_count or 0) + 1

            if was_overridden:
                db.session.add(
                    SchedulingRuleOverride(
                        execution_id=exec_row.id,
                        rule_id=db_rule.id if db_rule else None,
                        rule_name=rdict.get("name") or "",
                        shift_id=shift_id_for_log,
                        personnel_id=person.id if person else None,
                        authorized_by_id=user_id,
                        authorized_by_username=username,
                        overridden_severity=rule_max_severity,
                        reason=override_reason,
                    )
                )

    # Detect runtime contradictory rules (permissive vs restrictive/blocking)
    rule_conflicts: list[dict[str, Any]] = []
    if permissive_triggers and restrictive_triggers:
        for perm_act in permissive_triggers:
            for rest_act in restrictive_triggers:
                if perm_act["rule_id"] != rest_act["rule_id"]:
                    rule_conflicts.append(
                        {
                            "permissive_rule_id": perm_act["rule_id"],
                            "permissive_rule_name": perm_act["rule_name"],
                            "permissive_priority": perm_act["rule_priority"],
                            "restrictive_rule_id": rest_act["rule_id"],
                            "restrictive_rule_name": rest_act["rule_name"],
                            "restrictive_priority": rest_act["rule_priority"],
                            "resolution": "Regula blocantă/restrictivă are prioritate și necesită revizuire de către administrator.",
                            "message": (
                                f"Conflict între regula „{perm_act['rule_name']}” (permite) și "
                                f"„{rest_act['rule_name']}” ({rest_act['action_label']}). "
                                f"Se aplică precedența restrictivă și se solicită revizuire."
                            ),
                        }
                    )

    # Determine overall deterministic decision (BLOCKING always takes precedence over permissive!)
    if blocking_items:
        final_decision = "BLOCKED"
        decision_label = "Alocare blocată de regulile de programare"
    elif rule_conflicts or restricted_items:
        final_decision = "RESTRICTED"
        decision_label = "Necesită confirmare / revizuire administrator"
    elif warning_items:
        final_decision = "WARNING"
        decision_label = "Alocare permisă cu avertismente"
    elif info_items:
        final_decision = "INFO"
        decision_label = "Alocare permisă (cu note informative)"
    else:
        final_decision = "ALLOWED"
        decision_label = "Alocare validă conform tuturor regulilor active"

    return {
        "final_decision": final_decision,
        "decision_label": decision_label,
        "allowed": final_decision in {"ALLOWED", "INFO", "WARNING"},
        "blocked": final_decision == "BLOCKED",
        "requires_confirmation": final_decision == "RESTRICTED",
        "evaluated_count": len(evaluated_rules),
        "triggered_count": len(triggered_rules),
        "evaluated_rules": evaluated_rules,
        "triggered_rules": triggered_rules,
        "blocking": blocking_items,
        "restricted": restricted_items,
        "warnings": warning_items,
        "infos": info_items,
        "suggestions": suggestions,
        "publish_blockers": publish_blockers,
        "conflicts": rule_conflicts,
        "execution_ids": created_execution_ids,
        "context_snapshot": {
            "personnel_id": person.id if person else None,
            "personnel_name": person.full_name if person else "Tură nealocată",
            "shift_date": shift_date.isoformat(),
            "start_time": ctx["start_hm"],
            "end_time": ctx["end_hm"],
            "duration_hours": ctx["duration_hours"],
            "shift_type_code": ctx["values"]["shift.shift_type_code"],
            "assigned_count": ctx["assigned_count"],
            "weekly_hours": ctx["values"]["hours.weekly"],
            "monthly_hours": ctx["values"]["hours.monthly"],
            "rest_between_shifts": ctx["values"]["hours.rest_between_shifts"],
            "previous_shift_type": ctx["values"]["shift.previous_shift_type"],
            "consecutive_working_days": ctx["values"]["shift.consecutive_working_days"],
        },
    }
