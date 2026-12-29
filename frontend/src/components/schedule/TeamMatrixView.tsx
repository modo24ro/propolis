import React, { useEffect, useState } from "react";
import { AlertTriangle, Plus, UsersRound } from "lucide-react";
import type { ScheduleConflict, Shift, Team } from "@/types";
import { cn, DAY_NAMES_SHORT_RO, formatDateRO, toISODateLocal } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface TeamMatrixViewProps {
  weekDays: Date[];
  teams: Team[];
  shifts: Shift[];
  conflictsByShiftId: Map<number, ScheduleConflict[]>;
  canEdit: boolean;
  onCreateTeamShift: (dateIso: string, teamId: number) => void;
  onEditShift: (shift: Shift) => void;
  onMoveShiftToTeamDay: (shift: Shift, targetDate: string, targetTeamId: number) => void;
}

export function TeamMatrixView({
  weekDays,
  teams,
  shifts,
  conflictsByShiftId,
  canEdit,
  onCreateTeamShift,
  onEditShift,
  onMoveShiftToTeamDay,
}: TeamMatrixViewProps) {
  const todayIso = toISODateLocal(new Date());
  const dayIsos = weekDays.map(toISODateLocal);
  const [mobileDayIso, setMobileDayIso] = useState<string>(() =>
    dayIsos.includes(todayIso) ? todayIso : dayIsos[0]
  );

  useEffect(() => {
    if (!dayIsos.includes(mobileDayIso)) {
      setMobileDayIso(dayIsos.includes(todayIso) ? todayIso : dayIsos[0]);
    }
  }, [dayIsos.join(","), mobileDayIso, todayIso]);

  const shiftsByTeamDay = new Map<string, Shift[]>();
  for (const s of shifts) {
    if (s.status === "cancelled" || !s.team_id) continue;
    const key = `${s.team_id}_${s.shift_date}`;
    const list = shiftsByTeamDay.get(key) || [];
    list.push(s);
    shiftsByTeamDay.set(key, list);
  }

  return (
    <>
      {/* ===== MOBILE VIEW (< md): 7-day strip + full-width cards per Team ===== */}
      <div className="md:hidden space-y-3 w-full">
        <div className="grid grid-cols-7 gap-1 rounded-xl border bg-card p-1.5 shadow-sm">
          {weekDays.map((d, idx) => {
            const iso = dayIsos[idx];
            const isSelected = iso === mobileDayIso;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => setMobileDayIso(iso)}
                className={cn(
                  "flex flex-col items-center justify-center rounded-lg py-1.5 min-h-[50px]",
                  isSelected
                    ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                    : iso === todayIso
                    ? "bg-[#2878D0]/12 text-[#2878D0]"
                    : "hover:bg-muted"
                )}
              >
                <span className="text-[10px] font-semibold uppercase">{DAY_NAMES_SHORT_RO[idx]}</span>
                <span className="font-mono text-sm font-bold tabular-nums">{d.getDate()}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          {teams.map((team) => {
            const list = shiftsByTeamDay.get(`${team.id}_${mobileDayIso}`) || [];
            const assignedCount = list.filter((s) => s.personnel_id !== null).length;
            const understaffed = team.min_staff_per_shift > 0 && assignedCount < team.min_staff_per_shift;

            return (
              <div key={team.id} className="rounded-xl border bg-card overflow-hidden shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: team.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{team.name}</div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        {team.department_name || team.code}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant={understaffed ? "warning" : "success"}>
                      {assignedCount}/{team.min_staff_per_shift}
                    </Badge>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onCreateTeamShift(mobileDayIso, team.id)}
                        className="rounded-md border bg-background p-1.5 text-muted-foreground hover:border-[#2878D0] hover:text-[#2878D0]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-2.5 space-y-1.5">
                  {list.length === 0 ? (
                    <div className="py-2 text-center text-xs text-muted-foreground">
                      Nicio tură pentru {formatDateRO(mobileDayIso)}.
                    </div>
                  ) : (
                    list.map((s) => {
                      const issues = conflictsByShiftId.get(s.id) || [];
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onEditShift(s)}
                          style={{ borderLeftColor: s.personnel_id ? s.shift_type_color : "#E9A23B" }}
                          className="w-full text-left rounded-lg border border-l-[4px] bg-background p-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold flex items-center gap-1.5">
                              <span>{s.personnel_name || "Tură nealocată"}</span>
                              {issues.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-[#E9A23B]" />}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {s.shift_type_name}
                              {s.location ? ` · ${s.location}` : ""}
                            </div>
                          </div>
                          <span className="font-mono font-bold tabular-nums shrink-0">
                            {s.start_time}–{s.end_time}
                          </span>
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

      {/* ===== TABLET / DESKTOP VIEW (>= md): Full-width Team Matrix ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden w-full">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse table-fixed text-xs">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="sticky left-0 z-20 w-[200px] lg:w-[230px] bg-muted/95 backdrop-blur px-3.5 py-3 text-left font-semibold uppercase tracking-wider text-muted-foreground border-r">
                  Echipă / Necesar Minim
                </th>
                {weekDays.map((d, idx) => {
                  const iso = dayIsos[idx];
                  return (
                    <th
                      key={iso}
                      className={cn(
                        "px-2.5 py-2.5 text-center font-semibold border-r last:border-r-0",
                        iso === todayIso && "bg-[#2878D0]/10 text-[#2878D0]"
                      )}
                    >
                      <div className="font-bold uppercase">{DAY_NAMES_SHORT_RO[idx]}</div>
                      <div className="font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                        {formatDateRO(iso).slice(0, 5)}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y">
              {teams.map((team) => (
                <tr key={team.id} className="hover:bg-muted/20">
                  <td className="sticky left-0 z-10 bg-card px-3.5 py-3 border-r align-top">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-1 h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: team.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{team.name}</div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {team.department_name || team.code}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <UsersRound className="h-3 w-3" />
                          Minim {team.min_staff_per_shift} / zi · {team.active_member_count} activi
                        </div>
                      </div>
                    </div>
                  </td>

                  {dayIsos.map((iso) => {
                    const list = shiftsByTeamDay.get(`${team.id}_${iso}`) || [];
                    const assignedCount = list.filter((s) => s.personnel_id !== null).length;
                    const understaffed = team.min_staff_per_shift > 0 && assignedCount < team.min_staff_per_shift;
                    return (
                      <td
                        key={iso}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (!canEdit) return;
                          const raw = e.dataTransfer.getData("application/x-psm-shift");
                          if (!raw) return;
                          const shiftObj = JSON.parse(raw) as Shift;
                          if (shiftObj.shift_date === iso && shiftObj.team_id === team.id) return;
                          onMoveShiftToTeamDay(shiftObj, iso, team.id);
                        }}
                        className={cn(
                          "p-2 align-top border-r last:border-r-0 group",
                          iso === todayIso && "bg-[#2878D0]/[0.04]"
                        )}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <Badge
                            variant={understaffed ? "warning" : "success"}
                            className="text-[10px] px-1.5 py-0"
                          >
                            {assignedCount}/{team.min_staff_per_shift}
                          </Badge>
                          {understaffed && (
                            <span title="Echipă sub-acoperită">
                              <AlertTriangle className="h-3.5 w-3.5 text-[#E9A23B]" />
                            </span>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {list.map((s) => {
                            const issues = conflictsByShiftId.get(s.id) || [];
                            const hasHardError = issues.some((i) => i.severity === "error");
                            const isUnassigned = !s.personnel_id;
                            return (
                              <div
                                key={s.id}
                                draggable={canEdit}
                                onDragStart={(e) =>
                                  e.dataTransfer.setData("application/x-psm-shift", JSON.stringify(s))
                                }
                                onClick={() => onEditShift(s)}
                                title={issues.map((i) => `• ${i.message}`).join("\n") || undefined}
                                style={{ borderLeftColor: isUnassigned ? "#E9A23B" : s.shift_type_color }}
                                className={cn(
                                  "cursor-pointer rounded-md border border-l-[4px] px-2 py-1.5 transition-all hover:shadow-md hover:border-[#2878D0]/60",
                                  isUnassigned
                                    ? "border-dashed bg-[#E9A23B]/10 text-[#B45309] dark:text-[#FBBF24]"
                                    : "bg-background text-foreground",
                                  hasHardError && "ring-1 ring-[#DC4545]",
                                  !hasHardError && issues.length > 0 && "ring-1 ring-[#E9A23B]"
                                )}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-semibold truncate text-xs">
                                    {s.personnel_name || "Nealocată"}
                                  </span>
                                  {issues.length > 0 && (
                                    <AlertTriangle
                                      className={cn(
                                        "h-3 w-3 shrink-0",
                                        hasHardError ? "text-[#DC4545]" : "text-[#E9A23B]"
                                      )}
                                    />
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground tabular-nums mt-0.5">
                                  <span>
                                    {s.start_time}–{s.end_time}
                                  </span>
                                  <span className="font-sans truncate max-w-[85px]">
                                    {s.shift_type_name}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => onCreateTeamShift(iso, team.id)}
                              className="flex w-full items-center justify-center rounded border border-dashed border-transparent py-1 text-muted-foreground/40 opacity-0 group-hover:opacity-100 hover:border-[#2878D0] hover:bg-[#2878D0]/5 hover:text-[#2878D0] transition-all"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
