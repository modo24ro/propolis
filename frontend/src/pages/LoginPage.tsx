import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Eye, EyeOff, Lock, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { BrandLogo } from "@/components/shared/BrandLogo";

export function LoginPage() {
  const { login, setupStatus } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      await login(username.trim(), password);
      toast.success("Autentificare reușită.");
      navigate("/", { replace: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Autentificare eșuată.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-[#0A111C] via-[#101C2C] to-[#1D3048] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center text-white w-full">
          <BrandLogo
            variant="full"
            onDark
            className="w-full"
            imgClassName="w-full h-auto drop-shadow-md"
          />
        </div>

        <Card className="border-slate-700/60 shadow-2xl overflow-hidden">
          <div className="grid grid-cols-3 h-1 w-full">
            <div className="bg-[#0046AD]" />
            <div className="bg-[#FFD200]" />
            <div className="bg-[#E61C24]" />
          </div>
          <CardHeader className="pt-5 pb-4 text-center bg-gradient-to-b from-muted/45 to-transparent">
            <div className="flex items-center justify-center gap-3">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-[#2878D0]/40" />
              <div className="inline-flex items-center gap-2.5 rounded-full border border-[#2878D0]/35 bg-[#101C2C] px-5 py-1.5 shadow-sm dark:border-[#4DA6FF]/40 dark:bg-[#16263B]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4DA6FF] shadow-[0_0_6px_#4DA6FF]" />
                <span className="text-xs font-bold uppercase tracking-[0.24em] text-white">
                  Secția <span className="text-[#4DA6FF]">4</span>
                </span>
                <span className="h-1.5 w-1.5 rounded-full bg-[#4DA6FF] shadow-[0_0_6px_#4DA6FF]" />
              </div>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent via-border to-[#2878D0]/40" />
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {errorMsg && (
                <div className="rounded-md border border-[#DC4545]/40 bg-[#DC4545]/10 px-3 py-2.5 text-xs text-[#DC4545] dark:text-[#F87171]">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="login-username">{t.auth.username}</Label>
                <div className="relative">
                  <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-username"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="utilizator sau email"
                    className="pl-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">{t.auth.password}</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-[#2878D0] hover:underline"
                  >
                    {t.auth.forgotPassword}
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-password"
                    type={showPwd ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••"
                    className="pl-9 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" variant="accent" className="w-full" size="lg" disabled={loading}>
                {loading ? "Se verifică..." : t.auth.signIn}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
