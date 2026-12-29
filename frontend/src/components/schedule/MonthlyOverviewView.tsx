import React, { useMemo, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import type { Shift, ShiftType } from "@/types";
import { addDays, cn, DAY_NAMES_SHORT_RO, formatDateRO, getMondayOfWeek, toISODateLocal } from "@/lib/utils";

interface MonthlyOverviewViewProps {
  anchorDate: Date;
  shifts: Shift[];
  shiftTypes: ShiftType[];
  canCreate: boolean;
  onSelectDay: (dateIso: string) => void;
  onCreateOnDay: (dateIso: string) => void;
  onEditShift: (shift: Shift) => void;
}

export function MonthlyOverviewView({
  anchorDate,
  shifts,
  shiftTypes,
  canCreate,
  onSelectDay,
  onCreateOnDay,
  onEditShift,
}: MonthlyOverviewViewProps) {
  const todayIso = toISODateLocal(new Date());
  const currentMonth = anchorDate.getMonth();
  const [mobileSelectedIso, setMobileSelectedIso] = useState<string>(() => toISODateLocal(anchorDate));

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const lastOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
    const gridStart = getMondayOfWeek(firstOfMonth);
    const days: Date[] = [];
    let cur = gridStart;
    while (cur <= lastOfMonth || days.length % 7 !== 0) {
      days.push(cur);
      cur = addDays(cur, 1);
    }
    return days;
  }, [anchorDate]);

  const shiftsByDay = useMemo(() => {
    const map = new Map<string, Shift[]>();
    for (const s of shifts) {
      if (s.status === "cancelled") continue;
      const list = map.get(s.shift_date) || [];
      list.push(s);
      map.set(s.shift_date, list);
    }
    return map;
  }, [shifts]);

  const shiftTypeOrder = useMemo(
    () => new Map(shiftTypes.map((st, idx) => [st.id, idx])),
    [shiftTypes]
  );

  const mobileDayShifts = shiftsByDay.get(mobileSelectedIso) || [];

  return (
    <>
      {/* ===== MOBILE VIEW (< md): Compact mini calendar + full-width selected day list ===== */}
      <div className="md:hidden space-y-3 w-full">
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="grid grid-cols-7 border-b bg-muted/50">
            {DAY_NAMES_SHORT_RO.map((name) => (
              <div
                key={name}
                className="py-2 text-center text-[10px] font-bold uppercase text-muted-foreground"
              >
                {name}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 p-1.5">
            {calendarDays.map((d) => {
              const iso = toISODateLocal(d);
              const inMonth = d.getMonth() === currentMonth;
              const isToday = iso === todayIso;
              const isSelected = iso === mobileSelectedIso;
              const list = shiftsByDay.get(iso) || [];
              const hasConflict = list.some((s) => s.has_conflict);

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setMobileSelectedIso(iso)}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-lg py-1.5 min-h-[46px] transition-all",
                    !inMonth && "opacity-35",
                    isSelected
                      ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                      : isToday
                      ? "bg-[#2878D0]/12 text-[#2878D0]"
                      : "hover:bg-muted"
                  )}
                >
                  <span className="font-mono text-xs font-bold tabular-nums">{d.getDate()}</span>
                  {list.length > 0 && (
                    <span
                      className={cn(
                        "mt-0.5 text-[9px] font-semibold tabular-nums",
                        isSelected
                          ? "text-white/80"
                          : hasConflict
                          ? "text-[#DC4545]"
                          : "text-muted-foreground"
                      )}
                    >
                      {list.length}t
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-3 space-y-2.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b pb-2">
            <div>
              <div className="text-sm font-bold">{formatDateRO(mobileSelectedIso)}</div>
              <div className="text-[11px] text-muted-foreground">
                {mobileDayShifts.length} ture planificate
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {canCreate && (
                <button
                  type="button"
                  onClick={() => onCreateOnDay(mobileSelectedIso)}
                  className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium hover:border-[#2878D0]"
                >
                  <Plus className="h-3.5 w-3.5" /> Adaugă
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectDay(mobileSelectedIso)}
                className="text-xs font-medium text-[#2878D0] px-1.5"
              >
                24h →
              </button>
            </div>
          </div>

          {mobileDayShifts.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              Nicio tură în această zi.
            </p>
          ) : (
            <div className="space-y-2">
              {mobileDayShifts.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onEditShift(s)}
                  style={{ borderLeftColor: s.shift_type_color }}
                  className="w-full text-left rounded-lg border border-l-[4px] bg-background p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {s.personnel_name || "Tură nealocată"}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {s.shift_type_name} {s.team_name ? `· ${s.team_name}` : ""}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums shrink-0">
                    {s.start_time}–{s.end_time}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ===== TABLET / DESKTOP VIEW (>= md): Full-width 7-Column Month Grid ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden w-full">
        <div className="grid grid-cols-7 border-b bg-muted/50">
          {DAY_NAMES_SHORT_RO.map((name, i) => (
            <div
              key={name}
              className={cn(
                "px-2.5 py-2.5 text-center text-xs font-bold uppercase tracking-wider border-r last:border-r-0",
                i >= 5 ? "text-muted-foreground" : "text-foreground"
              )}
            >
              {name}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y">
          {calendarDays.map((d) => {
            const iso = toISODateLocal(d);
            const inMonth = d.getMonth() === currentMonth;
            const isToday = iso === todayIso;
            const dayList = shiftsByDay.get(iso) || [];
            const unassignedCount = dayList.filter((s) => !s.personnel_id).length;
            const conflictCount = dayList.filter((s) => s.has_conflict).length;

            const showGrouped = dayList.length > 4;
            const groupedByType = (() => {
              if (!showGrouped) return [];
              const acc = new Map<number, { name: string; color: string; count: number; id: number }>();
              for (const s of dayList) {
                const ex = acc.get(s.shift_type_id);
                if (ex) ex.count += 1;
                else
                  acc.set(s.shift_type_id, {
                    id: s.shift_type_id,
                    name: s.shift_type_name || "Tură",
                    color: s.shift_type_color,
                    count: 1,
                  });
              }
              return Array.from(acc.values()).sort(
                (a, b) => (shiftTypeOrder.get(a.id) ?? 99) - (shiftTypeOrder.get(b.id) ?? 99)
              );
            })();

            return (
              <div
                key={iso}
                onClick={() => onSelectDay(iso)}
                className={cn(
                  "min-h-[126px] p-2 cursor-pointer group transition-colors hover:bg-muted/30 flex flex-col",
                  !inMonth && "bg-muted/20 opacity-55",
                  isToday && "bg-[#2878D0]/[0.06] ring-1 ring-inset ring-[#2878D0]/40"
                )}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span
                    className={cn(
                      "inline-flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 font-mono text-xs font-bold tabular-nums",
                      isToday ? "bg-[#2878D0] text-white" : "text-foreground"
                    )}
                  >
                    {d.getDate()}
                  </span>

                  <div className="flex items-center gap-1">
                    {conflictCount > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-[#DC4545]/15 px-1 py-0.5 text-[10px] font-semibold text-[#DC4545]"
                        title={`${conflictCount} alerte planificare`}
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {conflictCount}
                      </span>
                    )}
                    {dayList.length > 0 && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                        {dayList.length}
                      </span>
                    )}
                    {canCreate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCreateOnDay(iso);
                        }}
                        className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-muted-foreground hover:bg-[#2878D0] hover:text-white transition-all"
                        title={`Adaugă tură pe ${formatDateRO(iso)}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1 flex-1">
                  {showGrouped ? (
                    <>
                      {groupedByType.map((g) => (
                        <div
                          key={g.id}
                          style={{ borderLeftColor: g.color }}
                          className="flex items-center justify-between gap-1 rounded border border-l-[3px] bg-background/90 px-1.5 py-0.5 text-[11px]"
                        >
                          <span className="truncate font-medium text-foreground">{g.name}</span>
                          <span className="font-mono text-[10px] font-bold tabular-nums text-muted-foreground shrink-0">
                            {g.count}
                          </span>
                        </div>
                      ))}
                      {unassignedCount > 0 && (
                        <div className="rounded border border-dashed border-[#E9A23B] bg-[#E9A23B]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                          {unassignedCount} nealocate
                        </div>
                      )}
                    </>
                  ) : (
                    dayList.map((s) => (
                      <div
                        key={s.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditShift(s);
                        }}
                        style={{ borderLeftColor: s.shift_type_color }}
                        className="rounded border border-l-[3px] bg-background px-1.5 py-0.5 text-[11px] hover:border-[#2878D0] transition-colors truncate"
                      >
                        <span className="font-mono text-[10px] text-muted-foreground mr-1">
                          {s.start_time}
                        </span>
                        <span className="font-medium">{s.personnel_name || "Nealocată"}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
