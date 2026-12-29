import React, { useEffect, useState } from "react";
import { Tags } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { formatShiftTypeCode } from "@/lib/labels";
import type { ShiftType } from "@/types";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ShiftLabelManagerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shiftTypes: ShiftType[];
  onCreated: () => void;
}

const emptyForm = {
  code: "",
  name: "",
  color: "#2878D0",
  default_start_time: "",
  default_end_time: "",
  crosses_midnight: false,
  description: "",
};

const PHOTO_CODES = ["S1", "S2", "S3", "L", "CO", "CM", "PN", "CD", "PT", "R", "PN2", "PN4", "PN6", "CP", "EZ", "M", "J", "V", "S", "D"];
const LEAVE_CODES = new Set(["CM", "CO", "CP"]);
const DEFAULT_CODE_ALIASES: Record<string, string> = { MORNING: "S1", AFTERNOON: "S2", NIGHT: "S3" };
const DEFAULT_NAMES: Record<string, string> = {
  S1: "Schimb 1",
  S2: "Schimb 2",
  S3: "Schimb 3",
  L: "Liber",
  PN: "Program Normal",
  CD: "Conducere defensivă",
  PT: "Pregătire tactică",
  R: "Recuperare",
  PN2: "Program Normal",
  PN4: "Program Normal",
  PN6: "Program Normal",
};

function defaultName(code: string) {
  return DEFAULT_NAMES[code] || `Etichetă ${code}`;
}

export function ShiftLabelManagerModal({ open, onOpenChange, shiftTypes, onCreated }: ShiftLabelManagerModalProps) {
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const addableCodes = PHOTO_CODES.filter(
    (code) => !LEAVE_CODES.has(code) && !shiftTypes.some((type) => {
      const existingCode = type.code.toUpperCase();
      return existingCode === code || DEFAULT_CODE_ALIASES[existingCode] === code;
    })
  );

  useEffect(() => {
    if (open) {
      const code = addableCodes[0] || "";
      setForm({ ...emptyForm, code, name: code ? defaultName(code) : "" });
    }
  }, [open, addableCodes.join(",")]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    if (!PHOTO_CODES.includes(code) || name.length < 2) {
      toast.error("Alege un cod din graficul atașat și introdu o denumire de cel puțin 2 caractere.");
      return;
    }
    setBusy(true);
    try {
      await api.post("/api/v1/settings/shift-types", {
        ...form,
        code,
        name,
        description: form.description.trim(),
        is_active: true,
      });
      toast.success(`Eticheta ${code} a fost adăugată.`);
      onOpenChange(false);
      onCreated();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Eticheta nu a putut fi adăugată.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Tags className="h-5 w-5 text-[#2878D0]" />
            Etichete de program
          </DialogTitle>
          <DialogDescription>
            Alege un cod din grafic și ajustează denumirea sau detaliile. Intervalul poate rămâne gol și poate fi configurat când aloci eticheta. CO, CM și CP se preiau automat din Concedii.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border bg-muted/30 p-2.5">
          <div className="flex flex-wrap gap-1.5">
          {shiftTypes.length === 0 ? (
            <span className="text-xs text-muted-foreground">Nu există etichete active.</span>
          ) : shiftTypes.map((type) => (
            <span key={type.id} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2 py-1 text-[11px]">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: type.color }} />
              <strong className="font-mono">{formatShiftTypeCode(type.code)}</strong>
              <span className="text-muted-foreground">{type.name}</span>
            </span>
          ))}
          </div>
          <div className="flex flex-wrap gap-1.5 border-t pt-2">
            {(["CO", "CM", "CP"] as const).map((code) => (
              <span key={code} className="inline-flex items-center gap-1.5 rounded-full border border-dashed bg-card px-2 py-1 text-[11px] text-muted-foreground">
                <strong className="font-mono">{code}</strong>
                <span>din Concedii</span>
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={(event) => void save(event)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="shift-label-code">Cod din fotografie *</Label>
              <select
                id="shift-label-code"
                value={form.code}
                onChange={(event) => {
                  const code = event.target.value;
                  setForm((current) => ({ ...current, code, name: defaultName(code) }));
                }}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                required
                disabled={addableCodes.length === 0}
              >
                {addableCodes.length === 0 ? (
                  <option value="">Toate codurile de tură din fotografie sunt deja adăugate</option>
                ) : addableCodes.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shift-label-name">Denumire *</Label>
              <Input
                id="shift-label-name"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="Denumire program"
                maxLength={100}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shift-label-start">Ora de început (opțional)</Label>
              <Input
                id="shift-label-start"
                type="time"
                value={form.default_start_time}
                onChange={(event) => setForm((current) => ({ ...current, default_start_time: event.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shift-label-end">Ora de sfârșit (opțional)</Label>
              <Input
                id="shift-label-end"
                type="time"
                value={form.default_end_time}
                onChange={(event) => setForm((current) => ({ ...current, default_end_time: event.target.value }))}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="shift-label-description">Detalii</Label>
              <Textarea
                id="shift-label-description"
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                placeholder="Completează aici detaliile codului, dacă este nevoie."
                maxLength={255}
                rows={2}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="shift-label-color">Culoare în grafic</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="shift-label-color"
                  type="color"
                  value={form.color}
                  onChange={(event) => setForm((current) => ({ ...current, color: event.target.value }))}
                  className="h-10 w-14 p-1"
                />
                <span className="text-xs text-muted-foreground">Culoarea apare în celule și în legendă.</span>
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={form.crosses_midnight}
              onChange={(event) => setForm((current) => ({ ...current, crosses_midnight: event.target.checked }))}
              className="h-4 w-4 accent-[#2878D0]"
            />
            Tura trece de miezul nopții
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Anulează</Button>
            <Button type="submit" variant="accent" disabled={busy || addableCodes.length === 0}>{busy ? "Se salvează…" : "Adaugă eticheta"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
