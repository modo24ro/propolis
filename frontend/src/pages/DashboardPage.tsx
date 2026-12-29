import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
  Move,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  UserMinus,
  Users,
  UserX,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { formatAuditAction, formatAuditEntity } from "@/lib/labels";
import { useI18n } from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatDateRO, formatDateTimeRO } from "@/lib/utils";
import type { DashboardOverview } from "@/types";
import { PageHeader, StatusBadge } from "@/components/shared/SharedWidgets";
import {
  DashboardCustomizeModal,
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardLayout,
  reorderList,
  saveDashboardLayout,
  type DashboardLayoutConfig,
  type KpiId,
  type KpiOptionMeta,
  type WidgetId,
  type WidgetOptionMeta,
  type WidgetSpan,
} from "@/components/dashboard/DashboardCustomizeModal";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

const SPAN_CLASS: Record<WidgetSpan, string> = {
  1: "lg:col-span-3 xl:col-span-2",
  2: "lg:col-span-6 xl:col-span-4",
  3: "lg:col-span-6 xl:col-span-6",
};

const SPAN_LABELS: Record<WidgetSpan, string> = {
  1: "1/3",
  2: "2/3",
  3: "Complet",
};

export function DashboardPage() {
  const { t } = useI18n();
  const { user, hasPermission } = useAuth();

  const [layout, setLayout] = useState<DashboardLayoutConfig>(() =>
    loadDashboardLayout(user?.id)
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [arrangeMode, setArrangeMode] = useState(false);

  // On-page Drag-and-Drop states
  const [draggedKpi, setDraggedKpi] = useState<KpiId | null>(null);
  const [dragOverKpi, setDragOverKpi] = useState<KpiId | null>(null);
  const [draggedWidget, setDraggedWidget] = useState<WidgetId | null>(null);
  const [dragOverWidget, setDragOverWidget] = useState<WidgetId | null>(null);

  useEffect(() => {
    setLayout(loadDashboardLayout(user?.id));
  }, [user?.id]);

  const updateLayout = (next: DashboardLayoutConfig) => {
    setLayout(next);
    saveDashboardLayout(next, user?.id);
  };

  const handleResetLayout = () => {
    updateLayout(DEFAULT_DASHBOARD_LAYOUT);
    toast.success("Tabloul de bord a fost resetat la configurația implicită.");
  };

  const { data, isLoading } = useQuery({
    queryKey: ["dashboard-overview"],
    queryFn: () => api.get<DashboardOverview>("/api/v1/dashboard/overview"),
    refetchInterval: 60000,
  });

  const kpis = data?.kpis;
  const canSeePersonnel = data?.permissions_scope.personnel ?? true;
  const canSeeSchedules = data?.permissions_scope.schedules ?? true;
  const canSeeAudit = data?.permissions_scope.audit ?? false;

  const allKpiDefinitions = useMemo(
    () => [
      {
        id: "total_personnel" as KpiId,
        label: t.dashboard.totalPersonnel,
        description: "Numărul total de cadre înregistrate în unitate",
        value: kpis?.total_personnel ?? 0,
        icon: Users,
        bg: "bg-[#101C2C]/10 dark:bg-[#2878D0]/20 text-[#101C2C] dark:text-[#7BB8F7]",
        to: "/personnel",
        allowed: canSeePersonnel,
      },
      {
        id: "active_personnel" as KpiId,
        label: t.dashboard.activePersonnel,
        description: "Personal cu status activ disponibil pentru serviciu",
        value: kpis?.active_personnel ?? 0,
        icon: UserCheck,
        bg: "bg-[#16A36A]/12 text-[#16A36A]",
        to: "/personnel?status=active",
        allowed: canSeePersonnel,
      },
      {
        id: "inactive_personnel" as KpiId,
        label: t.dashboard.inactivePersonnel,
        description: "Cadre cu status inactiv sau în rezervă",
        value: kpis?.inactive_personnel ?? 0,
        icon: UserX,
        bg: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
        to: "/personnel?status=inactive",
        allowed: canSeePersonnel,
      },
      {
        id: "scheduled_now" as KpiId,
        label: t.dashboard.scheduledNow,
        description: "Cadre aflate în ture active în prezent",
        value: kpis?.scheduled_now ?? 0,
        icon: Clock,
        bg: "bg-[#2878D0]/12 text-[#2878D0]",
        to: "/schedule",
        allowed: canSeeSchedules,
      },
      {
        id: "unavailable_personnel" as KpiId,
        label: t.dashboard.unavailablePersonnel,
        description: "Cadre în concediu, cursuri sau indisponibile azi",
        value: kpis?.unavailable_personnel ?? 0,
        icon: UserMinus,
        bg: "bg-[#E9A23B]/15 text-[#D97706] dark:text-[#FBBF24]",
        to: "/availability",
        allowed: canSeePersonnel,
      },
      {
        id: "shifts_today" as KpiId,
        label: t.dashboard.shiftsToday,
        description: "Total ture planificate pentru ziua curentă",
        value: kpis?.shifts_today ?? 0,
        icon: CalendarDays,
        bg: "bg-[#2878D0]/12 text-[#2878D0]",
        to: "/schedule",
        allowed: canSeeSchedules,
      },
      {
        id: "unassigned_shifts" as KpiId,
        label: t.dashboard.unassignedShifts,
        description: "Ture deschise care necesită alocare de personal",
        value: kpis?.unassigned_shifts ?? 0,
        icon: ShieldAlert,
        bg: "bg-[#E9A23B]/15 text-[#D97706] dark:text-[#FBBF24]",
        to: "/schedule",
        allowed: canSeeSchedules,
      },
      {
        id: "scheduling_conflicts" as KpiId,
        label: t.dashboard.conflicts,
        description: "Suprapuneri, timpi insuficienți de odihnă sau alerte",
        value: kpis?.scheduling_conflicts ?? 0,
        icon: AlertTriangle,
        bg:
          (kpis?.scheduling_conflicts ?? 0) > 0
            ? "bg-[#DC4545]/15 text-[#DC4545]"
            : "bg-[#16A36A]/12 text-[#16A36A]",
        to: "/schedule",
        allowed: canSeeSchedules,
      },
    ],
    [t.dashboard, kpis, canSeePersonnel, canSeeSchedules]
  );

  const kpiDefMap = useMemo(
    () => new Map(allKpiDefinitions.map((c) => [c.id, c])),
    [allKpiDefinitions]
  );

  const allowedKpiOptions: KpiOptionMeta[] = useMemo(
    () =>
      allKpiDefinitions
        .filter((c) => c.allowed)
        .map(({ id, label, description }) => ({ id, label, description })),
    [allKpiDefinitions]
  );

  const visibleKpiCards = useMemo(
    () =>
      layout.kpiOrder
        .filter((id) => !layout.hiddenKpis.includes(id))
        .map((id) => kpiDefMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c && c.allowed)),
    [layout.kpiOrder, layout.hiddenKpis, kpiDefMap]
  );

  const allWidgetDefinitions = useMemo(
    () => [
      {
        id: "today_schedule" as WidgetId,
        label: t.dashboard.todaySchedule,
        description: "Lista turelor active de astăzi cu ore, echipe și status",
        allowed: canSeeSchedules,
      },
      {
        id: "recent_conflicts" as WidgetId,
        label: "Alerte și conflicte săptămână",
        description: "Conflictele și avertismentele de planificare din săptămâna curentă",
        allowed: canSeeSchedules,
      },
      {
        id: "weekly_overview" as WidgetId,
        label: t.dashboard.weeklyOverview,
        description: "Grafic cu ture alocate vs. nealocate pe zilele săptămânii",
        allowed: canSeeSchedules,
      },
      {
        id: "shift_distribution" as WidgetId,
        label: t.dashboard.shiftDistribution,
        description: "Grafic circular cu ponderea fiecărui tip de tură",
        allowed: canSeeSchedules,
      },
      {
        id: "availability_summary" as WidgetId,
        label: t.dashboard.availabilityWidget,
        description: "Concediile și indisponibilitățile curente/apropiate",
        allowed: canSeePersonnel,
      },
      {
        id: "team_distribution" as WidgetId,
        label: t.dashboard.teamDistribution,
        description: "Personal activ raportat la efectivul total pe fiecare echipă",
        allowed: canSeePersonnel,
      },
      {
        id: "upcoming_shifts" as WidgetId,
        label: t.dashboard.upcomingShifts,
        description: "Următoarele schimburi planificate în intervalul imediat",
        allowed: canSeeSchedules,
      },
      {
        id: "recent_activity" as WidgetId,
        label: t.dashboard.recentActivity,
        description: "Ultimele operațiuni înregistrate în jurnalul de audit",
        allowed: canSeeAudit,
      },
    ],
    [t.dashboard, canSeeSchedules, canSeePersonnel, canSeeAudit]
  );

  const widgetDefMap = useMemo(
    () => new Map(allWidgetDefinitions.map((w) => [w.id, w])),
    [allWidgetDefinitions]
  );

  const allowedWidgetOptions: WidgetOptionMeta[] = useMemo(
    () =>
      allWidgetDefinitions
        .filter((w) => w.allowed)
        .map(({ id, label, description }) => ({ id, label, description })),
    [allWidgetDefinitions]
  );

  const visibleWidgets = useMemo(
    () =>
      layout.widgetOrder
        .filter((id) => !layout.hiddenWidgets.includes(id))
        .map((id) => widgetDefMap.get(id))
        .filter((w): w is NonNullable<typeof w> => Boolean(w && w.allowed)),
    [layout.widgetOrder, layout.hiddenWidgets, widgetDefMap]
  );

  const hiddenKpiItems = useMemo(
    () =>
      layout.hiddenKpis
        .map((id) => kpiDefMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c && c.allowed)),
    [layout.hiddenKpis, kpiDefMap]
  );

  const hiddenWidgetItems = useMemo(
    () =>
      layout.hiddenWidgets
        .map((id) => widgetDefMap.get(id))
        .filter((w): w is NonNullable<typeof w> => Boolean(w && w.allowed)),
    [layout.hiddenWidgets, widgetDefMap]
  );

  // Quick inline rearrange helpers
  const moveVisibleKpi = (id: KpiId, delta: -1 | 1) => {
    const idx = visibleKpiCards.findIndex((c) => c.id === id);
    const target = visibleKpiCards[idx + delta];
    if (!target) return;
    const fromFull = layout.kpiOrder.indexOf(id);
    const toFull = layout.kpiOrder.indexOf(target.id);
    updateLayout({ ...layout, kpiOrder: reorderList(layout.kpiOrder, fromFull, toFull) });
  };

  const hideKpi = (id: KpiId) => {
    if (!layout.hiddenKpis.includes(id)) {
      updateLayout({ ...layout, hiddenKpis: [...layout.hiddenKpis, id] });
    }
  };

  const showKpi = (id: KpiId) => {
    updateLayout({ ...layout, hiddenKpis: layout.hiddenKpis.filter((x) => x !== id) });
  };

  const moveVisibleWidget = (id: WidgetId, delta: -1 | 1) => {
    const idx = visibleWidgets.findIndex((w) => w.id === id);
    const target = visibleWidgets[idx + delta];
    if (!target) return;
    const fromFull = layout.widgetOrder.indexOf(id);
    const toFull = layout.widgetOrder.indexOf(target.id);
    updateLayout({ ...layout, widgetOrder: reorderList(layout.widgetOrder, fromFull, toFull) });
  };

  const cycleWidgetSpan = (id: WidgetId) => {
    const current = layout.widgetSpans[id] ?? 1;
    const next: WidgetSpan = current === 1 ? 2 : current === 2 ? 3 : 1;
    updateLayout({
      ...layout,
      widgetSpans: { ...layout.widgetSpans, [id]: next },
    });
  };

  const hideWidget = (id: WidgetId) => {
    if (!layout.hiddenWidgets.includes(id)) {
      updateLayout({ ...layout, hiddenWidgets: [...layout.hiddenWidgets, id] });
    }
  };

  const showWidget = (id: WidgetId) => {
    updateLayout({ ...layout, hiddenWidgets: layout.hiddenWidgets.filter((x) => x !== id) });
  };

  const handleDropKpiCard = (targetId: KpiId) => {
    if (!draggedKpi || draggedKpi === targetId) return;
    const fromIdx = layout.kpiOrder.indexOf(draggedKpi);
    const toIdx = layout.kpiOrder.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      updateLayout({ ...layout, kpiOrder: reorderList(layout.kpiOrder, fromIdx, toIdx) });
    }
    setDraggedKpi(null);
    setDragOverKpi(null);
  };

  const handleDropWidgetCard = (targetId: WidgetId) => {
    if (!draggedWidget || draggedWidget === targetId) return;
    const fromIdx = layout.widgetOrder.indexOf(draggedWidget);
    const toIdx = layout.widgetOrder.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      updateLayout({ ...layout, widgetOrder: reorderList(layout.widgetOrder, fromIdx, toIdx) });
    }
    setDraggedWidget(null);
    setDragOverWidget(null);
  };

  const renderWidgetBody = (id: WidgetId, span: WidgetSpan) => {
    if (!data) {
      return (
        <Card className="h-full">
          <CardHeader>
            <Skeleton className="h-5 w-44" />
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </CardContent>
        </Card>
      );
    }

    switch (id) {
      case "today_schedule":
        return (
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle>{t.dashboard.todaySchedule}</CardTitle>
                <CardDescription>
                  {`${formatDateRO(data.today)} · ${data.today_schedule.length} ture active`}
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/schedule" className="text-xs text-[#2878D0]">
                  Calendar complet <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {data.today_schedule.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  Nu există ture planificate pentru astăzi.
                </div>
              ) : (
                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {data.today_schedule.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-3 hover:bg-muted/40 transition-colors"
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <span
                          className="mt-1 sm:mt-0 h-8 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: s.shift_type_color }}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold truncate">
                              {s.personnel_name || "Tură nealocată"}
                            </span>
                            {!s.personnel_id && <Badge variant="warning">Nealocată</Badge>}
                            {s.has_override && <Badge variant="danger">Suprascrisă</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{s.shift_type_name}</span>
                            {s.team_name && <span>· {s.team_name}</span>}
                            {s.location && <span>· {s.location}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 pl-4 sm:pl-0">
                        <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold tabular-nums">
                          {s.start_time} – {s.end_time}
                          {s.crosses_midnight ? " (+1)" : ""}
                        </span>
                        <StatusBadge status={s.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        );

      case "recent_conflicts":
        return (
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                {(data.recent_conflicts?.length ?? 0) > 0 ? (
                  <AlertTriangle className="h-4 w-4 text-[#DC4545]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[#16A36A]" />
                )}
                Alerte și conflicte săptămână
              </CardTitle>
              <CardDescription>Verificare automată odihnă și suprapuneri</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[340px] overflow-y-auto">
              {(data.recent_conflicts ?? []).length === 0 ? (
                <div className="rounded-lg border border-[#16A36A]/25 bg-[#16A36A]/8 p-3 text-xs text-[#128053] dark:text-[#4ADE80]">
                  Nu au fost detectate conflicte de planificare în săptămâna curentă.
                </div>
              ) : (
                data.recent_conflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[#DC4545]/30 bg-[#DC4545]/5 p-2.5 text-xs space-y-0.5"
                  >
                    <div className="font-semibold text-[#DC4545]">{c.personnel_name}</div>
                    <p className="text-muted-foreground">{c.message}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        );

      case "availability_summary":
        return (
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4 text-[#E9A23B]" />
                  {t.dashboard.availabilityWidget}
                </CardTitle>
                <CardDescription>Concedii și indisponibilități curente</CardDescription>
              </div>
              <Link to="/availability" className="text-xs text-[#2878D0] hover:underline">
                Toate
              </Link>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[280px] overflow-y-auto">
              {(data.availability_summary ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Tot personalul este disponibil.
                </p>
              ) : (
                data.availability_summary.map((av) => (
                  <div
                    key={av.id}
                    className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{av.personnel_name}</div>
                      <div className="text-muted-foreground tabular-nums">
                        {formatDateRO(av.start_date)} – {formatDateRO(av.end_date)}
                      </div>
                    </div>
                    <Badge variant={av.status === "approved" ? "warning" : "secondary"}>
                      {t.availability[av.availability_type] || av.availability_type}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        );

      case "weekly_overview":
        return (
          <Card className="h-full">
            <CardHeader>
              <CardTitle>{t.dashboard.weeklyOverview}</CardTitle>
              <CardDescription>
                Număr de ture alocate vs. nealocate în săptămâna curentă
              </CardDescription>
            </CardHeader>
            <CardContent className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.weekly_overview}
                  margin={{ top: 5, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="assigned_shifts" name="Alocate" fill="#2878D0" radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="unassigned_shifts"
                    name="Nealocate"
                    fill="#E9A23B"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );

      case "shift_distribution":
        return (
          <Card className="h-full">
            <CardHeader>
              <CardTitle>{t.dashboard.shiftDistribution}</CardTitle>
              <CardDescription>Distribuție pe tipuri de ture (săptămâna curentă)</CardDescription>
            </CardHeader>
            <CardContent className="h-[260px] flex flex-col justify-between">
              <div className="h-[170px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.shift_distribution.filter((d) => d.count > 0)}
                      dataKey="count"
                      nameKey="name"
                      innerRadius={42}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {data.shift_distribution
                        .filter((d) => d.count > 0)
                        .map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                {data.shift_distribution
                  .filter((d) => d.count > 0)
                  .map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1.5 text-[11px]">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-muted-foreground">{s.name}:</span>
                      <strong className="tabular-nums">{s.count}</strong>
                    </span>
                  ))}
              </div>
            </CardContent>
          </Card>
        );

      case "team_distribution":
        return (
          <Card className="h-full">
            <CardHeader>
              <CardTitle>{t.dashboard.teamDistribution}</CardTitle>
              <CardDescription>Personal activ raportat la efectivul total pe echipă</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.team_distribution.map((team) => {
                const pct = team.total > 0 ? Math.round((team.active / team.total) * 100) : 0;
                return (
                  <div key={team.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium truncate">{team.name}</span>
                      <span className="tabular-nums text-muted-foreground">
                        <strong className="text-foreground">{team.active}</strong> / {team.total}{" "}
                        activi
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: team.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        );

      case "upcoming_shifts":
        return (
          <Card className="h-full">
            <CardHeader>
              <CardTitle>{t.dashboard.upcomingShifts}</CardTitle>
              <CardDescription>Următoarele schimburi planificate</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[280px] overflow-y-auto">
              {(data.upcoming_shifts ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  Nu există ture viitoare în următoarele 72h.
                </p>
              ) : (
                data.upcoming_shifts.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {s.personnel_name || "Nealocată"}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {formatDateRO(s.shift_date)} · {s.shift_type_name}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular-nums shrink-0">
                      {s.start_time}–{s.end_time}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        );

      case "recent_activity":
        return (
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-[#2878D0]" />
                  {t.dashboard.recentActivity}
                </CardTitle>
                <CardDescription>Ultimele evenimente din jurnalul de audit</CardDescription>
              </div>
              <Link to="/audit-logs" className="text-xs text-[#2878D0] hover:underline">
                Jurnal
              </Link>
            </CardHeader>
            <CardContent
              className={cn(
                "max-h-[280px] overflow-y-auto",
                span >= 2 ? "grid gap-2 md:grid-cols-2" : "space-y-2"
              )}
            >
              {(data.recent_activity ?? []).map((a) => (
                <div key={a.id} className="rounded-md border px-2.5 py-2 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#2878D0] truncate">
                      {formatAuditAction(a.action_type)}
                    </span>
                    <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                      {formatDateTimeRO(a.created_at)}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    <strong className="text-foreground">@{a.username}</strong> ·{" "}
                    {a.entity_label || formatAuditEntity(a.entity_type)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        );
    }
  };

  return (
    <div className="space-y-5 psm-container">
      <PageHeader
        title={t.dashboard.title}
        subtitle={t.dashboard.subtitle}
        badge={data ? formatDateRO(data.today) : undefined}
        actions={
          <>
            <Button
              variant={arrangeMode ? "accent" : "outline"}
              size="sm"
              onClick={() => setArrangeMode((v) => !v)}
            >
              {arrangeMode ? <Check className="h-4 w-4" /> : <Move className="h-4 w-4" />}
              {arrangeMode ? "Finalizează" : "Aranjează"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setCustomizeOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" />
              Personalizează
            </Button>
            {hasPermission("schedules.create") && (
              <Button variant="accent" size="sm" asChild>
                <Link to="/schedule">
                  <CalendarDays className="h-4 w-4" />
                  Planificare ture
                </Link>
              </Button>
            )}
            {hasPermission("reports.view") && (
              <Button variant="outline" size="sm" asChild>
                <Link to="/reports">Rapoarte</Link>
              </Button>
            )}
          </>
        }
      />

      {/* Active Arrange Mode Helper Banner */}
      {arrangeMode && (
        <div className="rounded-xl border border-[#2878D0]/40 bg-[#2878D0]/8 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-foreground">
              <Move className="h-4 w-4 text-[#2878D0] shrink-0" />
              <span>
                Mod aranjare activ — trageți cardurile pentru a schimba poziția, ajusta lățimea sau ascunde elemente.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleResetLayout}>
                <RotateCcw className="h-3.5 w-3.5" /> Resetează
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCustomizeOpen(true)}>
                <SlidersHorizontal className="h-3.5 w-3.5" /> Listă completă
              </Button>
              <Button variant="accent" size="sm" onClick={() => setArrangeMode(false)}>
                <Check className="h-3.5 w-3.5" /> Gata
              </Button>
            </div>
          </div>

          {(hiddenKpiItems.length > 0 || hiddenWidgetItems.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#2878D0]/20 pt-2 text-[11px]">
              <span className="font-semibold text-muted-foreground mr-1">
                Carduri ascunse (click pentru afișare):
              </span>
              {hiddenKpiItems.map((k) => (
                <button
                  key={`hidden-kpi-${k.id}`}
                  type="button"
                  onClick={() => showKpi(k.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#2878D0]/50 bg-background px-2.5 py-0.5 font-medium hover:bg-[#2878D0]/12 hover:text-[#2878D0] transition-colors"
                >
                  <Eye className="h-3 w-3" /> {k.label}
                </button>
              ))}
              {hiddenWidgetItems.map((w) => (
                <button
                  key={`hidden-w-${w.id}`}
                  type="button"
                  onClick={() => showWidget(w.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#2878D0]/50 bg-background px-2.5 py-0.5 font-medium hover:bg-[#2878D0]/12 hover:text-[#2878D0] transition-colors"
                >
                  <Eye className="h-3 w-3" /> {w.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Operational KPI Cards (Customizable Visibility & Order) */}
      {(isLoading || visibleKpiCards.length > 0) && (
        <div
          className={cn(
            visibleKpiCards.length >= 6 || isLoading
              ? "psm-kpi-grid"
              : "grid gap-3.5 grid-cols-1 xs:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]"
          )}
        >
          {isLoading
            ? Array.from({ length: Math.max(4, visibleKpiCards.length || 8) }).map((_, i) => (
                <Card key={i} className="p-4">
                  <Skeleton className="h-4 w-24 mb-3" />
                  <Skeleton className="h-8 w-14" />
                </Card>
              ))
            : visibleKpiCards.map((card, idx) => {
                const Icon = card.icon;
                const innerCard = (
                  <Card
                    className={cn(
                      "h-full transition-all",
                      !arrangeMode && "group-hover:border-[#2878D0]/60 group-hover:shadow-md",
                      arrangeMode &&
                        "border-dashed border-[#2878D0]/45 hover:border-[#2878D0] cursor-grab active:cursor-grabbing",
                      dragOverKpi === card.id &&
                        draggedKpi !== card.id &&
                        "ring-2 ring-[#2878D0] border-[#2878D0] bg-[#2878D0]/8",
                      draggedKpi === card.id && "opacity-40"
                    )}
                  >
                    {arrangeMode && (
                      <div className="flex items-center justify-between gap-1 border-b bg-muted/40 px-2.5 py-1 text-[10px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
                          <GripVertical className="h-3 w-3" /> #{idx + 1}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveVisibleKpi(card.id, -1)}
                            className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                            title="Mută la stânga"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === visibleKpiCards.length - 1}
                            onClick={() => moveVisibleKpi(card.id, 1)}
                            className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                            title="Mută la dreapta"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => hideKpi(card.id)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-[#DC4545]/12 hover:text-[#DC4545]"
                            title="Ascunde cardul"
                          >
                            <EyeOff className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                    <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] sm:text-xs font-medium text-muted-foreground truncate">
                          {card.label}
                        </p>
                        <p className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                          {card.value}
                        </p>
                      </div>
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${card.bg}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                    </CardContent>
                  </Card>
                );

                if (arrangeMode) {
                  return (
                    <div
                      key={card.id}
                      draggable
                      onDragStart={() => setDraggedKpi(card.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverKpi(card.id);
                      }}
                      onDragLeave={() => setDragOverKpi((prev) => (prev === card.id ? null : prev))}
                      onDrop={() => handleDropKpiCard(card.id)}
                      onDragEnd={() => {
                        setDraggedKpi(null);
                        setDragOverKpi(null);
                      }}
                      className="select-none"
                    >
                      {innerCard}
                    </div>
                  );
                }

                return (
                  <Link key={card.id} to={card.to} className="group block">
                    {innerCard}
                  </Link>
                );
              })}
        </div>
      )}

      {/* Main Operational Widgets Grid (Customizable Visibility, Order & Width) */}
      {visibleWidgets.length > 0 && (
        <div className="grid gap-5 grid-cols-1 lg:grid-cols-6 grid-flow-dense">
          {visibleWidgets.map((w, idx) => {
            const span = layout.widgetSpans[w.id] ?? 1;
            return (
              <div
                key={w.id}
                draggable={arrangeMode}
                onDragStart={() => arrangeMode && setDraggedWidget(w.id)}
                onDragOver={(e) => {
                  if (!arrangeMode) return;
                  e.preventDefault();
                  setDragOverWidget(w.id);
                }}
                onDragLeave={() => setDragOverWidget((prev) => (prev === w.id ? null : prev))}
                onDrop={() => arrangeMode && handleDropWidgetCard(w.id)}
                onDragEnd={() => {
                  setDraggedWidget(null);
                  setDragOverWidget(null);
                }}
                className={cn(
                  SPAN_CLASS[span],
                  "flex flex-col transition-all rounded-xl",
                  arrangeMode && "border border-dashed border-[#2878D0]/50 p-1.5 bg-[#2878D0]/[0.03]",
                  dragOverWidget === w.id &&
                    draggedWidget !== w.id &&
                    "ring-2 ring-[#2878D0] bg-[#2878D0]/8",
                  draggedWidget === w.id && "opacity-40"
                )}
              >
                {arrangeMode && (
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-[11px] cursor-grab active:cursor-grabbing select-none">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground min-w-0 truncate">
                      <GripVertical className="h-3.5 w-3.5 text-[#2878D0] shrink-0" />
                      <span className="font-mono text-[10px] text-muted-foreground">#{idx + 1}</span>
                      <span className="truncate">{w.label}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => cycleWidgetSpan(w.id)}
                        className="inline-flex items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] font-semibold hover:border-[#2878D0] hover:text-[#2878D0]"
                        title="Schimbă lățimea cardului (1/3, 2/3, Complet)"
                      >
                        <Maximize2 className="h-2.5 w-2.5" />
                        {SPAN_LABELS[span]}
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveVisibleWidget(w.id, -1)}
                        className="rounded p-1 hover:bg-muted disabled:opacity-30"
                        title="Mută înainte"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === visibleWidgets.length - 1}
                        onClick={() => moveVisibleWidget(w.id, 1)}
                        className="rounded p-1 hover:bg-muted disabled:opacity-30"
                        title="Mută după"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => hideWidget(w.id)}
                        className="rounded p-1 text-muted-foreground hover:bg-[#DC4545]/12 hover:text-[#DC4545]"
                        title="Ascunde secțiunea"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex-1">{renderWidgetBody(w.id, span)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty state if user hid every single card */}
      {!isLoading && visibleKpiCards.length === 0 && visibleWidgets.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold">Toate cardurile din tabloul de bord sunt ascunse.</p>
            <p className="text-xs text-muted-foreground">
              Deschideți panoul de personalizare sau resetați configurația implicită pentru a afișa cardurile dorite.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button variant="accent" size="sm" onClick={() => setCustomizeOpen(true)}>
                <SlidersHorizontal className="h-4 w-4" /> Personalizează
              </Button>
              <Button variant="outline" size="sm" onClick={handleResetLayout}>
                <RotateCcw className="h-4 w-4" /> Resetează implicit
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <DashboardCustomizeModal
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        layout={layout}
        onChangeLayout={updateLayout}
        onResetLayout={handleResetLayout}
        onEnterArrangeMode={() => setArrangeMode(true)}
        availableKpis={allowedKpiOptions}
        availableWidgets={allowedWidgetOptions}
      />
    </div>
  );
}
