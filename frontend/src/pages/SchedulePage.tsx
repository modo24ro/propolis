import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  UsersRound,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { addDays, cn, formatDateRO, getInitials, getMondayOfWeek, toISODateLocal } from "@/lib/utils";
import type {
  Department,
  Personnel,
  PersonnelAvailability,
  ScheduleAnalysis,
  ScheduleConflict,
  Shift,
  ShiftType,
  ShiftValidationResult,
  Team,
} from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { ShiftModal } from "@/components/schedule/ShiftModal";
import { DuplicateScheduleModal } from "@/components/schedule/DuplicateScheduleModal";
import { WeeklyShiftBoardView } from "@/components/schedule/WeeklyShiftBoardView";
import { DailyTimelineView } from "@/components/schedule/DailyTimelineView";
import { MonthlyOverviewView } from "@/components/schedule/MonthlyOverviewView";
import { PersonnelMatrixView } from "@/components/schedule/PersonnelMatrixView";
import { TeamMatrixView } from "@/components/schedule/TeamMatrixView";
import { MonthlyRosterView } from "@/components/schedule/MonthlyRosterView";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type CalendarViewMode = "daily" | "weekly" | "monthly" | "personnel" | "teams" | "roster";

interface PendingOverrideAction {
  title: string;
  validation: ShiftValidationResult;
  execute: (reason: string) => Promise<void>;
}

interface PendingRosterAssignment {
  date: string;
  personnelIds: number[];
  shiftTypeId: number;
}

export function SchedulePage() {
  const { hasPermission } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const rawViewMode = searchParams.get("view");
  const viewMode: CalendarViewMode = ["daily", "weekly", "monthly", "personnel", "teams", "roster"].includes(rawViewMode || "")
    ? (rawViewMode as CalendarViewMode)
    : "roster";
  const setViewMode = (value: CalendarViewMode) => updateUrlParams({ view: value });
  const todayIso = toISODateLocal(new Date());
  const rawAnchorDate = searchParams.get("date") || todayIso;
  const parsedAnchorDate = /^\d{4}-\d{2}-\d{2}$/.test(rawAnchorDate)
    ? new Date(`${rawAnchorDate}T12:00:00`)
    : new Date();
  const anchorDate = Number.isNaN(parsedAnchorDate.getTime()) ? new Date() : parsedAnchorDate;
  const setAnchorDate = (value: Date) => updateUrlParams({ date: toISODateLocal(value) });
  const teamFilter = searchParams.get("team") || "";
  const deptFilter = searchParams.get("department") || "";
  const shiftTypeFilter = searchParams.get("shiftType") || "";
  const setTeamFilter = (value: string) => updateUrlParams({ team: value || null });
  const setDeptFilter = (value: string) => updateUrlParams({ department: value || null });
  const setShiftTypeFilter = (value: string) => updateUrlParams({ shiftType: value || null });
  const quickAssignOpen = searchParams.get("quickAssign") === "1";
  const setQuickAssignOpen = (next: boolean | ((current: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(quickAssignOpen) : next;
    updateUrlParams({ quickAssign: value ? "1" : null });
  };
  const conflictsOpen = searchParams.get("conflicts") === "1";
  const setConflictsOpen = (next: boolean | ((current: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(conflictsOpen) : next;
    updateUrlParams({ conflicts: value ? "1" : null });
  };

  // Shift modal state
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [modalInit, setModalInit] = useState<{
    shift_date?: string;
    start_time?: string;
    end_time?: string;
    personnel_id?: number | null;
    team_id?: number | null;
    shift_type_id?: number | null;
  }>({});

  // Duplicate modal state
  const [dupOpen, setDupOpen] = useState(false);
  const [dupMode, setDupMode] = useState<"day" | "week">("day");

  // Override confirmation dialog (for drag/drop warnings)
  const [pendingOverride, setPendingOverride] = useState<PendingOverrideAction | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideBusy, setOverrideBusy] = useState(false);
  const [pendingRosterAssignment, setPendingRosterAssignment] = useState<PendingRosterAssignment | null>(null);
  const [rosterExporting, setRosterExporting] = useState(false);
  const [clearRosterOpen, setClearRosterOpen] = useState(false);
  const [clearRosterBusy, setClearRosterBusy] = useState(false);

  // Compute active date range based on viewMode and anchorDate
  const { rangeStart, rangeEnd, weekDays } = useMemo(() => {
    const mon = getMondayOfWeek(anchorDate);
    const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
    if (viewMode === "daily") {
      const iso = toISODateLocal(anchorDate);
      return { rangeStart: iso, rangeEnd: iso, weekDays: days };
    }
    if (viewMode === "monthly" || viewMode === "roster") {
      const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
      const last = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
      return { rangeStart: toISODateLocal(first), rangeEnd: toISODateLocal(last), weekDays: days };
    }
    return {
      rangeStart: toISODateLocal(mon),
      rangeEnd: toISODateLocal(addDays(mon, 6)),
      weekDays: days,
    };
  }, [anchorDate, viewMode]);

  const queryParams = new URLSearchParams({
    start_date: rangeStart,
    end_date: rangeEnd,
    ...(teamFilter ? { team_id: teamFilter } : {}),
    ...(deptFilter ? { department_id: deptFilter } : {}),
    ...(shiftTypeFilter && viewMode !== "roster" ? { shift_type_id: shiftTypeFilter } : {}),
  }).toString();

  const { data: shiftsData } = useQuery({
    queryKey: ["shifts", queryParams],
    queryFn: () => api.get<{ items: Shift[]; analysis: ScheduleAnalysis }>(`/api/v1/shifts?${queryParams}`),
  });

  const { data: shiftTypesData } = useQuery({
    queryKey: ["shift-types"],
    queryFn: () => api.get<{ items: ShiftType[] }>("/api/v1/shifts/types"),
  });

  const { data: personnelData } = useQuery({
    queryKey: ["personnel-schedule", teamFilter, deptFilter],
    queryFn: async () => {
      const filters = `${teamFilter ? `&team_id=${teamFilter}` : ""}${deptFilter ? `&department_id=${deptFilter}` : ""}`;
      const firstPage = await api.get<{ items: Personnel[]; pages?: number; total?: number }>(`/api/v1/personnel?per_page=200&page=1${filters}`);
      const pageCount = firstPage.pages || 1;
      if (pageCount <= 1) return firstPage;
      const remainingPages = await Promise.all(
        Array.from({ length: pageCount - 1 }, (_, index) =>
          api.get<{ items: Personnel[] }>(`/api/v1/personnel?per_page=200&page=${index + 2}${filters}`)
        )
      );
      return { ...firstPage, items: [...firstPage.items, ...remainingPages.flatMap((page) => page.items)] };
    },
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-schedule"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams?active_only=true"),
  });

  const { data: deptsData } = useQuery({
    queryKey: ["depts-schedule"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments?active_only=true"),
  });

  const { data: availData } = useQuery({
    queryKey: ["availability-schedule", rangeStart, rangeEnd],
    queryFn: () =>
      api.get<{ items: PersonnelAvailability[] }>(
        `/api/v1/availability?start_date=${rangeStart}&end_date=${rangeEnd}`
      ),
  });

  const shifts = shiftsData?.items ?? [];
  const analysis = shiftsData?.analysis;
  const shiftTypes = shiftTypesData?.items ?? [];
  const visibleShiftTypes = useMemo(
    () => (shiftTypeFilter ? shiftTypes.filter((st) => String(st.id) === shiftTypeFilter) : shiftTypes),
    [shiftTypes, shiftTypeFilter]
  );
  const personnel = personnelData?.items ?? [];
  const activePersonnel = useMemo(
    () => personnel.filter((p) => p.employment_status !== "inactive"),
    [personnel]
  );
  const teams = teamsData?.items ?? [];
  const depts = deptsData?.items ?? [];
  const availabilities = availData?.items ?? [];

  // Map conflicts to each shift_id for clear per-card tooltips and error vs warning rings
  const conflictsByShiftId = useMemo(() => {
    const map = new Map<number, ScheduleConflict[]>();
    for (const c of analysis?.conflicts ?? []) {
      if (c.shift_id) {
        const list = map.get(c.shift_id) || [];
        list.push(c);
        map.set(c.shift_id, list);
      }
    }
    return map;
  }, [analysis]);

  const canCreate = hasPermission("schedules.create");
  const canEdit = hasPermission("schedules.edit");
  const canPublish = hasPermission("schedules.publish");
  const canExportReports = hasPermission("reports.view") || hasPermission("schedules.view");
  const canManageShiftTypes = hasPermission("settings.manage");
  const canDeleteSchedules = hasPermission("schedules.delete");

  const invalidateSchedule = () => {
    void qc.invalidateQueries({ queryKey: ["shifts"] });
    void qc.invalidateQueries({ queryKey: ["dashboard-overview"] });
  };

  const exportMonthlyRosterPdf = async (columnPreferences?: { visibleColumnIds: string[]; customColumns: Array<{ id: string; name: string; leftMetric: string; operator: string; rightMetric: string }> }) => {
    if (!canExportReports) return;
    setRosterExporting(true);
    try {
      const params = new URLSearchParams({ start_date: rangeStart, end_date: rangeEnd });
      if (deptFilter) params.set("department_id", deptFilter);
      if (teamFilter) params.set("team_id", teamFilter);
      if (columnPreferences) params.set("columns", JSON.stringify(columnPreferences));
      const blob = await api.download(`/api/v1/reports/monthly-roster-pdf?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `grafic_lunar_${rangeStart.slice(0, 7).replace("-", "")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Graficul lunar a fost exportat în PDF.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Exportul PDF a eșuat.");
    } finally {
      setRosterExporting(false);
    }
  };

  const createRosterAssignments = async (
    dateIso: string,
    personnelIds: number[],
    shiftTypeId: number,
    allowSingleOfficer = false
  ) => {
    const assignedToType = new Set(
      shifts
        .filter((shift) => shift.shift_date === dateIso && shift.shift_type_id === shiftTypeId && shift.status !== "cancelled" && shift.personnel_id !== null)
        .map((shift) => shift.personnel_id as number)
    );
    const pendingIds = personnelIds.filter((personId) => !assignedToType.has(personId));
    if (pendingIds.length === 0) {
      toast.info("Angajații selectați au deja această tură în ziua aleasă.");
      return;
    }
    const finalCount = assignedToType.size + pendingIds.length;
    if (finalCount === 1 && !allowSingleOfficer) {
      setPendingRosterAssignment({ date: dateIso, personnelIds: pendingIds, shiftTypeId });
      return;
    }

    const shiftType = shiftTypes.find((item) => item.id === shiftTypeId);
    if (!shiftType) {
      toast.error("Tipul de tură selectat nu mai este disponibil.");
      return;
    }

    const createFromIndex = async (index: number): Promise<void> => {
      for (let cursor = index; cursor < pendingIds.length; cursor += 1) {
        const person = personnel.find((item) => item.id === pendingIds[cursor]);
        if (!person) continue;
        const payload = {
          personnel_id: person.id,
          team_id: person.team_id,
          department_id: person.department_id,
          shift_type_id: shiftType.id,
          shift_date: dateIso,
          start_time: shiftType.default_start_time || "08:00",
          end_time: shiftType.default_end_time || "16:00",
          status: canPublish ? "published" : "draft",
        };
        try {
          await api.post("/api/v1/shifts", payload);
        } catch (err) {
          if (err instanceof ApiError && err.code === "REQUIRES_OVERRIDE" && err.data?.validation) {
            setOverrideReason("");
            setPendingOverride({
              title: `Confirmare avertismente pentru ${person.full_name}`,
              validation: err.data.validation as ShiftValidationResult,
              execute: async (reason: string) => {
                await api.post("/api/v1/shifts", {
                  ...payload,
                  override_warnings: true,
                  override_reason: reason,
                });
                await createFromIndex(cursor + 1);
              },
            });
            return;
          }
          throw err;
        }
      }
      invalidateSchedule();
      toast.success(`${pendingIds.length} ${pendingIds.length === 1 ? "tură alocată" : "ture alocate"}.`);
    };

    try {
      await createFromIndex(0);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Alocarea turelor a eșuat.");
    }
  };

  const navigateStep = (direction: -1 | 0 | 1) => {
    const next =
      direction === 0
        ? new Date()
        : viewMode === "daily"
        ? addDays(anchorDate, direction)
        : viewMode === "monthly" || viewMode === "roster"
        ? new Date(anchorDate.getFullYear(), anchorDate.getMonth() + direction, 1)
        : addDays(anchorDate, direction * 7);
    setAnchorDate(next);
  };

  const jumpToDaily = (dateIso: string) => {
    updateUrlParams({ date: dateIso, view: "daily" });
  };

  // Move / Reassign handler with automatic audited override prompt on warning
  const updateShiftWithOverrideHandling = async (
    shiftId: number,
    payload: Record<string, unknown>
  ) => {
    try {
      await api.put(`/api/v1/shifts/${shiftId}`, payload);
      toast.success("Planificare actualizată.");
      invalidateSchedule();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REQUIRES_OVERRIDE" && err.data?.validation) {
        setOverrideReason("");
        setPendingOverride({
          title: `Confirmare avertismente pentru tura #${shiftId}`,
          validation: err.data.validation as ShiftValidationResult,
          execute: async (reason: string) => {
            await api.put(`/api/v1/shifts/${shiftId}`, {
              ...payload,
              override_warnings: true,
              override_reason: reason,
            });
            toast.success("Tura actualizată cu suprascriere auditată.");
            invalidateSchedule();
          },
        });
      } else {
        toast.error(err instanceof ApiError ? err.message : "Modificarea a eșuat.");
      }
    }
  };

  const handlePublishRange = async () => {
    try {
      const res = await api.post<{ message: string }>("/api/v1/shifts/publish", {
        start_date: rangeStart,
        end_date: rangeEnd,
        team_id: teamFilter ? Number(teamFilter) : null,
      });
      toast.success(res.message);
      invalidateSchedule();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Publicarea a eșuat.");
    }
  };

  const clearMonthlyRoster = async () => {
    setClearRosterBusy(true);
    try {
      const params = new URLSearchParams({ start_date: rangeStart, end_date: rangeEnd });
      if (deptFilter) params.set("department_id", deptFilter);
      if (teamFilter) params.set("team_id", teamFilter);
      const result = await api.delete<{ message: string; deleted_count: number }>(`/api/v1/shifts/range?${params.toString()}`);
      toast.success(result.message);
      setClearRosterOpen(false);
      invalidateSchedule();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Programul nu a putut fi golit.");
    } finally {
      setClearRosterBusy(false);
    }
  };

  const draftCount = shifts.filter((s) => s.status === "draft").length;
  const rosterShiftCount = shifts.filter((shift) => shift.status !== "cancelled").length;
  const rosterMonthLabel = new Intl.DateTimeFormat("ro-RO", { month: "long", year: "numeric" }).format(anchorDate);
  const unscheduledSet = new Set((analysis?.unscheduled_personnel ?? []).map((u) => u.id));

  return (
    <div className="space-y-4 w-full">
      <PageHeader
        title={t.schedule.title}
        subtitle={`${formatDateRO(rangeStart)} – ${formatDateRO(rangeEnd)}`}
        actions={
          <>
            {viewMode === "roster" && canDeleteSchedules && (
              <Button variant="destructive" size="sm" onClick={() => setClearRosterOpen(true)} disabled={rosterShiftCount === 0}>
                <Trash2 className="h-4 w-4" />
                Golește program
              </Button>
            )}
            {canCreate && viewMode !== "roster" && (
              <>
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => {
                    setEditingShift(null);
                    setModalInit({
                      shift_date: toISODateLocal(anchorDate),
                      team_id: teamFilter ? Number(teamFilter) : null,
                    });
                    setShiftModalOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  {t.schedule.newShift}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDupMode("day");
                    setDupOpen(true);
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.schedule.duplicateDay}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDupMode("week");
                    setDupOpen(true);
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.schedule.duplicateWeek}</span>
                </Button>
              </>
            )}
            {canPublish && draftCount > 0 && (
              <Button variant="success" size="sm" onClick={() => void handlePublishRange()}>
                <Send className="h-3.5 w-3.5" />
                Publică ({draftCount})
              </Button>
            )}
          </>
        }
      />

      {/* Operational Health & Conflict Summary Ribbon */}
      {analysis && viewMode !== "roster" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setConflictsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 font-semibold"
          >
            {analysis.conflict_count > 0 ? (
              <Badge variant="danger">
                <AlertTriangle className="h-3 w-3" /> {analysis.conflict_count} avertismente / conflicte
              </Badge>
            ) : (
              <Badge variant="success">
                <CheckCircle2 className="h-3 w-3" /> 0 conflicte
              </Badge>
            )}
          </button>
          <button type="button" onClick={() => setConflictsOpen((v) => !v)}>
            <Badge variant={analysis.unassigned_count > 0 ? "warning" : "secondary"}>
              {analysis.unassigned_count} ture nealocate
            </Badge>
          </button>
          <button type="button" onClick={() => setConflictsOpen((v) => !v)}>
            <Badge variant={analysis.understaffed_count > 0 ? "warning" : "secondary"}>
              {analysis.understaffed_count} zile sub-acoperire
            </Badge>
          </button>
          <button type="button" onClick={() => setConflictsOpen((v) => !v)}>
            <Badge variant="secondary">{analysis.unscheduled_count} polițiști neplanificați</Badge>
          </button>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setConflictsOpen((v) => !v)}
            >
              {conflictsOpen ? "Ascunde detalii alerte" : "Detalii validare"}
            </Button>
            {canCreate && (
              <Button
                variant={quickAssignOpen ? "accent" : "outline"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setQuickAssignOpen((v) => !v)}
              >
                {quickAssignOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
                <span className="hidden xs:inline">{t.schedule.quickAssign}</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Expandable Validation & Alerts Inspector */}
      {conflictsOpen && analysis && viewMode !== "roster" && (
        <Card className="border-[#E9A23B]/40">
          <CardContent className="p-4 grid gap-4 md:grid-cols-3 text-xs">
            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5 text-[#DC4545]">
                <ShieldAlert className="h-4 w-4" /> Conflicte & Avertismente ({analysis.conflict_count})
              </div>
              {analysis.conflicts.length === 0 ? (
                <p className="text-muted-foreground">Niciun conflict detectat.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {analysis.conflicts.map((c, idx) => (
                    <div
                      key={idx}
                      className={cn(
                        "rounded border p-2",
                        c.severity === "error"
                          ? "border-[#DC4545]/30 bg-[#DC4545]/5"
                          : "border-[#E9A23B]/35 bg-[#E9A23B]/8"
                      )}
                    >
                      <div className="font-semibold">{c.personnel_name}</div>
                      <div className="text-muted-foreground">{c.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5 text-[#B45309] dark:text-[#FBBF24]">
                <UsersRound className="h-4 w-4" /> Sub-acoperire echipe ({analysis.understaffed_count})
              </div>
              {analysis.understaffed_teams.length === 0 ? (
                <p className="text-muted-foreground">Toate echipele îndeplinesc minimul zilnic.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {analysis.understaffed_teams.slice(0, 14).map((u, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded border p-2">
                      <span>
                        <strong>{u.team_name}</strong> · {formatDateRO(u.date)}
                      </span>
                      <Badge variant="warning">
                        {u.assigned_count}/{u.min_staff_per_shift}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#2878D0]" /> Personal fără ture ({analysis.unscheduled_count})
              </div>
              {analysis.unscheduled_personnel.length === 0 ? (
                <p className="text-muted-foreground">Tot personalul activ are ture alocate.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                  {analysis.unscheduled_personnel.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (!canCreate) return;
                        setEditingShift(null);
                        setModalInit({
                          shift_date: toISODateLocal(anchorDate),
                          personnel_id: p.id,
                          team_id: p.team_id,
                        });
                        setShiftModalOpen(true);
                      }}
                      className="rounded-md border bg-muted/40 px-2 py-1 text-[11px] hover:border-[#2878D0] hover:text-[#2878D0]"
                    >
                      + {p.full_name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Calendar Controls: View Tabs + Date Navigation + Filters */}
      <Card>
        <CardContent className="p-3.5 sm:p-4 flex flex-col gap-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            {/* 5 View Mode Switcher */}
            <div className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
              {(
                [
                  { id: "roster", label: "Grafic lunar" },
                  { id: "weekly", label: `${t.schedule.viewWeekly} (Pe Ture)` },
                  { id: "daily", label: `${t.schedule.viewDaily} (Cronologie 24h)` },
                  { id: "monthly", label: t.schedule.viewMonthly },
                  { id: "personnel", label: t.schedule.viewPersonnel },
                  { id: "teams", label: t.schedule.viewTeams },
                ] as { id: CalendarViewMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    viewMode === tab.id
                      ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Date Navigator */}
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" onClick={() => navigateStep(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigateStep(0)}>
                {t.common.today}
              </Button>
              <Button variant="outline" size="icon-sm" onClick={() => navigateStep(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Input
                type="date"
                value={toISODateLocal(anchorDate)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setAnchorDate(new Date(`${e.target.value}T12:00:00`));
                }}
                className="h-8 w-auto text-xs"
              />
            </div>
          </div>

          {/* Filters + Shift Type Legend */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pt-2 border-t">
            <div className="grid grid-cols-1 xs:grid-cols-3 gap-2 xl:min-w-[540px]">
              <SelectNative
                className="h-8 text-xs"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
              >
                <option value="">Toate departamentele</option>
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectNative>
              <SelectNative
                className="h-8 text-xs"
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
              >
                <option value="">Toate echipele</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </SelectNative>
              {viewMode !== "roster" && (
                <SelectNative
                  className="h-8 text-xs"
                  value={shiftTypeFilter}
                  onChange={(e) => setShiftTypeFilter(e.target.value)}
                >
                  <option value="">Toate tipurile de ture</option>
                  {shiftTypes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </SelectNative>
              )}
            </div>

            {viewMode !== "roster" && <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {shiftTypes.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() =>
                    setShiftTypeFilter(shiftTypeFilter === String(st.id) ? "" : String(st.id))
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 transition-colors",
                    shiftTypeFilter === String(st.id)
                      ? "bg-primary text-primary-foreground font-semibold"
                      : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
                  {st.name}
                </button>
              ))}
            </div>}
          </div>
        </CardContent>
      </Card>

      {/* Main Full-Width Calendar Canvas + Optional Quick-Assign Personnel Sidebar */}
      <div className="flex flex-col xl:flex-row gap-4 items-start w-full">
        <div className="flex-1 min-w-0 w-full">
          {viewMode === "weekly" && (
            <WeeklyShiftBoardView
              weekDays={weekDays}
              shiftTypes={visibleShiftTypes}
              shifts={shifts}
              conflictsByShiftId={conflictsByShiftId}
              canCreate={canCreate}
              canEdit={canEdit}
              onSelectDay={jumpToDaily}
              onCreateShift={(dateIso, st) => {
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  shift_type_id: st.id,
                  start_time: st.default_start_time || "08:00",
                  end_time: st.default_end_time || "16:00",
                  team_id: teamFilter ? Number(teamFilter) : null,
                });
                setShiftModalOpen(true);
              }}
              onEditShift={(s) => {
                setEditingShift(s);
                setShiftModalOpen(true);
              }}
              onMoveShift={(shiftObj, targetDate, targetSt) => {
                const payload: Record<string, unknown> = {
                  shift_date: targetDate,
                  start_time:
                    targetSt && targetSt.id !== shiftObj.shift_type_id && targetSt.default_start_time
                      ? targetSt.default_start_time
                      : shiftObj.start_time,
                  end_time:
                    targetSt && targetSt.id !== shiftObj.shift_type_id && targetSt.default_end_time
                      ? targetSt.default_end_time
                      : shiftObj.end_time,
                  shift_type_id: targetSt ? targetSt.id : shiftObj.shift_type_id,
                };
                void updateShiftWithOverrideHandling(shiftObj.id, payload);
              }}
              onDropOfficer={(officerId, dateIso, st) => {
                const pObj = personnel.find((p) => p.id === officerId);
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  personnel_id: officerId,
                  team_id: pObj?.team_id ?? (teamFilter ? Number(teamFilter) : null),
                  shift_type_id: st.id,
                  start_time: st.default_start_time || "08:00",
                  end_time: st.default_end_time || "16:00",
                });
                setShiftModalOpen(true);
              }}
            />
          )}

          {viewMode === "daily" && (
            <DailyTimelineView
              date={anchorDate}
              personnel={activePersonnel}
              shifts={shifts}
              shiftTypes={shiftTypes}
              availabilities={availabilities}
              conflictsByShiftId={conflictsByShiftId}
              canCreate={canCreate}
              canEdit={canEdit}
              onCreateAtHour={(dateIso, pid, startHour) => {
                const pObj = personnel.find((p) => p.id === pid);
                const pad = (n: number) => String(n).padStart(2, "0");
                const endHour = (startHour + 8) % 24;
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  personnel_id: pid,
                  team_id: pObj?.team_id ?? (teamFilter ? Number(teamFilter) : null),
                  start_time: `${pad(startHour)}:00`,
                  end_time: `${pad(endHour)}:00`,
                });
                setShiftModalOpen(true);
              }}
              onEditShift={(s) => {
                setEditingShift(s);
                setShiftModalOpen(true);
              }}
              onReassignShift={(shiftObj, targetPid) => {
                void updateShiftWithOverrideHandling(shiftObj.id, {
                  personnel_id: targetPid,
                });
              }}
              onResizeShift={(shiftObj, newEndTime) => {
                void updateShiftWithOverrideHandling(shiftObj.id, {
                  shift_date: shiftObj.shift_date,
                  start_time: shiftObj.start_time,
                  end_time: newEndTime,
                });
              }}
            />
          )}

          {viewMode === "monthly" && (
            <MonthlyOverviewView
              anchorDate={anchorDate}
              shifts={shifts}
              shiftTypes={shiftTypes}
              canCreate={canCreate}
              onSelectDay={jumpToDaily}
              onCreateOnDay={(dateIso) => {
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  team_id: teamFilter ? Number(teamFilter) : null,
                });
                setShiftModalOpen(true);
              }}
              onEditShift={(s) => {
                setEditingShift(s);
                setShiftModalOpen(true);
              }}
            />
          )}

          {viewMode === "roster" && (
            <MonthlyRosterView
              anchorDate={anchorDate}
              personnel={activePersonnel}
              shifts={shifts}
              availabilities={availabilities}
              shiftTypes={shiftTypes}
              canCreate={canCreate}
              canEdit={canEdit}
              canExport={canExportReports}
              canManageLabels={canManageShiftTypes}
              exporting={rosterExporting}
              onNavigateMonth={(direction) => navigateStep(direction)}
              onExportPdf={(columnPreferences) => void exportMonthlyRosterPdf(columnPreferences)}
              onLabelCreated={() => {
                void qc.invalidateQueries({ queryKey: ["shift-types"] });
                void qc.invalidateQueries({ queryKey: ["system-settings"] });
              }}
              onAssign={(dateIso, personIds, shiftTypeId) => {
                void createRosterAssignments(dateIso, personIds, shiftTypeId);
              }}
              onOpenShiftEditor={(dateIso, personnelId, shiftTypeId) => {
                const person = personnel.find((item) => item.id === personnelId);
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  personnel_id: personnelId,
                  team_id: person?.team_id ?? null,
                  shift_type_id: shiftTypeId,
                });
                setShiftModalOpen(true);
              }}
              onEditShift={(shiftObj) => {
                setEditingShift(shiftObj);
                setShiftModalOpen(true);
              }}
            />
          )}

          {viewMode === "personnel" && (
            <PersonnelMatrixView
              weekDays={weekDays}
              personnel={activePersonnel}
              shifts={shifts}
              availabilities={availabilities}
              conflictsByShiftId={conflictsByShiftId}
              canEdit={canEdit}
              onCreateCell={(dateIso, pid) => {
                if (!canCreate) return;
                const pObj = personnel.find((p) => p.id === pid);
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  personnel_id: pid,
                  team_id: pObj?.team_id ?? (teamFilter ? Number(teamFilter) : null),
                });
                setShiftModalOpen(true);
              }}
              onEditShift={(s) => {
                setEditingShift(s);
                setShiftModalOpen(true);
              }}
              onMoveShift={(shiftObj, targetDate, targetPersonId) => {
                void updateShiftWithOverrideHandling(shiftObj.id, {
                  shift_date: targetDate,
                  start_time: shiftObj.start_time,
                  end_time: shiftObj.end_time,
                  personnel_id: targetPersonId,
                });
              }}
              onQuickAssignOfficer={(officerId, dateIso) => {
                const pObj = personnel.find((p) => p.id === officerId);
                setEditingShift(null);
                setModalInit({
                  shift_date: dateIso,
                  personnel_id: officerId,
                  team_id: pObj?.team_id ?? null,
                });
                setShiftModalOpen(true);
              }}
            />
          )}

          {viewMode === "teams" && (
            <TeamMatrixView
              weekDays={weekDays}
              teams={teamFilter ? teams.filter((tm) => String(tm.id) === teamFilter) : teams}
              shifts={shifts}
              conflictsByShiftId={conflictsByShiftId}
              canEdit={canEdit}
              onCreateTeamShift={(dateIso, tid) => {
                if (!canCreate) return;
                setEditingShift(null);
                setModalInit({ shift_date: dateIso, team_id: tid });
                setShiftModalOpen(true);
              }}
              onEditShift={(s) => {
                setEditingShift(s);
                setShiftModalOpen(true);
              }}
              onMoveShiftToTeamDay={(shiftObj, targetDate, targetTeamId) => {
                void updateShiftWithOverrideHandling(shiftObj.id, {
                  shift_date: targetDate,
                  start_time: shiftObj.start_time,
                  end_time: shiftObj.end_time,
                  team_id: targetTeamId,
                });
              }}
            />
          )}
        </div>

        {/* Quick-Assign Personnel Panel (Drag & Drop or Click) */}
        {quickAssignOpen && viewMode !== "roster" && (
          <Card className="w-full xl:w-[290px] shrink-0">
            <CardContent className="p-3.5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 text-[#2878D0]" />
                  Alocare rapidă personal
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Trageți un polițist direct pe o tură din „Săptămânal” sau „Pe Personal”, ori dați click pentru tură nouă.
                </p>
              </div>

              <div className="space-y-1.5 max-h-[580px] overflow-y-auto pr-1">
                {activePersonnel.map((p) => {
                  const isUnscheduled = unscheduledSet.has(p.id);
                  return (
                    <div
                      key={p.id}
                      draggable={canCreate}
                      onDragStart={(e) => e.dataTransfer.setData("application/x-psm-officer", String(p.id))}
                      onClick={() => {
                        setEditingShift(null);
                        setModalInit({
                          shift_date: toISODateLocal(anchorDate),
                          personnel_id: p.id,
                          team_id: p.team_id,
                        });
                        setShiftModalOpen(true);
                      }}
                      className="flex items-center gap-2 rounded-lg border bg-background p-2 text-xs cursor-grab hover:border-[#2878D0] transition-colors"
                    >
                      <GripVertical className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                        {getInitials(p.full_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold truncate">{p.full_name}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{p.team_name || p.rank}</div>
                      </div>
                      {isUnscheduled && (
                        <Badge variant="warning" className="text-[9px] px-1.5">
                          0 ture
                        </Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Shift Create / Edit Modal */}
      <ShiftModal
        open={shiftModalOpen}
        onOpenChange={setShiftModalOpen}
        editingShift={editingShift}
        initialValues={modalInit}
        personnel={personnel}
        teams={teams}
        shiftTypes={shiftTypes}
        onSaved={invalidateSchedule}
      />

      {/* Duplicate Day / Week Modal */}
      <DuplicateScheduleModal
        open={dupOpen}
        mode={dupMode}
        defaultSourceDate={dupMode === "day" ? toISODateLocal(anchorDate) : rangeStart}
        defaultTargetDate={
          dupMode === "day"
            ? toISODateLocal(addDays(anchorDate, 1))
            : toISODateLocal(addDays(getMondayOfWeek(anchorDate), 7))
        }
        teams={teams}
        onOpenChange={setDupOpen}
        onCompleted={invalidateSchedule}
      />

      {/* Explicit Override Confirmation Dialog (for drag/drop warnings) */}
      <Dialog open={Boolean(pendingOverride)} onOpenChange={(o) => !o && setPendingOverride(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#B45309] dark:text-[#FBBF24]">
              <AlertTriangle className="h-5 w-5" />
              {pendingOverride?.title}
            </DialogTitle>
            <DialogDescription>
              Modificarea generează avertismente de planificare. Doar administratorii autorizați pot suprascrie cu justificare auditată.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#E9A23B]/40 bg-[#E9A23B]/10 p-3 space-y-1">
              {pendingOverride?.validation.warnings.map((w, i) => (
                <p key={i}>• {w.message}</p>
              ))}
            </div>
            {hasPermission("schedules.override") ? (
              <div className="space-y-1.5">
                <label className="font-medium block">Motiv suprascriere (minim 5 caractere) *</label>
                <Input
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Ex: Urgență operativă aprobată de șeful secției..."
                />
              </div>
            ) : (
              <p className="text-[#DC4545] font-medium">
                Nu aveți permisiunea necesară pentru suprascrierea avertismentelor.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingOverride(null)}>
              Anulează
            </Button>
            {hasPermission("schedules.override") && (
              <Button
                variant="accent"
                disabled={overrideBusy || overrideReason.trim().length < 5}
                onClick={async () => {
                  if (!pendingOverride) return;
                  setOverrideBusy(true);
                  try {
                    await pendingOverride.execute(overrideReason.trim());
                    setPendingOverride(null);
                  } catch (err) {
                    toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
                  } finally {
                    setOverrideBusy(false);
                  }
                }}
              >
                {overrideBusy ? "Se aplică..." : "Confirmă suprascrierea"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(pendingRosterAssignment)} onOpenChange={(open) => !open && setPendingRosterAssignment(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#B45309] dark:text-[#FBBF24]">
              <AlertTriangle className="h-5 w-5" />
              Acoperire cu un singur polițist
            </DialogTitle>
            <DialogDescription>
              Pentru {formatDateRO(pendingRosterAssignment?.date)}, tura selectată ar avea un singur polițist. Recomandarea este de cel puțin 2. Confirmi alocarea așa?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingRosterAssignment(null)}>Înapoi</Button>
            <Button
              variant="accent"
              onClick={() => {
                if (!pendingRosterAssignment) return;
                const pending = pendingRosterAssignment;
                setPendingRosterAssignment(null);
                void createRosterAssignments(pending.date, pending.personnelIds, pending.shiftTypeId, true);
              }}
            >
              Confirmă alocarea
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={clearRosterOpen}
        onOpenChange={setClearRosterOpen}
        title="Golește programul lunii?"
        description={`Se vor șterge definitiv ${rosterShiftCount} ture din ${rosterMonthLabel}${deptFilter || teamFilter ? " pentru filtrele selectate" : ""}. Cererile de concediu și celelalte luni nu vor fi modificate.`}
        confirmLabel="Șterge turele lunii"
        loading={clearRosterBusy}
        onConfirm={clearMonthlyRoster}
      />
    </div>
  );
}
