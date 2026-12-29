import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Edit2, Plus } from "lucide-react";
import type { AvailabilityType, Personnel, PersonnelAvailability } from "@/types";
import {
  addDays,
  cn,
  DAY_NAMES_SHORT_RO,
  formatDateRO,
  getInitials,
  getMondayOfWeek,
  toISODateLocal,
} from "@/lib/utils";
import { StatusBadge } from "@/components/shared/SharedWidgets";
import { Button } from "@/components/ui/button";

export interface AvailabilityTypeMeta {
  short: string;
  label: string;
  color: string;
  softBg: string;
  text: string;
}

export const AVAILABILITY_TYPE_META: Record<AvailabilityType, AvailabilityTypeMeta> = {
  vacation: {
    short: "CO",
    label: "Concediu de odihnă",
    color: "#2878D0",
    softBg: "rgba(40, 120, 208, 0.14)",
    text: "#FFFFFF",
  },
  medical_leave: {
    short: "CM",
    label: "Concediu medical",
    color: "#DC4545",
    softBg: "rgba(220, 69, 69, 0.14)",
    text: "#FFFFFF",
  },
  parental_leave: {
    short: "CP",
    label: "Concediu maternal / paternal",
    color: "#0D9488",
    softBg: "rgba(13, 148, 136, 0.14)",
    text: "#FFFFFF",
  },
  training: {
    short: "CR",
    label: "Curs / Instruire",
    color: "#7C3AED",
    softBg: "rgba(124, 58, 237, 0.14)",
    text: "#FFFFFF",
  },
  detached: {
    short: "DT",
    label: "Detașat",
    color: "#D97706",
    softBg: "rgba(217, 119, 6, 0.15)",
    text: "#FFFFFF",
  },
  unavailable: {
    short: "IN",
    label: "Indisponibil temporar",
    color: "#64748B",
    softBg: "rgba(100, 116, 139, 0.16)",
    text: "#FFFFFF",
  },
  available: {
    short: "DP",
    label: "Disponibil",
    color: "#16A36A",
    softBg: "rgba(22, 163, 106, 0.14)",
    text: "#FFFFFF",
  },
};

export const STATUS_LABELS_RO: Record<string, string> = {
  approved: "Aprobat",
  pending: "În așteptare",
  rejected: "Respins",
};

const DAY_LETTERS_RO = ["D", "L", "M", "Mi", "J", "V", "S"];

export function countDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(`${endIso}T00:00:00`);
  const diff = Math.round((e.getTime() - s.getTime()) / 86400000);
  return Math.max(1, diff + 1);
}

function buildTooltip(av: PersonnelAvailability): string {
  const meta = AVAILABILITY_TYPE_META[av.availability_type];
  const days = countDaysInclusive(av.start_date, av.end_date);
  const parts = [
    `${av.personnel_name || "Personal"} — ${meta?.label || av.availability_type}`,
    `${formatDateRO(av.start_date)} – ${formatDateRO(av.end_date)} (${days} ${days === 1 ? "zi" : "zile"})`,
    `Status: ${STATUS_LABELS_RO[av.status] || av.status}`,
  ];
  if (av.reason) parts.push(`Motiv: ${av.reason}`);
  return parts.join("\n");
}

interface TimelineRowPerson {
  id: number;
  full_name: string;
  rank: string;
  team_name: string | null;
  team_color: string | null;
  photo_url: string | null;
  employment_status?: string;
}

interface AvailabilityPersonnelTimelineProps {
  monthAnchor: Date;
  personnel: Personnel[];
  records: PersonnelAvailability[];
  onlyWithRecords: boolean;
  canManage: boolean;
  onEdit: (av: PersonnelAvailability) => void;
  onCreateForDay: (personnelId: number, dateIso: string) => void;
}

interface PlacedBar {
  av: PersonnelAvailability;
  startIdx: number; // 0-based day index in month
  endIdx: number; // 0-based day index in month
  startsBefore: boolean;
  endsAfter: boolean;
  lane: number;
}

export function AvailabilityPersonnelTimeline({
  monthAnchor,
  personnel,
  records,
  onlyWithRecords,
  canManage,
  onEdit,
  onCreateForDay,
}: AvailabilityPersonnelTimelineProps) {
  const todayIso = toISODateLocal(new Date());
  const year = monthAnchor.getFullYear();
  const month = monthAnchor.getMonth();

  // Mobile 7-day window state synced around selected month
  const [mobileWeekStart, setMobileWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()));

  useEffect(() => {
    const now = new Date();
    if (monthAnchor.getFullYear() === now.getFullYear() && monthAnchor.getMonth() === now.getMonth()) {
      setMobileWeekStart(getMondayOfWeek(now));
    } else {
      setMobileWeekStart(getMondayOfWeek(new Date(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1)));
    }
  }, [monthAnchor]);

  const monthDays = useMemo(() => {
    const count = new Date(year, month + 1, 0).getDate();
    return Array.from({ length: count }, (_, idx) => {
      const d = new Date(year, month, idx + 1);
      const dow = d.getDay();
      return {
        date: d,
        dayNum: idx + 1,
        iso: toISODateLocal(d),
        dowLetter: DAY_LETTERS_RO[dow],
        isWeekend: dow === 0 || dow === 6,
        isToday: toISODateLocal(d) === todayIso,
      };
    });
  }, [year, month, todayIso]);

  const monthStartIso = monthDays[0].iso;
  const monthEndIso = monthDays[monthDays.length - 1].iso;
  const daysCount = monthDays.length;

  // Map records by personnel_id
  const recordsByPerson = useMemo(() => {
    const map = new Map<number, PersonnelAvailability[]>();
    for (const r of records) {
      const list = map.get(r.personnel_id) || [];
      list.push(r);
      map.set(r.personnel_id, list);
    }
    return map;
  }, [records]);

  // Build visible employee rows (using personnel list or fallback from records)
  const rows = useMemo(() => {
    const base: TimelineRowPerson[] =
      personnel.length > 0
        ? personnel.map((p) => ({
            id: p.id,
            full_name: p.full_name,
            rank: p.rank,
            team_name: p.team_name,
            team_color: p.team_color,
            photo_url: p.photo_url,
            employment_status: p.employment_status,
          }))
        : Array.from(recordsByPerson.entries()).map(([pid, list]) => ({
            id: pid,
            full_name: list[0]?.personnel_name || `Personal #${pid}`,
            rank: list[0]?.personnel_rank || "",
            team_name: list[0]?.team_name || null,
            team_color: null,
            photo_url: null,
          }));

    return base
      .map((person) => {
        const allPersonRecs = recordsByPerson.get(person.id) || [];
        const monthRecs = allPersonRecs
          .filter((r) => r.end_date >= monthStartIso && r.start_date <= monthEndIso)
          .sort((a, b) => a.start_date.localeCompare(b.start_date));

        // Place bars into non-overlapping lanes
        const laneEnds: number[] = [];
        const bars: PlacedBar[] = [];
        const absentDaySet = new Set<number>();

        for (const av of monthRecs) {
          const startsBefore = av.start_date < monthStartIso;
          const endsAfter = av.end_date > monthEndIso;
          const clampedStart = startsBefore ? monthStartIso : av.start_date;
          const clampedEnd = endsAfter ? monthEndIso : av.end_date;
          const startIdx = Number(clampedStart.slice(8, 10)) - 1;
          const endIdx = Number(clampedEnd.slice(8, 10)) - 1;

          let lane = laneEnds.findIndex((lastEnd) => lastEnd < startIdx);
          if (lane === -1) {
            lane = laneEnds.length;
            laneEnds.push(endIdx);
          } else {
            laneEnds[lane] = endIdx;
          }

          bars.push({ av, startIdx, endIdx, startsBefore, endsAfter, lane });

          if (av.status !== "rejected" && av.availability_type !== "available") {
            for (let i = startIdx; i <= endIdx; i++) absentDaySet.add(i);
          }
        }

        return {
          person,
          allPersonRecs,
          bars,
          laneCount: Math.max(1, laneEnds.length),
          absentDaysInMonth: absentDaySet.size,
        };
      })
      .filter((row) => {
        if (onlyWithRecords) return row.bars.length > 0;
        if (row.person.employment_status === "inactive" && row.bars.length === 0) return false;
        return true;
      });
  }, [personnel, recordsByPerson, monthStartIso, monthEndIso, onlyWithRecords]);

  // Daily absentee totals across displayed rows
  const dailyAbsentCounts = useMemo(() => {
    const counts = new Array<number>(daysCount).fill(0);
    for (const row of rows) {
      const seen = new Set<number>();
      for (const b of row.bars) {
        if (b.av.status === "rejected" || b.av.availability_type === "available") continue;
        for (let i = b.startIdx; i <= b.endIdx; i++) {
          if (!seen.has(i)) {
            seen.add(i);
            counts[i] += 1;
          }
        }
      }
    }
    return counts;
  }, [rows, daysCount]);

  // Mobile 7-day dates
  const mobileDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(mobileWeekStart, i);
        const iso = toISODateLocal(d);
        return {
          date: d,
          iso,
          dayNum: d.getDate(),
          dayShort: DAY_NAMES_SHORT_RO[i],
          isWeekend: i >= 5,
          isToday: iso === todayIso,
        };
      }),
    [mobileWeekStart, todayIso]
  );

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
        {onlyWithRecords
          ? "Nu există angajați cu concedii sau indisponibilități în luna selectată."
          : "Nu există angajați care să corespundă filtrelor selectate."}
      </div>
    );
  }

  return (
    <>
      {/* ===== MOBILE VIEW (< md): 7-Day Week Navigator + Full-Width Employee Strip Cards ===== */}
      <div className="md:hidden space-y-3">
        <div className="flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 shadow-sm">
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMobileWeekStart((d) => addDays(d, -7))}
            aria-label="Săptămâna anterioară"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="text-center min-w-0">
            <div className="text-xs font-bold tabular-nums">
              {formatDateRO(mobileDays[0].iso)} – {formatDateRO(mobileDays[6].iso)}
            </div>
            <button
              type="button"
              onClick={() => setMobileWeekStart(getMondayOfWeek(new Date()))}
              className="text-[11px] font-medium text-[#2878D0] hover:underline"
            >
              Săptămâna curentă
            </button>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMobileWeekStart((d) => addDays(d, 7))}
            aria-label="Săptămâna următoare"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-2.5">
          {rows.map(({ person, allPersonRecs, absentDaysInMonth }) => (
            <div key={person.id} className="rounded-xl border bg-card p-3 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Link to={`/personnel/${person.id}`} className="flex items-center gap-2.5 min-w-0">
                  {person.photo_url ? (
                    <img
                      src={person.photo_url}
                      alt={person.full_name}
                      className="h-8 w-8 rounded-full object-cover border shrink-0"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[11px] font-bold text-white dark:bg-[#2878D0]">
                      {getInitials(person.full_name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{person.full_name}</div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                      {person.team_color && (
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: person.team_color }}
                        />
                      )}
                      <span className="truncate">
                        {person.team_name || person.rank || "Fără echipă"}
                      </span>
                    </div>
                  </div>
                </Link>
                {absentDaysInMonth > 0 && (
                  <span className="shrink-0 rounded-full bg-[#2878D0]/12 px-2 py-0.5 text-[11px] font-semibold text-[#2878D0] tabular-nums">
                    {absentDaysInMonth}z / lună
                  </span>
                )}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {mobileDays.map((day) => {
                  const rec = allPersonRecs.find(
                    (r) => r.start_date <= day.iso && r.end_date >= day.iso
                  );
                  const meta = rec ? AVAILABILITY_TYPE_META[rec.availability_type] : null;
                  const isPending = rec?.status === "pending";
                  const isRejected = rec?.status === "rejected";

                  return (
                    <button
                      key={day.iso}
                      type="button"
                      onClick={() => {
                        if (rec) onEdit(rec);
                        else if (canManage) onCreateForDay(person.id, day.iso);
                      }}
                      title={rec ? buildTooltip(rec) : `Adaugă disponibilitate (${formatDateRO(day.iso)})`}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-lg py-1.5 min-h-[48px] border text-center transition-all",
                        !rec &&
                          (day.isToday
                            ? "border-[#2878D0]/50 bg-[#2878D0]/10"
                            : day.isWeekend
                            ? "border-border/60 bg-muted/40"
                            : "border-border/60 bg-background hover:border-[#2878D0]/40"),
                        rec && isPending && "border-dashed",
                        rec && isRejected && "opacity-45 line-through"
                      )}
                      style={
                        rec && meta
                          ? isPending
                            ? {
                                backgroundColor: meta.softBg,
                                borderColor: meta.color,
                                color: meta.color,
                              }
                            : {
                                backgroundColor: meta.color,
                                borderColor: meta.color,
                                color: meta.text,
                              }
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          "text-[9px] font-semibold uppercase leading-none",
                          !rec && "text-muted-foreground"
                        )}
                      >
                        {day.dayShort}
                      </span>
                      <span className="font-mono text-[11px] font-bold leading-tight tabular-nums">
                        {day.dayNum}
                      </span>
                      <span className="text-[9px] font-bold leading-none mt-0.5">
                        {meta ? meta.short : "·"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ===== DESKTOP & TABLET VIEW (md+): Full-Width Monthly Employee Timeline Matrix ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[980px]">
            {/* Header Row */}
            <div className="flex border-b bg-muted/50">
              <div className="sticky left-0 z-20 flex w-[235px] shrink-0 items-center justify-between border-r bg-muted/95 backdrop-blur-sm px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <span>Personal ({rows.length})</span>
                <span className="text-[10px] font-medium normal-case">Zile abs.</span>
              </div>
              <div
                className="grid flex-1"
                style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(28px, 1fr))` }}
              >
                {monthDays.map((d) => (
                  <div
                    key={d.iso}
                    className={cn(
                      "flex flex-col items-center justify-center border-r last:border-r-0 py-1.5 text-center select-none",
                      d.isWeekend && "bg-muted/70 text-muted-foreground",
                      d.isToday &&
                        "bg-[#2878D0]/15 text-[#2878D0] ring-1 ring-inset ring-[#2878D0]/40"
                    )}
                  >
                    <span className="text-[9px] font-semibold uppercase leading-none opacity-80">
                      {d.dowLetter}
                    </span>
                    <span className="mt-0.5 font-mono text-[11px] font-bold tabular-nums leading-none">
                      {d.dayNum}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Employee Rows */}
            <div className="divide-y">
              {rows.map(({ person, bars, laneCount, absentDaysInMonth }) => {
                const rowHeight = Math.max(48, laneCount * 28 + 14);
                return (
                  <div
                    key={person.id}
                    className="flex group hover:bg-muted/20 transition-colors"
                    style={{ minHeight: `${rowHeight}px` }}
                  >
                    {/* Sticky Left Employee Info */}
                    <div className="sticky left-0 z-10 flex w-[235px] shrink-0 items-center justify-between gap-2 border-r bg-card group-hover:bg-muted/20 px-3 py-1.5 transition-colors">
                      <Link
                        to={`/personnel/${person.id}`}
                        className="flex items-center gap-2.5 min-w-0 group/link"
                      >
                        {person.photo_url ? (
                          <img
                            src={person.photo_url}
                            alt={person.full_name}
                            className="h-7 w-7 rounded-full object-cover border shrink-0"
                          />
                        ) : (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                            {getInitials(person.full_name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate group-hover/link:text-[#2878D0] transition-colors">
                            {person.full_name}
                          </div>
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground truncate">
                            {person.team_color && (
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: person.team_color }}
                              />
                            )}
                            <span className="truncate">{person.team_name || person.rank}</span>
                          </div>
                        </div>
                      </Link>
                      {absentDaysInMonth > 0 ? (
                        <span className="shrink-0 rounded-md bg-[#2878D0]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2878D0] tabular-nums">
                          {absentDaysInMonth}z
                        </span>
                      ) : (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/50">
                          —
                        </span>
                      )}
                    </div>

                    {/* Right Days Grid + Overlaid Continuous Span Bars */}
                    <div className="relative flex-1">
                      {/* Clickable Day Cells Background */}
                      <div
                        className="grid h-full"
                        style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(28px, 1fr))` }}
                      >
                        {monthDays.map((d) => (
                          <button
                            key={d.iso}
                            type="button"
                            disabled={!canManage}
                            onClick={() => canManage && onCreateForDay(person.id, d.iso)}
                            title={
                              canManage
                                ? `${person.full_name} · Click pentru a adăuga concediu/disponibilitate pe ${formatDateRO(d.iso)}`
                                : formatDateRO(d.iso)
                            }
                            className={cn(
                              "h-full border-r last:border-r-0 transition-colors flex items-center justify-center group/cell",
                              d.isWeekend && "bg-muted/30",
                              d.isToday && "bg-[#2878D0]/[0.06]",
                              canManage && "hover:bg-[#2878D0]/15 cursor-pointer"
                            )}
                          >
                            {canManage && (
                              <Plus className="h-3 w-3 text-[#2878D0] opacity-0 group-hover/cell:opacity-70 transition-opacity" />
                            )}
                          </button>
                        ))}
                      </div>

                      {/* Continuous Span Bars */}
                      <div className="pointer-events-none absolute inset-0">
                        {bars.map(({ av, startIdx, endIdx, startsBefore, endsAfter, lane }) => {
                          const meta = AVAILABILITY_TYPE_META[av.availability_type];
                          const spanDays = endIdx - startIdx + 1;
                          const totalDays = countDaysInclusive(av.start_date, av.end_date);
                          const leftPct = (startIdx / daysCount) * 100;
                          const widthPct = (spanDays / daysCount) * 100;
                          const topPx =
                            laneCount === 1
                              ? Math.round((rowHeight - 26) / 2)
                              : 7 + lane * 28;
                          const isPending = av.status === "pending";
                          const isRejected = av.status === "rejected";

                          const barLabel =
                            spanDays >= 5
                              ? `${meta.label} (${totalDays}z)`
                              : spanDays >= 3
                              ? `${meta.short} · ${totalDays}z`
                              : meta.short;

                          return (
                            <button
                              key={av.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEdit(av);
                              }}
                              title={buildTooltip(av)}
                              style={{
                                left: `calc(${leftPct}% + ${startsBefore ? 0 : 2}px)`,
                                width: `calc(${widthPct}% - ${(startsBefore ? 0 : 2) + (endsAfter ? 0 : 2)}px)`,
                                top: `${topPx}px`,
                                height: "26px",
                                ...(isPending
                                  ? {
                                      backgroundColor: meta.softBg,
                                      borderColor: meta.color,
                                      color: meta.color,
                                    }
                                  : {
                                      backgroundColor: meta.color,
                                      borderColor: meta.color,
                                      color: meta.text,
                                    }),
                              }}
                              className={cn(
                                "pointer-events-auto absolute z-[5] flex items-center justify-center px-1.5 text-[10px] font-bold tracking-tight truncate shadow-sm transition-all hover:brightness-110 hover:z-10 border",
                                startsBefore ? "rounded-l-none border-l-0" : "rounded-l-md",
                                endsAfter ? "rounded-r-none border-r-0" : "rounded-r-md",
                                isPending && "border-dashed border-[1.5px]",
                                isRejected && "opacity-45 line-through"
                              )}
                            >
                              <span className="truncate">
                                {barLabel}
                                {isPending && spanDays >= 4 ? " · în așteptare" : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Daily Absentee Summary */}
            <div className="flex border-t-2 bg-muted/40">
              <div className="sticky left-0 z-20 flex w-[235px] shrink-0 items-center justify-between border-r bg-muted/95 backdrop-blur-sm px-3.5 py-2 text-[11px] font-bold text-muted-foreground">
                <span>Total absenți / zi</span>
              </div>
              <div
                className="grid flex-1"
                style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(28px, 1fr))` }}
              >
                {monthDays.map((d, idx) => {
                  const cnt = dailyAbsentCounts[idx];
                  return (
                    <div
                      key={d.iso}
                      className={cn(
                        "flex items-center justify-center border-r last:border-r-0 py-2 font-mono text-[11px] font-bold tabular-nums",
                        d.isWeekend && "bg-muted/60",
                        d.isToday && "bg-[#2878D0]/12"
                      )}
                      title={`${formatDateRO(d.iso)}: ${cnt} ${cnt === 1 ? "persoană absentă" : "persoane absente"}`}
                    >
                      {cnt === 0 ? (
                        <span className="text-muted-foreground/40">·</span>
                      ) : (
                        <span
                          className={cn(
                            "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px]",
                            cnt >= 4
                              ? "bg-[#DC4545]/15 text-[#DC4545]"
                              : cnt >= 2
                              ? "bg-[#E9A23B]/20 text-[#B45309] dark:text-[#E9A23B]"
                              : "bg-[#2878D0]/15 text-[#2878D0]"
                          )}
                        >
                          {cnt}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

interface AvailabilityMonthGridProps {
  monthAnchor: Date;
  records: PersonnelAvailability[];
  canManage: boolean;
  onEdit: (av: PersonnelAvailability) => void;
  onCreateOnDate: (dateIso: string) => void;
}

export function AvailabilityMonthGrid({
  monthAnchor,
  records,
  canManage,
  onEdit,
  onCreateOnDate,
}: AvailabilityMonthGridProps) {
  const todayIso = toISODateLocal(new Date());
  const currentMonth = monthAnchor.getMonth();
  const [mobileSelectedIso, setMobileSelectedIso] = useState<string>(() => todayIso);
  const [expandedDayIso, setExpandedDayIso] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    if (monthAnchor.getFullYear() === now.getFullYear() && monthAnchor.getMonth() === now.getMonth()) {
      setMobileSelectedIso(todayIso);
    } else {
      setMobileSelectedIso(toISODateLocal(new Date(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1)));
    }
    setExpandedDayIso(null);
  }, [monthAnchor, todayIso]);

  const calendarDays = useMemo(() => {
    const first = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1);
    const last = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + 1, 0);
    const gridStart = getMondayOfWeek(first);
    const days: Date[] = [];
    let cur = gridStart;
    while (cur <= last || days.length % 7 !== 0) {
      days.push(cur);
      cur = addDays(cur, 1);
    }
    return days;
  }, [monthAnchor]);

  const recordsByDay = useMemo(() => {
    const map = new Map<string, PersonnelAvailability[]>();
    if (calendarDays.length === 0) return map;
    const gridStartIso = toISODateLocal(calendarDays[0]);
    const gridEndIso = toISODateLocal(calendarDays[calendarDays.length - 1]);

    for (const av of records) {
      if (av.end_date < gridStartIso || av.start_date > gridEndIso) continue;
      for (const d of calendarDays) {
        const iso = toISODateLocal(d);
        if (av.start_date <= iso && av.end_date >= iso) {
          const list = map.get(iso) || [];
          list.push(av);
          map.set(iso, list);
        }
      }
    }
    return map;
  }, [records, calendarDays]);

  const mobileDayRecords = recordsByDay.get(mobileSelectedIso) || [];

  return (
    <>
      {/* ===== MOBILE VIEW (< md): Mini-Month + Selected Day Records ===== */}
      <div className="md:hidden space-y-3">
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
              const list = recordsByDay.get(iso) || [];

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setMobileSelectedIso(iso)}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-lg py-1.5 min-h-[48px] transition-all",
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
                    <div className="mt-1 flex items-center gap-0.5">
                      {list.slice(0, 3).map((av) => (
                        <span
                          key={av.id}
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: isSelected
                              ? "#FFFFFF"
                              : AVAILABILITY_TYPE_META[av.availability_type].color,
                          }}
                        />
                      ))}
                      {list.length > 3 && (
                        <span className="text-[8px] font-bold leading-none">
                          +{list.length - 3}
                        </span>
                      )}
                    </div>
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
                {mobileDayRecords.length}{" "}
                {mobileDayRecords.length === 1 ? "înregistrare" : "înregistrări"}
              </div>
            </div>
            {canManage && (
              <Button size="sm" variant="accent" onClick={() => onCreateOnDate(mobileSelectedIso)}>
                <Plus className="h-3.5 w-3.5" /> Adaugă
              </Button>
            )}
          </div>

          {mobileDayRecords.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Tot personalul este disponibil în această zi.
            </div>
          ) : (
            <div className="space-y-2">
              {mobileDayRecords.map((av) => {
                const meta = AVAILABILITY_TYPE_META[av.availability_type];
                return (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => onEdit(av)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border p-2.5 text-left hover:bg-muted/40 transition-colors"
                    style={{ borderLeftWidth: "4px", borderLeftColor: meta.color }}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{av.personnel_name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {meta.label} · {formatDateRO(av.start_date)} – {formatDateRO(av.end_date)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusBadge status={av.status} />
                      <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===== DESKTOP & TABLET VIEW (md+): Full-Width 7-Column Month Calendar Grid ===== */}
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="grid grid-cols-7 border-b bg-muted/50">
          {DAY_NAMES_SHORT_RO.map((name, idx) => (
            <div
              key={name}
              className={cn(
                "px-3 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-muted-foreground border-r last:border-r-0",
                idx >= 5 && "bg-muted/70"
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
            const isWeekend = d.getDay() === 0 || d.getDay() === 6;
            const list = recordsByDay.get(iso) || [];
            const isExpanded = expandedDayIso === iso;
            const visibleList = isExpanded ? list : list.slice(0, 4);

            return (
              <div
                key={iso}
                className={cn(
                  "min-h-[124px] p-2 flex flex-col gap-1.5 group transition-colors",
                  !inMonth && "bg-muted/30 opacity-55",
                  inMonth && isWeekend && "bg-muted/20",
                  isToday && "bg-[#2878D0]/[0.06] ring-1 ring-inset ring-[#2878D0]/30"
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={cn(
                      "inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 font-mono text-xs font-bold tabular-nums",
                      isToday
                        ? "bg-[#2878D0] text-white"
                        : "text-foreground"
                    )}
                  >
                    {d.getDate()}
                  </span>

                  <div className="flex items-center gap-1">
                    {list.length > 0 && (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                        {list.length}
                      </span>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onCreateOnDate(iso)}
                        title={`Adaugă concediu / indisponibilitate pe ${formatDateRO(iso)}`}
                        className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-[#2878D0]/15 hover:text-[#2878D0] transition-all"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1 flex-1">
                  {visibleList.map((av) => {
                    const meta = AVAILABILITY_TYPE_META[av.availability_type];
                    const isPending = av.status === "pending";
                    const isRejected = av.status === "rejected";

                    return (
                      <button
                        key={av.id}
                        type="button"
                        onClick={() => onEdit(av)}
                        title={buildTooltip(av)}
                        style={
                          isPending
                            ? {
                                backgroundColor: meta.softBg,
                                borderColor: meta.color,
                                color: meta.color,
                              }
                            : {
                                backgroundColor: meta.color,
                                borderColor: meta.color,
                                color: meta.text,
                              }
                        }
                        className={cn(
                          "flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px] font-medium border truncate transition-all hover:brightness-110",
                          isPending && "border-dashed",
                          isRejected && "opacity-45 line-through"
                        )}
                      >
                        <span className="shrink-0 font-mono text-[9px] font-bold uppercase opacity-90">
                          {meta.short}
                        </span>
                        <span className="truncate">{av.personnel_name}</span>
                      </button>
                    );
                  })}

                  {list.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setExpandedDayIso(isExpanded ? null : iso)}
                      className="w-full text-left px-1 text-[10px] font-semibold text-[#2878D0] hover:underline"
                    >
                      {isExpanded ? "Restrânge" : `+${list.length - 4} mai mulți`}
                    </button>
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
