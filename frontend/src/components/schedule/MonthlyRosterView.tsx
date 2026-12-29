import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Columns3, GripVertical, Plus, Printer, Tags, Trash2, Users } from "lucide-react";
import type { Personnel, PersonnelAvailability, Shift, ShiftType } from "@/types";
import { cn, DAY_NAMES_SHORT_RO, formatDateRO, toISODateLocal } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ShiftLabelManagerModal } from "@/components/schedule/ShiftLabelManagerModal";
import { useI18n } from "@/i18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface MonthlyRosterViewProps {
  anchorDate: Date;
  personnel: Personnel[];
  shifts: Shift[];
  availabilities: PersonnelAvailability[];
  shiftTypes: ShiftType[];
  canCreate: boolean;
  canEdit: boolean;
  canExport: boolean;
  canManageLabels: boolean;
  exporting: boolean;
  onNavigateMonth: (direction: -1 | 1) => void;
  onExportPdf: (columnPreferences: RosterColumnPreferences) => void;
  onLabelCreated: () => void;
  onAssign: (dateIso: string, personnelIds: number[], shiftTypeId: number) => void;
  onOpenShiftEditor: (dateIso: string, personnelId: number, shiftTypeId: number) => void;
  onEditShift: (shift: Shift) => void;
}

const DAY_COL_WIDTH = 40;
const ROSTER_COLUMNS_STORAGE_KEY = "propolis.monthly-roster.columns.v1";

type RosterMetric =
  | "plannedHours"
  | "normHours"
  | "weekendHours"
  | "weekdayHours"
  | "balanceHours"
  | "shiftCount"
  | "s1"
  | "s2"
  | "s3"
  | "coDays"
  | "cmDays"
  | "cpDays";

type RosterOperator = "+" | "-" | "*" | "/";

interface CustomRosterColumn {
  id: string;
  name: string;
  leftMetric: RosterMetric;
  operator: RosterOperator;
  rightMetric: RosterMetric;
}

interface RosterColumnPreferences {
  visibleColumnIds: string[];
  customColumns: CustomRosterColumn[];
}

const OPTIONAL_ROSTER_COLUMNS = [
  { id: "rank", label: "Grad / funcție", width: 116 },
  { id: "s1", label: "Total S1", width: 42 },
  { id: "s2", label: "Total S2", width: 42 },
  { id: "s3", label: "Total S3", width: 42 },
  { id: "norm", label: "Normă lunară", width: 78 },
  { id: "planned", label: "Planificate / total lună", width: 112 },
  { id: "weekend", label: "Weekend / total lună", width: 112 },
] as const;

const DEFAULT_ROSTER_COLUMN_PREFERENCES: RosterColumnPreferences = {
  visibleColumnIds: ["s1", "s2", "s3", "norm", "planned", "weekend"],
  customColumns: [],
};

const ROSTER_METRICS: { id: RosterMetric; label: string }[] = [
  { id: "plannedHours", label: "Ore planificate" },
  { id: "normHours", label: "Normă lunară" },
  { id: "weekendHours", label: "Ore weekend" },
  { id: "weekdayHours", label: "Ore lucrate L–V" },
  { id: "balanceHours", label: "Diferență față de normă" },
  { id: "shiftCount", label: "Număr ture" },
  { id: "s1", label: "Total S1" },
  { id: "s2", label: "Total S2" },
  { id: "s3", label: "Total S3" },
  { id: "coDays", label: "Zile CO" },
  { id: "cmDays", label: "Zile CM" },
  { id: "cpDays", label: "Zile CP" },
];

const ROSTER_OPERATORS: { id: RosterOperator; label: string }[] = [
  { id: "+", label: "Adună (+)" },
  { id: "-", label: "Scade (−)" },
  { id: "*", label: "Înmulțește (×)" },
  { id: "/", label: "Împarte (÷)" },
];

function isRosterMetric(value: unknown): value is RosterMetric {
  return typeof value === "string" && ROSTER_METRICS.some((metric) => metric.id === value);
}

function isRosterOperator(value: unknown): value is RosterOperator {
  return typeof value === "string" && ROSTER_OPERATORS.some((operator) => operator.id === value);
}

function loadRosterColumnPreferences(): RosterColumnPreferences {
  if (typeof window === "undefined") return DEFAULT_ROSTER_COLUMN_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(ROSTER_COLUMNS_STORAGE_KEY);
    if (!raw) return DEFAULT_ROSTER_COLUMN_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<RosterColumnPreferences>;
    const knownColumnIds = new Set<string>(OPTIONAL_ROSTER_COLUMNS.map((column) => column.id));
    const visibleColumnIds = Array.isArray(parsed.visibleColumnIds)
      ? parsed.visibleColumnIds.filter((id): id is string => typeof id === "string" && knownColumnIds.has(id))
      : DEFAULT_ROSTER_COLUMN_PREFERENCES.visibleColumnIds;
    const customColumns = Array.isArray(parsed.customColumns)
      ? parsed.customColumns.filter((column): column is CustomRosterColumn =>
          Boolean(
            column &&
              typeof column.id === "string" &&
              typeof column.name === "string" &&
              isRosterMetric(column.leftMetric) &&
              isRosterOperator(column.operator) &&
              isRosterMetric(column.rightMetric)
          )
        )
      : [];
    return { visibleColumnIds, customColumns };
  } catch {
    return DEFAULT_ROSTER_COLUMN_PREFERENCES;
  }
}

function evaluateCustomColumn(column: CustomRosterColumn, metrics: Record<RosterMetric, number>) {
  const left = metrics[column.leftMetric] || 0;
  const right = metrics[column.rightMetric] || 0;
  const result = column.operator === "+"
    ? left + right
    : column.operator === "-"
    ? left - right
    : column.operator === "*"
    ? left * right
    : right === 0
    ? 0
    : left / right;
  return Number.isFinite(result) ? result : 0;
}

function formatRosterMetric(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function shortShiftCode(code: string) {
  const known: Record<string, string> = {
    MORNING: "S1",
    AFTERNOON: "S2",
    NIGHT: "S3",
    STANDARD: "STD",
    SPECIAL: "SP",
    CUSTOM: "C",
  };
  return known[code] || code.slice(0, 4);
}

function weekendHoursForShift(shift: Shift) {
  const [year, month, day] = shift.shift_date.split("-").map(Number);
  const [startHour, startMinute] = shift.start_time.split(":").map(Number);
  const [endHour, endMinute] = shift.end_time.split(":").map(Number);
  const start = Date.UTC(year, month - 1, day, startHour, startMinute);
  let end = Date.UTC(year, month - 1, day, endHour, endMinute);
  if (end <= start) end += 24 * 60 * 60 * 1000;

  let cursor = start;
  let weekendMilliseconds = 0;
  while (cursor < end) {
    const current = new Date(cursor);
    const nextMidnight = Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() + 1);
    const segmentEnd = Math.min(end, nextMidnight);
    const dayOfWeek = current.getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) weekendMilliseconds += segmentEnd - cursor;
    cursor = segmentEnd;
  }
  return Math.round((weekendMilliseconds / (60 * 60 * 1000)) * 10) / 10;
}

function colorWash(color: string) {
  return { backgroundColor: `${color}20`, color };
}

export function MonthlyRosterView({
  anchorDate,
  personnel,
  shifts,
  availabilities,
  shiftTypes,
  canCreate,
  canEdit,
  canExport,
  canManageLabels,
  exporting,
  onNavigateMonth,
  onExportPdf,
  onLabelCreated,
  onAssign,
  onOpenShiftEditor,
  onEditShift,
}: MonthlyRosterViewProps) {
  const { t } = useI18n();
  const [selectedPersonnel, setSelectedPersonnel] = useState<Set<number>>(new Set());
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columnPreferences, setColumnPreferences] = useState<RosterColumnPreferences>(loadRosterColumnPreferences);
  const [customColumnName, setCustomColumnName] = useState("");
  const [customLeftMetric, setCustomLeftMetric] = useState<RosterMetric>("plannedHours");
  const [customOperator, setCustomOperator] = useState<RosterOperator>("+");
  const [customRightMetric, setCustomRightMetric] = useState<RosterMetric>("weekendHours");
  const [cellMenu, setCellMenu] = useState<{ dateIso: string; personnelId: number } | null>(null);
  const [draggedShiftTypeId, setDraggedShiftTypeId] = useState<number | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const days = useMemo(() => {
    const count = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0).getDate();
    return Array.from({ length: count }, (_, index) => new Date(anchorDate.getFullYear(), anchorDate.getMonth(), index + 1));
  }, [anchorDate.getFullYear(), anchorDate.getMonth()]);
  const dayIsos = useMemo(() => days.map(toISODateLocal), [days]);
  const anchorDateIso = toISODateLocal(anchorDate);
  const [selectedDate, setSelectedDate] = useState(() => dayIsos.includes(anchorDateIso) ? anchorDateIso : dayIsos[0] || "");
  const activeShiftTypes = useMemo(
    () => shiftTypes.filter((type) => type.is_active).sort((a, b) => a.sort_order - b.sort_order),
    [shiftTypes]
  );
  const availableShiftTypes = useMemo(
    () => activeShiftTypes.filter((type) => type.default_start_time && type.default_end_time),
    [activeShiftTypes]
  );
  const [selectedShiftTypeId, setSelectedShiftTypeId] = useState<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(ROSTER_COLUMNS_STORAGE_KEY, JSON.stringify(columnPreferences));
    } catch {
      // Keep the roster usable when browser storage is unavailable.
    }
  }, [columnPreferences]);

  const visibleColumnIds = useMemo(() => new Set(columnPreferences.visibleColumnIds), [columnPreferences.visibleColumnIds]);
  const rankVisible = visibleColumnIds.has("rank");
  const visibleSummaryColumns = useMemo(
    () => OPTIONAL_ROSTER_COLUMNS.filter((column) => column.id !== "rank" && visibleColumnIds.has(column.id)),
    [visibleColumnIds]
  );
  const identityColumnCount = rankVisible ? 3 : 2;

  const toggleRosterColumn = (id: string, visible: boolean) => {
    setColumnPreferences((current) => ({
      ...current,
      visibleColumnIds: visible
        ? Array.from(new Set([...current.visibleColumnIds, id]))
        : current.visibleColumnIds.filter((columnId) => columnId !== id),
    }));
  };

  const addCustomRosterColumn = () => {
    const name = customColumnName.trim();
    if (name.length < 2) return;
    const column: CustomRosterColumn = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      leftMetric: customLeftMetric,
      operator: customOperator,
      rightMetric: customRightMetric,
    };
    setColumnPreferences((current) => ({ ...current, customColumns: [...current.customColumns, column] }));
    setCustomColumnName("");
  };

  useEffect(() => {
    setSelectedDate(dayIsos.includes(anchorDateIso) ? anchorDateIso : dayIsos[0] || "");
  }, [anchorDateIso, dayIsos]);

  useEffect(() => {
    if (!availableShiftTypes.some((type) => type.id === selectedShiftTypeId)) {
      setSelectedShiftTypeId(availableShiftTypes[0]?.id ?? null);
    }
  }, [availableShiftTypes, selectedShiftTypeId]);

  useEffect(() => {
    const visibleIds = new Set(personnel.map((person) => person.id));
    setSelectedPersonnel((current) => new Set(Array.from(current).filter((id) => visibleIds.has(id))));
  }, [personnel]);

  const shiftsByPersonDay = useMemo(() => {
    const map = new Map<string, Shift[]>();
    for (const shift of shifts) {
      if (shift.status === "cancelled" || shift.personnel_id === null) continue;
      const key = `${shift.personnel_id}:${shift.shift_date}`;
      map.set(key, [...(map.get(key) || []), shift]);
    }
    return map;
  }, [shifts]);

  const shiftsByTypeDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const shift of shifts) {
      if (shift.status === "cancelled") continue;
      const key = `${shift.shift_type_id}:${shift.shift_date}`;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [shifts]);

  const personRosterTotals = useMemo(() => {
    const map = new Map<number, { S1: number; S2: number; S3: number; shiftCount: number; weekendHours: number }>();
    for (const shift of shifts) {
      if (shift.status === "cancelled" || shift.personnel_id === null) continue;
      const current = map.get(shift.personnel_id) || { S1: 0, S2: 0, S3: 0, shiftCount: 0, weekendHours: 0 };
      const code = shortShiftCode(shift.shift_type_code || "");
      if (code === "S1" || code === "S2" || code === "S3") current[code] += 1;
      current.shiftCount += 1;
      current.weekendHours += weekendHoursForShift(shift);
      map.set(shift.personnel_id, current);
    }
    return map;
  }, [shifts]);

  const availabilityByPersonDay = useMemo(() => {
    const map = new Map<string, PersonnelAvailability[]>();
    for (const availability of availabilities) {
      if (availability.status === "rejected" || availability.availability_type === "available") continue;
      for (const dateIso of dayIsos) {
        if (availability.start_date > dateIso || availability.end_date < dateIso) continue;
        const key = `${availability.personnel_id}:${dateIso}`;
        map.set(key, [...(map.get(key) || []), availability]);
      }
    }
    return map;
  }, [availabilities, dayIsos]);

  const leaveCountsByCodeDay = useMemo(() => {
    const marked = new Map<string, Set<number>>();
    const codeByType = { vacation: "CO", medical_leave: "CM", parental_leave: "CP" } as const;
    for (const availability of availabilities) {
      if (
        availability.status === "rejected" ||
        !(availability.availability_type in codeByType)
      ) continue;
      const code = codeByType[availability.availability_type as keyof typeof codeByType];
      for (const dateIso of dayIsos) {
        if (availability.start_date > dateIso || availability.end_date < dateIso) continue;
        const key = `${code}:${dateIso}`;
        const peopleForDay = marked.get(key) || new Set<number>();
        peopleForDay.add(availability.personnel_id);
        marked.set(key, peopleForDay);
      }
    }
    const counts = new Map<string, number>();
    for (const [key, ids] of marked) counts.set(key, ids.size);
    return counts;
  }, [availabilities, dayIsos]);

  const leaveDaysByPerson = useMemo(() => {
    const codeByType = { vacation: "coDays", medical_leave: "cmDays", parental_leave: "cpDays" } as const;
    const datesByPerson = new Map<number, Record<"coDays" | "cmDays" | "cpDays", Set<string>>>();
    for (const availability of availabilities) {
      if (availability.status === "rejected" || !(availability.availability_type in codeByType)) continue;
      const metricKey = codeByType[availability.availability_type as keyof typeof codeByType];
      const personDates = datesByPerson.get(availability.personnel_id) || {
        coDays: new Set<string>(),
        cmDays: new Set<string>(),
        cpDays: new Set<string>(),
      };
      for (const dateIso of dayIsos) {
        if (availability.start_date <= dateIso && availability.end_date >= dateIso) personDates[metricKey].add(dateIso);
      }
      datesByPerson.set(availability.personnel_id, personDates);
    }
    return new Map(Array.from(datesByPerson, ([personnelId, dateSets]) => [personnelId, {
      coDays: dateSets.coDays.size,
      cmDays: dateSets.cmDays.size,
      cpDays: dateSets.cpDays.size,
    }]));
  }, [availabilities, dayIsos]);

  const personHours = useMemo(() => {
    const map = new Map<number, number>();
    for (const shift of shifts) {
      if (shift.status === "cancelled" || shift.personnel_id === null) continue;
      map.set(shift.personnel_id, (map.get(shift.personnel_id) || 0) + shift.duration_hours);
    }
    return map;
  }, [shifts]);

  const weekdayNorm = useMemo(() => {
    const weekdays = days.filter((day) => day.getDay() !== 0 && day.getDay() !== 6).length;
    return weekdays * 8;
  }, [days]);

  const personNormHours = useMemo(() => {
    const leaveWeekdays = new Map<number, Set<string>>();
    for (const availability of availabilities) {
      if (
        availability.status !== "approved" ||
        !["vacation", "medical_leave", "parental_leave"].includes(availability.availability_type)
      ) continue;
      for (const day of days) {
        const iso = toISODateLocal(day);
        if (day.getDay() === 0 || day.getDay() === 6 || iso < availability.start_date || iso > availability.end_date) continue;
        const markedDays = leaveWeekdays.get(availability.personnel_id) || new Set<string>();
        markedDays.add(iso);
        leaveWeekdays.set(availability.personnel_id, markedDays);
      }
    }
    return new Map(personnel.map((person) => [
      person.id,
      Math.max(0, weekdayNorm - (leaveWeekdays.get(person.id)?.size || 0) * 8),
    ]));
  }, [availabilities, days, personnel, weekdayNorm]);

  const totalPlannedHours = personnel.reduce((total, person) => total + (personHours.get(person.id) || 0), 0);
  const totalNormHours = Array.from(personNormHours.values()).reduce((total, hours) => total + hours, 0);
  const totalS1 = personnel.reduce((total, person) => total + (personRosterTotals.get(person.id)?.S1 || 0), 0);
  const totalS2 = personnel.reduce((total, person) => total + (personRosterTotals.get(person.id)?.S2 || 0), 0);
  const totalS3 = personnel.reduce((total, person) => total + (personRosterTotals.get(person.id)?.S3 || 0), 0);
  const totalWeekendHours = personnel.reduce((total, person) => total + (personRosterTotals.get(person.id)?.weekendHours || 0), 0);
  const totalShiftCount = personnel.reduce((total, person) => total + (personRosterTotals.get(person.id)?.shiftCount || 0), 0);
  const totalCoDays = personnel.reduce((total, person) => total + (leaveDaysByPerson.get(person.id)?.coDays || 0), 0);
  const totalCmDays = personnel.reduce((total, person) => total + (leaveDaysByPerson.get(person.id)?.cmDays || 0), 0);
  const totalCpDays = personnel.reduce((total, person) => total + (leaveDaysByPerson.get(person.id)?.cpDays || 0), 0);
  const totalRosterMetrics: Record<RosterMetric, number> = {
    plannedHours: totalPlannedHours,
    normHours: totalNormHours,
    weekendHours: totalWeekendHours,
    weekdayHours: Math.max(0, totalPlannedHours - totalWeekendHours),
    balanceHours: totalPlannedHours - totalNormHours,
    shiftCount: totalShiftCount,
    s1: totalS1,
    s2: totalS2,
    s3: totalS3,
    coDays: totalCoDays,
    cmDays: totalCmDays,
    cpDays: totalCpDays,
  };
  const selectedIds = Array.from(selectedPersonnel);
  const selectedType = availableShiftTypes.find((type) => type.id === selectedShiftTypeId);
  const allSelected = personnel.length > 0 && personnel.every((person) => selectedPersonnel.has(person.id));

  const togglePerson = (id: number) => {
    setSelectedPersonnel((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const assignToSelected = () => {
    if (!selectedDate || !selectedShiftTypeId || selectedIds.length === 0) return;
    onAssign(selectedDate, selectedIds, selectedShiftTypeId);
  };

  const assignOne = (dateIso: string, personnelId: number) => {
    setCellMenu({ dateIso, personnelId });
  };

  const handleShiftTypeDragStart = (event: React.DragEvent<HTMLButtonElement>, type: ShiftType) => {
    if (!canCreate) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-propolis-shift-type", String(type.id));
    event.dataTransfer.setData("text/plain", String(type.id));
    setDraggedShiftTypeId(type.id);
  };

  const handleExistingShiftDragStart = (event: React.DragEvent<HTMLButtonElement>, shift: Shift) => {
    if (!canCreate) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-propolis-shift-type", String(shift.shift_type_id));
    event.dataTransfer.setData("text/plain", String(shift.shift_type_id));
    setDraggedShiftTypeId(shift.shift_type_id);
  };

  const handleCellDrop = (event: React.DragEvent<HTMLTableCellElement>, dateIso: string, personnelId: number) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTargetKey(null);
    setDraggedShiftTypeId(null);
    if (!canCreate) return;

    const typeId = Number(event.dataTransfer.getData("application/x-propolis-shift-type") || event.dataTransfer.getData("text/plain"));
    const type = activeShiftTypes.find((item) => item.id === typeId);
    if (!type) return;

    if (type.default_start_time && type.default_end_time) {
      onAssign(dateIso, [personnelId], type.id);
    } else {
      onOpenShiftEditor(dateIso, personnelId, type.id);
    }
  };

  const cellMenuPerson = cellMenu ? personnel.find((person) => person.id === cellMenu.personnelId) : undefined;
  const cellMenuAvailability = cellMenu
    ? availabilityByPersonDay.get(`${cellMenu.personnelId}:${cellMenu.dateIso}`) || []
    : [];

  const monthLabel = new Intl.DateTimeFormat("ro-RO", { month: "long", year: "numeric" }).format(anchorDate);

  return (
    <section className="space-y-3" aria-label="Grafic lunar de serviciu">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#2878D0]/10 text-[#2878D0]">
            <CalendarRange className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" aria-label="Luna precedentă" title="Luna precedentă" onClick={() => onNavigateMonth(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <h2 className="text-sm font-bold capitalize">Grafic de serviciu · {monthLabel}</h2>
              <Button variant="ghost" size="icon-sm" aria-label="Luna următoare" title="Luna următoare" onClick={() => onNavigateMonth(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <p className="pl-2 text-xs text-muted-foreground">Selectează angajații, ziua și tura pentru alocare rapidă.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setColumnsOpen(true)}>
            <Columns3 className="h-4 w-4" />
            Coloane
          </Button>
          {canManageLabels && (
            <Button variant="outline" size="sm" onClick={() => setLabelsOpen(true)}>
              <Tags className="h-4 w-4" />
              Etichete
            </Button>
          )}
          {canExport && (
            <Button variant="outline" size="sm" onClick={() => onExportPdf(columnPreferences)} disabled={exporting}>
              <Printer className="h-4 w-4" />
              {exporting ? "Se pregătește PDF-ul…" : "Exportă PDF"}
            </Button>
          )}
        </div>
      </div>

      {canCreate && (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:p-3.5">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <Users className="h-4 w-4 shrink-0 text-[#2878D0]" />
            <span className="font-semibold">{selectedIds.length} selectați</span>
            <span className="hidden text-muted-foreground sm:inline">· alocă aceeași tură tuturor</span>
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
            <label className="relative">
              <span className="sr-only">Ziua alocării</span>
              <select
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="h-9 min-w-[132px] appearance-none rounded-md border border-input bg-background py-1 pl-3 pr-8 text-xs"
              >
                {days.map((day) => {
                  const iso = toISODateLocal(day);
                  return <option key={iso} value={iso}>{DAY_NAMES_SHORT_RO[(day.getDay() + 6) % 7]} · {day.getDate()}</option>;
                })}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            </label>
            <label className="relative">
              <span className="sr-only">Tipul turei</span>
              <select
                value={selectedShiftTypeId ?? ""}
                onChange={(event) => setSelectedShiftTypeId(Number(event.target.value) || null)}
                className="h-9 min-w-[180px] appearance-none rounded-md border border-input bg-background py-1 pl-3 pr-8 text-xs"
              >
                {availableShiftTypes.map((type) => (
                  <option key={type.id} value={type.id}>{type.name}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            </label>
            <Button size="sm" variant="accent" onClick={assignToSelected} disabled={!selectedIds.length || !selectedType}>
              <Check className="h-4 w-4" />
              Alocă tura
            </Button>
          </div>
        </div>
      )}

      {canCreate && (
        <div className="space-y-2 rounded-xl border bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Tags className="h-4 w-4 text-[#2878D0]" />
              Etichete de program
            </div>
            <span className="text-[11px] text-muted-foreground">Trage un tip de program peste celulă; CO, CM și CP apar automat din Concedii.</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {activeShiftTypes.map((type) => (
              <button
                key={type.id}
                type="button"
                draggable
                aria-label={`Trage ${shortShiftCode(type.code)} ${type.name} peste o celulă`}
                aria-pressed={selectedShiftTypeId === type.id}
                title={type.default_start_time && type.default_end_time
                  ? `${type.name} · ${type.default_start_time}–${type.default_end_time}. Trage peste o celulă pentru alocare.`
                  : `${type.name}. Trage peste o celulă pentru a configura intervalul.`}
                onClick={() => {
                  if (type.default_start_time && type.default_end_time) setSelectedShiftTypeId(type.id);
                }}
                onDragStart={(event) => handleShiftTypeDragStart(event, type)}
                onDragEnd={() => {
                  setDraggedShiftTypeId(null);
                  setDropTargetKey(null);
                }}
                className={cn(
                  "flex min-w-[170px] shrink-0 cursor-grab items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-left transition-colors active:cursor-grabbing",
                  selectedShiftTypeId === type.id && "border-[#2878D0]/50 bg-[#2878D0]/[0.04]",
                  draggedShiftTypeId === type.id && "opacity-50"
                )}
              >
                <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                <span className="flex h-8 min-w-9 shrink-0 items-center justify-center rounded px-1.5 font-mono text-xs font-bold" style={colorWash(type.color)}>
                  {shortShiftCode(type.code)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">{type.name}</span>
                  <span className="block text-[10px] text-muted-foreground">
                    {type.default_start_time && type.default_end_time
                      ? `${type.default_start_time}–${type.default_end_time}${type.crosses_midnight ? " (+1 zi)" : ""}`
                      : "Interval de configurat"}
                  </span>
                </span>
              </button>
            ))}
            {([
              { code: "CO", label: "Concediu de odihnă", color: "#16A36A" },
              { code: "CM", label: "Concediu medical", color: "#DC4545" },
              { code: "CP", label: "Concediu parental", color: "#7C3AED" },
            ] as const).map((tag) => (
              <span
                key={tag.code}
                title={`${tag.label} · se preia automat din Concedii`}
                className="flex min-w-[170px] shrink-0 items-center gap-2 rounded-lg border border-dashed bg-muted/30 px-2.5 py-2"
              >
                <span className="flex h-8 min-w-9 items-center justify-center rounded px-1.5 font-mono text-xs font-bold" style={colorWash(tag.color)}>{tag.code}</span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">{tag.label}</span>
                  <span className="block text-[10px] text-muted-foreground">din Concedii</span>
                </span>
              </span>
            ))}
            {activeShiftTypes.length === 0 && <span className="self-center text-xs text-muted-foreground">Adaugă tipuri de program din butonul Etichete.</span>}
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="overflow-auto">
          <table className="w-max min-w-full border-collapse text-[11px] leading-tight">
            <colgroup>
              <col style={{ width: 42 }} />
              <col style={{ width: 205 }} />
              {rankVisible && <col style={{ width: 116 }} />}
              {days.map((day) => <col key={toISODateLocal(day)} style={{ width: DAY_COL_WIDTH }} />)}
              {visibleSummaryColumns.map((column) => <col key={column.id} style={{ width: column.width }} />)}
              {columnPreferences.customColumns.map((column) => <col key={column.id} style={{ width: 116 }} />)}
            </colgroup>
            <thead className="sticky top-0 z-30">
              <tr className="border-b bg-muted/90 text-muted-foreground">
                <th className="sticky left-0 z-40 border-r bg-muted/95 px-2 py-2 text-center font-semibold">
                  {canCreate && <input aria-label="Selectează tot personalul" type="checkbox" checked={allSelected} onChange={(event) => setSelectedPersonnel(event.target.checked ? new Set(personnel.map((person) => person.id)) : new Set<number>())} />}
                  {!canCreate && "Nr."}
                </th>
                <th className="sticky left-[42px] z-40 border-r bg-muted/95 px-3 py-2 text-left font-semibold uppercase tracking-wide">Nume și prenume</th>
                {rankVisible && <th className="sticky left-[247px] z-40 border-r bg-muted/95 px-2 py-2 text-left font-semibold">Grad / funcție</th>}
                {days.map((day, index) => {
                  const iso = dayIsos[index];
                  const weekend = day.getDay() === 0 || day.getDay() === 6;
                  return (
                    <th key={iso} className={cn("border-r px-0.5 py-1.5 text-center", weekend ? "bg-[#8FAA48] text-[#17220C] dark:text-[#17220C]" : "bg-muted/90")}>
                      <button type="button" onClick={() => setSelectedDate(iso)} className={cn("flex w-full flex-col items-center rounded px-0.5 py-0.5", selectedDate === iso && "bg-[#2878D0] text-white")} title="Alege această zi pentru alocarea rapidă">
                        <span className="text-[9px] font-medium uppercase">{DAY_NAMES_SHORT_RO[(day.getDay() + 6) % 7]}</span>
                        <span className="font-mono text-xs font-bold tabular-nums">{day.getDate()}</span>
                      </button>
                    </th>
                  );
                })}
                {visibleSummaryColumns.map((column) => (
                  <th
                    key={column.id}
                    title={column.label}
                    className={cn(
                      "border-r px-1 py-1 text-center font-semibold",
                      ["s1", "s2", "s3"].includes(column.id) && "bg-[#E4EAF0] text-slate-700 dark:bg-slate-800 dark:text-slate-200",
                      column.id === "norm" && "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
                      column.id === "planned" && "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
                      column.id === "weekend" && "bg-[#DCE7C8] text-[#35451D] dark:bg-[#45552D] dark:text-[#EFF7DE]"
                    )}
                  >
                    {column.id === "s1" ? <>Total<br />S1</>
                      : column.id === "s2" ? <>Total<br />S2</>
                      : column.id === "s3" ? <>Total<br />S3</>
                      : column.id === "norm" ? <>Normă<br />ore</>
                      : column.id === "planned" ? <>Planificate /<br />total lună</>
                      : <>Weekend /<br />total lună</>}
                  </th>
                ))}
                {columnPreferences.customColumns.map((column) => (
                  <th key={column.id} title={column.name} className="border-r bg-violet-100 px-1 py-1 text-center font-semibold text-violet-950 dark:bg-violet-950/50 dark:text-violet-100">{column.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {personnel.map((person, index) => {
                const hours = personHours.get(person.id) || 0;
                const norm = personNormHours.get(person.id) ?? weekdayNorm;
                const rosterTotals = personRosterTotals.get(person.id) || { S1: 0, S2: 0, S3: 0, shiftCount: 0, weekendHours: 0 };
                const leaveTotals = leaveDaysByPerson.get(person.id) || { coDays: 0, cmDays: 0, cpDays: 0 };
                const personMetrics: Record<RosterMetric, number> = {
                  plannedHours: hours,
                  normHours: norm,
                  weekendHours: rosterTotals.weekendHours,
                  weekdayHours: Math.max(0, hours - rosterTotals.weekendHours),
                  balanceHours: hours - norm,
                  shiftCount: rosterTotals.shiftCount,
                  s1: rosterTotals.S1,
                  s2: rosterTotals.S2,
                  s3: rosterTotals.S3,
                  coDays: leaveTotals.coDays,
                  cmDays: leaveTotals.cmDays,
                  cpDays: leaveTotals.cpDays,
                };
                const selected = selectedPersonnel.has(person.id);
                return (
                  <tr key={person.id} className={cn("border-b last:border-b-0", selected ? "bg-[#2878D0]/[0.045]" : "hover:bg-muted/20")}>
                    <td className="sticky left-0 z-20 border-r bg-card px-2 py-1 text-center font-mono text-muted-foreground">
                      {canCreate ? <input aria-label={`Selectează ${person.full_name}`} type="checkbox" checked={selected} onChange={() => togglePerson(person.id)} /> : index + 1}
                    </td>
                    <td className="sticky left-[42px] z-20 border-r bg-card px-3 py-1.5">
                      <div className="truncate font-semibold text-foreground" title={person.full_name}>{person.full_name}</div>
                      <div className="truncate text-[9px] text-muted-foreground">{person.badge_number || person.team_name || "—"}</div>
                    </td>
                    {rankVisible && (
                      <td className="sticky left-[247px] z-20 border-r bg-card px-2 py-1.5">
                        <div className="truncate text-[10px] text-foreground" title={person.rank || person.position || ""}>{person.rank || person.position || "—"}</div>
                      </td>
                    )}
                    {days.map((day, dayIndex) => {
                      const iso = dayIsos[dayIndex];
                      const dropKey = `${person.id}:${iso}`;
                      const cellShifts = shiftsByPersonDay.get(`${person.id}:${iso}`) || [];
                      const firstShift = cellShifts[0];
                      const cellAvailabilities = availabilityByPersonDay.get(`${person.id}:${iso}`) || [];
                      const leave = cellAvailabilities.find((availability) =>
                        ["vacation", "medical_leave", "parental_leave"].includes(availability.availability_type)
                      );
                      const leaveCode = leave
                        ? ({ vacation: "CO", medical_leave: "CM", parental_leave: "CP" } as const)[leave.availability_type as "vacation" | "medical_leave" | "parental_leave"]
                        : "";
                      const leaveColor = leave?.availability_type === "medical_leave"
                        ? "#DC4545"
                        : leave?.availability_type === "parental_leave"
                        ? "#7C3AED"
                        : "#16A36A";
                      const weekend = day.getDay() === 0 || day.getDay() === 6;
                      return (
                        <td
                          key={iso}
                          onDragOver={(event) => {
                            if (!canCreate || draggedShiftTypeId === null) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "copy";
                            setDropTargetKey(dropKey);
                          }}
                          onDragLeave={(event) => {
                            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                            setDropTargetKey((current) => current === dropKey ? null : current);
                          }}
                          onDrop={(event) => handleCellDrop(event, iso, person.id)}
                          className={cn(
                            "border-r p-0.5 text-center transition-colors",
                            weekend && "bg-[#C5D88F]",
                            draggedShiftTypeId !== null && dropTargetKey === dropKey && "bg-[#2878D0]/10 ring-2 ring-inset ring-[#2878D0]"
                          )}
                        >
                          {firstShift ? (
                            <button
                              type="button"
                              draggable={canCreate}
                              onDragStart={(event) => handleExistingShiftDragStart(event, firstShift)}
                              onDragEnd={() => {
                                setDraggedShiftTypeId(null);
                                setDropTargetKey(null);
                              }}
                              onClick={() => canEdit && onEditShift(firstShift)}
                              disabled={!canEdit && !canCreate}
                              title={[
                                canCreate ? "Trage pentru a copia această tură." : "",
                                ...cellShifts.map((shift) => `${shift.shift_type_name}: ${shift.start_time}–${shift.end_time}`),
                                ...cellAvailabilities.map((availability) => `${t.availability[availability.availability_type]} · ${availability.status === "pending" ? "în așteptare" : "aprobat"}`),
                              ].join("\n")}
                              className="mx-auto flex h-7 min-w-[29px] items-center justify-center rounded px-1 font-mono text-[10px] font-bold disabled:cursor-default"
                              style={colorWash(firstShift.shift_type_color)}
                            >
                              {shortShiftCode(firstShift.shift_type_code || "T")}{cellShifts.length > 1 ? `+${cellShifts.length - 1}` : ""}
                              {leaveCode && <span className="ml-0.5 h-1.5 w-1.5 rounded-full" style={{ backgroundColor: leaveColor }} />}
                            </button>
                          ) : leave && leaveCode ? (
                            <button
                              type="button"
                              onClick={() => canCreate && assignOne(iso, person.id)}
                              disabled={!canCreate}
                              title={`${t.availability[leave.availability_type]} · ${leave.status === "pending" ? "în așteptare" : "aprobat"}${canCreate ? " · click pentru opțiuni" : ""}`}
                              className={cn("mx-auto flex h-7 min-w-[29px] items-center justify-center rounded border px-1 font-mono text-[10px] font-bold", leave.status === "pending" && "border-dashed opacity-75")}
                              style={colorWash(leaveColor)}
                            >
                              {leaveCode}
                            </button>
                          ) : canCreate ? (
                            <button type="button" onClick={() => assignOne(iso, person.id)} title={`Alocă ${selectedType?.name || "tură"} pentru ${person.full_name}`} className="group mx-auto flex h-7 w-full min-w-[29px] items-center justify-center rounded text-muted-foreground/30 hover:bg-[#2878D0]/10 hover:text-[#2878D0]">
                              <Plus className="h-3 w-3 opacity-30 sm:opacity-0 sm:group-hover:opacity-100" />
                              <span className="sr-only">Alocă tură</span>
                            </button>
                          ) : <span className="text-muted-foreground/20">·</span>}
                        </td>
                      );
                    })}
                    {visibleSummaryColumns.map((column) => (
                      <td key={column.id} className={cn(
                        "border-r px-1 text-center font-mono font-semibold tabular-nums",
                        ["s1", "s2", "s3", "norm"].includes(column.id) && "bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-200",
                        column.id === "planned" && "bg-amber-50 text-[10px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100",
                        column.id === "weekend" && "bg-[#DCE7C8]/60 text-[10px] text-[#35451D] dark:bg-[#45552D]/50 dark:text-[#EFF7DE]",
                        column.id === "planned" && hours > norm && "text-red-600 dark:text-red-300"
                      )}>
                        {column.id === "s1" ? rosterTotals.S1
                          : column.id === "s2" ? rosterTotals.S2
                          : column.id === "s3" ? rosterTotals.S3
                          : column.id === "norm" ? norm
                          : column.id === "planned" ? `${hours.toFixed(1)} / ${norm.toFixed(1)}`
                          : `${rosterTotals.weekendHours.toFixed(1)} / ${norm.toFixed(1)}`}
                      </td>
                    ))}
                    {columnPreferences.customColumns.map((column) => (
                      <td key={column.id} title={column.name} className="border-r bg-violet-50 px-1 text-center font-mono text-[10px] font-semibold tabular-nums text-violet-950 dark:bg-violet-950/20 dark:text-violet-100">
                        {formatRosterMetric(evaluateCustomColumn(column, personMetrics))}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {activeShiftTypes.map((type) => (
                <tr key={`summary-${type.id}`} className="border-b bg-muted/30 last:border-b-0">
                  <th colSpan={identityColumnCount} className="sticky left-0 z-20 border-r bg-muted/90 px-3 py-1 text-left font-medium text-muted-foreground">Schimbul {type.name} <span className="font-mono font-bold">({shortShiftCode(type.code)})</span></th>
                  {dayIsos.map((iso, dayIndex) => (
                    <td key={iso} className={cn("border-r px-0.5 py-1 text-center font-mono font-semibold tabular-nums", (days[dayIndex].getDay() === 0 || days[dayIndex].getDay() === 6) && "bg-[#C5D88F]")}>{shiftsByTypeDay.get(`${type.id}:${iso}`) || 0}</td>
                  ))}
                  {visibleSummaryColumns.map((column) => <td key={column.id} className="border-r bg-slate-100 px-1 py-1 text-center text-muted-foreground dark:bg-slate-800">—</td>)}
                  {columnPreferences.customColumns.map((column) => <td key={column.id} className="border-r bg-violet-50 px-1 py-1 text-center text-muted-foreground dark:bg-violet-950/20">—</td>)}
                </tr>
              ))}
              {([
                { code: "CO", label: "Concediu de odihnă" },
                { code: "CM", label: "Concediu medical" },
                { code: "CP", label: "Concediu parental" },
              ] as const).map((leaveType) => (
                <tr key={`summary-${leaveType.code}`} className="border-b bg-emerald-500/[0.035] last:border-b-0">
                  <th colSpan={identityColumnCount} className="sticky left-0 z-20 border-r bg-emerald-50 px-3 py-1 text-left font-medium text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                    {leaveType.label} <span className="font-mono font-bold">({leaveType.code})</span>
                  </th>
                  {dayIsos.map((iso, dayIndex) => (
                    <td key={iso} className={cn("border-r px-0.5 py-1 text-center font-mono font-semibold tabular-nums text-emerald-900 dark:text-emerald-200", (days[dayIndex].getDay() === 0 || days[dayIndex].getDay() === 6) && "bg-[#C5D88F]")}>
                      {leaveCountsByCodeDay.get(`${leaveType.code}:${iso}`) || 0}
                    </td>
                  ))}
                  {visibleSummaryColumns.map((column) => <td key={column.id} className="border-r bg-slate-100 px-1 py-1 text-center text-muted-foreground dark:bg-slate-800">—</td>)}
                  {columnPreferences.customColumns.map((column) => <td key={column.id} className="border-r bg-violet-50 px-1 py-1 text-center text-muted-foreground dark:bg-violet-950/20">—</td>)}
                </tr>
              ))}
              <tr className="border-t-2 border-[#2878D0]/40 bg-[#2878D0]/[0.06] font-bold">
                <th colSpan={identityColumnCount} className="sticky left-0 z-20 border-r bg-[#2878D0]/10 px-3 py-1.5 text-left">Total lunar</th>
                {dayIsos.map((iso, dayIndex) => (
                  <td key={iso} className={cn("border-r px-0.5 py-1.5 text-center font-mono tabular-nums", (days[dayIndex].getDay() === 0 || days[dayIndex].getDay() === 6) && "bg-[#C5D88F]")}>{shifts.filter((shift) => shift.shift_date === iso && shift.status !== "cancelled").length}</td>
                ))}
                {visibleSummaryColumns.map((column) => {
                  const value = column.id === "s1" ? formatRosterMetric(totalS1)
                    : column.id === "s2" ? formatRosterMetric(totalS2)
                    : column.id === "s3" ? formatRosterMetric(totalS3)
                    : column.id === "norm" ? formatRosterMetric(totalNormHours)
                    : column.id === "planned" ? `${totalPlannedHours.toFixed(1)} / ${totalNormHours.toFixed(1)}`
                    : `${totalWeekendHours.toFixed(1)} / ${totalNormHours.toFixed(1)}`;
                  return <td key={column.id} className={cn("border-r px-1 py-1.5 text-center font-mono text-[10px] tabular-nums", column.id === "planned" && "bg-amber-100 dark:bg-amber-950", column.id === "weekend" && "bg-[#DCE7C8] text-[#35451D] dark:bg-[#45552D] dark:text-[#EFF7DE]", !["planned", "weekend"].includes(column.id) && "bg-slate-50 dark:bg-slate-900")}>{value}</td>;
                })}
                {columnPreferences.customColumns.map((column) => <td key={column.id} className="border-r bg-violet-100 px-1 py-1.5 text-center font-mono text-[10px] tabular-nums dark:bg-violet-950/40">{formatRosterMetric(evaluateCustomColumn(column, totalRosterMetrics))}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-muted/20 px-3 py-2 text-[10px] text-muted-foreground">
          <span>Normă: 8 ore × zile lucrătoare, minus zilele aprobate CO / CM / CP.</span>
          <span>Orele planificate se calculează din durata turelor salvate.</span>
          <span className="ml-auto">{personnel.length} angajați · {days.length} zile</span>
        </div>
      </div>

      <ShiftLabelManagerModal
        open={labelsOpen}
        onOpenChange={setLabelsOpen}
        shiftTypes={activeShiftTypes}
        onCreated={onLabelCreated}
      />

      <Dialog open={columnsOpen} onOpenChange={setColumnsOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Columns3 className="h-5 w-5 text-[#2878D0]" />
              Coloane în grafic
            </DialogTitle>
            <DialogDescription>
              Alege coloanele afișate sau creează una calculată din indicatorii turelor și ai concediilor.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-lg border p-3">
              <h3 className="text-xs font-semibold">Coloane disponibile</h3>
              <div className="space-y-1.5">
                {OPTIONAL_ROSTER_COLUMNS.map((column) => (
                  <label key={column.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/60">
                    <input
                      type="checkbox"
                      checked={visibleColumnIds.has(column.id)}
                      onChange={(event) => toggleRosterColumn(column.id, event.target.checked)}
                      className="h-4 w-4 accent-[#2878D0]"
                    />
                    {column.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <h3 className="text-xs font-semibold">Coloane personalizate</h3>
              {columnPreferences.customColumns.length === 0 ? (
                <p className="rounded-md border border-dashed p-2 text-[11px] text-muted-foreground">Nu ai adăugat coloane personalizate.</p>
              ) : (
                <div className="space-y-1.5">
                  {columnPreferences.customColumns.map((column) => (
                    <div key={column.id} className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{column.name}</div>
                        <div className="truncate text-[10px] text-muted-foreground">
                          {ROSTER_METRICS.find((metric) => metric.id === column.leftMetric)?.label} {column.operator} {ROSTER_METRICS.find((metric) => metric.id === column.rightMetric)?.label}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Șterge coloana ${column.name}`}
                        onClick={() => setColumnPreferences((current) => ({
                          ...current,
                          customColumns: current.customColumns.filter((item) => item.id !== column.id),
                        }))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 border-t pt-2">
                <label className="block space-y-1 text-[11px] font-medium">
                  Denumire
                  <input
                    value={customColumnName}
                    onChange={(event) => setCustomColumnName(event.target.value)}
                    placeholder="Ex: Ore peste normă"
                    maxLength={40}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                  />
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_1fr]">
                  <label className="block space-y-1 text-[11px] font-medium">
                    Indicator
                    <select value={customLeftMetric} onChange={(event) => setCustomLeftMetric(event.target.value as RosterMetric)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs">
                      {ROSTER_METRICS.map((metric) => <option key={metric.id} value={metric.id}>{metric.label}</option>)}
                    </select>
                  </label>
                  <label className="block space-y-1 text-[11px] font-medium">
                    Calcul
                    <select value={customOperator} onChange={(event) => setCustomOperator(event.target.value as RosterOperator)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs">
                      {ROSTER_OPERATORS.map((operator) => <option key={operator.id} value={operator.id}>{operator.label}</option>)}
                    </select>
                  </label>
                  <label className="block space-y-1 text-[11px] font-medium">
                    Indicator
                    <select value={customRightMetric} onChange={(event) => setCustomRightMetric(event.target.value as RosterMetric)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs">
                      {ROSTER_METRICS.map((metric) => <option key={metric.id} value={metric.id}>{metric.label}</option>)}
                    </select>
                  </label>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={customColumnName.trim().length < 2} onClick={addCustomRosterColumn}>
                  Adaugă coloană calculată
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="accent" onClick={() => setColumnsOpen(false)}>Gata</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(cellMenu)} onOpenChange={(open) => !open && setCellMenu(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Alege alocarea</DialogTitle>
            <DialogDescription>
              {cellMenuPerson && `${cellMenuPerson.full_name} · ${formatDateRO(cellMenu?.dateIso)}`}
            </DialogDescription>
          </DialogHeader>

          {cellMenuAvailability.length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-300/60 bg-amber-50 p-3 dark:border-amber-700/40 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <AlertCircle className="h-4 w-4" />
                Concediu / disponibilitate înregistrată
              </div>
              {cellMenuAvailability.map((availability) => (
                <div key={availability.id} className="flex items-center justify-between gap-2 text-xs">
                  <span>{t.availability[availability.availability_type]}</span>
                  <span className="text-muted-foreground">
                    {availability.status === "pending" ? "În așteptare" : "Aprobat"}
                    {` · ${formatDateRO(availability.start_date)} – ${formatDateRO(availability.end_date)}`}
                  </span>
                </div>
              ))}
              <p className="text-[11px] text-muted-foreground">Alocarea unei ture în această zi poate declanșa avertismentele de planificare.</p>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-semibold text-muted-foreground">Tipuri de tură</div>
            {activeShiftTypes.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">Nu există tipuri de tură cu interval configurat.</p>
            ) : activeShiftTypes.map((type) => (
              <button
                key={type.id}
                type="button"
                onClick={() => {
                  if (!cellMenu) return;
                  if (type.default_start_time && type.default_end_time) {
                    onAssign(cellMenu.dateIso, [cellMenu.personnelId], type.id);
                  } else {
                    onOpenShiftEditor(cellMenu.dateIso, cellMenu.personnelId, type.id);
                  }
                  setCellMenu(null);
                }}
                className="flex w-full items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-[#2878D0] hover:bg-[#2878D0]/[0.04]"
              >
                <span className="flex h-9 min-w-11 items-center justify-center rounded-md px-2 font-mono text-xs font-bold" style={colorWash(type.color)}>{shortShiftCode(type.code)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{type.name}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock3 className="h-3 w-3" />
                    {type.default_start_time && type.default_end_time
                      ? `${type.default_start_time}–${type.default_end_time}${type.crosses_midnight ? " (+1 zi)" : ""}`
                      : "Alege intervalul după selectare"}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCellMenu(null)}>Închide</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
