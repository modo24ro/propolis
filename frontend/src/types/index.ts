export interface RoleRef {
  id: number;
  name: string;
  slug: string;
}

export interface DirectPermission {
  code: string;
  granted: boolean;
}

export interface User {
  id: number;
  full_name: string;
  username: string;
  email: string;
  is_active: boolean;
  is_superadmin: boolean;
  is_locked: boolean;
  locked_until: string | null;
  failed_login_attempts: number;
  last_login_at: string | null;
  is_logged_in?: boolean;
  active_sessions?: Array<{
    ip_address: string | null;
    last_active_at: string | null;
  }>;
  last_login_ip?: string | null;
  preferred_language: "ro" | "en";
  preferred_theme: "light" | "dark";
  personnel_id: number | null;
  roles: RoleRef[];
  permissions?: string[];
  direct_permissions?: DirectPermission[];
  created_at: string | null;
  updated_at: string | null;
}

export interface PermissionItem {
  id: number;
  code: string;
  name: string;
  module: string;
  description: string;
}

export interface RoleItem {
  id: number;
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  priority: number;
  user_count: number;
  permissions: string[];
  created_at: string | null;
  updated_at: string | null;
}

export interface Department {
  id: number;
  name: string;
  code: string;
  description: string;
  head_name: string;
  location: string;
  is_active: boolean;
  team_count: number;
  personnel_count: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface TeamMemberSummary {
  id: number;
  full_name: string;
  rank: string;
  position: string;
  badge_number: string;
  employment_status: EmploymentStatus;
  photo_url: string | null;
}

export interface Team {
  id: number;
  name: string;
  code: string;
  department_id: number | null;
  department_name: string | null;
  leader_personnel_id: number | null;
  leader_name: string | null;
  min_staff_per_shift: number;
  color: string;
  description: string;
  is_active: boolean;
  member_count: number;
  active_member_count: number;
  members?: TeamMemberSummary[];
  created_at: string | null;
  updated_at: string | null;
}

export type EmploymentStatus = "active" | "inactive" | "on_leave" | "temporarily_unavailable";

export interface PersonnelScheduleSummary {
  weekly_shifts: number;
  weekly_hours: number;
  next_shift: {
    id: number;
    shift_date: string;
    start_time: string;
    end_time: string;
    shift_type_name: string;
    shift_type_color: string;
  } | null;
}

export interface Personnel {
  id: number;
  first_name: string;
  last_name: string;
  full_name: string;
  badge_number: string;
  rank: string;
  position: string;
  department_id: number | null;
  department_name: string | null;
  team_id: number | null;
  team_name: string | null;
  team_color: string | null;
  phone: string;
  email: string;
  employment_status: EmploymentStatus;
  hire_date: string | null;
  notes: string;
  has_photo: boolean;
  photo_url: string | null;
  created_at: string | null;
  updated_at: string | null;
  schedule_summary?: PersonnelScheduleSummary;
  stats?: {
    month_hours: number;
    total_recorded_shifts: number;
  };
  shifts?: Shift[];
  availabilities?: PersonnelAvailability[];
  audit_history?: AuditLogEntry[];
}

export type AvailabilityType =
  | "vacation"
  | "medical_leave"
  | "parental_leave"
  | "training"
  | "detached"
  | "unavailable"
  | "available";

export interface PersonnelAvailability {
  id: number;
  personnel_id: number;
  personnel_name: string | null;
  personnel_rank: string | null;
  personnel_badge: string | null;
  team_name: string | null;
  availability_type: AvailabilityType;
  start_date: string;
  end_date: string;
  status: "approved" | "pending" | "rejected";
  reason: string;
  created_by_id: number | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ShiftType {
  id: number;
  name: string;
  code: string;
  color: string;
  default_start_time: string | null;
  default_end_time: string | null;
  crosses_midnight: boolean;
  description: string;
  is_active: boolean;
  sort_order: number;
}

export interface Shift {
  id: number;
  personnel_id: number | null;
  personnel_name: string | null;
  personnel_rank: string | null;
  personnel_badge: string | null;
  team_id: number | null;
  team_name: string | null;
  team_color: string | null;
  department_id: number | null;
  department_name: string | null;
  shift_type_id: number;
  shift_type_name: string | null;
  shift_type_code: string | null;
  shift_type_color: string;
  shift_date: string;
  start_datetime: string;
  end_datetime: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  duration_minutes: number;
  duration_hours: number;
  location: string;
  notes: string;
  status: "draft" | "published" | "cancelled";
  has_override: boolean;
  override_reason: string | null;
  has_conflict?: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  meta?: Record<string, unknown>;
}

export interface ShiftValidationResult {
  valid: boolean;
  has_errors: boolean;
  has_warnings: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  duration_minutes: number;
  can_override?: boolean;
  rule_evaluation?: {
    final_decision: string;
    decision_label: string;
    evaluated_count: number;
    triggered_count: number;
    infos?: Array<{ rule_name?: string; message: string }>;
    suggestions?: Array<{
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
      suggested_date?: string;
    }>;
  } | null;
}

export interface ScheduleConflict {
  type: string;
  severity: "error" | "warning";
  shift_id?: number;
  related_shift_id?: number;
  personnel_id?: number;
  personnel_name?: string;
  date: string;
  message: string;
}

export interface ScheduleAnalysis {
  start_date: string;
  end_date: string;
  conflicts: ScheduleConflict[];
  conflict_count: number;
  unassigned_shifts: Shift[];
  unassigned_count: number;
  unscheduled_personnel: {
    id: number;
    full_name: string;
    rank: string;
    badge_number: string;
    team_id: number | null;
    team_name: string | null;
  }[];
  unscheduled_count: number;
  understaffed_teams: {
    date: string;
    team_id: number;
    team_name: string;
    team_color: string;
    assigned_count: number;
    min_staff_per_shift: number;
    deficit: number;
  }[];
  understaffed_count: number;
  conflicting_shift_ids: number[];
}

export interface NotificationItem {
  id: number;
  user_id: number;
  notification_type: string;
  severity: "info" | "warning" | "danger" | "success";
  title: string;
  message: string;
  entity_type: string | null;
  entity_id: number | null;
  link_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string | null;
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  username: string;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
}

export interface UserSessionItem {
  id: number;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
  last_active_at: string | null;
  expires_at: string | null;
  is_revoked: boolean;
  is_current: boolean;
}

export interface LoginHistoryItem {
  id: number;
  user_id: number | null;
  username_attempted: string;
  success: boolean;
  failure_reason: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
}

export interface SetupStatus {
  initialized: boolean;
  app_name: string;
  department_name: string;
  department_id: string;
  default_timezone: string;
  default_language: "ro" | "en";
}

export interface DashboardOverview {
  today: string;
  week_start: string;
  week_end: string;
  kpis: {
    total_personnel: number;
    active_personnel: number;
    inactive_personnel: number;
    scheduled_now: number;
    scheduled_today_unique?: number;
    unavailable_personnel: number;
    shifts_today: number;
    unassigned_shifts: number;
    scheduling_conflicts: number;
  };
  today_schedule: Shift[];
  upcoming_shifts: Shift[];
  availability_summary: PersonnelAvailability[];
  weekly_overview: {
    date: string;
    label: string;
    total_shifts: number;
    assigned_shifts: number;
    unassigned_shifts: number;
    total_hours: number;
  }[];
  team_distribution: {
    id: number;
    name: string;
    code: string;
    color: string;
    total: number;
    active: number;
    min_staff: number;
  }[];
  shift_distribution: {
    id: number;
    name: string;
    code: string;
    color: string;
    count: number;
  }[];
  recent_conflicts: ScheduleConflict[];
  recent_activity: AuditLogEntry[];
  permissions_scope: {
    personnel: boolean;
    schedules: boolean;
    audit: boolean;
  };
}

export interface ReportPreview {
  report_type: string;
  title: string;
  app_name: string;
  department_name: string;
  period: string;
  start_date: string;
  end_date: string;
  generated_at: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
  summary: Record<string, number>;
}
