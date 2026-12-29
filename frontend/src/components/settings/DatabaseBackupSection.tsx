import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  DatabaseBackup,
  Download,
  FileArchive,
  HardDrive,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatDateTimeRO } from "@/lib/utils";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BackupItem {
  filename: string;
  format: string;
  size_bytes: number;
  size_human: string;
  uncompressed_bytes?: number | null;
  uncompressed_human?: string | null;
  created_at: string;
  age_days: number;
  expires_in_days: number;
  trigger: "manual" | "scheduled" | "pre_restore" | "cli" | "uploaded" | string;
  trigger_label: string;
  created_by: string;
  note: string;
  sha256: string;
  sha256_short: string;
  integrity_verified: boolean;
  last_verified_at?: string | null;
  db_engine: string;
  db_version: string;
  table_counts?: Record<string, number>;
}

interface BackupPolicy {
  backup_auto_enabled: boolean;
  backup_frequency: "daily" | "every_12h" | "weekly" | "manual";
  backup_schedule_time: string;
  backup_retention_days: number;
  backup_max_count: number;
  backup_auto_prune: boolean;
  backup_include_pre_restore: boolean;
}

interface BackupsOverviewResponse {
  health: {
    status: "healthy" | "warning" | "stale" | "none";
    label: string;
    last_backup: BackupItem | null;
    next_scheduled: {
      enabled: boolean;
      next_run_at: string | null;
      local_display?: string;
      label?: string;
      timezone?: string;
    };
  };
  telemetry: {
    engine: string;
    engine_label: string;
    database_name: string;
    size_bytes: number;
    size_human: string;
    tables_count: number;
    total_records: number;
    table_counts: Record<string, number>;
    pg_dump_available: boolean;
    psql_available: boolean;
    native_sql_mode: boolean;
  };
  storage: {
    directory: string;
    host_path: string;
    writable: boolean;
    archives_count: number;
    archives_total_bytes: number;
    archives_total_human: string;
    disk_total_bytes: number;
    disk_total_human: string;
    disk_free_bytes: number;
    disk_free_human: string;
    disk_used_percent: number;
  };
  policy: BackupPolicy;
  backups: BackupItem[];
  cli_commands: {
    backup_now: string;
    restore_example: string;
    cron_line: string;
  };
}

export type BackupTab = "archives" | "policy" | "cli";

interface DatabaseBackupSectionProps {
  activeTab?: BackupTab;
  onTabChange?: (tab: BackupTab) => void;
}

const RETENTION_PRESETS = [7, 14, 30, 60, 90, 180, 365];

const TRIGGER_STYLES: Record<string, string> = {
  manual: "border-[#2878D0]/30 bg-[#2878D0]/10 text-[#2878D0] dark:text-[#60A5FA]",
  scheduled: "border-[#16A36A]/30 bg-[#16A36A]/10 text-[#16A36A]",
  pre_restore: "border-[#E9A23B]/35 bg-[#E9A23B]/12 text-[#B87314] dark:text-[#E9A23B]",
  uploaded: "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400",
  cli: "border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300",
};

function formatAgeRo(ageDays: number, createdAt: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000));
  if (diffSec < 60) return "Chiar acum";
  if (diffSec < 3600) return `Acum ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Acum ${Math.floor(diffSec / 3600)} ore`;
  if (ageDays === 1) return "Ieri";
  return `Acum ${ageDays} zile`;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors",
        checked
          ? "border-[#2878D0]/35 bg-[#2878D0]/[0.05] dark:bg-[#2878D0]/[0.10]"
          : "border-border bg-muted/20 hover:bg-muted/35"
      )}
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-foreground">{label}</div>
        <div className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">{description}</div>
      </div>
      <span
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-[#16A36A]" : "bg-muted-foreground/30"
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5"
          )}
        />
      </span>
    </button>
  );
}

export function DatabaseBackupSection({
  activeTab: controlledTab,
  onTabChange,
}: DatabaseBackupSectionProps = {}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const isSuperAdmin = Boolean(user?.is_superadmin);

  const [internalTab, setInternalTab] = useState<BackupTab>("archives");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: BackupTab) => {
    if (onTabChange) {
      onTabChange(next);
    } else {
      setInternalTab(next);
    }
  };
  const [policyForm, setPolicyForm] = useState<BackupPolicy | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [verifyingFile, setVerifyingFile] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  // Create backup dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [backupNote, setBackupNote] = useState("");
  const [backupApplyPrune, setBackupApplyPrune] = useState(true);
  const [creating, setCreating] = useState(false);

  // Delete backup confirm
  const [deleteTarget, setDeleteTarget] = useState<BackupItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Restore backup dialog
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState("");
  const [restoring, setRestoring] = useState(false);

  // Upload archive dialog
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadNote, setUploadNote] = useState("");
  const [uploadMode, setUploadMode] = useState<"save_only" | "restore">("save_only");
  const [uploadConfirmText, setUploadConfirmText] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["database-backups-overview"],
    queryFn: () => api.get<BackupsOverviewResponse>("/api/v1/backups"),
  });

  useEffect(() => {
    if (data?.policy) {
      setPolicyForm(data.policy);
      setBackupApplyPrune(data.policy.backup_auto_prune);
    }
  }, [data?.policy]);

  const handleCreateBackup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCreating(true);
    try {
      const res = await api.post<{ message: string; pruned_files: string[] }>("/api/v1/backups", {
        note: backupNote.trim(),
        apply_retention: backupApplyPrune,
      });
      toast.success(res.message);
      if (res.pruned_files?.length) {
        toast.info(`Retenție aplicată: ${res.pruned_files.length} arhive expirate au fost eliminate.`);
      }
      setCreateOpen(false);
      setBackupNote("");
      await qc.invalidateQueries({ queryKey: ["database-backups-overview"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Crearea backup-ului a eșuat.");
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async (item: BackupItem) => {
    setVerifyingFile(item.filename);
    try {
      const res = await api.post<{
        message: string;
        verification: { valid: boolean; details: string; sha256_short: string };
      }>(`/api/v1/backups/${encodeURIComponent(item.filename)}/verify`);
      if (res.verification.valid) {
        toast.success(`${item.filename}: ${res.verification.details}`);
      } else {
        toast.error(`${item.filename}: ${res.verification.details}`);
      }
      await qc.invalidateQueries({ queryKey: ["database-backups-overview"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Verificarea arhivei a eșuat.");
    } finally {
      setVerifyingFile(null);
    }
  };

  const handleDownload = (item: BackupItem) => {
    window.open(`/api/v1/backups/${encodeURIComponent(item.filename)}/download`, "_blank");
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.delete<{ message: string }>(
        `/api/v1/backups/${encodeURIComponent(deleteTarget.filename)}`
      );
      toast.success(res.message);
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ["database-backups-overview"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea arhivei a eșuat.");
    } finally {
      setDeleting(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await api.post<{
        message: string;
        safety_backup?: { filename: string } | null;
      }>(`/api/v1/backups/${encodeURIComponent(restoreTarget.filename)}/restore`, {
        confirmation_text: restoreConfirmText.trim(),
      });
      toast.success(res.message);
      if (res.safety_backup?.filename) {
        toast.info(`Snapshot de siguranță salvat: ${res.safety_backup.filename}`);
      }
      setRestoreTarget(null);
      setRestoreConfirmText("");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Restaurarea a eșuat.");
    } finally {
      setRestoring(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      toast.error("Selectați un fișier de backup.");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("note", uploadNote.trim());
      fd.append("mode", uploadMode);
      if (uploadMode === "restore") {
        fd.append("confirmation_text", uploadConfirmText.trim());
      }
      const res = await api.upload<{ message: string }>("/api/v1/backups/upload", fd);
      toast.success(res.message);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadNote("");
      setUploadMode("save_only");
      setUploadConfirmText("");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Încărcarea arhivei a eșuat.");
    } finally {
      setUploading(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyForm) return;
    setSavingPolicy(true);
    try {
      const res = await api.put<{ message: string }>("/api/v1/backups/policy", policyForm);
      toast.success(res.message);
      await qc.invalidateQueries({ queryKey: ["database-backups-overview"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Salvarea politicii a eșuat.");
    } finally {
      setSavingPolicy(false);
    }
  };

  const handlePrune = async () => {
    setPruning(true);
    try {
      const res = await api.post<{ message: string }>("/api/v1/backups/prune");
      toast.success(res.message);
      await qc.invalidateQueries({ queryKey: ["database-backups-overview"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Curățarea arhivelor a eșuat.");
    } finally {
      setPruning(false);
    }
  };

  const copyCommand = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(key);
      toast.success("Comanda a fost copiată în clipboard.");
      setTimeout(() => setCopiedCmd((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast.error("Nu s-a putut copia în clipboard.");
    }
  };

  const health = data?.health;
  const telemetry = data?.telemetry;
  const storage = data?.storage;
  const backups = data?.backups ?? [];

  const statusTone =
    health?.status === "healthy"
      ? {
          strip: "bg-[#16A36A]",
          badge: "border-[#16A36A]/35 bg-[#16A36A]/10 text-[#16A36A]",
          iconBg: "bg-[#16A36A]/12 text-[#16A36A]",
          dot: "bg-[#16A36A]",
        }
      : health?.status === "stale"
      ? {
          strip: "bg-[#DC4545]",
          badge: "border-[#DC4545]/35 bg-[#DC4545]/10 text-[#DC4545]",
          iconBg: "bg-[#DC4545]/12 text-[#DC4545]",
          dot: "bg-[#DC4545]",
        }
      : {
          strip: "bg-[#E9A23B]",
          badge: "border-[#E9A23B]/35 bg-[#E9A23B]/12 text-[#B87314] dark:text-[#E9A23B]",
          iconBg: "bg-[#2878D0]/12 text-[#2878D0]",
          dot: "bg-[#E9A23B]",
        };

  return (
    <Card className="overflow-hidden border-border/80 shadow-sm">
      {/* Top Health Accent Strip */}
      <div className={cn("h-1 w-full", statusTone.strip)} />

      {/* Header Banner */}
      <div className="border-b bg-gradient-to-r from-[#101C2C]/[0.03] via-transparent to-[#2878D0]/[0.04] dark:from-[#2878D0]/[0.08] dark:to-transparent px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-current/15 shadow-xs",
                statusTone.iconBg
              )}
            >
              <DatabaseBackup className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  Strategie Backup și Recuperare Bază de Date
                </h2>
                {health && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                      statusTone.badge
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", statusTone.dot)} />
                    {health.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 max-w-3xl leading-relaxed">
                Arhive comprimate PostgreSQL (<code className="font-mono text-[11px]">.sql.gz</code>) stocate persistent în{" "}
                <code className="font-mono text-[11px]">{storage?.host_path || "./postgres/backups"}</code>, verificare integritate SHA-256, retenție automată și restaurare tranzacțională cu snapshot automat de siguranță.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => setCreateOpen(true)}
              disabled={creating}
            >
              <Plus className="h-4 w-4" />
              Creează backup acum
            </Button>
            {isSuperAdmin && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setUploadOpen(true)}
              >
                <Upload className="h-4 w-4" />
                Încarcă arhivă
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              title="Reîmprospătează status backup"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} />
            </Button>
          </div>
        </div>
      </div>

      <CardContent className="p-4 sm:p-6 space-y-5">
        {/* 4 Telemetry KPI Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* Tile 1: Last Backup */}
          <div className="rounded-xl border bg-muted/20 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Ultimul backup</span>
              <Clock className="h-3.5 w-3.5 text-[#2878D0]" />
            </div>
            {health?.last_backup ? (
              <>
                <div className="text-sm font-bold text-foreground tabular-nums">
                  {formatDateTimeRO(health.last_backup.created_at)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                  <span>
                    {formatAgeRo(health.last_backup.age_days, health.last_backup.created_at)} ·{" "}
                    <strong className="text-foreground">{health.last_backup.size_human}</strong>
                  </span>
                  {health.last_backup.integrity_verified && (
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[#16A36A]">
                      <ShieldCheck className="h-3 w-3" /> SHA-256
                    </span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold text-[#B87314] dark:text-[#E9A23B]">
                  Niciun snapshot salvat
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Creați primul backup pentru protecție imediată.
                </div>
              </>
            )}
          </div>

          {/* Tile 2: Live Database */}
          <div className="rounded-xl border bg-muted/20 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Bază de date activă</span>
              <Database className="h-3.5 w-3.5 text-[#16A36A]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-foreground truncate">
                {telemetry?.engine_label || "PostgreSQL"}
              </span>
              <span className="text-xs font-bold tabular-nums text-[#2878D0]">
                {telemetry?.size_human || "—"}
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              {telemetry
                ? `${telemetry.tables_count} tabele · ${telemetry.total_records.toLocaleString("ro-RO")} înregistrări`
                : "Se citește telemetria..."}
            </div>
          </div>

          {/* Tile 3: Archives & Disk */}
          <div className="rounded-xl border bg-muted/20 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Arhive &amp; stocare volum</span>
              <HardDrive className="h-3.5 w-3.5 text-[#2878D0]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-foreground tabular-nums">
                {storage?.archives_count ?? 0} {storage?.archives_count === 1 ? "arhivă" : "arhive"}
              </span>
              <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                {storage?.archives_total_human || "0 B"}
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    (storage?.disk_used_percent ?? 0) > 85
                      ? "bg-[#DC4545]"
                      : (storage?.disk_used_percent ?? 0) > 70
                      ? "bg-[#E9A23B]"
                      : "bg-[#2878D0]"
                  )}
                  style={{ width: `${Math.min(100, storage?.disk_used_percent ?? 0)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
                <span>Liber: {storage?.disk_free_human || "—"}</span>
                <span>{storage?.disk_used_percent ?? 0}% ocupat</span>
              </div>
            </div>
          </div>

          {/* Tile 4: Next Automated Run */}
          <div className="rounded-xl border bg-muted/20 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Următorul backup automat</span>
              <CalendarClock className="h-3.5 w-3.5 text-[#16A36A]" />
            </div>
            <div className="text-sm font-bold text-foreground tabular-nums">
              {health?.next_scheduled?.enabled
                ? health.next_scheduled.local_display
                : "Doar manual"}
            </div>
            <div className="text-[11px] text-muted-foreground">
              Retenție{" "}
              <strong className="text-foreground">{data?.policy.backup_retention_days ?? 30} zile</strong> · Max{" "}
              <strong className="text-foreground">{data?.policy.backup_max_count ?? 30}</strong> arhive
            </div>
          </div>
        </div>

        {/* Segmented Sub-Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("archives")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                activeTab === "archives"
                  ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Archive className="h-3.5 w-3.5" />
              Arhive Backup
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums",
                  activeTab === "archives"
                    ? "bg-white/20 text-white"
                    : "bg-background text-foreground border"
                )}
              >
                {backups.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("policy")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                activeTab === "policy"
                  ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Politică și Programare
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("cli")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                activeTab === "cli"
                  ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Terminal className="h-3.5 w-3.5" />
              Scripturi CLI &amp; Server
            </button>
          </div>

          {activeTab === "archives" && backups.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handlePrune()}
              disabled={pruning}
            >
              {pruning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Curăță arhive expirate
            </Button>
          )}
        </div>

        {/* TAB 1: ARCHIVES LIST */}
        {activeTab === "archives" && (
          <div className="space-y-3">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Se încarcă arhivele de backup...
              </div>
            ) : backups.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/15 px-6 py-10 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2878D0]/10 text-[#2878D0] mb-3">
                  <FileArchive className="h-6 w-6" />
                </div>
                <div className="text-sm font-semibold text-foreground">
                  Nu există încă arhive de backup salvate
                </div>
                <p className="text-xs text-muted-foreground mt-1 max-w-md">
                  Creați un snapshot comprimat complet al bazei de date chiar acum. Fișierul va fi verificat SHA-256 și salvat persistent în volumul serverului.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                  <Button type="button" variant="accent" size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" /> Creează primul backup acum
                  </Button>
                  {isSuperAdmin && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setUploadOpen(true)}>
                      <Upload className="h-4 w-4" /> Încarcă arhivă existentă
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto rounded-xl border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/45 text-[11px] uppercase tracking-wider text-muted-foreground border-b">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-semibold">Arhivă &amp; Etichetă</th>
                        <th className="px-3 py-2.5 text-left font-semibold">Dată creare</th>
                        <th className="px-3 py-2.5 text-left font-semibold">Dimensiune &amp; SHA-256</th>
                        <th className="px-3 py-2.5 text-left font-semibold">Inițiat de</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Acțiuni</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {backups.map((b, idx) => (
                        <tr
                          key={b.filename}
                          className="hover:bg-muted/25 transition-colors"
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-[#2878D0]">
                                <FileArchive className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-semibold text-foreground break-all">
                                    {b.filename}
                                  </span>
                                  {idx === 0 && (
                                    <span className="rounded-full bg-[#16A36A]/12 border border-[#16A36A]/30 px-1.5 py-0.2 text-[10px] font-bold text-[#16A36A]">
                                      Cel mai recent
                                    </span>
                                  )}
                                  <span
                                    className={cn(
                                      "rounded-full border px-1.5 py-0.2 text-[10px] font-semibold",
                                      TRIGGER_STYLES[b.trigger] || TRIGGER_STYLES.cli
                                    )}
                                  >
                                    {b.trigger_label}
                                  </span>
                                </div>
                                {b.note && (
                                  <div className="text-[11px] text-muted-foreground mt-0.5">
                                    {b.note}
                                  </div>
                                )}
                                {b.table_counts && Object.keys(b.table_counts).length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] text-muted-foreground">
                                    <span className="rounded bg-muted/60 px-1.5 py-0.5">
                                      {b.table_counts.personnel ?? 0} personal
                                    </span>
                                    <span className="rounded bg-muted/60 px-1.5 py-0.5">
                                      {b.table_counts.shifts ?? 0} ture
                                    </span>
                                    <span className="rounded bg-muted/60 px-1.5 py-0.5">
                                      {b.table_counts.rules ?? 0} reguli
                                    </span>
                                    <span className="rounded bg-muted/60 px-1.5 py-0.5">
                                      {b.table_counts.users ?? 0} utilizatori
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top whitespace-nowrap">
                            <div className="font-medium tabular-nums text-foreground">
                              {formatDateTimeRO(b.created_at)}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {formatAgeRo(b.age_days, b.created_at)} · expiră în {b.expires_in_days}z
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top whitespace-nowrap">
                            <div className="font-semibold tabular-nums text-foreground">
                              {b.size_human}
                              {b.uncompressed_human && (
                                <span className="font-normal text-[10px] text-muted-foreground ml-1">
                                  ({b.uncompressed_human} SQL)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {b.integrity_verified ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#16A36A]">
                                  <CheckCircle2 className="h-3 w-3" /> Verificat
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#E9A23B]">
                                  <ShieldAlert className="h-3 w-3" /> Neverificat
                                </span>
                              )}
                              {b.sha256_short && (
                                <span
                                  className="font-mono text-[10px] text-muted-foreground"
                                  title={`SHA-256: ${b.sha256}`}
                                >
                                  #{b.sha256_short}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top">
                            <div className="text-foreground font-medium truncate max-w-[160px]">
                              {b.created_by}
                            </div>
                            {b.db_version && (
                              <div className="text-[10px] text-muted-foreground">{b.db_version}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title="Verifică integritatea SHA-256 și gzip"
                                onClick={() => void handleVerify(b)}
                                disabled={verifyingFile === b.filename}
                              >
                                {verifyingFile === b.filename ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2878D0]" />
                                ) : (
                                  <ShieldCheck className="h-3.5 w-3.5 text-[#16A36A]" />
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title="Descarcă arhiva"
                                onClick={() => handleDownload(b)}
                              >
                                <Download className="h-3.5 w-3.5 text-[#2878D0]" />
                              </Button>
                              {isSuperAdmin && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Restaurează baza de date din această arhivă"
                                    onClick={() => {
                                      setRestoreTarget(b);
                                      setRestoreConfirmText("");
                                    }}
                                  >
                                    <History className="h-3.5 w-3.5 text-[#E9A23B]" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Șterge arhiva"
                                    className="text-[#DC4545] hover:text-[#DC4545]"
                                    onClick={() => setDeleteTarget(b)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Tablet Stacked Cards */}
                <div className="grid gap-3 lg:hidden">
                  {backups.map((b, idx) => (
                    <div key={b.filename} className="rounded-xl border bg-card p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-foreground break-all">
                            {b.filename}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {idx === 0 && (
                              <span className="rounded-full bg-[#16A36A]/12 border border-[#16A36A]/30 px-1.5 py-0.2 text-[10px] font-bold text-[#16A36A]">
                                Cel mai recent
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-full border px-1.5 py-0.2 text-[10px] font-semibold",
                                TRIGGER_STYLES[b.trigger] || TRIGGER_STYLES.cli
                              )}
                            >
                              {b.trigger_label}
                            </span>
                            <span className="text-[11px] font-semibold tabular-nums text-foreground">
                              {b.size_human}
                            </span>
                          </div>
                        </div>
                        {b.integrity_verified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#16A36A]/10 px-2 py-0.5 text-[10px] font-semibold text-[#16A36A] shrink-0">
                            <CheckCircle2 className="h-3 w-3" /> Valid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E9A23B]/12 px-2 py-0.5 text-[10px] font-semibold text-[#E9A23B] shrink-0">
                            <ShieldAlert className="h-3 w-3" /> Neverificat
                          </span>
                        )}
                      </div>

                      {b.note && <p className="text-xs text-muted-foreground">{b.note}</p>}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground border-t pt-2">
                        <span>{formatDateTimeRO(b.created_at)}</span>
                        <span>{b.created_by}</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleVerify(b)}
                          disabled={verifyingFile === b.filename}
                        >
                          {verifyingFile === b.filename ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-[#16A36A]" />
                          )}
                          Verifică
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleDownload(b)}
                        >
                          <Download className="h-3.5 w-3.5 text-[#2878D0]" /> Descarcă
                        </Button>
                        {isSuperAdmin && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setRestoreTarget(b);
                                setRestoreConfirmText("");
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-[#E9A23B]" /> Restaurează
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="text-[#DC4545]"
                              onClick={() => setDeleteTarget(b)}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Șterge
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: POLICY & AUTOMATED SCHEDULE */}
        {activeTab === "policy" && policyForm && (
          <form onSubmit={(e) => void handleSavePolicy(e)} className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Left: Automated Schedule */}
              <div className="rounded-xl border bg-muted/15 p-4 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <CalendarClock className="h-4 w-4 text-[#2878D0]" />
                  Programare Backup Automat
                </div>

                <ToggleRow
                  label="Activează backup-ul automat periodic"
                  description="Serviciul intern ProPolIS execută automat backup-uri comprimate cu blocare între workeri (fără duplicate)."
                  checked={policyForm.backup_auto_enabled}
                  onChange={(v) => setPolicyForm({ ...policyForm, backup_auto_enabled: v })}
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Frecvență execuție</Label>
                    <SelectNative
                      value={policyForm.backup_frequency}
                      onChange={(e) =>
                        setPolicyForm({
                          ...policyForm,
                          backup_frequency: e.target.value as BackupPolicy["backup_frequency"],
                        })
                      }
                    >
                      <option value="daily">Zilnic</option>
                      <option value="every_12h">La fiecare 12 ore</option>
                      <option value="weekly">Săptămânal (Duminică)</option>
                      <option value="manual">Doar manual</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Ora execuției (Europe/Bucharest)</Label>
                    <Input
                      type="time"
                      value={policyForm.backup_schedule_time}
                      onChange={(e) =>
                        setPolicyForm({ ...policyForm, backup_schedule_time: e.target.value })
                      }
                      disabled={
                        !policyForm.backup_auto_enabled || policyForm.backup_frequency === "manual"
                      }
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-[#2878D0]/25 bg-[#2878D0]/[0.06] px-3.5 py-2.5 text-xs text-foreground flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#2878D0] shrink-0" />
                  <span>
                    {policyForm.backup_auto_enabled && policyForm.backup_frequency !== "manual" ? (
                      <>
                        Următoarea execuție programată:{" "}
                        <strong className="tabular-nums">
                          {health?.next_scheduled?.local_display || policyForm.backup_schedule_time}
                        </strong>
                      </>
                    ) : (
                      "Backup-ul automat este oprit. Arhivele se creează doar manual sau din CLI."
                    )}
                  </span>
                </div>
              </div>

              {/* Right: Retention & Restore Protection */}
              <div className="rounded-xl border bg-muted/15 p-4 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <ShieldCheck className="h-4 w-4 text-[#16A36A]" />
                  Politică de Retenție și Protecție
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Retenție arhive (zile)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={policyForm.backup_retention_days}
                      onChange={(e) =>
                        setPolicyForm({
                          ...policyForm,
                          backup_retention_days: Math.max(1, Number(e.target.value) || 30),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Număr maxim arhive păstrate</Label>
                    <Input
                      type="number"
                      min={1}
                      max={200}
                      value={policyForm.backup_max_count}
                      onChange={(e) =>
                        setPolicyForm({
                          ...policyForm,
                          backup_max_count: Math.max(1, Number(e.target.value) || 30),
                        })
                      }
                    />
                  </div>
                </div>

                {/* Quick Retention Presets */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    Presetări rapide retenție:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {RETENTION_PRESETS.map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() =>
                          setPolicyForm({ ...policyForm, backup_retention_days: days })
                        }
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          policyForm.backup_retention_days === days
                            ? "border-[#2878D0] bg-[#2878D0] text-white"
                            : "bg-background text-muted-foreground hover:text-foreground hover:bg-muted"
                        )}
                      >
                        {days} zile
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <ToggleRow
                    label="Curățare automată arhive expirate"
                    description="Elimină automat arhivele mai vechi decât retenția (păstrând întotdeauna cel puțin cel mai recent backup)."
                    checked={policyForm.backup_auto_prune}
                    onChange={(v) => setPolicyForm({ ...policyForm, backup_auto_prune: v })}
                  />
                  <ToggleRow
                    label="Backup automat de siguranță înainte de restaurare"
                    description="Recomandat: creează automat un snapshot pre_restore_*.sql.gz înainte de orice operațiune de restaurare."
                    checked={policyForm.backup_include_pre_restore}
                    onChange={(v) =>
                      setPolicyForm({ ...policyForm, backup_include_pre_restore: v })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handlePrune()}
                disabled={pruning}
              >
                {pruning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Curăță arhivele expirate acum
              </Button>
              <Button type="submit" variant="accent" size="sm" disabled={savingPolicy}>
                <Save className="h-4 w-4" />
                {savingPolicy ? "Se salvează..." : "Salvează politica de backup"}
              </Button>
            </div>
          </form>
        )}

        {/* TAB 3: CLI SCRIPTS & SERVER AUTOMATION */}
        {activeTab === "cli" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#2878D0]/25 bg-[#2878D0]/[0.05] p-3.5 text-xs text-foreground leading-relaxed">
              <strong>Volum persistent sincronizat:</strong> Arhivele generate din interfața web și cele generate din linia de comandă partajează același director{" "}
              <code className="font-mono text-[11px] bg-background/80 px-1.5 py-0.5 rounded border">
                ./postgres/backups
              </code>{" "}
              (montat în <code className="font-mono text-[11px]">/app/backups</code> și{" "}
              <code className="font-mono text-[11px]">/backups</code>). Pentru redundanță suplimentară (regula 3-2-1), puteți sincroniza acest folder către un server NAS/off-site sau rula scripturile de mai jos pe gazdă.
            </div>

            <div className="grid gap-3">
              {[
                {
                  key: "backup_now",
                  title: "1. Backup manual comprimat (.sql.gz cu retenție configurată)",
                  cmd:
                    data?.cli_commands.backup_now ||
                    "BACKUP_RETENTION_DAYS=30 ./postgres/backup.sh",
                },
                {
                  key: "restore_example",
                  title: "2. Restaurare din linia de comandă pe server",
                  cmd:
                    data?.cli_commands.restore_example ||
                    "./postgres/restore.sh postgres/backups/police_staff_manager_YYYYMMDD_HHMMSS.sql.gz",
                },
                {
                  key: "cron_line",
                  title: "3. Intrare crontab Linux (sincronizată cu politica curentă)",
                  cmd:
                    data?.cli_commands.cron_line ||
                    "0 2 * * * cd /opt/propolis && BACKUP_RETENTION_DAYS=30 ./postgres/backup.sh >> /var/log/propolis-backup.log 2>&1",
                },
              ].map((block) => (
                <div key={block.key} className="rounded-xl border bg-muted/20 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{block.title}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => void copyCommand(block.key, block.cmd)}
                    >
                      {copiedCmd === block.key ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#16A36A]" /> Copiat
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copiază
                        </>
                      )}
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg border bg-[#101C2C] px-3.5 py-2.5 font-mono text-[11px] text-slate-100">
                    {block.cmd}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>

      {/* MODAL 1: CREATE BACKUP */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DatabaseBackup className="h-5 w-5 text-[#2878D0]" />
              Creare Snapshot Backup Bază de Date
            </DialogTitle>
            <DialogDescription>
              Exportă complet baza de date ({telemetry?.engine_label || "PostgreSQL"},{" "}
              {telemetry?.size_human || "—"}) într-o arhivă comprimată cu verificare SHA-256.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateBackup(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Etichetă / Notă operațională (opțional)</Label>
              <Input
                value={backupNote}
                onChange={(e) => setBackupNote(e.target.value)}
                placeholder="ex. Înainte de planificarea lunii ianuarie / upgrade reguli"
                maxLength={200}
              />
            </div>

            <ToggleRow
              label="Aplică regula de retenție după salvare"
              description={`Elimină automat arhivele care depășesc ${data?.policy.backup_retention_days ?? 30} zile sau limita de ${data?.policy.backup_max_count ?? 30} arhive.`}
              checked={backupApplyPrune}
              onChange={setBackupApplyPrune}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={creating}>
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Se creează arhiva...
                  </>
                ) : (
                  <>
                    <DatabaseBackup className="h-4 w-4" /> Creează backup acum
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: RESTORE BACKUP (HIGH SAFETY) */}
      <Dialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open && !restoring) {
            setRestoreTarget(null);
            setRestoreConfirmText("");
          }
        }}
      >
        <DialogContent className="max-w-xl p-0 sm:p-0 overflow-hidden">
          <div className="h-1.5 w-full bg-[#DC4545]" />
          <div className="p-6 space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[#DC4545]">
                <AlertTriangle className="h-5 w-5" />
                Restaurare Bază de Date din Arhivă
              </DialogTitle>
              <DialogDescription>
                Această operațiune înlocuiește datele curente ale aplicației cu starea salvată în arhiva selectată.
              </DialogDescription>
            </DialogHeader>

            {restoreTarget && (
              <div className="rounded-xl border bg-muted/30 p-3.5 text-xs space-y-1.5">
                <div className="font-mono font-bold text-foreground break-all">
                  {restoreTarget.filename}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                  <span>Creat: {formatDateTimeRO(restoreTarget.created_at)}</span>
                  <span>Dimensiune: {restoreTarget.size_human}</span>
                  {restoreTarget.sha256_short && (
                    <span className="font-mono">SHA-256: #{restoreTarget.sha256_short}</span>
                  )}
                </div>
                {restoreTarget.note && (
                  <div className="text-foreground/90 pt-1 border-t">{restoreTarget.note}</div>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[#16A36A]/35 bg-[#16A36A]/10 p-3 text-xs text-foreground flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#16A36A] shrink-0 mt-0.5" />
              <div>
                <strong>Protecție activă la restaurare:</strong>{" "}
                {data?.policy.backup_include_pre_restore
                  ? "Înainte de suprascriere, sistemul va salva automat un snapshot de siguranță (pre_restore_*.sql.gz). "
                  : ""}
                Restaurarea rulează într-o singură tranzacție atomică — dacă apare orice eroare, baza de date revine automat la starea inițială.
              </div>
            </div>

            <form onSubmit={(e) => void handleRestore(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>
                  Tastați exact <code className="font-mono font-bold text-[#DC4545]">RESTAUREAZA</code>{" "}
                  pentru confirmare *
                </Label>
                <Input
                  value={restoreConfirmText}
                  onChange={(e) => setRestoreConfirmText(e.target.value)}
                  placeholder="RESTAUREAZA"
                  autoComplete="off"
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setRestoreTarget(null);
                    setRestoreConfirmText("");
                  }}
                  disabled={restoring}
                >
                  Anulează
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    restoring || restoreConfirmText.trim().toUpperCase() !== "RESTAUREAZA"
                  }
                >
                  {restoring ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Se restaurează...
                    </>
                  ) : (
                    <>
                      <History className="h-4 w-4" /> Restaurează baza de date
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: UPLOAD ARCHIVE / RESTORE FROM FILE */}
      <Dialog
        open={uploadOpen}
        onOpenChange={(open) => {
          if (!open && !uploading) {
            setUploadOpen(false);
            setUploadFile(null);
            setUploadNote("");
            setUploadMode("save_only");
            setUploadConfirmText("");
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-[#2878D0]" />
              Încărcare Arhivă Backup Externă
            </DialogTitle>
            <DialogDescription>
              Încărcați un fișier <code className="font-mono text-xs">.sql.gz</code>,{" "}
              <code className="font-mono text-xs">.sql</code> sau{" "}
              <code className="font-mono text-xs">.json.gz</code> (max. 50 MB). Arhiva este validată automat înainte de salvare sau restaurare.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleUpload(e)} className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".gz,.sql"
              className="hidden"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
                uploadFile
                  ? "border-[#16A36A]/60 bg-[#16A36A]/[0.06]"
                  : "border-border bg-muted/20 hover:bg-muted/35"
              )}
            >
              <FileArchive
                className={cn(
                  "h-7 w-7 mb-2",
                  uploadFile ? "text-[#16A36A]" : "text-muted-foreground"
                )}
              />
              {uploadFile ? (
                <>
                  <div className="text-xs font-bold text-foreground break-all">
                    {uploadFile.name}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {(uploadFile.size / 1024).toFixed(1)} KB · Click pentru a selecta alt fișier
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-foreground">
                    Click pentru a selecta o arhivă de backup
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Formate acceptate: .sql.gz, .sql, .json.gz (max 50 MB)
                  </div>
                </>
              )}
            </button>

            <div className="space-y-1.5">
              <Label>Notă / Descriere arhivă (opțional)</Label>
              <Input
                value={uploadNote}
                onChange={(e) => setUploadNote(e.target.value)}
                placeholder="ex. Arhivă transferată de pe serverul secundar"
              />
            </div>

            <div className="space-y-2">
              <Label>Acțiune după validare</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setUploadMode("save_only")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    uploadMode === "save_only"
                      ? "border-[#2878D0] bg-[#2878D0]/10"
                      : "bg-muted/20 hover:bg-muted/35"
                  )}
                >
                  <div className="text-xs font-bold text-foreground">
                    Salvează în bibliotecă (Recomandat)
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Validează integritatea și adaugă arhiva în listă fără a modifica baza de date.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode("restore")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    uploadMode === "restore"
                      ? "border-[#DC4545] bg-[#DC4545]/10"
                      : "bg-muted/20 hover:bg-muted/35"
                  )}
                >
                  <div className="text-xs font-bold text-[#DC4545]">
                    Încarcă și restaurează imediat
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Creează snapshot de siguranță, apoi restaurează baza de date din fișier.
                  </div>
                </button>
              </div>
            </div>

            {uploadMode === "restore" && (
              <div className="space-y-1.5 rounded-xl border border-[#DC4545]/35 bg-[#DC4545]/[0.06] p-3">
                <Label>
                  Tastați exact <code className="font-mono font-bold text-[#DC4545]">RESTAUREAZA</code>{" "}
                  pentru a confirma suprascrierea *
                </Label>
                <Input
                  value={uploadConfirmText}
                  onChange={(e) => setUploadConfirmText(e.target.value)}
                  placeholder="RESTAUREAZA"
                  autoComplete="off"
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setUploadOpen(false)}
                disabled={uploading}
              >
                Anulează
              </Button>
              <Button
                type="submit"
                variant={uploadMode === "restore" ? "destructive" : "accent"}
                disabled={
                  uploading ||
                  !uploadFile ||
                  (uploadMode === "restore" &&
                    uploadConfirmText.trim().toUpperCase() !== "RESTAUREAZA")
                }
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Se procesează...
                  </>
                ) : uploadMode === "restore" ? (
                  <>
                    <History className="h-4 w-4" /> Încarcă și restaurează
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" /> Încarcă și verifică
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 4: DELETE BACKUP CONFIRMATION */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Ștergere arhivă backup"
        description={
          deleteTarget
            ? `Sigur doriți să ștergeți definitiv arhiva „${deleteTarget.filename}” (${deleteTarget.size_human})? Fișierul va fi eliminat de pe disc și nu va mai putea fi recuperat.`
            : ""
        }
        confirmLabel="Șterge definitiv"
        variant="destructive"
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />
    </Card>
  );
}
