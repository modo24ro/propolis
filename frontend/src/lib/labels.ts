export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  schedule_published: "Planificare publicată",
  schedule_modified: "Planificare modificată",
  shift_assigned: "Tură alocată",
  shift_cancelled: "Tură anulată",
  personnel_status_changed: "Status personal modificat",
  conflict_detected: "Conflict detectat",
  system: "Sistem",
};

export const REPORT_SUMMARY_LABELS: Record<string, string> = {
  total_shifts: "Total ture",
  total_hours: "Total ore",
  unassigned_shifts: "Ture nealocate",
  unique_personnel: "Personal planificat",
  total_personnel: "Total personal",
  avg_hours_per_person: "Medie ore / persoană",
  total_teams: "Total echipe",
  conflicts: "Conflicte detectate",
  understaffed_days: "Zile sub-acoperire",
  unscheduled_personnel: "Personal neplanificat",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  system: "Sistem",
  user: "Utilizator",
  user_session: "Sesiune",
  role: "Rol",
  personnel: "Personal",
  department: "Departament",
  team: "Echipă",
  personnel_availability: "Disponibilitate",
  shift: "Tură",
  shift_type: "Tip tură",
  schedule: "Planificare",
  scheduling_rule: "Regulă de programare",
  report: "Raport",
  application_settings: "Setări sistem",
  database_backup: "Backup bază de date",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "system.initialize": "Inițializare sistem",
  "system.demo_data_reset": "Resetare date demo",
  "system.demo_data_cleared": "Ștergere date demo",
  "auth.login": "Autentificare",
  "auth.logout": "Deconectare",
  "auth.account_locked": "Cont blocat automat",
  "auth.profile_update": "Actualizare profil",
  "auth.change_password": "Schimbare parolă",
  "auth.forgot_password_requested": "Cerere resetare parolă",
  "auth.password_reset_completed": "Resetare parolă finalizată",
  "auth.session_revoked": "Revocare sesiune",
  "user.create": "Creare utilizator",
  "user.update": "Actualizare utilizator",
  "user.disconnect": "Deconectare utilizator",
  "user.delete": "Ștergere utilizator",
  "user.reset_password": "Resetare parolă utilizator",
  "role.create": "Creare rol",
  "role.update": "Actualizare rol",
  "role.delete": "Ștergere rol",
  "department.create": "Creare departament",
  "department.update": "Actualizare departament",
  "department.delete": "Ștergere departament",
  "team.create": "Creare echipă",
  "team.update": "Actualizare echipă",
  "team.delete": "Ștergere echipă",
  "personnel.create": "Adăugare personal",
  "personnel.update": "Actualizare personal",
  "personnel.delete": "Ștergere personal",
  "personnel.photo_upload": "Încărcare fotografie",
  "personnel.bulk_delete": "Ștergere multiplă personal",
  "personnel.bulk_status": "Actualizare multiplă status",
  "personnel.bulk_team": "Mutare multiplă echipă",
  "personnel.import_csv": "Import CSV personal",
  "availability.create": "Adăugare disponibilitate",
  "availability.update": "Actualizare disponibilitate",
  "availability.delete": "Ștergere disponibilitate",
  "shift.create": "Creare tură",
  "shift.update": "Modificare tură",
  "shift.delete": "Ștergere tură",
  "shift.copy": "Copiere tură",
  "schedule.publish": "Publicare planificare",
  "schedule.duplicate_day": "Duplicare program zilnic",
  "schedule.duplicate_week": "Duplicare program săptămânal",
  "schedule.override_warning": "Suprascriere avertisment",
  "rule.create": "Creare regulă programare",
  "rule.update": "Actualizare regulă programare",
  "rule.delete": "Ștergere regulă programare",
  "rule.status_change": "Schimbare status regulă",
  "rule.duplicate": "Duplicare regulă programare",
  "rule.priorities_update": "Reordonare priorități reguli",
  "shift_type.create": "Creare tip tură",
  "shift_type.update": "Actualizare tip tură",
  "shift_type.delete": "Ștergere tip tură",
  "settings.update": "Actualizare setări",
  "backup.create": "Creare backup bază de date",
  "backup.download": "Descărcare arhivă backup",
  "backup.verify": "Verificare integritate backup",
  "backup.delete": "Ștergere arhivă backup",
  "backup.restore": "Restaurare bază de date",
  "backup.prune": "Curățare arhive backup expirate",
  "backup.policy_update": "Actualizare politică backup",
  "backup.upload": "Încărcare arhivă backup",
  "report.export_pdf": "Export raport PDF",
  "report.export_personnel_schedule_pdf": "Export PDF program ture personal",
  "report.export_xlsx": "Export raport Excel",
  "report.export_csv": "Export raport CSV",
};

export const SHIFT_TYPE_CODE_LABELS: Record<string, string> = {
  MORNING: "DIMINEAȚĂ",
  AFTERNOON: "DUPĂ-AMIAZĂ",
  NIGHT: "NOAPTE",
  STANDARD: "STANDARD",
  SPECIAL: "SPECIALĂ",
  CUSTOM: "PERSONALIZAT",
};

export function formatShiftTypeCode(code: string): string {
  return SHIFT_TYPE_CODE_LABELS[code] || code;
}

export function formatAuditAction(code: string): string {
  return AUDIT_ACTION_LABELS[code] || code;
}

export function formatAuditEntity(code: string): string {
  return AUDIT_ENTITY_LABELS[code] || code;
}
