import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock, Database, Edit2, Plus, RotateCcw, Save, Shield, Sliders, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatShiftTypeCode } from "@/lib/labels";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import type { ShiftType } from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function SettingsPage() {
  const qc = useQueryClient();
  const { user, refreshSetupStatus } = useAuth();
  const { setLang } = useI18n();

  const { data } = useQuery({
    queryKey: ["system-settings"],
    queryFn: () =>
      api.get<{
        settings: Record<string, string | number>;
        shift_types: ShiftType[];
        operational_counts?: {
          departments: number;
          teams: number;
          personnel: number;
          shifts: number;
          availabilities: number;
        };
      }>("/api/v1/settings"),
  });

  const [form, setForm] = useState<Record<string, string | number>>({});
  const [saving, setSaving] = useState(false);
  const [demoAction, setDemoAction] = useState<"reset" | "clear" | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  // Shift type modal
  const [stModalOpen, setStModalOpen] = useState(false);
  const [editingSt, setEditingSt] = useState<ShiftType | null>(null);
  const [deleteStTarget, setDeleteStTarget] = useState<ShiftType | null>(null);
  const [stForm, setStForm] = useState({
    name: "",
    code: "",
    color: "#2878D0",
    default_start_time: "08:00",
    default_end_time: "16:00",
    crosses_midnight: false,
    description: "",
    is_active: true,
  });

  useEffect(() => {
    if (data?.settings) {
      setForm(data.settings);
    }
  }, [data?.settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put("/api/v1/settings", form);
      if (form.language === "ro" || form.language === "en") {
        setLang(form.language);
      }
      await refreshSetupStatus();
      await qc.invalidateQueries({ queryKey: ["system-settings"] });
      toast.success("Setările sistemului au fost salvate.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    } finally {
      setSaving(false);
    }
  };

  const openCreateSt = () => {
    setEditingSt(null);
    setStForm({
      name: "",
      code: "",
      color: "#2878D0",
      default_start_time: "08:00",
      default_end_time: "16:00",
      crosses_midnight: false,
      description: "",
      is_active: true,
    });
    setStModalOpen(true);
  };

  const openEditSt = (st: ShiftType) => {
    setEditingSt(st);
    setStForm({
      name: st.name,
      code: st.code,
      color: st.color,
      default_start_time: st.default_start_time || "",
      default_end_time: st.default_end_time || "",
      crosses_midnight: st.crosses_midnight,
      description: st.description || "",
      is_active: st.is_active,
    });
    setStModalOpen(true);
  };

  const saveShiftType = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingSt) {
        await api.put(`/api/v1/settings/shift-types/${editingSt.id}`, stForm);
        toast.success("Tip de tură actualizat.");
      } else {
        await api.post("/api/v1/settings/shift-types", stForm);
        toast.success("Tip de tură adăugat.");
      }
      setStModalOpen(false);
      await qc.invalidateQueries({ queryKey: ["system-settings"] });
      await qc.invalidateQueries({ queryKey: ["shift-types"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare.");
    }
  };

  const deleteShiftType = async () => {
    if (!deleteStTarget) return;
    try {
      await api.delete(`/api/v1/settings/shift-types/${deleteStTarget.id}`);
      toast.success("Tip de tură șters.");
      setDeleteStTarget(null);
      await qc.invalidateQueries({ queryKey: ["system-settings"] });
      await qc.invalidateQueries({ queryKey: ["shift-types"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Nu se poate șterge.");
      setDeleteStTarget(null);
    }
  };

  const executeDemoAction = async () => {
    if (!demoAction) return;
    setDemoBusy(true);
    try {
      const endpoint =
        demoAction === "reset"
          ? "/api/v1/settings/demo-data/reset"
          : "/api/v1/settings/demo-data/clear";
      const res = await api.post<{ message: string }>(endpoint);
      toast.success(res.message);
      setDemoAction(null);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Operațiunea a eșuat.");
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Setări Sistem și Reguli Planificare"
        subtitle="Configurați parametrii unității, regulile de odihnă și ore de lucru, securitatea și tipurile de ture."
      />

      <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-3">
          {/* General Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-[#2878D0]" /> Configurare Generală
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label>Denumire aplicație</Label>
                <Input
                  value={String(form.app_name || "")}
                  onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Unitate de poliție</Label>
                <Input
                  value={String(form.department_name || "")}
                  onChange={(e) => setForm({ ...form, department_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Cod identificare unitate</Label>
                <Input
                  value={String(form.department_id || "")}
                  onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label>Fus orar</Label>
                  <SelectNative
                    value={String(form.timezone || "Europe/Bucharest")}
                    onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  >
                    <option value="Europe/Bucharest">România (București)</option>
                    <option value="UTC">UTC</option>
                    <option value="Europe/London">Europa / Londra</option>
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Limbă implicită</Label>
                  <SelectNative
                    value={String(form.language || "ro")}
                    onChange={(e) => setForm({ ...form, language: e.target.value })}
                  >
                    <option value="ro">Română</option>
                    <option value="en">Engleză</option>
                  </SelectNative>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Scheduling Rules */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4 text-[#2878D0]" /> Reguli Planificare Ture
              </CardTitle>
              <CardDescription>Praguri pentru motorul automat de validare și conflicte.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label>Odihnă minimă între ture (ore)</Label>
                <Input
                  type="number"
                  min={1}
                  max={48}
                  value={Number(form.min_rest_hours ?? 12)}
                  onChange={(e) => setForm({ ...form, min_rest_hours: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Durată maximă recomandată / tură (ore)</Label>
                <Input
                  type="number"
                  min={1}
                  max={24}
                  value={Number(form.max_shift_hours ?? 12)}
                  onChange={(e) => setForm({ ...form, max_shift_hours: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Limită ore lucrate / săptămână</Label>
                <Input
                  type="number"
                  min={8}
                  max={84}
                  value={Number(form.max_weekly_hours ?? 48)}
                  onChange={(e) => setForm({ ...form, max_weekly_hours: Number(e.target.value) })}
                />
              </div>
            </CardContent>
          </Card>

          {/* Security Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4 text-[#16A36A]" /> Politici Securitate
              </CardTitle>
              <CardDescription>Protecție autentificare și expirare sesiuni.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label>Încercări eșuate până la blocare</Label>
                <Input
                  type="number"
                  min={3}
                  max={20}
                  value={Number(form.max_failed_logins ?? 5)}
                  onChange={(e) => setForm({ ...form, max_failed_logins: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Durată blocare cont (minute)</Label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={Number(form.lockout_minutes ?? 15)}
                  onChange={(e) => setForm({ ...form, lockout_minutes: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Durată sesiune (minute)</Label>
                <Input
                  type="number"
                  min={15}
                  max={10080}
                  value={Number(form.session_timeout_minutes ?? 480)}
                  onChange={(e) =>
                    setForm({ ...form, session_timeout_minutes: Number(e.target.value) })
                  }
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end">
          <Button type="submit" variant="accent" disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? "Se salvează..." : "Salvează toate setările"}
          </Button>
        </div>
      </form>

      {/* Shift Types Configuration */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Tipuri de Ture Configurate</CardTitle>
            <CardDescription>Culori, coduri și intervale implicite pentru calendarul de planificare.</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={openCreateSt}>
            <Plus className="h-4 w-4" /> Tip tură nou
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.shift_types ?? []).map((st) => (
              <div
                key={st.id}
                className="flex items-center justify-between gap-2 rounded-lg border p-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-8 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: st.color }}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{st.name}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {formatShiftTypeCode(st.code)} ·{" "}
                      {st.default_start_time
                        ? `${st.default_start_time}–${st.default_end_time}${st.crosses_midnight ? " (+1 zi)" : ""}`
                        : "Interval flexibil"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button variant="ghost" size="icon-sm" onClick={() => openEditSt(st)}>
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-[#DC4545]"
                    onClick={() => setDeleteStTarget(st)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Demo Data Management & Backup Info */}
      <div className="grid gap-5 lg:grid-cols-2">
        {user?.is_superadmin && (
          <Card className="border-[#E9A23B]/45">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RotateCcw className="h-4 w-4 text-[#E9A23B]" /> Gestionare Date Demonstrative
              </CardTitle>
              <CardDescription>
                Resetați datele demonstrative sintetice la starea inițială (pentru luna și săptămâna curentă) sau ștergeți toate datele operaționale pentru a începe de la zero. Conturile de utilizator, rolurile, setările și jurnalul de audit rămân intacte.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {data?.operational_counts && (
                <div className="grid grid-cols-5 gap-2 text-center text-xs">
                  {[
                    { label: "Dept.", val: data.operational_counts.departments },
                    { label: "Echipe", val: data.operational_counts.teams },
                    { label: "Personal", val: data.operational_counts.personnel },
                    { label: "Ture", val: data.operational_counts.shifts },
                    { label: "Concedii", val: data.operational_counts.availabilities },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border bg-muted/35 py-2 px-1">
                      <div className="text-[10px] text-muted-foreground">{item.label}</div>
                      <div className="text-sm font-bold tabular-nums">{item.val}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={() => setDemoAction("reset")}
                >
                  <RotateCcw className="h-4 w-4" />
                  Resetează / Reîncarcă datele demo
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => setDemoAction("clear")}
                >
                  <Trash2 className="h-4 w-4" />
                  Șterge toate datele demo
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-[#2878D0]" /> Strategie Backup Bază de Date
            </CardTitle>
            <CardDescription>
              PostgreSQL utilizează volum persistent și scripturi dedicate de backup comprimat (`postgres/backup.sh` și `postgres/restore.sh`).
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground font-mono bg-muted/30 mx-5 mb-5 p-3 rounded-lg border">
            ./postgres/backup.sh  # Salvare automată .sql.gz cu retenție 30 zile
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={demoAction !== null}
        onOpenChange={(o) => !o && setDemoAction(null)}
        title={
          demoAction === "reset"
            ? "Confirmare resetare date demonstrative"
            : "Confirmare ștergere date demonstrative"
        }
        description={
          demoAction === "reset"
            ? "Toate departamentele, echipele, fișele de personal, turele și disponibilitățile curente vor fi înlocuite cu setul demonstrativ proaspăt pentru luna și săptămâna curentă. Conturile, rolurile, setările și jurnalul de audit NU vor fi șterse."
            : "Toate departamentele, echipele, fișele de personal, turele, disponibilitățile și notificările curente vor fi șterse definitiv pentru a porni de la zero. Conturile, rolurile, setările și jurnalul de audit vor fi păstrate."
        }
        confirmLabel={
          demoAction === "reset" ? "Resetează și reîncarcă datele demo" : "Șterge datele definitiv"
        }
        variant={demoAction === "reset" ? "accent" : "destructive"}
        loading={demoBusy}
        onConfirm={executeDemoAction}
      />

      {/* Shift Type Modal */}
      <Dialog open={stModalOpen} onOpenChange={setStModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingSt ? `Editare: ${editingSt.name}` : "Tip de tură nou"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void saveShiftType(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Denumire *</Label>
                <Input value={stForm.name} onChange={(e) => setStForm({ ...stForm, name: e.target.value })} required />
              </div>
              <div className="space-y-1">
                <Label>Cod *</Label>
                <Input
                  value={editingSt ? formatShiftTypeCode(stForm.code) : stForm.code}
                  disabled={Boolean(editingSt)}
                  onChange={(e) => setStForm({ ...stForm, code: e.target.value.toUpperCase() })}
                  placeholder="Ex: NOAPTE"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Ora început implicită</Label>
                <Input
                  type="time"
                  value={stForm.default_start_time}
                  onChange={(e) => setStForm({ ...stForm, default_start_time: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Ora sfârșit implicită</Label>
                <Input
                  type="time"
                  value={stForm.default_end_time}
                  onChange={(e) => setStForm({ ...stForm, default_end_time: e.target.value })}
                />
              </div>
              <div className="space-y-1 col-span-2">
                <Label>Culoare calendar</Label>
                <div className="flex items-center gap-2">
                  <Input
                    type="color"
                    value={stForm.color}
                    onChange={(e) => setStForm({ ...stForm, color: e.target.value })}
                    className="h-10 w-14 p-1"
                  />
                  <Input value={stForm.color} onChange={(e) => setStForm({ ...stForm, color: e.target.value })} />
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={stForm.crosses_midnight}
                onChange={(e) => setStForm({ ...stForm, crosses_midnight: e.target.checked })}
                className="h-4 w-4 accent-[#2878D0]"
              />
              Traversează miezul nopții
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStModalOpen(false)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent">
                Salvează
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteStTarget)}
        onOpenChange={(o) => !o && setDeleteStTarget(null)}
        title="Ștergere tip de tură"
        description={`Sigur doriți să ștergeți tipul de tură „${deleteStTarget?.name}”? Tipurile utilizate în planificări existente nu pot fi șterse.`}
        onConfirm={deleteShiftType}
      />
    </div>
  );
}
