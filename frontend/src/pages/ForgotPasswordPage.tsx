import React, { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Mail } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { BrandLogo } from "@/components/shared/BrandLogo";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>("/api/v1/auth/forgot-password", { email });
      setSentMessage(res.message);
      toast.success("Cerere înregistrată.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la trimiterea cererii.");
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
            <CardTitle>Recuperare parolă</CardTitle>
            <CardDescription>
              Introduceți adresa de email asociată contului pentru a solicita resetarea parolei.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {sentMessage ? (
              <div className="rounded-lg border border-[#16A36A]/30 bg-[#16A36A]/10 p-3.5 text-xs leading-relaxed">
                {sentMessage}
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fp-email">Adresă de email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="fp-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nume@unitate.local"
                      className="pl-9"
                      required
                    />
                  </div>
                </div>
                <Button type="submit" variant="accent" className="w-full" disabled={loading}>
                  {loading ? "Se trimite..." : "Solicită resetarea parolei"}
                </Button>
              </form>
            )}

            <Link
              to="/login"
              className="flex items-center justify-center gap-1.5 text-xs font-medium text-[#2878D0] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Înapoi la autentificare
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
