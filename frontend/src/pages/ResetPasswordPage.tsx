import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { BrandLogo } from "@/components/shared/BrandLogo";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get("token") || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/api/v1/auth/reset-password", {
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      toast.success("Parola a fost resetată. Vă puteți autentifica acum.");
      navigate("/login", { replace: true });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Resetare eșuată.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-[#0A111C] via-[#101C2C] to-[#1D3048] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-center">
          <BrandLogo variant="full" onDark imgClassName="h-16 sm:h-20 w-auto drop-shadow" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[#2878D0]" />
              Setare parolă nouă
            </CardTitle>
            <CardDescription>
              Parola nouă trebuie să conțină minim 10 caractere, litere mari, litere mici, cifre și un simbol.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Token resetare</Label>
                <Input value={token} onChange={(e) => setToken(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Parolă nouă</Label>
                <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Confirmare parolă nouă</Label>
                <Input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
              </div>
              <Button type="submit" variant="accent" className="w-full" disabled={loading}>
                {loading ? "Se salvează..." : "Resetează parola"}
              </Button>
              <div className="text-center">
                <Link to="/login" className="text-xs text-[#2878D0] hover:underline">
                  Înapoi la autentificare
                </Link>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
