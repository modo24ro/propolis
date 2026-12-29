import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { addDays, cn, formatDateRO, toISODateLocal } from "@/lib/utils";
import type { Personnel } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";

interface QuickLeaveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPersonnelId?: string;
  initialDate?: string;
}

type LeaveOnlyType = "vacation" | "medical_leave" | "parental_leave";

const LEAVE_TYPES: { id: LeaveOnlyType; short: string; label: string; color: string }[] = [
  { id: "vacation", short: "CO", label: "Concediu de odihnă", color: "#2878D0" },
  { id: "medical_leave", short: "CM", label: "Concediu medical", color: "#DC4545" },
  { id: "parental_leave", short: "CP", label: "Concediu maternal / paternal", color: "#0D9488" },
];

const QUICK_DURATIONS = [
  { label: "1 zi", days: 1 },
  { label: "3 zile", days: 3 },
  { label: "5 zile", days: 5 },
  { label: "7 zile", days: 7 },
  { label: "10 zile", days: 10 },
  { label: "14 zile", days: 14 },
];

export function QuickLeaveModal({
  open,
  onOpenChange,
  initialPersonnelId,
  initialDate,
}: QuickLeaveModalProps) {
  const qc = useQueryClient();
  const todayIso = toISODateLocal(new Date());

  const [personnelId, setPersonnelId] = useState("");
  const [availabilityType, setAvailabilityType] = useState<LeaveOnlyType>("vacation");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [status, setStatus] = useState<"approved" | "pending">("approved");
  const [reason, setReason] = useState("");
  const [syncStatusIfToday, setSyncStatusIfToday] = useState(true);
  const [saving, setSaving] = useState(false);

  const { data: personnelData } = useQuery({
    queryKey: ["personnel-quick-leave"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      const baseIso = initialDate || toISODateLocal(new Date());
      const baseDate = new Date(`${baseIso}T12:00:00`);
      setPersonnelId(initialPersonnelId || "");
      setAvailabilityType("vacation");
      setStartDate(baseIso);
      setEndDate(toISODateLocal(addDays(baseDate, 4)));
      setStatus("approved");
      setReason("");
      setSyncStatusIfToday(true);
    }
  }, [open, initialPersonnelId, initialDate]);

  const totalDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const s = new Date(`${startDate}T00:00:00`);
    const e = new Date(`${endDate}T00:00:00`);
    const diff = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
    return diff > 0 ? diff : 0;
  }, [startDate, endDate]);

  const coversToday = Boolean(startDate && endDate && startDate <= todayIso && endDate >= todayIso);

  const applyDuration = (days: number) => {
    const base = startDate ? new Date(`${startDate}T12:00:00`) : new Date();
    setEndDate(toISODateLocal(addDays(base, days - 1)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personnelId) {
      toast.error("Selectați angajatul.");
      return;
    }
    if (endDate < startDate) {
      toast.error("Data de sfârșit nu poate fi înaintea datei de început.");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ message: string; conflicting_shift_count: number }>(
        "/api/v1/availability",
        {
          personnel_id: Number(personnelId),
          availability_type: availabilityType,
          start_date: startDate,
          end_date: endDate,
          status,
          reason,
        }
      );

      if (syncStatusIfToday && status === "approved" && coversToday) {
        try {
          await api.put(`/api/v1/personnel/${personnelId}`, {
            employment_status: "on_leave",
          });
        } catch {
          // Non-blocking if user lacks personnel.edit
        }
      }

      toast.success(
        availabilityType === "vacation"
          ? "Concediul de odihnă a fost înregistrat."
          : availabilityType === "medical_leave"
          ? "Concediul medical a fost înregistrat."
          : "Concediul maternal / paternal a fost înregistrat."
      );
      if (res.conflicting_shift_count > 0) {
        toast.warning(
          `Atenție: angajatul are ${res.conflicting_shift_count} ture planificate în intervalul ${formatDateRO(startDate)} – ${formatDateRO(endDate)}!`
        );
      }

      onOpenChange(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["availability"] }),
        qc.invalidateQueries({ queryKey: ["availability-schedule"] }),
        qc.invalidateQueries({ queryKey: ["shifts"] }),
        qc.invalidateQueries({ queryKey: ["personnel"] }),
        qc.invalidateQueries({ queryKey: ["dashboard-overview"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Nu s-a putut înregistra concediul.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-[#2878D0]" />
            Adăugare concediu (CO / CM / CP)
          </DialogTitle>
          <DialogDescription>
            Înregistrați rapid un concediu de odihnă, medical sau maternal/paternal cu durate presetate și sincronizare automată a statusului angajatului.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {/* Rich searchable Personnel dropdown */}
          <div className="space-y-1.5">
            <Label>Cadru de poliție *</Label>
            <PersonnelSelect
              personnel={personnelData?.items ?? []}
              value={personnelId}
              onChange={setPersonnelId}
              placeholder="Selectați cadrul de poliție..."
              excludeInactive
              required
            />
          </div>

          {/* 1-click Leave Type cards (strictly CO / CM / CP) */}
          <div className="space-y-1.5">
            <Label>Tip concediu *</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {LEAVE_TYPES.map((lt) => {
                const selected = availabilityType === lt.id;
                return (
                  <button
                    key={lt.id}
                    type="button"
                    onClick={() => setAvailabilityType(lt.id)}
                    style={
                      selected
                        ? { backgroundColor: lt.color, borderColor: lt.color, color: "#FFFFFF" }
                        : undefined
                    }
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all",
                      lt.id === "parental_leave" && "sm:col-span-2",
                      !selected && "bg-background text-foreground hover:bg-muted"
                    )}
                  >
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] font-bold",
                        selected ? "bg-white/20 text-white" : "text-white"
                      )}
                      style={!selected ? { backgroundColor: lt.color } : undefined}
                    >
                      {lt.short}
                    </span>
                    <span>{lt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date range + quick duration presets */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Data început *</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (endDate < nextStart) setEndDate(nextStart);
                  }}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>
                  Data sfârșit *{" "}
                  {totalDays > 0 && (
                    <span className="text-[#2878D0]">
                      ({totalDays} {totalDays === 1 ? "zi" : "zile"})
                    </span>
                  )}
                </Label>
                <Input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground mr-1">Durată rapidă:</span>
              {QUICK_DURATIONS.map((d) => (
                <button
                  key={d.days}
                  type="button"
                  onClick={() => applyDuration(d.days)}
                  className={cn(
                    "rounded border px-2 py-0.5 text-[11px] font-medium transition-colors",
                    totalDays === d.days
                      ? "border-[#2878D0] bg-[#2878D0]/12 text-[#2878D0]"
                      : "bg-muted/50 hover:border-[#2878D0] hover:text-[#2878D0]"
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Status cerere</Label>
              <SelectNative
                value={status}
                onChange={(e) => setStatus(e.target.value as "approved" | "pending")}
              >
                <option value="approved">Aprobat</option>
                <option value="pending">În așteptare</option>
              </SelectNative>
            </div>
            <div className="space-y-1">
              <Label>Nr. cerere / certificat (opțional)</Label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  availabilityType === "vacation"
                    ? "Ex: Cerere CO nr. 142/2026"
                    : availabilityType === "medical_leave"
                    ? "Ex: Certificat CM seria CCM..."
                    : "Ex: Decizie concediu maternal / paternal"
                }
              />
            </div>
          </div>

          {coversToday && status === "approved" && (
            <label className="flex items-center gap-2 rounded-lg border bg-muted/35 px-3 py-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={syncStatusIfToday}
                onChange={(e) => setSyncStatusIfToday(e.target.checked)}
                className="h-4 w-4 accent-[#2878D0]"
              />
              <span>
                Actualizează automat statusul curent al angajatului în{" "}
                <strong>„În concediu”</strong>
              </span>
            </label>
          )}

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Anulează
            </Button>
            <Button type="submit" variant="accent" disabled={saving}>
              {saving ? "Se salvează..." : "Salvează concediul"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
