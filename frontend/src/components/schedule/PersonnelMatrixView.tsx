import React, { useEffect, useState } from "react";
import { AlertTriangle, Plus, UserX } from "lucide-react";
import type { Personnel, PersonnelAvailability, ScheduleConflict, Shift } from "@/types";
import { useI18n } from "@/i18n";
import { cn, DAY_NAMES_SHORT_RO, formatDateRO, getInitials, toISODateLocal } from "@/lib/utils";

interface PersonnelMatrixViewProps {
  weekDays: Date[];
  personnel: Personnel[];
  shifts: Shift[];
  availabilities: PersonnelAvailability[];
  conflictsByShiftId: Map<number, ScheduleConflict[]>;
  canEdit: boolean;
  onCreateCell: (dateIso: string, personnelId: number | null) => void;
  onEditShift: (shift: Shift) => void;
  onMoveShift: (shift: Shift, targetDate: string, targetPersonnelId: number | null) => void;
  onQuickAssignOfficer: (officerId: number, dateIso: string, unassignedShiftId?: number) => void;
}

export function PersonnelMatrixView({
  weekDays,
  personnel,
  shifts,
  availabilities,
  conflictsByShiftId,
  canEdit,
  onCreateCell,
  onEditShift,
  onMoveShift,
  onQuickAssignOfficer,
}: PersonnelMatrixViewProps) {
  const { t } = useI18n();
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

  const shiftsByPersonDay = new Map<string, Shift[]>();
  const unassignedByDay = new Map<string, Shift[]>();
  const personTotalHours = new Map<number, number>();

  for (const s of shifts) {
    if (s.status === "cancelled") continue;
    if (s.personnel_id === null) {
      const list = unassignedByDay.get(s.shift_date) || [];
      list.push(s);
      unassignedByDay.set(s.shift_date, list);
    } else {
      const key = `${s.personnel_id}_${s.shift_date}`;
      const list = shiftsByPersonDay.get(key) || [];
      list.push(s);
      shiftsByPersonDay.set(key, list);
      if (dayIsos.includes(s.shift_date)) {
        personTotalHours.set(
          s.personnel_id,
          (personTotalHours.get(s.personnel_id) || 0) + s.duration_hours
        );
      }
    }
  }

  const getUnavailability = (personId: number, dayIso: string) =>
    availabilities.find(
      (a) =>
        a.personnel_id === personId &&
        a.status === "approved" &&
        a.availability_type !== "available" &&
        a.start_date <= dayIso &&
        a.end_date >= dayIso
    );

  const handleDropOnCell = (e: React.DragEvent, dayIso: string, targetPersonId: number | null) => {
    e.preventDefault();
    if (!canEdit) return;
    const shiftPayload = e.dataTransfer.getData("application/x-psm-shift");
    if (shiftPayload) {
      const shiftObj = JSON.parse(shiftPayload) as Shift;
      if (shiftObj.shift_date === dayIso && shiftObj.personnel_id === targetPersonId) return;
      onMoveShift(shiftObj, dayIso, targetPersonId);
      return;
    }
    const officerPayload = e.dataTransfer.getData("application/x-psm-officer");
    if (officerPayload) {
      const officerId = Number(officerPayload);
      if (!Number.isNaN(officerId)) {
        onQuickAssignOfficer(officerId, dayIso);
      }
    }
  };

  const mobileUnassigned = unassignedByDay.get(mobileDayIso) || [];

  return (
    <>
      {/* ===== MOBILE VIEW (< md): 7-day strip + full-width cards per officer ===== */}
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

        {mobileUnassigned.length > 0 && (
          <div className="rounded-xl border border-dashed border-[#E9A23B] bg-[#E9A23B]/8 p-3 space-y-2">
            <div className="text-xs font-bold text-[#B45309] dark:text-[#FBBF24] flex items-center gap-1.5">
              <UserX className="h-4 w-4" /> Ture nealocate pe {formatDateRO(mobileDayIso)}
            </div>
            {mobileUnassigned.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onEditShift(s)}
                style={{ borderLeftColor: s.shift_type_color }}
                className="w-full text-left rounded-lg border border-l-[4px] bg-card p-2.5 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold">{s.shift_type_name}</div>
                  <div className="text-muted-foreground">{s.team_name || s.location || "Nealocată"}</div>
                </div>
                <span className="font-mono font-bold tabular-nums">
                  {s.start_time}–{s.end_time}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {personnel.map((person) => {
            const list = shiftsByPersonDay.get(`${person.id}_${mobileDayIso}`) || [];
            const unav = getUnavailability(person.id, mobileDayIso);
            const totalH = Math.round((personTotalHours.get(person.id) || 0) * 10) / 10;

            return (
              <div key={person.id} className="rounded-xl border bg-card p-3 shadow-sm space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                      {getInitials(person.full_name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{person.full_name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {person.team_name || person.rank} ·{" "}
                        <span className={cn("font-mono font-semibold", totalH > 48 && "text-[#DC4545]")}>
                          {totalH}h/săpt.
                        </span>
                      </div>
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onCreateCell(mobileDayIso, person.id)}
                      className="rounded-md border p-1.5 text-muted-foreground hover:border-[#2878D0] hover:text-[#2878D0]"
                      title="Adaugă tură"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {unav && (
                  <div className="rounded-md bg-[#E9A23B]/15 px-2.5 py-1.5 text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
                    {t.availability[unav.availability_type] || unav.availability_type}
                  </div>
                )}

                {list.length === 0 ? (
                  !unav && (
                    <div className="text-[11px] text-muted-foreground">
                      Liber pe {formatDateRO(mobileDayIso)}
                    </div>
                  )
                ) : (
                  <div className="space-y-1.5">
                    {list.map((s) => {
                      const issues = conflictsByShiftId.get(s.id) || [];
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onEditShift(s)}
                          style={{ borderLeftColor: s.shift_type_color }}
                          className="w-full text-left rounded-lg border border-l-[4px] bg-background p-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold flex items-center gap-1.5">
                              <span>{s.shift_type_name}</span>
                              {issues.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-[#E9A23B]" />}
                            </div>
                            {s.location && (
                              <div className="text-[11px] text-muted-foreground truncate">{s.location}</div>
                            )}
                          </div>
                          <span className="font-mono font-bold tabular-nums shrink-0">
                            {s.start_time}–{s.end_time}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ===== TABLET / DESKTOP VIEW (>= md): Full-width Personnel Matrix ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden w-full">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse table-fixed text-xs">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="sticky left-0 z-20 w-[200px] lg:w-[240px] bg-muted/95 backdrop-blur px-3.5 py-3 text-left font-semibold uppercase tracking-wider text-muted-foreground border-r">
                  Personal / Ore Săpt.
                </th>
                {weekDays.map((d, idx) => {
                  const iso = dayIsos[idx];
                  const isToday = iso === todayIso;
                  return (
                    <th
                      key={iso}
                      className={cn(
                        "px-2.5 py-2.5 text-center font-semibold border-r last:border-r-0",
                        isToday && "bg-[#2878D0]/10 text-[#2878D0]"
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
              <tr className="bg-[#E9A23B]/[0.06]">
                <td className="sticky left-0 z-10 bg-[#FEF8EE] dark:bg-[#231E15] px-3.5 py-2.5 border-r font-semibold">
                  <div className="flex items-center gap-2 text-[#B45309] dark:text-[#FBBF24]">
                    <UserX className="h-4 w-4 shrink-0" />
                    <span>Ture nealocate</span>
                  </div>
                  <p className="text-[10px] font-normal text-muted-foreground mt-0.5">
                    Trageți pe un polițist pentru alocare
                  </p>
                </td>
                {dayIsos.map((iso) => {
                  const list = unassignedByDay.get(iso) || [];
                  return (
                    <td
                      key={iso}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleDropOnCell(e, iso, null)}
                      className="p-2 align-top border-r last:border-r-0"
                    >
                      <div className="space-y-1.5 min-h-[44px]">
                        {list.map((s) => (
                          <div
                            key={s.id}
                            draggable={canEdit}
                            onDragStart={(e) =>
                              e.dataTransfer.setData("application/x-psm-shift", JSON.stringify(s))
                            }
                            onClick={() => onEditShift(s)}
                            style={{ borderLeftColor: s.shift_type_color }}
                            className="cursor-pointer rounded-md border border-dashed border-l-[4px] border-[#E9A23B] bg-card px-2 py-1.5 shadow-sm hover:shadow transition-all"
                          >
                            <div className="font-semibold truncate text-foreground">
                              {s.shift_type_name}
                            </div>
                            <div className="font-mono text-[10px] tabular-nums text-muted-foreground">
                              {s.start_time}–{s.end_time}
                            </div>
                            {s.team_name && (
                              <div className="text-[10px] text-muted-foreground truncate">{s.team_name}</div>
                            )}
                          </div>
                        ))}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onCreateCell(iso, null)}
                            className="flex w-full items-center justify-center rounded border border-dashed border-transparent py-1 text-muted-foreground/50 hover:border-border hover:text-foreground transition-colors"
                            title="Creează tură nealocată"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>

              {personnel.map((person) => {
                const totalH = Math.round((personTotalHours.get(person.id) || 0) * 10) / 10;
                return (
                  <tr key={person.id} className="hover:bg-muted/20">
                    <td className="sticky left-0 z-10 bg-card px-3.5 py-2.5 border-r">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                          {getInitials(person.full_name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate text-foreground">{person.full_name}</div>
                          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                            <span className="truncate">{person.team_name || person.rank}</span>
                            <span>·</span>
                            <span
                              className={cn(
                                "font-mono font-semibold tabular-nums",
                                totalH === 0
                                  ? "text-[#E9A23B]"
                                  : totalH > 48
                                  ? "text-[#DC4545]"
                                  : "text-foreground"
                              )}
                            >
                              {totalH}h
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {dayIsos.map((iso) => {
                      const cellShifts = shiftsByPersonDay.get(`${person.id}_${iso}`) || [];
                      const unav = getUnavailability(person.id, iso);
                      return (
                        <td
                          key={iso}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => handleDropOnCell(e, iso, person.id)}
                          className={cn(
                            "p-2 align-top border-r last:border-r-0 group relative",
                            iso === todayIso && "bg-[#2878D0]/[0.04]",
                            unav && "bg-[#E9A23B]/10"
                          )}
                        >
                          {unav && (
                            <div className="mb-1.5 rounded bg-[#E9A23B]/20 px-2 py-1 text-[10px] font-medium text-[#92400E] dark:text-[#FBBF24] truncate">
                              {t.availability[unav.availability_type] || unav.availability_type}
                            </div>
                          )}
                          <div className="space-y-1.5">
                            {cellShifts.map((s) => {
                              const issues = conflictsByShiftId.get(s.id) || [];
                              const hasHardError = issues.some((i) => i.severity === "error");
                              const tooltip = [
                                `${s.shift_type_name} (${s.start_time}–${s.end_time})`,
                                s.location ? `Locație: ${s.location}` : "",
                                issues.length ? `\nAlerte:\n${issues.map((i) => `• ${i.message}`).join("\n")}` : "",
                              ]
                                .filter(Boolean)
                                .join("\n");

                              return (
                                <div
                                  key={s.id}
                                  draggable={canEdit}
                                  onDragStart={(e) =>
                                    e.dataTransfer.setData("application/x-psm-shift", JSON.stringify(s))
                                  }
                                  onClick={() => onEditShift(s)}
                                  title={tooltip}
                                  style={{ borderLeftColor: s.shift_type_color }}
                                  className={cn(
                                    "cursor-pointer rounded-md border border-l-[4px] bg-background px-2 py-1.5 transition-all hover:shadow-md hover:border-[#2878D0]/60",
                                    s.status === "draft" && "border-dashed opacity-90",
                                    hasHardError && "ring-1 ring-[#DC4545] border-[#DC4545]/60",
                                    !hasHardError && issues.length > 0 && "ring-1 ring-[#E9A23B] border-[#E9A23B]/60"
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-mono text-[11px] font-bold tabular-nums text-foreground">
                                      {s.start_time}–{s.end_time}
                                      {s.crosses_midnight ? " (+1)" : ""}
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
                                  <div className="text-[11px] font-medium text-muted-foreground truncate">
                                    {s.shift_type_name}
                                  </div>
                                  {s.location && (
                                    <div className="text-[10px] text-muted-foreground/80 truncate">
                                      {s.location}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onCreateCell(iso, person.id)}
                                className="flex w-full items-center justify-center rounded border border-dashed border-transparent py-1 text-muted-foreground/40 opacity-0 group-hover:opacity-100 hover:border-[#2878D0] hover:bg-[#2878D0]/5 hover:text-[#2878D0] transition-all"
                                title={`Adaugă tură pentru ${person.full_name}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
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
        {personnel.length === 0 && (
          <div className="p-8 text-center text-xs text-muted-foreground">
            Nu există personal activ care să corespundă filtrelor curente.
          </div>
        )}
      </div>
    </>
  );
}
