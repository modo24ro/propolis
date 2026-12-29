import React, { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Move,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type KpiId =
  | "total_personnel"
  | "active_personnel"
  | "inactive_personnel"
  | "scheduled_now"
  | "unavailable_personnel"
  | "shifts_today"
  | "unassigned_shifts"
  | "scheduling_conflicts";

export type WidgetId =
  | "today_schedule"
  | "recent_conflicts"
  | "weekly_overview"
  | "shift_distribution"
  | "availability_summary"
  | "team_distribution"
  | "upcoming_shifts"
  | "recent_activity";

export type WidgetSpan = 1 | 2 | 3;

export interface DashboardLayoutConfig {
  kpiOrder: KpiId[];
  hiddenKpis: KpiId[];
  widgetOrder: WidgetId[];
  hiddenWidgets: WidgetId[];
  widgetSpans: Record<WidgetId, WidgetSpan>;
}

export const ALL_KPI_IDS: KpiId[] = [
  "total_personnel",
  "active_personnel",
  "inactive_personnel",
  "scheduled_now",
  "unavailable_personnel",
  "shifts_today",
  "unassigned_shifts",
  "scheduling_conflicts",
];

export const ALL_WIDGET_IDS: WidgetId[] = [
  "today_schedule",
  "recent_conflicts",
  "weekly_overview",
  "shift_distribution",
  "availability_summary",
  "team_distribution",
  "upcoming_shifts",
  "recent_activity",
];

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutConfig = {
  kpiOrder: [...ALL_KPI_IDS],
  hiddenKpis: [],
  widgetOrder: [...ALL_WIDGET_IDS],
  hiddenWidgets: [],
  widgetSpans: {
    today_schedule: 2,
    recent_conflicts: 1,
    weekly_overview: 2,
    shift_distribution: 1,
    availability_summary: 1,
    team_distribution: 1,
    upcoming_shifts: 1,
    recent_activity: 3,
  },
};

function getStorageKey(userId?: number | null): string {
  return `psm_dashboard_layout_v1_${userId ?? "default"}`;
}

export function loadDashboardLayout(userId?: number | null): DashboardLayoutConfig {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return DEFAULT_DASHBOARD_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<DashboardLayoutConfig>;

    const validKpiOrder = (parsed.kpiOrder ?? []).filter((id): id is KpiId =>
      ALL_KPI_IDS.includes(id as KpiId)
    );
    const mergedKpiOrder = [
      ...validKpiOrder,
      ...ALL_KPI_IDS.filter((id) => !validKpiOrder.includes(id)),
    ];

    const validWidgetOrder = (parsed.widgetOrder ?? []).filter((id): id is WidgetId =>
      ALL_WIDGET_IDS.includes(id as WidgetId)
    );
    const mergedWidgetOrder = [
      ...validWidgetOrder,
      ...ALL_WIDGET_IDS.filter((id) => !validWidgetOrder.includes(id)),
    ];

    const hiddenKpis = (parsed.hiddenKpis ?? []).filter((id): id is KpiId =>
      ALL_KPI_IDS.includes(id as KpiId)
    );
    const hiddenWidgets = (parsed.hiddenWidgets ?? []).filter((id): id is WidgetId =>
      ALL_WIDGET_IDS.includes(id as WidgetId)
    );

    const widgetSpans: Record<WidgetId, WidgetSpan> = {
      ...DEFAULT_DASHBOARD_LAYOUT.widgetSpans,
    };
    if (parsed.widgetSpans && typeof parsed.widgetSpans === "object") {
      for (const id of ALL_WIDGET_IDS) {
        const sp = parsed.widgetSpans[id];
        if (sp === 1 || sp === 2 || sp === 3) widgetSpans[id] = sp;
      }
    }

    return {
      kpiOrder: mergedKpiOrder,
      hiddenKpis,
      widgetOrder: mergedWidgetOrder,
      hiddenWidgets,
      widgetSpans,
    };
  } catch {
    return DEFAULT_DASHBOARD_LAYOUT;
  }
}

export function saveDashboardLayout(
  config: DashboardLayoutConfig,
  userId?: number | null
): void {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function reorderList<T>(list: T[], fromIdx: number, toIdx: number): T[] {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= list.length || toIdx >= list.length) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export interface KpiOptionMeta {
  id: KpiId;
  label: string;
  description: string;
}

export interface WidgetOptionMeta {
  id: WidgetId;
  label: string;
  description: string;
}

interface DashboardCustomizeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  layout: DashboardLayoutConfig;
  onChangeLayout: (next: DashboardLayoutConfig) => void;
  onResetLayout: () => void;
  onEnterArrangeMode: () => void;
  availableKpis: KpiOptionMeta[];
  availableWidgets: WidgetOptionMeta[];
}

const SPAN_OPTIONS: { value: WidgetSpan; label: string }[] = [
  { value: 1, label: "1/3" },
  { value: 2, label: "2/3" },
  { value: 3, label: "Complet" },
];

export function DashboardCustomizeModal({
  open,
  onOpenChange,
  layout,
  onChangeLayout,
  onResetLayout,
  onEnterArrangeMode,
  availableKpis,
  availableWidgets,
}: DashboardCustomizeModalProps) {
  const [tab, setTab] = useState<"kpis" | "widgets">("kpis");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const kpiMetaMap = new Map(availableKpis.map((k) => [k.id, k]));
  const widgetMetaMap = new Map(availableWidgets.map((w) => [w.id, w]));

  const orderedKpis = layout.kpiOrder.filter((id) => kpiMetaMap.has(id));
  const orderedWidgets = layout.widgetOrder.filter((id) => widgetMetaMap.has(id));

  const visibleKpiCount = orderedKpis.filter((id) => !layout.hiddenKpis.includes(id)).length;
  const visibleWidgetCount = orderedWidgets.filter(
    (id) => !layout.hiddenWidgets.includes(id)
  ).length;

  const toggleKpi = (id: KpiId) => {
    const isHidden = layout.hiddenKpis.includes(id);
    onChangeLayout({
      ...layout,
      hiddenKpis: isHidden
        ? layout.hiddenKpis.filter((x) => x !== id)
        : [...layout.hiddenKpis, id],
    });
  };

  const toggleWidget = (id: WidgetId) => {
    const isHidden = layout.hiddenWidgets.includes(id);
    onChangeLayout({
      ...layout,
      hiddenWidgets: isHidden
        ? layout.hiddenWidgets.filter((x) => x !== id)
        : [...layout.hiddenWidgets, id],
    });
  };

  const moveKpi = (id: KpiId, delta: -1 | 1) => {
    const idx = orderedKpis.indexOf(id);
    const target = idx + delta;
    if (target < 0 || target >= orderedKpis.length) return;
    const targetId = orderedKpis[target];
    const fromFull = layout.kpiOrder.indexOf(id);
    const toFull = layout.kpiOrder.indexOf(targetId);
    onChangeLayout({
      ...layout,
      kpiOrder: reorderList(layout.kpiOrder, fromFull, toFull),
    });
  };

  const moveWidget = (id: WidgetId, delta: -1 | 1) => {
    const idx = orderedWidgets.indexOf(id);
    const target = idx + delta;
    if (target < 0 || target >= orderedWidgets.length) return;
    const targetId = orderedWidgets[target];
    const fromFull = layout.widgetOrder.indexOf(id);
    const toFull = layout.widgetOrder.indexOf(targetId);
    onChangeLayout({
      ...layout,
      widgetOrder: reorderList(layout.widgetOrder, fromFull, toFull),
    });
  };

  const setWidgetSpan = (id: WidgetId, span: WidgetSpan) => {
    onChangeLayout({
      ...layout,
      widgetSpans: {
        ...layout.widgetSpans,
        [id]: span,
      },
    });
  };

  const handleDropKpi = (targetId: KpiId) => {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = layout.kpiOrder.indexOf(draggedId as KpiId);
    const toIdx = layout.kpiOrder.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      onChangeLayout({
        ...layout,
        kpiOrder: reorderList(layout.kpiOrder, fromIdx, toIdx),
      });
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleDropWidget = (targetId: WidgetId) => {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = layout.widgetOrder.indexOf(draggedId as WidgetId);
    const toIdx = layout.widgetOrder.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      onChangeLayout({
        ...layout,
        widgetOrder: reorderList(layout.widgetOrder, fromIdx, toIdx),
      });
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-[#2878D0]" />
            Personalizare Tablou de Bord
          </DialogTitle>
          <DialogDescription>
            Alegeți ce carduri sunt afișate, reordonați poziția lor (prin glisare sau săgeți) și ajustați lățimea secțiunilor. Preferințele se salvează automat pentru contul dvs.
          </DialogDescription>
        </DialogHeader>

        {/* Tab Switcher + Quick Show/Hide All */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex gap-1 rounded-lg bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => setTab("kpis")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                tab === "kpis"
                  ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Indicatori KPI ({visibleKpiCount}/{orderedKpis.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("widgets")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                tab === "widgets"
                  ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Secțiuni și Grafice ({visibleWidgetCount}/{orderedWidgets.length})
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                tab === "kpis"
                  ? onChangeLayout({ ...layout, hiddenKpis: [] })
                  : onChangeLayout({ ...layout, hiddenWidgets: [] })
              }
              className="font-medium text-[#2878D0] hover:underline"
            >
              Afișează toate
            </button>
            <span className="text-muted-foreground/40">·</span>
            <button
              type="button"
              onClick={() =>
                tab === "kpis"
                  ? onChangeLayout({ ...layout, hiddenKpis: [...orderedKpis] })
                  : onChangeLayout({ ...layout, hiddenWidgets: [...orderedWidgets] })
              }
              className="font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              Ascunde toate
            </button>
          </div>
        </div>

        {/* Draggable Card List */}
        <div className="max-h-[460px] overflow-y-auto space-y-2 pr-1">
          {tab === "kpis"
            ? orderedKpis.map((id, idx) => {
                const meta = kpiMetaMap.get(id)!;
                const isVisible = !layout.hiddenKpis.includes(id);
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDraggedId(id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverId(id);
                    }}
                    onDragLeave={() => setDragOverId((prev) => (prev === id ? null : prev))}
                    onDrop={() => handleDropKpi(id)}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    className={cn(
                      "flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 transition-all select-none",
                      isVisible ? "bg-card" : "bg-muted/30 opacity-65",
                      dragOverId === id && draggedId !== id && "border-[#2878D0] ring-2 ring-[#2878D0]/20",
                      draggedId === id && "opacity-40"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <GripVertical
                        className="h-4 w-4 shrink-0 text-muted-foreground cursor-grab active:cursor-grabbing"
                        aria-label="Glisează pentru reordonare"
                      />
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted font-mono text-[10px] font-bold text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold truncate">{meta.label}</div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {meta.description}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === 0}
                        onClick={() => moveKpi(id, -1)}
                        title="Mută mai sus"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === orderedKpis.length - 1}
                        onClick={() => moveKpi(id, 1)}
                        title="Mută mai jos"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <button
                        type="button"
                        onClick={() => toggleKpi(id)}
                        className={cn(
                          "ml-1 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          isVisible
                            ? "border-[#16A36A]/35 bg-[#16A36A]/12 text-[#128053] dark:text-[#4ADE80]"
                            : "border-border bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {isVisible ? "Vizibil" : "Ascuns"}
                      </button>
                    </div>
                  </div>
                );
              })
            : orderedWidgets.map((id, idx) => {
                const meta = widgetMetaMap.get(id)!;
                const isVisible = !layout.hiddenWidgets.includes(id);
                const currentSpan = layout.widgetSpans[id] ?? 1;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDraggedId(id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverId(id);
                    }}
                    onDragLeave={() => setDragOverId((prev) => (prev === id ? null : prev))}
                    onDrop={() => handleDropWidget(id)}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    className={cn(
                      "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 transition-all select-none",
                      isVisible ? "bg-card" : "bg-muted/30 opacity-65",
                      dragOverId === id && draggedId !== id && "border-[#2878D0] ring-2 ring-[#2878D0]/20",
                      draggedId === id && "opacity-40"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground cursor-grab active:cursor-grabbing" />
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted font-mono text-[10px] font-bold text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold truncate">{meta.label}</div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {meta.description}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                      {/* Width Span Selector */}
                      <div
                        className="inline-flex rounded-md border bg-muted/40 p-0.5"
                        title="Lățime card pe ecran mare"
                      >
                        {SPAN_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setWidgetSpan(id, opt.value)}
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                              currentSpan === opt.value
                                ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === 0}
                        onClick={() => moveWidget(id, -1)}
                        title="Mută mai sus"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === orderedWidgets.length - 1}
                        onClick={() => moveWidget(id, 1)}
                        title="Mută mai jos"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <button
                        type="button"
                        onClick={() => toggleWidget(id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
                          isVisible
                            ? "border-[#16A36A]/35 bg-[#16A36A]/12 text-[#128053] dark:text-[#4ADE80]"
                            : "border-border bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {isVisible ? "Vizibil" : "Ascuns"}
                      </button>
                    </div>
                  </div>
                );
              })}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onResetLayout}>
              <RotateCcw className="h-3.5 w-3.5" />
              Resetează implicit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onEnterArrangeMode();
              }}
              className="text-[#2878D0] hover:bg-[#2878D0]/10"
            >
              <Move className="h-3.5 w-3.5" />
              Aranjează direct pe pagină
            </Button>
          </div>
          <Button type="button" variant="accent" size="sm" onClick={() => onOpenChange(false)}>
            Gata
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
