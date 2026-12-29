import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Copy, Moon, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type { Personnel, Shift, ShiftType, ShiftValidationResult, Team } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { QuickTeamModal } from "@/components/shared/QuickTeamModal";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";

interface ShiftModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingShift: Shift | null;
  initialValues?: {
    shift_date?: string;
    start_time?: string;
    end_time?: string;
    personnel_id?: number | null;
    team_id?: number | null;
    shift_type_id?: number | null;
  };
  personnel: Personnel[];
  teams: Team[];
  shiftTypes: ShiftType[];
  onSaved: () => void;
}

export function ShiftModal({
  open,
  onOpenChange,
  editingShift,
  initialValues,
  personnel,
  teams,
  shiftTypes,
  onSaved,
}: ShiftModalProps) {
  const { hasPermission } = useAuth();

  const [personnelId, setPersonnelId] = useState<string>("");
  const [shiftTypeId, setShiftTypeId] = useState<string>("");
  const [teamId, setTeamId] = useState<string>("");
  const [shiftDate, setShiftDate] = useState<string>("");
  const [startTime, setStartTime] = useState<string>("08:00");
  const [endTime, setEndTime] = useState<string>("16:00");
  const [location, setLocation] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [status, setStatus] = useState<"draft" | "published" | "cancelled">("published");

  const [validation, setValidation] = useState<ShiftValidationResult | null>(null);
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Copy mode state
  const [copyMode, setCopyMode] = useState(false);
  const [copyDate, setCopyDate] = useState("");
  const [copyPersonnelId, setCopyPersonnelId] = useState("");
  const [quickTeamOpen, setQuickTeamOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCopyMode(false);
    setOverrideConfirmed(false);
    setOverrideReason("");
    setValidation(null);

    if (editingShift) {
      setPersonnelId(editingShift.personnel_id ? String(editingShift.personnel_id) : "");
      setShiftTypeId(String(editingShift.shift_type_id));
      setTeamId(editingShift.team_id ? String(editingShift.team_id) : "");
      setShiftDate(editingShift.shift_date);
      setStartTime(editingShift.start_time);
      setEndTime(editingShift.end_time);
      setLocation(editingShift.location || "");
      setNotes(editingShift.notes || "");
      setStatus(editingShift.status);
      setCopyDate(editingShift.shift_date);
      setCopyPersonnelId(editingShift.personnel_id ? String(editingShift.personnel_id) : "");
    } else {
      const defType =
        (initialValues?.shift_type_id
          ? shiftTypes.find((s) => s.id === initialValues.shift_type_id)
          : undefined) ||
        shiftTypes.find((s) => s.code === "STANDARD") ||
        shiftTypes[0];
      setPersonnelId(initialValues?.personnel_id ? String(initialValues.personnel_id) : "");
      setShiftTypeId(defType ? String(defType.id) : "");
      setTeamId(initialValues?.team_id ? String(initialValues.team_id) : "");
      setShiftDate(initialValues?.shift_date || new Date().toISOString().slice(0, 10));
      setStartTime(initialValues?.start_time || defType?.default_start_time || "08:00");
      setEndTime(initialValues?.end_time || defType?.default_end_time || "16:00");
      setLocation("");
      setNotes("");
      setStatus(hasPermission("schedules.publish") ? "published" : "draft");
    }
  }, [open, editingShift, initialValues, shiftTypes, hasPermission]);

  // Auto-select team when personnel changes on create
  const handlePersonnelChange = (val: string) => {
    setPersonnelId(val);
    if (val) {
      const found = personnel.find((p) => String(p.id) === val);
      if (found?.team_id) setTeamId(String(found.team_id));
    }
  };

  // Prefill default hours when shift type changes
  const handleShiftTypeChange = (val: string) => {
    setShiftTypeId(val);
    const st = shiftTypes.find((s) => String(s.id) === val);
    if (st?.default_start_time && st?.default_end_time) {
      setStartTime(st.default_start_time);
      setEndTime(st.default_end_time);
    }
  };

  const durationInfo = useMemo(() => {
    if (!startTime || !endTime) return { hours: 0, crossesMidnight: false };
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    if (Number.isNaN(sh) || Number.isNaN(eh)) return { hours: 0, crossesMidnight: false };
    let mins = eh * 60 + em - (sh * 60 + sm);
    const crossesMidnight = mins <= 0;
    if (crossesMidnight) mins += 24 * 60;
    return { hours: Math.round((mins / 60) * 10) / 10, crossesMidnight };
  }, [startTime, endTime]);

  // Live backend validation preview
  useEffect(() => {
    if (!open || !shiftDate || !startTime || !endTime) return;
    const timer = setTimeout(async () => {
      try {
        const res = await api.post<ShiftValidationResult>("/api/v1/shifts/validate", {
          personnel_id: personnelId ? Number(personnelId) : null,
          shift_type_id: shiftTypeId ? Number(shiftTypeId) : null,
          team_id: teamId ? Number(teamId) : null,
          shift_date: shiftDate,
          start_time: startTime,
          end_time: endTime,
          exclude_shift_id: editingShift?.id ?? null,
        });
        setValidation(res);
      } catch {
        // Ignore transient validation errors
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [open, personnelId, shiftTypeId, teamId, shiftDate, startTime, endTime, editingShift]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftTypeId || !shiftDate || !startTime || !endTime) {
      toast.error("Completați tipul de tură, data și intervalul orar.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        personnel_id: personnelId ? Number(personnelId) : null,
        shift_type_id: Number(shiftTypeId),
        team_id: teamId ? Number(teamId) : null,
        shift_date: shiftDate,
        start_time: startTime,
        end_time: endTime,
        location,
        notes,
        status,
        override_warnings: overrideConfirmed,
        override_reason: overrideReason,
      };

      if (editingShift) {
        await api.put(`/api/v1/shifts/${editingShift.id}`, payload);
        toast.success("Tura a fost actualizată.");
      } else {
        await api.post("/api/v1/shifts", payload);
        toast.success("Tura a fost creată.");
      }
      onOpenChange(false);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.data?.validation) {
          setValidation(err.data.validation as ShiftValidationResult);
        }
        toast.error(err.message);
      } else {
        toast.error("Salvarea turei a eșuat.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCopyShift = async () => {
    if (!editingShift || !copyDate) return;
    setSaving(true);
    try {
      await api.post(`/api/v1/shifts/${editingShift.id}/copy`, {
        target_date: copyDate,
        personnel_id: copyPersonnelId ? Number(copyPersonnelId) : null,
        override_warnings: overrideConfirmed,
        override_reason: overrideReason,
      });
      toast.success("Tura a fost copiată cu succes.");
      onOpenChange(false);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.data?.validation) {
        setValidation(err.data.validation as ShiftValidationResult);
      }
      toast.error(err instanceof ApiError ? err.message : "Copierea a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingShift) return;
    setDeleting(true);
    try {
      await api.delete(`/api/v1/shifts/${editingShift.id}`);
      toast.success("Tura a fost ștearsă.");
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    } finally {
      setDeleting(false);
    }
  };

  const canEdit = editingShift ? hasPermission("schedules.edit") : hasPermission("schedules.create");

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editingShift ? `Editare tură #${editingShift.id}` : "Creare tură nouă"}
            {durationInfo.crossesMidnight && (
              <Badge variant="secondary" className="text-[11px]">
                <Moon className="h-3 w-3" /> Traversează miezul nopții (+1 zi)
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            Configurați intervalul de lucru (format 24h), personalul și verificarea automată a regulilor de odihnă.
          </DialogDescription>
        </DialogHeader>

        {copyMode && editingShift ? (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-3 text-xs">
              Copiere tură <strong>{editingShift.shift_type_name}</strong> ({editingShift.start_time}–{editingShift.end_time})
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Data destinație *</Label>
                <Input type="date" value={copyDate} onChange={(e) => setCopyDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Personal destinație</Label>
                <PersonnelSelect
                  personnel={personnel}
                  value={copyPersonnelId}
                  onChange={setCopyPersonnelId}
                  emptyOptionLabel="Nealocată (tură deschisă)"
                  fullLabel
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCopyMode(false)}>
                Înapoi la editare
              </Button>
              <Button variant="accent" onClick={() => void handleCopyShift()} disabled={saving}>
                <Copy className="h-4 w-4" />
                {saving ? "Se copiază..." : "Copiază tura"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Personal alocat</Label>
                <PersonnelSelect
                  personnel={personnel}
                  value={personnelId}
                  onChange={handlePersonnelChange}
                  emptyOptionLabel="Tură nealocată (deschisă)"
                  disabled={!canEdit}
                  fullLabel
                />
              </div>

              <div className="space-y-1">
                <Label>Tip tură *</Label>
                <SelectNative
                  value={shiftTypeId}
                  onChange={(e) => handleShiftTypeChange(e.target.value)}
                  disabled={!canEdit}
                  fullLabel
                >
                  {shiftTypes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                      {st.default_start_time ? ` (${st.default_start_time}–${st.default_end_time})` : ""}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label>Echipă asignată</Label>
                  {canEdit && hasPermission("teams.manage") && (
                    <button
                      type="button"
                      onClick={() => setQuickTeamOpen(true)}
                      className="text-[11px] font-medium text-[#2878D0] hover:underline"
                    >
                      + Echipă nouă
                    </button>
                  )}
                </div>
                <SelectNative
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  disabled={!canEdit}
                  fullLabel
                >
                  <option value="">Fără echipă</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1">
                <Label>Data începerii *</Label>
                <Input
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  disabled={!canEdit}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label>Ora început *</Label>
                  <Input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    disabled={!canEdit}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Ora sfârșit *</Label>
                  <Input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    disabled={!canEdit}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Locație / Zonă operativă</Label>
                <Input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex: Sector 1 – Patrulă Auto 04"
                  disabled={!canEdit}
                />
              </div>

              <div className="space-y-1">
                <Label>Status tură · Durată: {durationInfo.hours}h</Label>
                <SelectNative
                  value={status}
                  onChange={(e) => setStatus(e.target.value as "draft" | "published" | "cancelled")}
                  disabled={!canEdit}
                  fullLabel
                >
                  <option value="draft">Ciornă</option>
                  {hasPermission("schedules.publish") && <option value="published">Publicată</option>}
                  {editingShift && <option value="cancelled">Anulată</option>}
                </SelectNative>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label>Note / Dispoziții</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Detalii misiune, dotare, indicații..."
                  disabled={!canEdit}
                />
              </div>
            </div>

            {/* Live Scheduling Conflict, Custom Rules & Suggestions Panel */}
            {validation &&
              (validation.has_errors ||
                validation.has_warnings ||
                (validation.rule_evaluation?.suggestions?.length ?? 0) > 0 ||
                (validation.rule_evaluation?.infos?.length ?? 0) > 0) && (
              <div className="space-y-2.5">
                {validation.errors.length > 0 && (
                  <div className="rounded-lg border border-[#DC4545]/50 bg-[#DC4545]/10 p-3 space-y-1.5 text-xs">
                    <div className="font-semibold text-[#DC4545] flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4" />
                      Conflicte blocante (nu pot fi suprascrise)
                    </div>
                    {validation.errors.map((err, i) => (
                      <p key={i} className="text-foreground">
                        • {err.message}
                      </p>
                    ))}
                  </div>
                )}

                {validation.warnings.length > 0 && (
                  <div className="rounded-lg border border-[#E9A23B]/50 bg-[#E9A23B]/10 p-3 space-y-2 text-xs">
                    <div className="font-semibold text-[#B45309] dark:text-[#FBBF24] flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4" />
                      Avertismente reguli planificare
                    </div>
                    {validation.warnings.map((w, i) => (
                      <p key={i} className="text-foreground">
                        • {w.message}
                      </p>
                    ))}

                    {!validation.has_errors && hasPermission("schedules.override") && (
                      <div className="pt-2 border-t border-[#E9A23B]/30 space-y-2">
                        <label className="flex items-center gap-2 font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={overrideConfirmed}
                            onChange={(e) => setOverrideConfirmed(e.target.checked)}
                            className="h-4 w-4 accent-[#E9A23B]"
                          />
                          Confirm explicit suprascrierea avertismentelor (se înregistrează în audit)
                        </label>
                        {overrideConfirmed && (
                          <Input
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Introduceți justificarea operativă (minim 5 caractere)..."
                            required
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(validation.rule_evaluation?.suggestions?.length ?? 0) > 0 && (
                  <div className="rounded-lg border border-[#2878D0]/35 bg-[#2878D0]/8 p-3 space-y-2 text-xs">
                    <div className="font-semibold text-[#2878D0] flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4" />
                      Sugestii din regulile de programare
                    </div>
                    {validation.rule_evaluation?.suggestions?.map((sug, i) => (
                      <div key={i} className="space-y-1.5">
                        <p className="text-foreground">{sug.message}</p>
                        {sug.candidates && sug.candidates.length > 0 && canEdit && (
                          <div className="flex flex-wrap gap-1.5">
                            {sug.candidates.map((cand) => (
                              <button
                                key={cand.personnel_id}
                                type="button"
                                onClick={() => handlePersonnelChange(String(cand.personnel_id))}
                                className="rounded-full border border-[#2878D0]/40 bg-background px-2.5 py-0.5 text-[11px] font-medium text-[#2878D0] hover:bg-[#2878D0] hover:text-white transition-colors"
                              >
                                Alocă: {cand.full_name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <DialogFooter className="flex-wrap gap-2 sm:justify-between">
              <div className="flex items-center gap-2">
                {editingShift && hasPermission("schedules.delete") && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => void handleDelete()}
                    disabled={deleting}
                  >
                    <Trash2 className="h-4 w-4" />
                    Șterge
                  </Button>
                )}
                {editingShift && hasPermission("schedules.create") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCopyMode(true)}
                  >
                    <Copy className="h-4 w-4" />
                    Copiază
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Anulează
                </Button>
                {canEdit && (
                  <Button
                    type="submit"
                    variant="accent"
                    disabled={
                      saving ||
                      Boolean(validation?.has_errors) ||
                      Boolean(validation?.has_warnings && (!overrideConfirmed || overrideReason.trim().length < 5))
                    }
                  >
                    {saving ? "Se salvează..." : editingShift ? "Salvează tura" : "Creează tura"}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
    <QuickTeamModal
      open={quickTeamOpen}
      onOpenChange={setQuickTeamOpen}
      compact
      onCreated={(team) => {
        setTeamId(String(team.id));
      }}
    />
    </>
  );
}
