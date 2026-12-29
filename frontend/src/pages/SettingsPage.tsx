import React, { useEffect, useState } from "react";
import { Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Clock,
  DatabaseBackup,
  Edit2,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatShiftTypeCode } from "@/lib/labels";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { ShiftType } from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  DatabaseBackupSection,
  type BackupTab,
} from "@/components/settings/DatabaseBackupSection";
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

type MainTab = "general" | "scheduling" | "security" | "backup" | "demo-data";
type SchedulingSubTab = "rules" | "shift-types";

const VALID_MAIN_TABS: MainTab[] = ["general", "scheduling", "security", "backup", "demo-data"];
const VALID_SCHEDULING_SUBTABS: SchedulingSubTab[] = ["rules", "shift-types"];
const VALID_BACKUP_SUBTABS: BackupTab[] = ["archives", "policy", "cli"];

export function SettingsPage() {
  const qc = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, refreshSetupStatus } = useAuth();
  const { setLang } = useI18n();
  const isSuperAdmin = Boolean(user?.is_superadmin);

  // Parse `/settings/:tab/:subtab` from URL
  const segments = location.pathname
    .replace(/^\/settings\/?/, "")
    .split("/")
    .filter(Boolean);
  const rawMain = segments[0] as MainTab | undefined;
  const rawSub = segments[1];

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

  // Canonical URL redirects for root / missing subtabs / unauthorized tabs
  if (!rawMain || !VALID_MAIN_TABS.includes(rawMain)) {
    return <Navigate to="/settings/general" replace />;
  }
  if (rawMain === "demo-data" && !isSuperAdmin) {
    return <Navigate to="/settings/general" replace />;
  }
  if (
    rawMain === "scheduling" &&
    (!rawSub || !VALID_SCHEDULING_SUBTABS.includes(rawSub as SchedulingSubTab))
  ) {
    return <Navigate to="/settings/scheduling/rules" replace />;
  }
  if (
    rawMain === "backup" &&
    (!rawSub || !VALID_BACKUP_SUBTABS.includes(rawSub as BackupTab))
  ) {
    return <Navigate to="/settings/backup/archives" replace />;
  }
  if ((rawMain === "general" || rawMain === "security" || rawMain === "demo-data") && rawSub) {
    return <Navigate to={`/settings/${rawMain}`} replace />;
  }

  const activeMain: MainTab = rawMain;
  const activeSchedulingSub: SchedulingSubTab =
    rawMain === "scheduling" ? (rawSub as SchedulingSubTab) : "rules";
  const activeBackupSub: BackupTab =
    rawMain === "backup" ? (rawSub as BackupTab) : "archives";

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

  const mainTabs: {
    key: MainTab;
    label: string;
    to: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { key: "general", label: "Configurare Generală", to: "/settings/general", icon: Sliders },
    {
      key: "scheduling",
      label: "Planificare & Tipuri Ture",
      to: "/settings/scheduling/rules",
      icon: Clock,
      badge: data?.shift_types?.length,
    },
    { key: "security", label: "Securitate", to: "/settings/security", icon: Shield },
    {
      key: "backup",
      label: "Backup Bază de Date",
      to: "/settings/backup/archives",
      icon: DatabaseBackup,
    },
    ...(isSuperAdmin
      ? [
          {
            key: "demo-data" as MainTab,
            label: "Date Demonstrative",
            to: "/settings/demo-data",
            icon: RotateCcw,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Setări Sistem și Reguli Planificare"
        subtitle="Configurați parametrii unității, regulile de odihnă și ore de lucru, securitatea, tipurile de ture și strategia de backup."
      />

      {/* Primary URL-Driven Settings Navigation Tabs */}
      <div className="rounded-xl border bg-card p-1.5 shadow-xs">
        <nav
          aria-label="Secțiuni setări sistem"
          className="flex flex-wrap gap-1"
        >
          {mainTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeMain === tab.key;
            return (
              <NavLink
                key={tab.key}
                to={tab.to}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-[13px] font-semibold transition-all min-h-[38px]",
                  isActive
                    ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
                {typeof tab.badge === "number" && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums",
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-muted text-foreground border"
                    )}
                  >
                    {tab.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* TAB 1: CONFIGURARE GENERALĂ (/settings/general) */}
      {activeMain === "general" && (
        <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-[#2878D0]" /> Configurare Generală Unitate
              </CardTitle>
              <CardDescription>
                Identitatea aplicației, denumirea unității de poliție, fusul orar și limba implicită a interfeței.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Denumire aplicație</Label>
                  <Input
                    value={String(form.app_name || "")}
                    onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Unitate de poliție</Label>
                  <Input
                    value={String(form.department_name || "")}
                    onChange={(e) => setForm({ ...form, department_name: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Cod identificare unitate</Label>
                  <Input
                    value={String(form.department_id || "")}
                    onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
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
                <div className="space-y-1.5">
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

              <div className="flex justify-end border-t pt-4">
                <Button type="submit" variant="accent" disabled={saving}>
                  <Save className="h-4 w-4" />
                  {saving ? "Se salvează..." : "Salvează configurarea generală"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}

      {/* TAB 2: PLANIFICARE & TIPURI TURE (/settings/scheduling/*) */}
      {activeMain === "scheduling" && (
        <div className="space-y-4">
          {/* Subtabs with dedicated URLs */}
          <div className="inline-flex flex-wrap gap-1 rounded-lg border bg-muted/45 p-1">
            <NavLink
              to="/settings/scheduling/rules"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                activeSchedulingSub === "rules"
                  ? "bg-card text-foreground shadow-xs border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Clock className="h-3.5 w-3.5 text-[#2878D0]" />
              Praguri și Limite Planificare
            </NavLink>
            <NavLink
              to="/settings/scheduling/shift-types"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                activeSchedulingSub === "shift-types"
                  ? "bg-card text-foreground shadow-xs border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Layers className="h-3.5 w-3.5 text-[#2878D0]" />
              Tipuri de Ture Configurate
              <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-foreground">
                {data?.shift_types?.length ?? 0}
              </span>
            </NavLink>
          </div>

          {/* SUBTAB 2A: /settings/scheduling/rules */}
          {activeSchedulingSub === "rules" && (
            <form onSubmit={(e) => void handleSaveSettings(e)}>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Clock className="h-4 w-4 text-[#2878D0]" /> Reguli și Praguri Planificare Ture
                  </CardTitle>
                  <CardDescription>
                    Pragurile implicite utilizate de motorul automat de validare, detectare a conflictelor și odihnă minimă.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>Odihnă minimă între ture (ore)</Label>
                      <Input
                        type="number"
                        min={1}
                        max={48}
                        value={Number(form.min_rest_hours ?? 12)}
                        onChange={(e) => setForm({ ...form, min_rest_hours: Number(e.target.value) })}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Intervalul minim de repaus între sfârșitul unei ture și începutul următoarei.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Durată maximă recomandată / tură (ore)</Label>
                      <Input
                        type="number"
                        min={1}
                        max={24}
                        value={Number(form.max_shift_hours ?? 12)}
                        onChange={(e) => setForm({ ...form, max_shift_hours: Number(e.target.value) })}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Turele care depășesc acest prag declanșează automat un avertisment la planificare.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Limită ore lucrate / săptămână</Label>
                      <Input
                        type="number"
                        min={8}
                        max={84}
                        value={Number(form.max_weekly_hours ?? 48)}
                        onChange={(e) => setForm({ ...form, max_weekly_hours: Number(e.target.value) })}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Pragul săptămânal cumulat per cadru de poliție monitorizat în calendar și rapoarte.
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end border-t pt-4">
                    <Button type="submit" variant="accent" disabled={saving}>
                      <Save className="h-4 w-4" />
                      {saving ? "Se salvează..." : "Salvează regulile de planificare"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </form>
          )}

          {/* SUBTAB 2B: /settings/scheduling/shift-types */}
          {activeSchedulingSub === "shift-types" && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="text-base">Tipuri de Ture Configurate</CardTitle>
                  <CardDescription>
                    Culori, coduri și intervale implicite pentru calendarul de planificare și motorul de reguli.
                  </CardDescription>
                </div>
                <Button variant="accent" size="sm" onClick={openCreateSt}>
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
          )}
        </div>
      )}

      {/* TAB 3: POLITICI SECURITATE (/settings/security) */}
      {activeMain === "security" && (
        <form onSubmit={(e) => void handleSaveSettings(e)}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4 text-[#16A36A]" /> Politici Securitate și Sesiuni
              </CardTitle>
              <CardDescription>
                Protecție împotriva autentificărilor eșuate repetate, blocare temporară și expirare automată a sesiunilor.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Încercări eșuate până la blocare</Label>
                  <Input
                    type="number"
                    min={3}
                    max={20}
                    value={Number(form.max_failed_logins ?? 5)}
                    onChange={(e) => setForm({ ...form, max_failed_logins: Number(e.target.value) })}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Numărul maxim de parole greșite consecutive înainte de blocarea contului.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Durată blocare cont (minute)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={Number(form.lockout_minutes ?? 15)}
                    onChange={(e) => setForm({ ...form, lockout_minutes: Number(e.target.value) })}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Intervalul în care autentificarea rămâne blocată după atingerea limitei.
                  </p>
                </div>
                <div className="space-y-1.5">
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
                  <p className="text-[11px] text-muted-foreground">
                    Durata maximă de valabilitate a unei sesiuni autentificate (implicit 480 min = 8 ore).
                  </p>
                </div>
              </div>

              <div className="flex justify-end border-t pt-4">
                <Button type="submit" variant="accent" disabled={saving}>
                  <Save className="h-4 w-4" />
                  {saving ? "Se salvează..." : "Salvează politicile de securitate"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}

      {/* TAB 4: BACKUP BAZĂ DE DATE (/settings/backup/archives|policy|cli) */}
      {activeMain === "backup" && (
        <DatabaseBackupSection
          activeTab={activeBackupSub}
          onTabChange={(nextTab) => navigate(`/settings/backup/${nextTab}`)}
        />
      )}

      {/* TAB 5: DATE DEMONSTRATIVE (/settings/demo-data, Super Admin only) */}
      {activeMain === "demo-data" && isSuperAdmin && (
        <Card className="border-[#E9A23B]/45">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <RotateCcw className="h-4 w-4 text-[#E9A23B]" /> Gestionare Date Demonstrative
            </CardTitle>
            <CardDescription>
              Resetați datele demonstrative sintetice la starea inițială (pentru luna și săptămâna curentă) sau ștergeți toate datele operaționale pentru a începe de la zero. Conturile de utilizator, rolurile, setările și jurnalul de audit rămân intacte.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {data?.operational_counts && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs">
                {[
                  { label: "Departamente", val: data.operational_counts.departments },
                  { label: "Echipe", val: data.operational_counts.teams },
                  { label: "Personal", val: data.operational_counts.personnel },
                  { label: "Ture planificate", val: data.operational_counts.shifts },
                  { label: "Concedii / Absențe", val: data.operational_counts.availabilities },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border bg-muted/35 py-3 px-2">
                    <div className="text-[11px] text-muted-foreground">{item.label}</div>
                    <div className="text-lg font-bold tabular-nums mt-0.5">{item.val}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 border-t pt-4">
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

      {/* Demo Data Confirmation Dialog */}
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
