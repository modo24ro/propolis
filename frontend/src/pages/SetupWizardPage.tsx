import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: 1, title: "Configurare Unitate", icon: Building2 },
  { id: 2, title: "Cont Administrator", icon: UserPlus },
  { id: 3, title: "Securitate", icon: ShieldCheck },
  { id: 4, title: "Finalizare", icon: CheckCircle2 },
];

export function SetupWizardPage() {
  const navigate = useNavigate();
  const { refreshSetupStatus } = useAuth();
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  const [form, setForm] = useState({
    app_name: "Police Staff Manager",
    department_name: "Secția 4 Poliție Iași",
    department_id: "S4-IS-01",
    default_timezone: "Europe/Bucharest",
    default_language: "ro",
    load_demo_data: true,
    full_name: "",
    username: "admin",
    email: "",
    password: "",
    password_confirm: "",
  });

  const passwordChecks = useMemo(() => {
    const p = form.password;
    return [
      { label: "Minim 10 caractere", ok: p.length >= 10 },
      { label: "Cel puțin o literă mare (A–Z)", ok: /[A-Z]/.test(p) },
      { label: "Cel puțin o literă mică (a–z)", ok: /[a-z]/.test(p) },
      { label: "Cel puțin o cifră (0–9)", ok: /\d/.test(p) },
      { label: "Cel puțin un caracter special (!@#$...)", ok: /[^A-Za-z0-9]/.test(p) },
      { label: "Confirmarea parolei coincide", ok: p.length > 0 && p === form.password_confirm },
    ];
  }, [form.password, form.password_confirm]);

  const strengthScore = passwordChecks.slice(0, 5).filter((c) => c.ok).length;
  const allPasswordOk = passwordChecks.every((c) => c.ok);

  const canProceedStep1 =
    form.app_name.trim().length >= 2 &&
    form.department_name.trim().length >= 2 &&
    form.department_id.trim().length >= 2;

  const canProceedStep2 =
    form.full_name.trim().length >= 3 &&
    /^[a-zA-Z0-9._-]{3,50}$/.test(form.username.trim()) &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim()) &&
    allPasswordOk;

  const handleInitialize = async () => {
    setSubmitting(true);
    try {
      await api.post("/api/v1/setup/initialize", form);
      await refreshSetupStatus();
      setStep(4);
      toast.success("Sistemul a fost inițializat cu succes!");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Eroare la inițializare.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-[#0A111C] via-[#101C2C] to-[#1D3048] flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl space-y-5">
        {/* Header Brand */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
          <BrandLogo variant="full" onDark className="self-start" imgClassName="h-16 sm:h-[70px] w-auto drop-shadow" />
          <div className="sm:text-right">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">
              Inițializare Sistem
            </h1>
            <p className="text-xs text-slate-300">
              Configurare inițială și creare cont Super Administrator
            </p>
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const done = step > s.id;
            return (
              <div
                key={s.id}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all",
                  active
                    ? "border-[#2878D0] bg-[#2878D0] text-white shadow"
                    : done
                    ? "border-[#16A36A]/50 bg-[#16A36A]/15 text-[#4ADE80]"
                    : "border-white/10 bg-white/5 text-slate-400"
                )}
              >
                {done ? <Check className="h-4 w-4 shrink-0" /> : <Icon className="h-4 w-4 shrink-0" />}
                <span className="truncate hidden sm:inline">{s.title}</span>
                <span className="sm:hidden">{s.id}</span>
              </div>
            );
          })}
        </div>

        <Card className="border-slate-700/60 shadow-2xl">
          {step === 1 && (
            <>
              <CardHeader>
                <CardTitle>Pasul 1 — Configurare aplicație și unitate</CardTitle>
                <CardDescription>
                  Definiți identitatea unității de poliție și parametrii regionali impliciți.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app_name">Denumire aplicație</Label>
                    <Input
                      id="app_name"
                      value={form.app_name}
                      onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="department_name">Denumire unitate de poliție</Label>
                    <Input
                      id="department_name"
                      value={form.department_name}
                      onChange={(e) => setForm({ ...form, department_name: e.target.value })}
                      placeholder="Ex: Secția 4 Poliție Iași"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="department_id">Identificator unitate</Label>
                    <Input
                      id="department_id"
                      value={form.department_id}
                      onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                      placeholder="Ex: S4-IS-01"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="default_timezone">Fus orar implicit</Label>
                    <SelectNative
                      id="default_timezone"
                      value={form.default_timezone}
                      onChange={(e) => setForm({ ...form, default_timezone: e.target.value })}
                    >
                      <option value="Europe/Bucharest">Europe/Bucharest (EET/EEST)</option>
                      <option value="UTC">UTC</option>
                      <option value="Europe/London">Europe/London</option>
                      <option value="Europe/Berlin">Europe/Berlin</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="default_language">Limbă implicită interfață</Label>
                    <SelectNative
                      id="default_language"
                      value={form.default_language}
                      onChange={(e) => setForm({ ...form, default_language: e.target.value })}
                    >
                      <option value="ro">Română (RO)</option>
                      <option value="en">English (EN)</option>
                    </SelectNative>
                  </div>
                </div>

                <label className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.load_demo_data}
                    onChange={(e) => setForm({ ...form, load_demo_data: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-input accent-[#2878D0]"
                  />
                  <div className="text-xs leading-relaxed">
                    <span className="font-semibold text-foreground block">
                      Încarcă date demonstrative sintetice (recomandat pentru evaluare)
                    </span>
                    <span className="text-muted-foreground">
                      Populează 4 departamente, 5 echipe operative, 18 cadre de poliție sintetice și programul săptămânal curent. Nu conține date reale.
                    </span>
                  </div>
                </label>

                <div className="flex justify-end pt-2">
                  <Button variant="accent" onClick={() => setStep(2)} disabled={!canProceedStep1}>
                    Continuă către Cont Administrator
                  </Button>
                </div>
              </CardContent>
            </>
          )}

          {step === 2 && (
            <>
              <CardHeader>
                <CardTitle>Pasul 2 — Creare cont Super Administrator</CardTitle>
                <CardDescription>
                  Acest cont va primi rolul Super Administrator cu acces complet. Crearea ulterioară prin acest wizard va fi blocată permanent.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="full_name">Nume complet</Label>
                    <Input
                      id="full_name"
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      placeholder="Ex: Comisar șef Ion Popescu"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="username">Nume utilizator</Label>
                    <Input
                      id="username"
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value })}
                      placeholder="admin"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Adresă email</Label>
                    <Input
                      id="email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="admin@sectia4.local"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password">Parolă</Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPwd ? "text" : "password"}
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder="Minim 10 caractere complexe"
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                      >
                        {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password_confirm">Confirmare parolă</Label>
                    <Input
                      id="password_confirm"
                      type={showPwd ? "text" : "password"}
                      value={form.password_confirm}
                      onChange={(e) => setForm({ ...form, password_confirm: e.target.value })}
                      placeholder="Reintroduceți parola"
                    />
                  </div>
                </div>

                {/* Live Password Strength Meter */}
                <div className="rounded-lg border bg-muted/35 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">Complexitate parolă</span>
                    <span
                      className={cn(
                        "font-semibold",
                        strengthScore <= 2
                          ? "text-[#DC4545]"
                          : strengthScore <= 4
                          ? "text-[#E9A23B]"
                          : "text-[#16A36A]"
                      )}
                    >
                      {strengthScore <= 2 ? "Slabă" : strengthScore <= 4 ? "Medie" : "Puternică"}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <div
                        key={lvl}
                        className={cn(
                          "h-1.5 rounded-full transition-colors",
                          strengthScore >= lvl
                            ? strengthScore <= 2
                              ? "bg-[#DC4545]"
                              : strengthScore <= 4
                              ? "bg-[#E9A23B]"
                              : "bg-[#16A36A]"
                            : "bg-muted"
                        )}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
                    {passwordChecks.map((c) => (
                      <div
                        key={c.label}
                        className={cn(
                          "flex items-center gap-1.5 text-[11px]",
                          c.ok ? "text-[#16A36A]" : "text-muted-foreground"
                        )}
                      >
                        <Check className={cn("h-3.5 w-3.5", !c.ok && "opacity-30")} />
                        <span>{c.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-between pt-2">
                  <Button variant="outline" onClick={() => setStep(1)}>
                    Înapoi
                  </Button>
                  <Button variant="accent" onClick={() => setStep(3)} disabled={!canProceedStep2}>
                    Verificare Securitate
                  </Button>
                </div>
              </CardContent>
            </>
          )}

          {step === 3 && (
            <>
              <CardHeader>
                <CardTitle>Pasul 3 — Validare securitate și rezumat inițializare</CardTitle>
                <CardDescription>
                  Verificați parametrii de securitate înainte de finalizarea instalării.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border p-3 space-y-1">
                    <div className="text-muted-foreground">Unitate</div>
                    <div className="font-semibold text-sm">{form.department_name}</div>
                    <div className="font-mono text-muted-foreground">Cod: {form.department_id}</div>
                  </div>
                  <div className="rounded-lg border p-3 space-y-1">
                    <div className="text-muted-foreground">Super Administrator</div>
                    <div className="font-semibold text-sm">{form.full_name}</div>
                    <div className="text-muted-foreground">@{form.username} · {form.email}</div>
                  </div>
                </div>

                <div className="rounded-lg border border-[#16A36A]/30 bg-[#16A36A]/5 p-3.5 space-y-2 text-xs">
                  <div className="font-semibold text-foreground flex items-center gap-2">
                    <Lock className="h-4 w-4 text-[#16A36A]" />
                    Măsuri de securitate activate automat
                  </div>
                  <ul className="space-y-1.5 text-muted-foreground">
                    <li className="flex items-center gap-2">
                      <KeyRound className="h-3.5 w-3.5 text-[#16A36A]" />
                      Hashing parolă cu Argon2id (memory-hard) și verificare complexitate
                    </li>
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#16A36A]" />
                      Atribuire rol inițial „Super Administrator” și 5 roluri RBAC preconfigurate
                    </li>
                    <li className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-[#16A36A]" />
                      Dezactivare permanentă a endpoint-ului de inițializare după finalizare
                    </li>
                    <li className="flex items-center gap-2">
                      <Shield className="h-3.5 w-3.5 text-[#16A36A]" />
                      Protecție CSRF (double-submit cookie), cookie-uri HttpOnly și limitare rate login
                    </li>
                  </ul>
                </div>

                <div className="flex justify-between pt-2">
                  <Button variant="outline" onClick={() => setStep(2)} disabled={submitting}>
                    Înapoi
                  </Button>
                  <Button variant="success" onClick={() => void handleInitialize()} disabled={submitting}>
                    {submitting ? "Se inițializează sistemul..." : "Inițializează Sistemul"}
                  </Button>
                </div>
              </CardContent>
            </>
          )}

          {step === 4 && (
            <>
              <CardHeader className="text-center items-center pb-2">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#16A36A]/15 text-[#16A36A] mb-2">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <CardTitle className="text-xl">Inițializare finalizată cu succes!</CardTitle>
                <CardDescription className="max-w-md text-sm">
                  Sistemul <strong>{form.app_name}</strong> pentru <strong>{form.department_name}</strong> este pregătit. Contul <strong>@{form.username}</strong> a fost creat cu rolul Super Administrator.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-3 pt-2">
                <Button variant="accent" size="lg" onClick={() => navigate("/login", { replace: true })}>
                  Continuă către Autentificare
                </Button>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
