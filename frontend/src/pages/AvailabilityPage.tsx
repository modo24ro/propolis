import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  LayoutList,
  Plus,
  Search,
  Trash2,
  UserX,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { addDays, cn, formatDateRO, getInitials, toISODateLocal } from "@/lib/utils";
import type { AvailabilityType, Personnel, PersonnelAvailability, Team } from "@/types";
import { EmptyState, PageHeader, StatusBadge } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { QuickLeaveModal } from "@/components/shared/QuickLeaveModal";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";
import {
  AVAILABILITY_TYPE_META,
  AvailabilityMonthGrid,
  AvailabilityPersonnelTimeline,
  countDaysInclusive,
} from "@/components/availability/AvailabilityCalendarView";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type AvailabilityViewMode = "list" | "calendar_personnel" | "calendar_month" | "absent_today";

const MONTH_NAMES_RO = [
  "Ianuarie",
  "Februarie",
  "Martie",
  "Aprilie",
  "Mai",
  "Iunie",
  "Iulie",
  "August",
  "Septembrie",
  "Octombrie",
  "Noiembrie",
  "Decembrie",
];

const AVAILABILITY_TYPES_ORDER: AvailabilityType[] = [
  "vacation",
  "medical_leave",
  "parental_leave",
  "training",
  "detached",
  "unavailable",
  "available",
];

export function AvailabilityPage() {
  const { hasPermission } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const savedView = localStorage.getItem("psm_availability_view");
  const fallbackView: AvailabilityViewMode =
    savedView === "calendar_personnel" || savedView === "calendar_month" ? savedView : "list";
  const rawViewMode = searchParams.get("view");
  const viewMode: AvailabilityViewMode =
    rawViewMode === "list" || rawViewMode === "calendar_personnel" || rawViewMode === "calendar_month" || rawViewMode === "absent_today"
      ? rawViewMode
      : fallbackView;
  const rawPreviousView = searchParams.get("previousView");
  const persistedPreviousView =
    rawPreviousView === "calendar_personnel" || rawPreviousView === "calendar_month" || rawPreviousView === "list"
      ? rawPreviousView
      : fallbackView;
  const previousViewRef = useRef<"list" | "calendar_personnel" | "calendar_month">(
    viewMode === "absent_today" ? persistedPreviousView : viewMode
  );
  const setViewMode = (mode: AvailabilityViewMode) => {
    updateUrlParams({
      view: mode,
      previousView: mode === "absent_today" ? (viewMode === "absent_today" ? previousViewRef.current : viewMode) : null,
    });
  };

  const [absentHoverOpen, setAbsentHoverOpen] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const openAbsentHover = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    if (viewMode !== "absent_today") setAbsentHoverOpen(true);
  };

  const scheduleCloseAbsentHover = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setAbsentHoverOpen(false), 150);
  };

  const handleViewChange = (mode: AvailabilityViewMode) => {
    if (mode !== "absent_today") {
      previousViewRef.current = mode;
      localStorage.setItem("psm_availability_view", mode);
    }
    setAbsentHoverOpen(false);
    setViewMode(mode);
  };

  const toggleAbsentTodayView = () => {
    setAbsentHoverOpen(false);
    if (viewMode === "absent_today") {
      setViewMode(previousViewRef.current);
    } else {
      setViewMode("absent_today");
    }
  };

  const rawMonth = searchParams.get("month");
  const monthMatch = rawMonth?.match(/^(\d{4})-(\d{2})$/);
  const monthAnchor = monthMatch
    ? new Date(Number(monthMatch[1]), Number(monthMatch[2]) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const search = searchParams.get("q") || "";
  const teamFilter = searchParams.get("team") || "";
  const typeFilter = searchParams.get("type") || "";
  const statusFilter = searchParams.get("status") || "";
  const onlyWithRecords = searchParams.get("withRecords") === "1";
  const setSearch = (value: string) => updateUrlParams({ q: value || null }, { replace: true });
  const setTeamFilter = (value: string) => updateUrlParams({ team: value || null });
  const setTypeFilter = (value: string) => updateUrlParams({ type: value || null });
  const setStatusFilter = (value: string) => updateUrlParams({ status: value || null });
  const setOnlyWithRecords = (value: boolean) => updateUrlParams({ withRecords: value ? "1" : null });

  const [quickLeaveOpen, setQuickLeaveOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAllowAllTypes, setModalAllowAllTypes] = useState(false);
  const [editing, setEditing] = useState<PersonnelAvailability | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PersonnelAvailability | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    personnel_id: "",
    availability_type: "unavailable" as AvailabilityType,
    start_date: toISODateLocal(new Date()),
    end_date: toISODateLocal(new Date()),
    status: "approved" as "approved" | "pending" | "rejected",
    reason: "",
  });

  const qs = new URLSearchParams({
    ...(teamFilter ? { team_id: teamFilter } : {}),
    ...(typeFilter ? { type: typeFilter } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ["availability", qs],
    queryFn: () => api.get<{ items: PersonnelAvailability[] }>(`/api/v1/availability?${qs}`),
  });

  const { data: personnelData, isLoading: personnelLoading } = useQuery({
    queryKey: ["personnel-av"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-av"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams"),
  });

  const openCreate = (
    prefill?: {
      personnel_id?: string;
      start_date?: string;
      end_date?: string;
    },
    allowAllTypes = false
  ) => {
    const todayIso = toISODateLocal(new Date());
    setEditing(null);
    setModalAllowAllTypes(allowAllTypes);
    setForm({
      personnel_id: prefill?.personnel_id ?? "",
      availability_type: allowAllTypes ? "vacation" : "unavailable",
      start_date: prefill?.start_date ?? todayIso,
      end_date: prefill?.end_date ?? prefill?.start_date ?? todayIso,
      status: "approved",
      reason: "",
    });
    setModalOpen(true);
  };

  const openEdit = (av: PersonnelAvailability) => {
    setEditing(av);
    setModalAllowAllTypes(true);
    setForm({
      personnel_id: String(av.personnel_id),
      availability_type: av.availability_type,
      start_date: av.start_date,
      end_date: av.end_date,
      status: av.status,
      reason: av.reason || "",
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/api/v1/availability/${editing.id}`, {
          availability_type: form.availability_type,
          start_date: form.start_date,
          end_date: form.end_date,
          status: form.status,
          reason: form.reason,
        });
        toast.success("Disponibilitate actualizată.");
      } else {
        const res = await api.post<{ message: string; conflicting_shift_count: number }>(
          "/api/v1/availability",
          {
            ...form,
            personnel_id: Number(form.personnel_id),
          }
        );
        toast.success(res.message);
        if (res.conflicting_shift_count > 0) {
          toast.warning(
            `Atenție: persoana are ${res.conflicting_shift_count} ture planificate în acest interval!`
          );
        }
      }
      setModalOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["availability"] }),
        qc.invalidateQueries({ queryKey: ["availability-schedule"] }),
        qc.invalidateQueries({ queryKey: ["dashboard-overview"] }),
        qc.invalidateQueries({ queryKey: ["personnel"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/availability/${deleteTarget.id}`);
      toast.success("Înregistrare ștearsă.");
      setDeleteTarget(null);
      setModalOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["availability"] }),
        qc.invalidateQueries({ queryKey: ["availability-schedule"] }),
        qc.invalidateQueries({ queryKey: ["dashboard-overview"] }),
        qc.invalidateQueries({ queryKey: ["personnel"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  const allItems = data?.items ?? [];
  const allPersonnel = personnelData?.items ?? [];
  const canManage = hasPermission("availability.manage");
  const normalizedSearch = search.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    if (!normalizedSearch) return allItems;
    return allItems.filter((av) => {
      const hay = [
        av.personnel_name,
        av.personnel_rank,
        av.personnel_badge,
        av.team_name,
        av.reason,
        AVAILABILITY_TYPE_META[av.availability_type]?.label,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(normalizedSearch);
    });
  }, [allItems, normalizedSearch]);

  const filteredPersonnel = useMemo(() => {
    return allPersonnel.filter((p) => {
      if (teamFilter && String(p.team_id || "") !== teamFilter) return false;
      if (normalizedSearch) {
        const hay = [p.full_name, p.rank, p.badge_number, p.team_name, p.position]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(normalizedSearch)) return false;
      }
      return true;
    });
  }, [allPersonnel, teamFilter, normalizedSearch]);

  const todayIso = toISODateLocal(new Date());

  const personnelById = useMemo(() => {
    const map = new Map<number, Personnel>();
    for (const p of allPersonnel) map.set(p.id, p);
    return map;
  }, [allPersonnel]);

  const absentTodayRecords = useMemo(() => {
    return filteredItems
      .filter(
        (av) =>
          av.status !== "rejected" &&
          av.availability_type !== "available" &&
          av.start_date <= todayIso &&
          av.end_date >= todayIso
      )
      .sort((a, b) => (a.personnel_name || "").localeCompare(b.personnel_name || "", "ro"));
  }, [filteredItems, todayIso]);

  const absentTodayCount = useMemo(() => {
    const ids = new Set<number>();
    for (const av of absentTodayRecords) ids.add(av.personnel_id);
    return ids.size;
  }, [absentTodayRecords]);

  const absentTodayBreakdown = useMemo(() => {
    const map = new Map<AvailabilityType, number>();
    for (const av of absentTodayRecords) {
      map.set(av.availability_type, (map.get(av.availability_type) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [absentTodayRecords]);

  const shiftMonth = (delta: number) => {
    const next = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + delta, 1);
    updateUrlParams({ month: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}` });
  };

  const jumpToCurrentMonth = () => {
    const now = new Date();
    updateUrlParams({ month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}` });
  };

  const monthLabel = `${MONTH_NAMES_RO[monthAnchor.getMonth()]} ${monthAnchor.getFullYear()}`;
  const isCalendarMode = viewMode === "calendar_personnel" || viewMode === "calendar_month";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Disponibilitate și Concedii Personal"
        subtitle="Evidența concediilor de odihnă, concediilor medicale, detașărilor și indisponibilităților cu alertare automată în planificare."
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="accent" size="sm" onClick={() => setQuickLeaveOpen(true)}>
                <CalendarPlus className="h-4 w-4" />
                Adaugă concediu
              </Button>
              <Button variant="outline" size="sm" onClick={() => openCreate(undefined, false)}>
                <Plus className="h-4 w-4" />
                Adaugă indisponibilitate
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Unified View Switcher, Month Navigation & Filters Card */}
      <Card>
        <CardContent className="p-3 sm:p-4 space-y-3">
          {/* Top Row: View Mode Switcher + Month Navigation (in calendar modes) */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
                <button
                  type="button"
                  onClick={() => handleViewChange("list")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    viewMode === "list"
                      ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  Listă
                </button>
                <button
                  type="button"
                  onClick={() => handleViewChange("calendar_personnel")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    viewMode === "calendar_personnel"
                      ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  Calendar (Pe Personal)
                </button>
                <button
                  type="button"
                  onClick={() => handleViewChange("calendar_month")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    viewMode === "calendar_month"
                      ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  Calendar (Lunar)
                </button>
              </div>

              <PopoverPrimitive.Root
                open={absentHoverOpen && viewMode !== "absent_today"}
                onOpenChange={(next) => {
                  if (!next) setAbsentHoverOpen(false);
                }}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    onClick={toggleAbsentTodayView}
                    onMouseEnter={openAbsentHover}
                    onMouseLeave={scheduleCloseAbsentHover}
                    onFocus={openAbsentHover}
                    onBlur={scheduleCloseAbsentHover}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all tabular-nums",
                      viewMode === "absent_today"
                        ? "border-[#E9A23B] bg-[#E9A23B]/15 text-[#92400E] dark:text-[#FBBF24] shadow-sm ring-2 ring-[#E9A23B]/25"
                        : absentTodayCount > 0
                        ? "border-[#E9A23B]/45 bg-[#E9A23B]/10 text-foreground hover:bg-[#E9A23B]/20 hover:border-[#E9A23B]"
                        : "border-[#16A36A]/35 bg-[#16A36A]/10 text-foreground hover:bg-[#16A36A]/15"
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full shrink-0",
                        absentTodayCount > 0 ? "bg-[#E9A23B]" : "bg-[#16A36A]"
                      )}
                    />
                    <span>Absenți azi:</span>
                    <strong className="font-bold">{absentTodayCount}</strong>
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    align="start"
                    sideOffset={8}
                    collisionPadding={12}
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    onMouseEnter={openAbsentHover}
                    onMouseLeave={scheduleCloseAbsentHover}
                    className="z-[70] pointer-events-auto w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border/90 bg-popover p-3 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
                  >
                    <div className="flex items-center justify-between gap-2 border-b pb-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        <UserX className="h-3.5 w-3.5 text-[#E9A23B]" />
                        <span className="text-xs font-bold">
                          Absenți astăzi · {formatDateRO(todayIso)}
                        </span>
                      </div>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold tabular-nums">
                        {absentTodayCount} {absentTodayCount === 1 ? "cadru" : "cadre"}
                      </span>
                    </div>

                    {absentTodayRecords.length === 0 ? (
                      <div className="flex items-center gap-2 py-3 text-xs text-[#16A36A]">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>Tot efectivul este disponibil astăzi.</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-[240px] overflow-y-auto overscroll-contain">
                        {absentTodayRecords.slice(0, 6).map((av) => {
                          const meta = AVAILABILITY_TYPE_META[av.availability_type];
                          const person = personnelById.get(av.personnel_id);
                          return (
                            <button
                              key={av.id}
                              type="button"
                              onClick={() => {
                                setAbsentHoverOpen(false);
                                openEdit(av);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-muted/70 transition-colors"
                            >
                              {person?.photo_url ? (
                                <img
                                  src={person.photo_url}
                                  alt={av.personnel_name || ""}
                                  className="h-7 w-7 rounded-full object-cover border shrink-0"
                                />
                              ) : (
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                                  {getInitials(av.personnel_name)}
                                </span>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="text-xs font-semibold truncate">
                                    {av.personnel_name}
                                  </span>
                                  <span
                                    className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold text-white"
                                    style={{ backgroundColor: meta.color }}
                                  >
                                    {meta.short}
                                  </span>
                                </div>
                                <div className="text-[10px] text-muted-foreground truncate">
                                  {meta.label} · până pe {formatDateRO(av.end_date)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                        {absentTodayRecords.length > 6 && (
                          <div className="px-1.5 text-[11px] font-medium text-muted-foreground">
                            +{absentTodayRecords.length - 6} alte persoane absente...
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-2 border-t pt-2">
                      <button
                        type="button"
                        onClick={() => handleViewChange("absent_today")}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-muted/60 px-2.5 py-1.5 text-[11px] font-semibold text-[#2878D0] hover:bg-[#2878D0]/12 transition-colors"
                      >
                        Click pentru vizualizarea completă
                      </button>
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>

            {isCalendarMode && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 min-h-[34px]"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Luna anterioară"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-[140px] text-center text-xs sm:text-sm font-bold tracking-tight">
                  {monthLabel}
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 min-h-[34px]"
                  onClick={() => shiftMonth(1)}
                  aria-label="Luna următoare"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 min-h-[34px] text-xs"
                  onClick={jumpToCurrentMonth}
                >
                  Luna curentă
                </Button>
              </div>
            )}
          </div>

          {/* Middle Row: Search & Filters */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 border-t pt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută angajat, grad, motiv..."
                className="pl-9"
              />
            </div>
            <SelectNative value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
              <option value="">Toate echipele</option>
              {(teamsData?.items ?? []).map((tm) => (
                <option key={tm.id} value={tm.id}>
                  {tm.name}
                </option>
              ))}
            </SelectNative>
            <SelectNative value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">Toate tipurile</option>
              <option value="vacation">{t.availability.vacation}</option>
              <option value="medical_leave">{t.availability.medical_leave}</option>
              <option value="parental_leave">{t.availability.parental_leave}</option>
              <option value="training">{t.availability.training}</option>
              <option value="detached">{t.availability.detached}</option>
              <option value="unavailable">{t.availability.unavailable}</option>
              <option value="available">{t.availability.available}</option>
            </SelectNative>
            <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Toate statusurile</option>
              <option value="approved">Aprobat</option>
              <option value="pending">În așteptare</option>
              <option value="rejected">Respins</option>
            </SelectNative>
          </div>

          {/* Bottom Legend + Personnel Filter Toggle (in Calendar modes) */}
          {isCalendarMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {AVAILABILITY_TYPES_ORDER.map((typeKey) => {
                  const meta = AVAILABILITY_TYPE_META[typeKey];
                  return (
                    <span key={typeKey} className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="inline-flex h-4 min-w-[22px] items-center justify-center rounded px-1 font-mono text-[9px] font-bold text-white"
                        style={{ backgroundColor: meta.color }}
                      >
                        {meta.short}
                      </span>
                      <span>{meta.label}</span>
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span className="inline-block h-3.5 w-5 rounded border border-dashed border-[#2878D0] bg-[#2878D0]/15" />
                  <span>În așteptare</span>
                </span>
              </div>

              {viewMode === "calendar_personnel" && (
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={onlyWithRecords}
                    onChange={(e) => setOnlyWithRecords(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#2878D0]"
                  />
                  Doar personalul cu înregistrări în lună
                </label>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Content Area */}
      {isLoading || (viewMode === "calendar_personnel" && personnelLoading) ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : viewMode === "absent_today" ? (
        <div className="space-y-4">
          {/* Absent Today Operational Summary Header */}
          <Card className="border-[#E9A23B]/40 bg-gradient-to-r from-[#E9A23B]/[0.06] via-card to-card">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <UserX className="h-5 w-5 text-[#E9A23B]" />
                  <h2 className="text-base font-bold tracking-tight">
                    Personal absent astăzi — {formatDateRO(todayIso)}
                  </h2>
                  <span className="rounded-full bg-[#E9A23B]/15 px-2.5 py-0.5 text-xs font-bold text-[#92400E] dark:text-[#FBBF24] tabular-nums">
                    {absentTodayCount} {absentTodayCount === 1 ? "cadru" : "cadre"}
                  </span>
                </div>
                {absentTodayBreakdown.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {absentTodayBreakdown.map(([typeKey, cnt]) => {
                      const meta = AVAILABILITY_TYPE_META[typeKey];
                      return (
                        <span
                          key={typeKey}
                          className="inline-flex items-center gap-1.5 rounded-md border bg-background/80 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span>{meta.label}:</span>
                          <strong className="tabular-nums">{cnt}</strong>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Niciun membru al personalului nu are concedii sau indisponibilități active astăzi.
                  </p>
                )}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode(previousViewRef.current)}
                className="self-start sm:self-center shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Înapoi la toate
              </Button>
            </CardContent>
          </Card>

          {absentTodayRecords.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="Tot efectivul este disponibil astăzi"
              description={`Nu există concedii, cursuri, detașări sau indisponibilități active pentru data de ${formatDateRO(todayIso)}.`}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {absentTodayRecords.map((av) => {
                const meta = AVAILABILITY_TYPE_META[av.availability_type];
                const person = personnelById.get(av.personnel_id);
                const totalDays = countDaysInclusive(av.start_date, av.end_date);
                const remainingDays = countDaysInclusive(todayIso, av.end_date);
                const returnDateIso = toISODateLocal(
                  addDays(new Date(`${av.end_date}T12:00:00`), 1)
                );

                return (
                  <Card
                    key={av.id}
                    className="overflow-hidden transition-shadow hover:shadow-md"
                    style={{ borderLeftWidth: "4px", borderLeftColor: meta.color }}
                  >
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2.5">
                        <Link
                          to={`/personnel/${av.personnel_id}`}
                          className="flex items-center gap-2.5 min-w-0 group"
                        >
                          {person?.photo_url ? (
                            <img
                              src={person.photo_url}
                              alt={av.personnel_name || ""}
                              className="h-10 w-10 rounded-full object-cover border shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-xs font-bold text-white dark:bg-[#2878D0]">
                              {getInitials(av.personnel_name)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sm truncate group-hover:text-[#2878D0] transition-colors">
                                {av.personnel_name}
                              </span>
                              {av.personnel_badge && (
                                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                  {av.personnel_badge}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate">
                              <span className="truncate">{av.personnel_rank}</span>
                              {av.team_name && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 truncate">
                                    {person?.team_color && (
                                      <span
                                        className="h-2 w-2 rounded-full shrink-0"
                                        style={{ backgroundColor: person.team_color }}
                                      />
                                    )}
                                    <span className="truncate">{av.team_name}</span>
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>
                        <StatusBadge status={av.status} />
                      </div>

                      <div className="rounded-lg bg-muted/40 p-2.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: meta.color }}
                          >
                            <span className="font-mono text-[10px] opacity-90">{meta.short}</span>
                            {meta.label}
                          </span>
                          <span className="font-mono font-medium tabular-nums">
                            {formatDateRO(av.start_date)} – {formatDateRO(av.end_date)} ({totalDays}{" "}
                            {totalDays === 1 ? "zi" : "zile"})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground border-t border-border/60 pt-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#2878D0]" />
                          {remainingDays === 1 ? (
                            <span>
                              <strong className="text-foreground">Ultima zi astăzi</strong> · Revine la serviciu pe{" "}
                              <strong className="text-foreground">{formatDateRO(returnDateIso)}</strong>
                            </span>
                          ) : (
                            <span>
                              Revine la serviciu pe{" "}
                              <strong className="text-foreground">{formatDateRO(returnDateIso)}</strong>{" "}
                              (încă {remainingDays - 1} {remainingDays - 1 === 1 ? "zi" : "zile"} după azi)
                            </span>
                          )}
                        </div>
                      </div>

                      {av.reason && (
                        <p className="text-xs text-muted-foreground line-clamp-2">{av.reason}</p>
                      )}

                      {canManage && (
                        <div className="flex justify-end gap-1.5 pt-1">
                          <Button variant="outline" size="sm" onClick={() => openEdit(av)}>
                            <Edit2 className="h-3.5 w-3.5" /> Editează
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[#DC4545]"
                            onClick={() => setDeleteTarget(av)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : viewMode === "calendar_personnel" ? (
        <AvailabilityPersonnelTimeline
          monthAnchor={monthAnchor}
          personnel={filteredPersonnel}
          records={filteredItems}
          onlyWithRecords={onlyWithRecords}
          canManage={canManage}
          onEdit={openEdit}
          onCreateForDay={(personnelId, dateIso) =>
            openCreate(
              {
                personnel_id: String(personnelId),
                start_date: dateIso,
                end_date: dateIso,
              },
              true
            )
          }
        />
      ) : viewMode === "calendar_month" ? (
        <AvailabilityMonthGrid
          monthAnchor={monthAnchor}
          records={filteredItems}
          canManage={canManage}
          onEdit={openEdit}
          onCreateOnDate={(dateIso) =>
            openCreate({ start_date: dateIso, end_date: dateIso }, true)
          }
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="Nicio înregistrare de disponibilitate"
          description="Adăugați concedii, cursuri sau perioade de indisponibilitate pentru validarea automată a turelor."
          action={
            canManage ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="accent" size="sm" onClick={() => setQuickLeaveOpen(true)}>
                  <CalendarPlus className="h-4 w-4" />
                  Adaugă concediu
                </Button>
                <Button variant="outline" size="sm" onClick={() => openCreate(undefined, false)}>
                  <Plus className="h-4 w-4" />
                  Adaugă indisponibilitate
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((av) => {
            const meta = AVAILABILITY_TYPE_META[av.availability_type];
            const days = countDaysInclusive(av.start_date, av.end_date);
            return (
              <Card
                key={av.id}
                className="overflow-hidden"
                style={{ borderLeftWidth: "4px", borderLeftColor: meta.color }}
              >
                <CardContent className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{av.personnel_name}</div>
                      <div className="text-xs text-muted-foreground truncate">
                        {av.personnel_rank} · {av.team_name || "—"}
                      </div>
                    </div>
                    <StatusBadge status={av.status} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                      style={{ backgroundColor: meta.color }}
                    >
                      <span className="font-mono text-[10px] opacity-90">{meta.short}</span>
                      {t.availability[av.availability_type] || av.availability_type}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-medium tabular-nums">
                        {formatDateRO(av.start_date)} – {formatDateRO(av.end_date)}
                      </span>
                      <span className="rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground border tabular-nums">
                        {days} {days === 1 ? "zi" : "zile"}
                      </span>
                    </div>
                  </div>

                  {av.reason && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{av.reason}</p>
                  )}

                  {canManage && (
                    <div className="flex justify-end gap-1.5 pt-1">
                      <Button variant="outline" size="sm" onClick={() => openEdit(av)}>
                        <Edit2 className="h-3.5 w-3.5" /> Editează
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#DC4545]"
                        onClick={() => setDeleteTarget(av)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Availability Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? canManage
                  ? "Editare disponibilitate"
                  : "Detalii disponibilitate"
                : modalAllowAllTypes
                ? "Înregistrare concediu / disponibilitate"
                : "Înregistrare indisponibilitate operațională"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? `${editing.personnel_name || "Personal"} · Perioadele aprobate sunt verificate automat la alocarea turelor.`
                : modalAllowAllTypes
                ? "Perioadele aprobate sunt verificate automat la alocarea turelor în calendar."
                : "Pentru cursuri, detașări, indisponibilități temporare sau marcări de disponibilitate (concediile CO / CM / CP se adaugă din butonul „Adaugă concediu”)."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
            {!editing && (
              <div className="space-y-1">
                <Label>Personal *</Label>
                <PersonnelSelect
                  personnel={personnelData?.items ?? []}
                  value={form.personnel_id}
                  onChange={(val) => setForm({ ...form, personnel_id: val })}
                  placeholder="Selectați persoana..."
                  disabled={!canManage}
                  required
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Tip</Label>
                <SelectNative
                  value={form.availability_type}
                  onChange={(e) =>
                    setForm({ ...form, availability_type: e.target.value as AvailabilityType })
                  }
                  disabled={!canManage}
                >
                  {(editing || modalAllowAllTypes) && (
                    <>
                      <option value="vacation">{t.availability.vacation}</option>
                      <option value="medical_leave">{t.availability.medical_leave}</option>
                      <option value="parental_leave">{t.availability.parental_leave}</option>
                    </>
                  )}
                  <option value="unavailable">{t.availability.unavailable}</option>
                  <option value="training">{t.availability.training}</option>
                  <option value="detached">{t.availability.detached}</option>
                  <option value="available">{t.availability.available}</option>
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Status</Label>
                <SelectNative
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as "approved" | "pending" | "rejected",
                    })
                  }
                  disabled={!canManage}
                >
                  <option value="approved">Aprobat</option>
                  <option value="pending">În așteptare</option>
                  <option value="rejected">Respins</option>
                </SelectNative>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Data început *</Label>
                <Input
                  type="date"
                  value={form.start_date}
                  disabled={!canManage}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      start_date: nextStart,
                      end_date: prev.end_date < nextStart ? nextStart : prev.end_date,
                    }));
                  }}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Data sfârșit *</Label>
                <Input
                  type="date"
                  value={form.end_date}
                  min={form.start_date}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Motiv / Observații</Label>
              <Textarea
                value={form.reason}
                disabled={!canManage}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                rows={3}
              />
            </div>
            <DialogFooter className="flex-wrap gap-2 sm:justify-between">
              <div>
                {editing && canManage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-[#DC4545] hover:bg-[#DC4545]/10"
                    onClick={() => setDeleteTarget(editing)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Șterge
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  {canManage ? "Anulează" : "Închide"}
                </Button>
                {canManage && (
                  <Button type="submit" variant="accent" disabled={saving}>
                    {saving ? "Se salvează..." : "Salvează"}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <QuickLeaveModal open={quickLeaveOpen} onOpenChange={setQuickLeaveOpen} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Ștergere înregistrare disponibilitate"
        description={`Ștergeți perioada de disponibilitate pentru ${deleteTarget?.personnel_name}?`}
        onConfirm={handleDelete}
      />
    </div>
  );
}
