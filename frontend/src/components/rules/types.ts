export type RuleSeverity = "INFO" | "WARNING" | "RESTRICTED" | "BLOCKING";
export type RuleStatus = "active" | "inactive" | "draft";
export type LogicalOperator = "AND" | "OR";

export interface RuleConditionNode {
  id: string;
  type: "condition";
  field: string;
  operator: string;
  value: unknown;
  negated?: boolean;
}

export interface RuleConditionGroupNode {
  id: string;
  type: "group";
  operator: LogicalOperator;
  negated?: boolean;
  items: Array<RuleConditionNode | RuleConditionGroupNode>;
}

export interface RuleActionItem {
  id?: string;
  action_type: string;
  severity: RuleSeverity;
  message: string;
  params: Record<string, unknown>;
}

export interface SchedulingRule {
  id: number;
  uuid: string;
  name: string;
  description: string;
  category: string;
  priority: number;
  sort_order: number;
  status: RuleStatus;
  severity: RuleSeverity;
  version: number;
  condition_tree: RuleConditionGroupNode;
  then_actions: RuleActionItem[];
  else_actions: RuleActionItem[];
  has_conflict: boolean;
  conflict_details: Array<{
    other_rule_id: number;
    other_rule_name: string;
    other_rule_priority: number;
    reason: string;
  }>;
  last_executed_at: string | null;
  execution_count: number;
  created_by_id: number | null;
  created_by_name: string | null;
  updated_by_id: number | null;
  updated_by_name: string | null;
  created_at: string | null;
  updated_at: string | null;
  conditions_summary?: string;
  actions_summary?: string;
}

export interface RuleFieldMeta {
  id: string;
  label: string;
  category: string;
  category_label: string;
  type: string;
}

export interface RuleOperatorMeta {
  id: string;
  label: string;
}

export interface RuleActionMeta {
  id: string;
  label: string;
  category: string;
  category_label: string;
  default_severity: RuleSeverity;
  effect: string;
  params: string[];
}

export interface RuleTemplateItem {
  id: string;
  name: string;
  description: string;
  category: string;
  priority: number;
  severity: RuleSeverity;
  condition_tree: RuleConditionGroupNode;
  then_actions: RuleActionItem[];
  else_actions: RuleActionItem[];
}

export interface RuleMetadataResponse {
  categories: Array<{ id: string; label: string }>;
  severities: Array<{ id: RuleSeverity; label: string; rank: number; description: string }>;
  priorities: Array<{ value: number; label: string }>;
  fields: RuleFieldMeta[];
  operators_by_type: Record<string, RuleOperatorMeta[]>;
  actions: RuleActionMeta[];
  templates: RuleTemplateItem[];
  weekdays: Array<{ value: number; label: string }>;
}

export interface RuleDraftPayload {
  id?: number;
  name: string;
  description: string;
  category: string;
  priority: number;
  status: RuleStatus;
  severity: RuleSeverity;
  condition_tree: RuleConditionGroupNode;
  then_actions: RuleActionItem[];
  else_actions: RuleActionItem[];
}

export interface ConditionEvalTrace {
  type: "condition" | "group";
  id?: string;
  operator?: string;
  operator_label?: string;
  field?: string;
  field_label?: string;
  expected?: unknown;
  actual?: unknown;
  negated?: boolean;
  raw_result?: boolean;
  result: boolean;
  items?: ConditionEvalTrace[];
}

export interface ExecutedActionTrace {
  branch: "THEN" | "ELSE";
  action_type: string;
  action_label: string;
  effect: string;
  severity: RuleSeverity;
  message: string;
  params?: Record<string, unknown>;
  rule_id?: number | null;
  rule_name?: string;
  rule_priority?: number;
  suggested_personnel?: Array<{
    personnel_id: number;
    full_name: string;
    rank: string;
    badge_number: string;
    team_name: string | null;
  }>;
}

export interface EvaluatedRuleTrace {
  rule_id: number | null;
  rule_uuid: string;
  rule_name: string;
  rule_version: number;
  rule_priority: number;
  rule_category: string;
  matched: boolean;
  branch: "THEN" | "ELSE" | null;
  conditions_trace: ConditionEvalTrace;
  actions_executed: ExecutedActionTrace[];
  severity: RuleSeverity;
  final_result: string;
  explanation: string;
}

export interface RuleSimulationResponse {
  final_decision: "ALLOWED" | "INFO" | "WARNING" | "RESTRICTED" | "BLOCKED";
  decision_label: string;
  allowed: boolean;
  blocked: boolean;
  requires_confirmation: boolean;
  evaluated_count: number;
  triggered_count: number;
  evaluated_rules: EvaluatedRuleTrace[];
  triggered_rules: EvaluatedRuleTrace[];
  blocking: ExecutedActionTrace[];
  restricted: ExecutedActionTrace[];
  warnings: ExecutedActionTrace[];
  infos: ExecutedActionTrace[];
  suggestions: Array<{
    type: "personnel" | "shift_type" | "move_date";
    rule_name: string;
    message: string;
    candidates?: Array<{
      personnel_id: number;
      full_name: string;
      rank: string;
      badge_number: string;
      team_name: string | null;
    }>;
    suggested_shift_type_code?: string;
    suggested_date?: string;
  }>;
  conflicts: Array<{
    permissive_rule_name: string;
    restrictive_rule_name: string;
    message: string;
    resolution: string;
  }>;
  context_snapshot: {
    personnel_id: number | null;
    personnel_name: string;
    shift_date: string;
    start_time: string;
    end_time: string;
    duration_hours: number;
    shift_type_code: string;
    assigned_count: number;
    weekly_hours: number;
    monthly_hours: number;
    rest_between_shifts: number | null;
    previous_shift_type: string;
    consecutive_working_days: number;
  };
}

export interface RuleExecutionItem {
  id: number;
  rule_id: number | null;
  rule_uuid: string;
  rule_name: string;
  rule_version: number;
  rule_priority: number;
  operation_type: string;
  is_simulation: boolean;
  triggered_by_id: number | null;
  triggered_by_username: string;
  personnel_id: number | null;
  personnel_name: string;
  shift_id: number | null;
  target_date: string | null;
  matched: boolean;
  conditions_evaluated: ConditionEvalTrace;
  actions_executed: ExecutedActionTrace[];
  final_result: string;
  severity: RuleSeverity;
  explanation: string;
  override_requested: boolean;
  override_reason: string | null;
  executed_at: string | null;
}

let _uidSeq = 1;
export function nextNodeId(prefix: string): string {
  _uidSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${_uidSeq}`;
}

export function createEmptyCondition(defaultField = "shift.shift_type_code"): RuleConditionNode {
  return {
    id: nextNodeId("cond"),
    type: "condition",
    field: defaultField,
    operator: "eq",
    value: "NIGHT",
    negated: false,
  };
}

export function createEmptyGroup(operator: LogicalOperator = "AND"): RuleConditionGroupNode {
  return {
    id: nextNodeId("grp"),
    type: "group",
    operator,
    negated: false,
    items: [createEmptyCondition()],
  };
}

export function createEmptyAction(actionType = "block_assignment"): RuleActionItem {
  return {
    id: nextNodeId("act"),
    action_type: actionType,
    severity: actionType === "allow_assignment" ? "INFO" : "BLOCKING",
    message: "",
    params: {},
  };
}

export function createBlankRuleDraft(): RuleDraftPayload {
  return {
    name: "",
    description: "",
    category: "rest_hours",
    priority: 2,
    status: "draft",
    severity: "BLOCKING",
    condition_tree: {
      id: "grp_root",
      type: "group",
      operator: "AND",
      negated: false,
      items: [createEmptyCondition("shift.shift_type_code")],
    },
    then_actions: [
      {
        id: nextNodeId("act"),
        action_type: "block_assignment",
        severity: "BLOCKING",
        message: "Alocarea nu respectă regula de programare configurată.",
        params: {},
      },
    ],
    else_actions: [],
  };
}

export const SEVERITY_UI: Record<
  RuleSeverity,
  { label: string; badgeClass: string; borderClass: string; dotColor: string }
> = {
  INFO: {
    label: "Informativ",
    badgeClass: "bg-[#2878D0]/12 text-[#2878D0] border-[#2878D0]/30",
    borderClass: "border-[#2878D0]/35",
    dotColor: "#2878D0",
  },
  WARNING: {
    label: "Avertisment",
    badgeClass: "bg-[#E9A23B]/15 text-[#B45309] dark:text-[#FBBF24] border-[#E9A23B]/35",
    borderClass: "border-[#E9A23B]/45",
    dotColor: "#E9A23B",
  },
  RESTRICTED: {
    label: "Restricționat",
    badgeClass: "bg-[#7C3AED]/12 text-[#7C3AED] dark:text-[#A78BFA] border-[#7C3AED]/30",
    borderClass: "border-[#7C3AED]/45",
    dotColor: "#7C3AED",
  },
  BLOCKING: {
    label: "Blocant",
    badgeClass: "bg-[#DC4545]/12 text-[#B91C1C] dark:text-[#F87171] border-[#DC4545]/30",
    borderClass: "border-[#DC4545]/45",
    dotColor: "#DC4545",
  },
};

export const PRIORITY_UI: Record<number, { short: string; label: string; badgeClass: string }> = {
  1: {
    short: "P1 · Critică",
    label: "Prioritate 1 – Critică",
    badgeClass: "bg-[#DC4545]/12 text-[#B91C1C] dark:text-[#F87171] border-[#DC4545]/30",
  },
  2: {
    short: "P2 · Ridicată",
    label: "Prioritate 2 – Ridicată",
    badgeClass: "bg-[#E9A23B]/15 text-[#B45309] dark:text-[#FBBF24] border-[#E9A23B]/35",
  },
  3: {
    short: "P3 · Normală",
    label: "Prioritate 3 – Normală",
    badgeClass: "bg-[#2878D0]/12 text-[#2878D0] border-[#2878D0]/30",
  },
  4: {
    short: "P4 · Scăzută",
    label: "Prioritate 4 – Scăzută",
    badgeClass: "bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-400/30",
  },
  5: {
    short: "P5 · Informativă",
    label: "Prioritate 5 – Informativă",
    badgeClass: "bg-muted text-muted-foreground border-border",
  },
};

export const RESULT_UI: Record<string, { label: string; className: string }> = {
  ALLOWED: {
    label: "Permisă",
    className: "bg-[#16A36A]/12 text-[#128053] dark:text-[#4ADE80] border-[#16A36A]/30",
  },
  INFO: {
    label: "Informativ",
    className: "bg-[#2878D0]/12 text-[#2878D0] border-[#2878D0]/30",
  },
  WARNING: {
    label: "Avertisment",
    className: "bg-[#E9A23B]/15 text-[#B45309] dark:text-[#FBBF24] border-[#E9A23B]/35",
  },
  RESTRICTED: {
    label: "Restricționat",
    className: "bg-[#7C3AED]/12 text-[#7C3AED] dark:text-[#A78BFA] border-[#7C3AED]/30",
  },
  BLOCKED: {
    label: "Blocată",
    className: "bg-[#DC4545]/12 text-[#B91C1C] dark:text-[#F87171] border-[#DC4545]/30",
  },
  CONFLICT: {
    label: "Conflict",
    className: "bg-[#DC4545]/15 text-[#DC4545] border-[#DC4545]/40",
  },
};

export const OPERATION_LABELS_RO: Record<string, string> = {
  "shift.create": "Creare tură",
  "shift.update": "Editare tură",
  "shift.copy": "Copiere tură",
  "shift.validate": "Validare tură",
  "schedule.duplicate": "Duplicare program",
  "schedule.publish": "Publicare program",
  "schedule.generate": "Generare program",
  simulation: "Simulare",
};
