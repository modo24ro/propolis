import React, { useEffect, useState } from "react";
import { AlertTriangle, Clock, Moon, Plus, UserX } from "lucide-react";
import type { ScheduleConflict, Shift, ShiftType } from "@/types";
import { cn, DAY_NAMES_FULL_RO, DAY_NAMES_SHORT_RO, formatDateRO, toISODateLocal } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface WeeklyShiftBoardViewProps {
  weekDays: Date[];
  shiftTypes: ShiftType[];
  shifts: Shift[];
  conflictsByShiftId: Map<number, ScheduleConflict[]>;
  canCreate: boolean;
  canEdit: boolean;
  onSelectDay: (dateIso: string) => void;
  onCreateShift: (dateIso: string, shiftType: ShiftType) => void;
  onEditShift: (shift: Shift) => void;
  onMoveShift: (shift: Shift, targetDate: string, targetShiftType?: ShiftType) => void;
  onDropOfficer: (officerId: number, dateIso: string, shiftType: ShiftType) => void;
}

export function WeeklyShiftBoardView({
  weekDays,
  shiftTypes,
  shifts,
  conflictsByShiftId,
  canCreate,
  canEdit,
  onSelectDay,
  onCreateShift,
  onEditShift,
  onMoveShift,
  onDropOfficer,
}: WeeklyShiftBoardViewProps) {
  const todayIso = toISODateLocal(new Date());
  const dayIsos = weekDays.map(toISODateLocal);

  // Mobile selected day state (defaults to today if in week, else Monday)
  const [mobileDayIso, setMobileDayIso] = useState<string>(() =>
    dayIsos.includes(todayIso) ? todayIso : dayIsos[0]
  );

  useEffect(() => {
    if (!dayIsos.includes(mobileDayIso)) {
      setMobileDayIso(dayIsos.includes(todayIso) ? todayIso : dayIsos[0]);
    }
  }, [dayIsos.join(","), mobileDayIso, todayIso]);

  // Index shifts by (shift_type_id, shift_date)
  const cellMap = new Map<string, Shift[]>();
  const dayTotals = new Map<string, { total: number; unassigned: number; conflicts: number }>();

  for (const iso of dayIsos) {
    dayTotals.set(iso, { total: 0, unassigned: 0, conflicts: 0 });
  }

  for (const s of shifts) {
    if (s.status === "cancelled") continue;
    const stats = dayTotals.get(s.shift_date);
    if (stats) {
      stats.total += 1;
      if (!s.personnel_id) stats.unassigned += 1;
      if (s.has_conflict) stats.conflicts += 1;
    }
    const key = `${s.shift_type_id}_${s.shift_date}`;
    const arr = cellMap.get(key) || [];
    arr.push(s);
    cellMap.set(key, arr);
  }

  // Sort shifts inside each cell: unassigned first, then alphabetical
  for (const list of cellMap.values()) {
    list.sort((a, b) => {
      if (!a.personnel_id && b.personnel_id) return -1;
      if (a.personnel_id && !b.personnel_id) return 1;
      return (a.personnel_name || "").localeCompare(b.personnel_name || "", "ro");
    });
  }

  const mobileDayIdx = Math.max(0, dayIsos.indexOf(mobileDayIso));

  return (
    <>
      {/* ===== MOBILE & COVER-SCREEN VIEW (< md): Zero horizontal scroll, 7-day tap bar + full-width shift cards ===== */}
      <div className="md:hidden space-y-3 w-full">
        {/* 7-Day Selector Strip */}
        <div className="grid grid-cols-7 gap-1 rounded-xl border bg-card p-1.5 shadow-sm">
          {weekDays.map((d, idx) => {
            const iso = dayIsos[idx];
            const isSelected = iso === mobileDayIso;
            const isToday = iso === todayIso;
            const st = dayTotals.get(iso) ?? { total: 0, unassigned: 0, conflicts: 0 };
            return (
              <button
                key={iso}
                type="button"
                onClick={() => setMobileDayIso(iso)}
                className={cn(
                  "flex flex-col items-center justify-center rounded-lg py-1.5 px-0.5 transition-all min-h-[58px]",
                  isSelected
                    ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                    : isToday
                    ? "bg-[#2878D0]/12 text-[#2878D0]"
                    : "hover:bg-muted text-foreground"
                )}
              >
                <span className="text-[10px] font-semibold uppercase leading-none">
                  {DAY_NAMES_SHORT_RO[idx]}
                </span>
                <span className="mt-1 font-mono text-sm font-bold leading-none tabular-nums">
                  {d.getDate()}
                </span>
                <div className="mt-1 flex items-center gap-0.5">
                  <span
                    className={cn(
                      "text-[9px] font-semibold tabular-nums",
                      isSelected ? "text-white/80" : "text-muted-foreground"
                    )}
                  >
                    {st.total}
                  </span>
                  {st.conflicts > 0 && <span className="h-1.5 w-1.5 rounded-full bg-[#DC4545]" />}
                  {st.unassigned > 0 && st.conflicts === 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#E9A23B]" />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Header */}
        <div className="flex items-center justify-between px-1">
          <div className="text-sm font-bold">
            {DAY_NAMES_FULL_RO[mobileDayIdx]}, {formatDateRO(mobileDayIso)}
          </div>
          <button
            type="button"
            onClick={() => onSelectDay(mobileDayIso)}
            className="text-xs font-medium text-[#2878D0] hover:underline"
          >
            Cronologie 24h →
          </button>
        </div>

        {/* Shift-Band Grouped Full-Width Cards */}
        <div className="space-y-3">
          {shiftTypes.map((st) => {
            const list = cellMap.get(`${st.id}_${mobileDayIso}`) || [];
            return (
              <div key={st.id} className="rounded-xl border bg-card overflow-hidden shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: st.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{st.name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {st.default_start_time && st.default_end_time
                          ? `${st.default_start_time}–${st.default_end_time}`
                          : "Interval liber"}{" "}
                        · {list.length} {list.length === 1 ? "tură" : "ture"}
                      </div>
                    </div>
                  </div>
                  {canCreate && (
                    <button
                      type="button"
                      onClick={() => onCreateShift(mobileDayIso, st)}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-[11px] font-medium hover:border-[#2878D0] hover:text-[#2878D0] shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Adaugă
                    </button>
                  )}
                </div>

                <div className="p-2.5 space-y-2">
                  {list.length === 0 ? (
                    <div className="py-2 text-center text-[11px] text-muted-foreground">
                      Nicio tură planificată pe acest interval.
                    </div>
                  ) : (
                    list.map((s) => {
                      const issues = conflictsByShiftId.get(s.id) || [];
                      const hasHardError = issues.some((i) => i.severity === "error");
                      const isUnassigned = !s.personnel_id;

                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onEditShift(s)}
                          style={{ borderLeftColor: isUnassigned ? "#E9A23B" : st.color }}
                          className={cn(
                            "w-full text-left rounded-lg border border-l-[4px] p-3 transition-all active:scale-[0.99]",
                            isUnassigned
                              ? "border-dashed bg-[#E9A23B]/10"
                              : "bg-background",
                            hasHardError && "ring-1 ring-[#DC4545] border-[#DC4545]/60",
                            !hasHardError && issues.length > 0 && "ring-1 ring-[#E9A23B] border-[#E9A23B]/60"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div
                                className={cn(
                                  "text-sm font-semibold flex items-center gap-1.5",
                                  isUnassigned
                                    ? "text-[#B45309] dark:text-[#FBBF24]"
                                    : "text-foreground"
                                )}
                              >
                                {isUnassigned && <UserX className="h-4 w-4 shrink-0" />}
                                <span>{s.personnel_name || "Tură nealocată"}</span>
                              </div>
                              {s.personnel_rank && (
                                <div className="text-[11px] text-muted-foreground">
                                  {s.personnel_rank}
                                </div>
                              )}
                            </div>
                            <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-bold tabular-nums shrink-0">
                              {s.start_time}–{s.end_time}
                              {s.crosses_midnight ? " (+1)" : ""}
                            </span>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            {s.team_name && (
                              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: s.team_color || "#2878D0" }}
                                />
                                {s.team_name}
                              </span>
                            )}
                            {s.location && <span>· {s.location}</span>}
                            {s.status === "draft" && (
                              <Badge variant="warning" className="text-[10px]">
                                Ciornă
                              </Badge>
                            )}
                          </div>

                          {issues.length > 0 && (
                            <div
                              className={cn(
                                "mt-2 flex items-start gap-1.5 rounded-md px-2 py-1.5 text-[11px]",
                                hasHardError
                                  ? "bg-[#DC4545]/10 text-[#DC4545]"
                                  : "bg-[#E9A23B]/15 text-[#92400E] dark:text-[#FBBF24]"
                              )}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                              <span>{issues[0].message}</span>
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ===== TABLET / UNFOLDED FOLDABLE / DESKTOP VIEW (>= md): Full-width 7-Day × Shift-Band Grid ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden w-full">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse table-fixed">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="sticky left-0 z-20 w-[160px] lg:w-[195px] bg-muted/95 backdrop-blur px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground border-r">
                  Interval / Tip Tură
                </th>
                {weekDays.map((d, idx) => {
                  const iso = dayIsos[idx];
                  const isToday = iso === todayIso;
                  const isWeekend = idx >= 5;
                  const stats = dayTotals.get(iso) ?? { total: 0, unassigned: 0, conflicts: 0 };
                  return (
                    <th
                      key={iso}
                      className={cn(
                        "px-2.5 py-2.5 text-left border-r last:border-r-0 align-top",
                        isToday && "bg-[#2878D0]/10",
                        isWeekend && !isToday && "bg-muted/30"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectDay(iso)}
                        className="w-full text-left group"
                        title={`Deschide vizualizarea zilnică detaliată pentru ${DAY_NAMES_FULL_RO[idx]}, ${formatDateRO(iso)}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "text-xs font-bold uppercase tracking-wide group-hover:text-[#2878D0] transition-colors",
                              isToday ? "text-[#2878D0]" : "text-foreground"
                            )}
                          >
                            {DAY_NAMES_SHORT_RO[idx]}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-xs tabular-nums px-1.5 py-0.5 rounded",
                              isToday
                                ? "bg-[#2878D0] text-white font-semibold"
                                : "text-muted-foreground"
                            )}
                          >
                            {formatDateRO(iso).slice(0, 5)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] font-medium">
                          <span className="rounded bg-background/80 border px-1.5 py-0.5 text-muted-foreground tabular-nums">
                            {stats.total} ture
                          </span>
                          {stats.unassigned > 0 && (
                            <span className="rounded bg-[#E9A23B]/15 text-[#B45309] dark:text-[#FBBF24] px-1.5 py-0.5 tabular-nums">
                              {stats.unassigned} nealoc.
                            </span>
                          )}
                          {stats.conflicts > 0 && (
                            <span className="rounded bg-[#DC4545]/15 text-[#DC4545] px-1.5 py-0.5 tabular-nums">
                              {stats.conflicts} alert.
                            </span>
                          )}
                        </div>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y">
              {shiftTypes.map((st) => {
                const rowTotal = dayIsos.reduce(
                  (acc, iso) => acc + (cellMap.get(`${st.id}_${iso}`)?.length ?? 0),
                  0
                );

                return (
                  <tr key={st.id} className="align-top">
                    <td className="sticky left-0 z-10 bg-card border-r p-3">
                      <div className="flex items-start gap-2">
                        <span
                          className="mt-0.5 h-10 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: st.color }}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-bold text-foreground leading-tight">
                            {st.name}
                          </div>
                          <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {st.crosses_midnight ? (
                              <Moon className="h-3 w-3 shrink-0" />
                            ) : (
                              <Clock className="h-3 w-3 shrink-0" />
                            )}
                            {st.default_start_time && st.default_end_time
                              ? `${st.default_start_time}–${st.default_end_time}`
                              : "Interval liber"}
                          </div>
                          <div className="text-[10px] text-muted-foreground tabular-nums">
                            {rowTotal} {rowTotal === 1 ? "tură" : "ture"} / săpt.
                          </div>
                        </div>
                      </div>
                    </td>

                    {dayIsos.map((iso, idx) => {
                      const list = cellMap.get(`${st.id}_${iso}`) || [];
                      const isToday = iso === todayIso;
                      const isWeekend = idx >= 5;

                      return (
                        <td
                          key={iso}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const shiftRaw = e.dataTransfer.getData("application/x-psm-shift");
                            if (shiftRaw && canEdit) {
                              const shiftObj = JSON.parse(shiftRaw) as Shift;
                              if (shiftObj.shift_date === iso && shiftObj.shift_type_id === st.id) return;
                              onMoveShift(shiftObj, iso, st);
                              return;
                            }
                            const officerRaw = e.dataTransfer.getData("application/x-psm-officer");
                            if (officerRaw && canCreate) {
                              const officerId = Number(officerRaw);
                              if (!Number.isNaN(officerId)) onDropOfficer(officerId, iso, st);
                            }
                          }}
                          className={cn(
                            "p-2 border-r last:border-r-0 group transition-colors",
                            isToday && "bg-[#2878D0]/[0.04]",
                            isWeekend && !isToday && "bg-muted/15"
                          )}
                        >
                          <div className="space-y-1.5 min-h-[56px]">
                            {list.map((s) => {
                              const issues = conflictsByShiftId.get(s.id) || [];
                              const hasHardError = issues.some((i) => i.severity === "error");
                              const issueTooltip = issues.map((i) => `• ${i.message}`).join("\n");
                              const isUnassigned = !s.personnel_id;

                              return (
                                <div
                                  key={s.id}
                                  draggable={canEdit}
                                  onDragStart={(e) =>
                                    e.dataTransfer.setData("application/x-psm-shift", JSON.stringify(s))
                                  }
                                  onClick={() => onEditShift(s)}
                                  title={
                                    [
                                      `${s.personnel_name || "Tură nealocată"} (${s.start_time}–${s.end_time})`,
                                      s.team_name ? `Echipă: ${s.team_name}` : "",
                                      s.location ? `Locație: ${s.location}` : "",
                                      issueTooltip ? `\nAlerte:\n${issueTooltip}` : "",
                                    ]
                                      .filter(Boolean)
                                      .join("\n")
                                  }
                                  style={{ borderLeftColor: isUnassigned ? "#E9A23B" : st.color }}
                                  className={cn(
                                    "cursor-pointer rounded-md border border-l-[4px] px-2 py-1.5 text-left transition-all hover:shadow-md hover:border-[#2878D0]/60",
                                    isUnassigned
                                      ? "border-dashed bg-[#E9A23B]/10 dark:bg-[#E9A23B]/15"
                                      : "bg-background/95 hover:bg-background",
                                    s.status === "draft" && !isUnassigned && "border-dashed opacity-90",
                                    hasHardError && "ring-1 ring-[#DC4545] border-[#DC4545]/60",
                                    !hasHardError && issues.length > 0 && "ring-1 ring-[#E9A23B] border-[#E9A23B]/60"
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span
                                      className={cn(
                                        "text-xs font-semibold truncate",
                                        isUnassigned
                                          ? "text-[#B45309] dark:text-[#FBBF24] flex items-center gap-1"
                                          : "text-foreground"
                                      )}
                                    >
                                      {isUnassigned && <UserX className="h-3 w-3 shrink-0" />}
                                      {s.personnel_name || "Nealocată"}
                                    </span>
                                    {issues.length > 0 && (
                                      <AlertTriangle
                                        className={cn(
                                          "h-3.5 w-3.5 shrink-0",
                                          hasHardError ? "text-[#DC4545]" : "text-[#E9A23B]"
                                        )}
                                      />
                                    )}
                                  </div>

                                  <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                                    <span className="font-mono tabular-nums font-medium">
                                      {s.start_time}–{s.end_time}
                                    </span>
                                    {s.team_name && (
                                      <span className="inline-flex items-center gap-1 truncate max-w-[95px]">
                                        <span
                                          className="h-1.5 w-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: s.team_color || "#2878D0" }}
                                        />
                                        <span className="truncate">{s.team_name}</span>
                                      </span>
                                    )}
                                  </div>

                                  {s.location && (
                                    <div className="mt-0.5 text-[10px] text-muted-foreground/85 truncate">
                                      {s.location}
                                    </div>
                                  )}

                                  {s.status === "draft" && (
                                    <Badge variant="warning" className="mt-1 text-[9px] px-1.5 py-0">
                                      Ciornă
                                    </Badge>
                                  )}
                                </div>
                              );
                            })}

                            {canCreate && (
                              <button
                                type="button"
                                onClick={() => onCreateShift(iso, st)}
                                className={cn(
                                  "flex w-full items-center justify-center gap-1 rounded-md border border-dashed py-1 text-[11px] text-muted-foreground/60 transition-all hover:border-[#2878D0] hover:bg-[#2878D0]/5 hover:text-[#2878D0]",
                                  list.length > 0 ? "opacity-0 group-hover:opacity-100" : "opacity-40 group-hover:opacity-100"
                                )}
                                title={`Adaugă ${st.name} pe ${formatDateRO(iso)}`}
                              >
                                <Plus className="h-3 w-3" />
                                <span className="hidden 2xl:inline">Adaugă</span>
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
