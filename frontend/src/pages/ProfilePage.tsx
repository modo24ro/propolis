import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { History, KeyRound, Laptop, LogOut, ShieldCheck, User } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { useTheme } from "@/contexts/ThemeContext";
import { formatDateTimeRO } from "@/lib/utils";
import type { LoginHistoryItem, User as UserType, UserSessionItem } from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const { setLang } = useI18n();
  const { setTheme } = useTheme();

  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name || "",
    email: user?.email || "",
    preferred_language: user?.preferred_language || "ro",
    preferred_theme: user?.preferred_theme || "light",
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const [pwdForm, setPwdForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [savingPwd, setSavingPwd] = useState(false);

  const { data: sessionsData, refetch: refetchSessions } = useQuery({
    queryKey: ["my-sessions"],
    queryFn: () => api.get<{ items: UserSessionItem[] }>("/api/v1/auth/sessions"),
  });

  const { data: historyData } = useQuery({
    queryKey: ["my-login-history"],
    queryFn: () => api.get<{ items: LoginHistoryItem[] }>("/api/v1/auth/login-history"),
  });

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.put<{ user: UserType }>("/api/v1/auth/profile", profileForm);
      setUser(res.user);
      setLang(res.user.preferred_language);
      setTheme(res.user.preferred_theme);
      toast.success("Profil actualizat.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la actualizare.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPwd(true);
    try {
      const res = await api.post<{ message: string }>("/api/v1/auth/change-password", pwdForm);
      toast.success(res.message);
      setPwdForm({ current_password: "", new_password: "", confirm_password: "" });
      void refetchSessions();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Schimbarea parolei a eșuat.");
    } finally {
      setSavingPwd(false);
    }
  };

  const handleRevokeSession = async (id: number) => {
    try {
      await api.delete(`/api/v1/auth/sessions/${id}`);
      toast.success("Sesiune revocată.");
      void refetchSessions();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare.");
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await api.post<{ message: string }>("/api/v1/auth/sessions/revoke-others");
      toast.success(res.message);
      void refetchSessions();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare.");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profil utilizator și securitate"
        subtitle="Gestionați informațiile contului, parola, sesiunile active și istoricul autentificărilor."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Profile Info */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#2878D0]" />
              Date cont
            </CardTitle>
            <CardDescription>
              Utilizator: <strong className="text-foreground">@{user?.username}</strong> · Roluri:{" "}
              {user?.roles.map((r) => r.name).join(", ")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Nume complet</Label>
                <Input
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input
                  type="email"
                  value={profileForm.email}
                  onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Limbă interfață</Label>
                  <SelectNative
                    value={profileForm.preferred_language}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, preferred_language: e.target.value as "ro" | "en" })
                    }
                  >
                    <option value="ro">Română</option>
                    <option value="en">English</option>
                  </SelectNative>
                </div>
                <div className="space-y-1.5">
                  <Label>Temă vizuală</Label>
                  <SelectNative
                    value={profileForm.preferred_theme}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, preferred_theme: e.target.value as "light" | "dark" })
                    }
                  >
                    <option value="light">Luminos</option>
                    <option value="dark">Întunecat</option>
                  </SelectNative>
                </div>
              </div>
              <Button type="submit" variant="accent" disabled={savingProfile}>
                {savingProfile ? "Se salvează..." : "Salvează profilul"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#2878D0]" />
              Schimbare parolă
            </CardTitle>
            <CardDescription>
              Minim 10 caractere incluzând majuscule, minuscule, cifre și un simbol special.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleChangePwd(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Parola curentă</Label>
                <Input
                  type="password"
                  value={pwdForm.current_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, current_password: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Parolă nouă</Label>
                <Input
                  type="password"
                  value={pwdForm.new_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Confirmare parolă nouă</Label>
                <Input
                  type="password"
                  value={pwdForm.confirm_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
                  required
                />
              </div>
              <Button type="submit" variant="default" disabled={savingPwd}>
                {savingPwd ? "Se actualizează..." : "Actualizează parola"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Active Sessions */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-[#2878D0]" />
                Sesiuni active
              </CardTitle>
              <CardDescription>Dispozitivele conectate cu contul dumneavoastră.</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleRevokeOthers()}>
              <LogOut className="h-3.5 w-3.5" />
              Revocă celelalte
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(sessionsData?.items ?? []).map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold font-mono">{s.ip_address || "Local"}</span>
                    {s.is_current && <Badge variant="success">Sesiune curentă</Badge>}
                  </div>
                  <div className="text-muted-foreground truncate max-w-[280px] sm:max-w-[360px]">
                    {s.user_agent || "Browser"}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    Ultima activitate: {formatDateTimeRO(s.last_active_at)}
                  </div>
                </div>
                {!s.is_current && (
                  <Button variant="destructive" size="sm" onClick={() => void handleRevokeSession(s.id)}>
                    Revocă
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Login History */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#2878D0]" />
              Istoric autentificări
            </CardTitle>
            <CardDescription>Ultimele 25 de încercări de acces pe contul dumneavoastră.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[360px] overflow-y-auto">
            {(historyData?.items ?? []).map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant={h.success ? "success" : "danger"}>
                      {h.success ? "Reușită" : "Eșuată"}
                    </Badge>
                    <span className="font-mono text-muted-foreground">{h.ip_address || "-"}</span>
                  </div>
                  {h.failure_reason && (
                    <div className="text-[11px] text-[#DC4545]">{h.failure_reason}</div>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                  {formatDateTimeRO(h.created_at)}
                </span>
              </div>
            ))}
            {(historyData?.items ?? []).length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6">
                Nu există înregistrări în istoric.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Permissions Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#16A36A]" />
            Permisiuni efective ({user?.permissions?.length ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {(user?.permissions ?? []).map((perm) => (
            <Badge key={perm} variant="secondary" className="font-mono text-[11px]">
              {perm}
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
