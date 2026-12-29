import React, { useMemo, useState } from "react";
import { AlertTriangle, Moon, Plus, UserX } from "lucide-react";
import type { Personnel, PersonnelAvailability, ScheduleConflict, Shift, ShiftType } from "@/types";
import { useI18n } from "@/i18n";
import { addDays, cn, DAY_NAMES_FULL_RO, formatDateRO, getInitials, toISODateLocal } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface DailyTimelineViewProps {
  date: Date;
  personnel: Personnel[];
  shifts: Shift[];
  shiftTypes: ShiftType[];
  availabilities: PersonnelAvailability[];
  conflictsByShiftId: Map<number, ScheduleConflict[]>;
  canCreate: boolean;
  canEdit: boolean;
  onCreateAtHour: (dateIso: string, personnelId: number | null, startHour: number) => void;
  onEditShift: (shift: Shift) => void;
  onReassignShift: (shift: Shift, targetPersonnelId: number | null) => void;
  onResizeShift?: (shift: Shift, newEndTime: string) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function timeToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function DailyTimelineView({
  date,
  personnel,
  shifts,
  shiftTypes,
  availabilities,
  conflictsByShiftId,
  canCreate,
  canEdit,
  onCreateAtHour,
  onEditShift,
  onReassignShift,
  onResizeShift,
}: DailyTimelineViewProps) {
  const { t } = useI18n();
  const [showAllActive, setShowAllActive] = useState(false);
  const [resizingState, setResizingState] = useState<{
    shiftId: number;
    endMinutes: number;
  } | null>(null);

  const minutesToHm = (totalMins: number) => {
    const clamped = ((totalMins % 1440) + 1440) % 1440;
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };

  const startResize = (
    e: React.PointerEvent,
    s: Shift,
    startMin: number,
    initialEndMin: number
  ) => {
    if (!canEdit || !onResizeShift) return;
    e.stopPropagation();
    e.preventDefault();
    const trackEl = (e.currentTarget as HTMLElement).closest("[data-timeline-track]") as HTMLElement | null;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();

    let latestEnd = initialEndMin;
    const onMove = (ev: PointerEvent) => {
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      const rawMins = Math.round((ratio * 1440) / 30) * 30;
      latestEnd = Math.max(startMin + 60, Math.min(1440, rawMins));
      setResizingState({ shiftId: s.id, endMinutes: latestEnd });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizingState(null);
      if (latestEnd !== initialEndMin) {
        onResizeShift(s, minutesToHm(latestEnd === 1440 ? 0 : latestEnd));
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const dayIso = toISODateLocal(date);
  const prevDayIso = toISODateLocal(addDays(date, -1));
  const todayIso = toISODateLocal(new Date());
  const dayOfWeek = (date.getDay() + 6) % 7;

  const nowPercent = useMemo(() => {
    if (dayIso !== todayIso) return null;
    const now = new Date();
    return ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
  }, [dayIso, todayIso]);

  const dayShifts = useMemo(
    () =>
      shifts
        .filter((s) => s.status !== "cancelled" && s.shift_date === dayIso)
        .sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [shifts, dayIso]
  );

  const carryOverShifts = useMemo(
    () =>
      shifts.filter(
        (s) => s.status !== "cancelled" && s.shift_date === prevDayIso && s.crosses_midnight
      ),
    [shifts, prevDayIso]
  );

  const unassignedToday = dayShifts.filter((s) => s.personnel_id === null);
  const scheduledPersonIds = new Set<number>([
    ...dayShifts.map((s) => s.personnel_id).filter((id): id is number => id !== null),
    ...carryOverShifts.map((s) => s.personnel_id).filter((id): id is number => id !== null),
  ]);

  const visiblePersonnel = useMemo(() => {
    if (showAllActive) return personnel;
    const scheduled = personnel.filter((p) => scheduledPersonIds.has(p.id));
    return scheduled.length > 0 ? scheduled : personnel;
  }, [personnel, showAllActive, scheduledPersonIds]);

  const typeCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of dayShifts) {
      map.set(s.shift_type_id, (map.get(s.shift_type_id) || 0) + 1);
    }
    return shiftTypes.map((st) => ({ st, count: map.get(st.id) || 0 })).filter((x) => x.count > 0);
  }, [dayShifts, shiftTypes]);

  const renderBar = (
    s: Shift,
    leftPct: number,
    widthPct: number,
    isCarryOver: boolean
  ) => {
    const issues = conflictsByShiftId.get(s.id) || [];
    const hasHardError = issues.some((i) => i.severity === "error");
    const tooltip = [
      `${s.personnel_name || "Nealocată"} · ${s.shift_type_name}`,
      `Interval: ${s.start_time}–${s.end_time}${s.crosses_midnight ? " (+1 zi)" : ""} (${s.duration_hours}h)`,
      s.team_name ? `Echipă: ${s.team_name}` : "",
      s.location ? `Locație: ${s.location}` : "",
      issues.length ? `\nAlerte:\n${issues.map((i) => `• ${i.message}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <div
        key={`${s.id}-${isCarryOver ? "prev" : "cur"}`}
        draggable={canEdit && !isCarryOver}
        onDragStart={(e) => {
          if (!isCarryOver) {
            e.dataTransfer.setData("application/x-psm-shift", JSON.stringify(s));
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          onEditShift(s);
        }}
        title={tooltip}
        style={{
          left: `${leftPct}%`,
          width: `${Math.max(widthPct, 4)}%`,
          backgroundColor: isCarryOver ? undefined : s.shift_type_color,
          borderColor: isCarryOver ? s.shift_type_color : undefined,
        }}
        className={cn(
          "absolute top-1.5 bottom-1.5 rounded-md px-2.5 flex items-center justify-between gap-1.5 overflow-hidden cursor-pointer transition-all z-10 shadow-sm hover:brightness-105",
          isCarryOver
            ? "bg-muted/85 text-foreground border-l-4 border border-dashed opacity-85"
            : "text-white",
          s.status === "draft" && !isCarryOver && "border-2 border-dashed border-white/85 opacity-90",
          hasHardError && "ring-2 ring-[#DC4545] ring-offset-1",
          !hasHardError && issues.length > 0 && "ring-2 ring-[#E9A23B] ring-offset-1"
        )}
      >
        <div className="min-w-0 flex items-center gap-2">
          <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
            {isCarryOver ? `← 00:00–${s.end_time}` : `${s.start_time}–${s.end_time}`}
            {!isCarryOver && s.crosses_midnight ? " (+1)" : ""}
          </span>
          <span className="text-xs font-semibold truncate">{s.shift_type_name}</span>
          {s.location && widthPct >= 22 && (
            <span className="text-[11px] opacity-85 truncate hidden lg:inline">
              · {s.location}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isCarryOver && s.crosses_midnight && <Moon className="h-3 w-3 opacity-90" />}
          {issues.length > 0 && (
            <AlertTriangle
              className={cn("h-3.5 w-3.5", isCarryOver ? "text-[#DC4545]" : "text-white")}
            />
          )}
        </div>
        {canEdit && !isCarryOver && onResizeShift && (
          <div
            onPointerDown={(e) => {
              const sMin = timeToMinutes(s.start_time);
              const eMin = s.crosses_midnight ? 1440 : timeToMinutes(s.end_time);
              startResize(e, s, sMin, eMin);
            }}
            onClick={(e) => e.stopPropagation()}
            title="Trageți pentru a modifica ora de sfârșit"
            className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-white/30 transition-colors"
          />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 w-full">
      {/* Daily Operational Coverage Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-sm text-foreground">
            {DAY_NAMES_FULL_RO[dayOfWeek]}, {formatDateRO(dayIso)}
          </span>
          <Badge variant="accent">{dayShifts.length} ture azi</Badge>
          {typeCounts.map(({ st, count }) => (
            <span
              key={st.id}
              className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-[11px]"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.color }} />
              <span className="text-muted-foreground">{st.name}:</span>
              <strong className="tabular-nums">{count}</strong>
            </span>
          ))}
        </div>

        <label className="hidden md:inline-flex items-center gap-2 cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          <input
            type="checkbox"
            checked={showAllActive}
            onChange={(e) => setShowAllActive(e.target.checked)}
            className="h-4 w-4 accent-[#2878D0]"
          />
          Arată tot personalul activ ({personnel.length})
        </label>
      </div>

      {/* ===== MOBILE VIEW (< md): Full-width chronological shift cards with mini 24h bar ===== */}
      <div className="md:hidden space-y-2.5">
        {carryOverShifts.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
              Continuare tură noapte (00:00 → dimineața)
            </div>
            {carryOverShifts.map((s) => (
              <button
                key={`carry-${s.id}`}
                type="button"
                onClick={() => onEditShift(s)}
                style={{ borderLeftColor: s.shift_type_color }}
                className="w-full text-left rounded-xl border border-dashed border-l-[4px] bg-card/80 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{s.personnel_name || "Nealocată"}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    ← 00:00–{s.end_time}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {s.shift_type_name} {s.location ? `· ${s.location}` : ""}
                </div>
              </button>
            ))}
          </div>
        )}

        {dayShifts.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card p-8 text-center text-xs text-muted-foreground">
            Nu există ture planificate pentru {formatDateRO(dayIso)}.
          </div>
        ) : (
          dayShifts.map((s) => {
            const startMin = timeToMinutes(s.start_time);
            const endMin = s.crosses_midnight ? 1440 : timeToMinutes(s.end_time);
            const leftPct = (startMin / 1440) * 100;
            const widthPct = Math.max(((endMin - startMin) / 1440) * 100, 5);
            const issues = conflictsByShiftId.get(s.id) || [];
            const hasHardError = issues.some((i) => i.severity === "error");
            const isUnassigned = !s.personnel_id;

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onEditShift(s)}
                style={{ borderLeftColor: isUnassigned ? "#E9A23B" : s.shift_type_color }}
                className={cn(
                  "w-full text-left rounded-xl border border-l-[4px] bg-card p-3.5 shadow-sm space-y-2 transition-all active:scale-[0.99]",
                  isUnassigned && "border-dashed bg-[#E9A23B]/8",
                  hasHardError && "ring-1 ring-[#DC4545]",
                  !hasHardError && issues.length > 0 && "ring-1 ring-[#E9A23B]"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className={cn(
                        "text-sm font-bold flex items-center gap-1.5",
                        isUnassigned ? "text-[#B45309] dark:text-[#FBBF24]" : "text-foreground"
                      )}
                    >
                      {isUnassigned && <UserX className="h-4 w-4 shrink-0" />}
                      <span>{s.personnel_name || "Tură nealocată"}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {s.shift_type_name}
                      {s.team_name ? ` · ${s.team_name}` : ""}
                    </div>
                  </div>
                  <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-bold tabular-nums shrink-0">
                    {s.start_time}–{s.end_time}
                    {s.crosses_midnight ? " (+1)" : ""}
                  </span>
                </div>

                {/* Mini 24h visual progress bar */}
                <div className="space-y-1">
                  <div className="relative h-2 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 rounded-full"
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        backgroundColor: s.shift_type_color,
                      }}
                    />
                    {nowPercent !== null && (
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[#DC4545]"
                        style={{ left: `${nowPercent}%` }}
                      />
                    )}
                  </div>
                  <div className="flex justify-between font-mono text-[9px] text-muted-foreground tabular-nums">
                    <span>00:00</span>
                    <span>06:00</span>
                    <span>12:00</span>
                    <span>18:00</span>
                    <span>24:00</span>
                  </div>
                </div>

                {s.location && (
                  <div className="text-xs text-muted-foreground">{s.location}</div>
                )}

                {issues.length > 0 && (
                  <div className="flex items-start gap-1.5 rounded-md bg-[#E9A23B]/15 px-2 py-1.5 text-[11px] text-[#92400E] dark:text-[#FBBF24]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{issues[0].message}</span>
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* ===== TABLET / DESKTOP VIEW (>= md): Horizontal 24-Hour Gantt Timeline ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden w-full">
        <div className="overflow-x-auto">
          <div className="min-w-[1000px] w-full">
            <div className="flex border-b bg-muted/50 sticky top-0 z-20">
              <div className="w-[210px] lg:w-[240px] shrink-0 border-r px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Personal / Echipă
              </div>
              <div className="flex-1 grid relative" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                {HOURS.map((h) => (
                  <div
                    key={h}
                    className={cn(
                      "border-r last:border-r-0 py-2 text-center font-mono text-[11px] tabular-nums",
                      h === 6 || h === 14 || h === 22
                        ? "font-bold text-[#2878D0] bg-[#2878D0]/8"
                        : "text-muted-foreground"
                    )}
                  >
                    {String(h).padStart(2, "0")}
                  </div>
                ))}
              </div>
            </div>

            {(unassignedToday.length > 0 || canCreate) && (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!canEdit) return;
                  const raw = e.dataTransfer.getData("application/x-psm-shift");
                  if (!raw) return;
                  const shiftObj = JSON.parse(raw) as Shift;
                  if (shiftObj.personnel_id !== null) onReassignShift(shiftObj, null);
                }}
                className="flex border-b bg-[#E9A23B]/[0.06] min-h-[52px]"
              >
                <div className="w-[210px] lg:w-[240px] shrink-0 border-r px-3.5 py-2 flex items-center gap-2">
                  <UserX className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#B45309] dark:text-[#FBBF24]">
                      Ture nealocate ({unassignedToday.length})
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      Trageți pe un polițist pentru alocare
                    </div>
                  </div>
                </div>
                <div
                  data-timeline-track
                  className="flex-1 relative grid"
                  style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}
                >
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      disabled={!canCreate}
                      onClick={() => onCreateAtHour(dayIso, null, h)}
                      className="border-r last:border-r-0 hover:bg-[#2878D0]/10 transition-colors"
                      title={`Creează tură nealocată de la ${String(h).padStart(2, "0")}:00`}
                    />
                  ))}
                  {nowPercent !== null && (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#DC4545] z-20"
                      style={{ left: `${nowPercent}%` }}
                    />
                  )}
                  {unassignedToday.map((s) => {
                    const startMin = timeToMinutes(s.start_time);
                    const endMin =
                      resizingState?.shiftId === s.id
                        ? resizingState.endMinutes
                        : s.crosses_midnight
                        ? 1440
                        : timeToMinutes(s.end_time);
                    return renderBar(
                      s,
                      (startMin / 1440) * 100,
                      ((endMin - startMin) / 1440) * 100,
                      false
                    );
                  })}
                </div>
              </div>
            )}

            <div className="divide-y">
              {visiblePersonnel.map((person) => {
                const pDayShifts = dayShifts.filter((s) => s.personnel_id === person.id);
                const pCarryShifts = carryOverShifts.filter((s) => s.personnel_id === person.id);
                const unav = availabilities.find(
                  (a) =>
                    a.personnel_id === person.id &&
                    a.status === "approved" &&
                    a.availability_type !== "available" &&
                    a.start_date <= dayIso &&
                    a.end_date >= dayIso
                );
                const totalTodayH =
                  Math.round(pDayShifts.reduce((acc, s) => acc + s.duration_hours, 0) * 10) / 10;

                return (
                  <div
                    key={person.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (!canEdit) return;
                      const raw = e.dataTransfer.getData("application/x-psm-shift");
                      if (!raw) return;
                      const shiftObj = JSON.parse(raw) as Shift;
                      if (shiftObj.personnel_id === person.id) return;
                      onReassignShift(shiftObj, person.id);
                    }}
                    className={cn(
                      "flex min-h-[54px] hover:bg-muted/20 transition-colors",
                      unav && "bg-[#E9A23B]/[0.06]"
                    )}
                  >
                    <div className="w-[210px] lg:w-[240px] shrink-0 border-r px-3.5 py-2 flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                        {getInitials(person.full_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{person.full_name}</div>
                        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground truncate">
                          {person.team_color && (
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: person.team_color }}
                            />
                          )}
                          <span className="truncate">{person.team_name || person.rank}</span>
                          {totalTodayH > 0 && (
                            <span className="ml-auto font-mono font-semibold text-foreground tabular-nums">
                              {totalTodayH}h
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      data-timeline-track
                      className="flex-1 relative grid"
                      style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}
                    >
                      {HOURS.map((h) => (
                        <button
                          key={h}
                          type="button"
                          disabled={!canCreate}
                          onClick={() => onCreateAtHour(dayIso, person.id, h)}
                          className={cn(
                            "border-r last:border-r-0 hover:bg-[#2878D0]/10 transition-colors group relative",
                            (h === 6 || h === 14 || h === 22) && "border-l border-l-[#2878D0]/25"
                          )}
                          title={`Click pentru tură nouă: ${person.full_name} de la ${String(h).padStart(2, "0")}:00`}
                        >
                          {canCreate && (
                            <Plus className="h-3 w-3 mx-auto opacity-0 group-hover:opacity-50 text-[#2878D0]" />
                          )}
                        </button>
                      ))}

                      {unav && (
                        <div className="pointer-events-none absolute inset-y-1 left-2 right-2 flex items-center justify-center rounded border border-dashed border-[#E9A23B]/60 bg-[#E9A23B]/10 text-[11px] font-medium text-[#92400E] dark:text-[#FBBF24]">
                          {t.availability[unav.availability_type] || unav.availability_type}
                        </div>
                      )}

                      {nowPercent !== null && (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#DC4545] z-20"
                          style={{ left: `${nowPercent}%` }}
                        />
                      )}

                      {pCarryShifts.map((s) => {
                        const endMin = timeToMinutes(s.end_time);
                        if (endMin <= 0) return null;
                        return renderBar(s, 0, (endMin / 1440) * 100, true);
                      })}

                      {pDayShifts.map((s) => {
                        const startMin = timeToMinutes(s.start_time);
                        const endMin =
                          resizingState?.shiftId === s.id
                            ? resizingState.endMinutes
                            : s.crosses_midnight
                            ? 1440
                            : timeToMinutes(s.end_time);
                        return renderBar(
                          s,
                          (startMin / 1440) * 100,
                          ((endMin - startMin) / 1440) * 100,
                          false
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
