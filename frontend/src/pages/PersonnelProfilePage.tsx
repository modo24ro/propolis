import React, { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CalendarClock,
  CalendarDays,
  Camera,
  ClipboardList,
  Mail,
  Phone,
  UsersRound,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatAuditAction } from "@/lib/labels";
import { useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";
import { cn, formatDateRO, formatDateTimeRO, getInitials } from "@/lib/utils";
import type { Personnel } from "@/types";
import { StatusBadge } from "@/components/shared/SharedWidgets";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export function PersonnelProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { searchParams, updateUrlParams } = useUrlParams();
  const rawTab = searchParams.get("tab");
  const hasAuditTab = hasPermission("audit.view");
  const activeTab: "info" | "schedule" | "availability" | "audit" =
    rawTab === "schedule" || rawTab === "availability" || (rawTab === "audit" && hasAuditTab)
      ? rawTab
      : "info";
  const setActiveTab = (tab: "info" | "schedule" | "availability" | "audit") =>
    updateUrlParams({ tab: tab === "info" ? null : tab });
  const [uploading, setUploading] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["personnel-detail", id],
    queryFn: () => api.get<{ item: Personnel }>(`/api/v1/personnel/${id}`),
    enabled: Boolean(id),
  });

  const person = data?.item;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !person) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("photo", file);
      await api.upload(`/api/v1/personnel/${person.id}/photo`, fd);
      toast.success("Fotografia de profil a fost actualizată.");
      await qc.invalidateQueries({ queryKey: ["personnel-detail", id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Încărcarea a eșuat.");
    } finally {
      setUploading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!person) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm text-muted-foreground">Membrul de personal nu a fost găsit.</p>
        <Button variant="outline" asChild>
          <Link to="/personnel">Înapoi la registru</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/personnel">
            <ArrowLeft className="h-4 w-4" />
            Înapoi la Personal
          </Link>
        </Button>
        {hasPermission("schedules.view") && (
          <Button variant="accent" size="sm" asChild>
            <Link to="/schedule">
              <CalendarDays className="h-4 w-4" />
              Vezi în Calendar
            </Link>
          </Button>
        )}
      </div>

      {/* Modular Profile Header Card */}
      <Card className="overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-[#101C2C] via-[#1B2E45] to-[#2878D0]" />
        <CardContent className="p-4 sm:p-6 -mt-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative">
                {person.photo_url ? (
                  <img
                    src={`${person.photo_url}?t=${person.updated_at || ""}`}
                    alt={person.full_name}
                    className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl object-cover border-4 border-card shadow-md bg-card"
                  />
                ) : (
                  <div className="flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center rounded-2xl border-4 border-card bg-[#101C2C] text-xl font-bold text-white shadow-md">
                    {getInitials(person.full_name)}
                  </div>
                )}
                {hasPermission("personnel.edit") && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handlePhotoUpload(e)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#2878D0] text-white shadow-md hover:bg-[#2267B5]"
                      title="Schimbă fotografia"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>

              <div className="pb-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{person.full_name}</h1>
                  <StatusBadge status={person.employment_status} />
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {person.rank} · {person.position}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-xs">
              <div className="rounded-lg border bg-muted/40 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Ore luna curentă</div>
                <div className="text-base font-bold tabular-nums">{person.stats?.month_hours ?? 0}h</div>
              </div>
              <div className="rounded-lg border bg-muted/40 px-3 py-2">
                <div className="text-[10px] uppercase text-muted-foreground">Total ture</div>
                <div className="text-base font-bold tabular-nums">
                  {person.stats?.total_recorded_shifts ?? 0}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Modular Profile Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { key: "info", label: "Informații Generale", icon: BadgeCheck },
            { key: "schedule", label: `Program Ture (${person.shifts?.length ?? 0})`, icon: CalendarDays },
            { key: "availability", label: `Disponibilitate (${person.availabilities?.length ?? 0})`, icon: CalendarClock },
            ...(hasPermission("audit.view")
              ? [{ key: "audit" as const, label: "Istoric Audit", icon: ClipboardList }]
              : []),
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors",
                activeTab === tab.key
                  ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                  : "border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "info" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Date de identificare și structură</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Număr identificare</span>
                <span className="font-mono font-semibold">{person.badge_number}</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Grad profesional</span>
                <span className="font-medium">{person.rank}</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Funcție</span>
                <span className="font-medium">{person.position}</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" /> Departament
                </span>
                <span className="font-medium">{person.department_name || "—"}</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <UsersRound className="h-3.5 w-3.5" /> Echipă
                </span>
                <span className="font-medium">{person.team_name || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Data încadrării</span>
                <span className="tabular-nums font-medium">{formatDateRO(person.hire_date)}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contact și observații</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> Telefon
                </span>
                <span className="font-mono">{person.phone || "—"}</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" /> Email
                </span>
                <span>{person.email || "—"}</span>
              </div>
              <div className="space-y-1 pt-1">
                <span className="text-xs font-medium text-muted-foreground">Note administrative</span>
                <p className="rounded-lg border bg-muted/35 p-3 text-xs leading-relaxed">
                  {person.notes || "Nu există observații înregistrate."}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "schedule" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ture planificate</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(person.shifts ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Nu există ture asociate acestui cadru de poliție.
              </p>
            ) : (
              person.shifts?.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-8 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.shift_type_color }}
                    />
                    <div>
                      <div className="font-semibold">
                        {formatDateRO(s.shift_date)} · {s.shift_type_name}
                      </div>
                      <div className="text-muted-foreground">
                        {s.team_name || "—"} {s.location ? `· ${s.location}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-muted px-2 py-1 font-mono font-semibold tabular-nums">
                      {s.start_time} – {s.end_time} ({s.duration_hours}h)
                    </span>
                    <StatusBadge status={s.status} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "availability" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Istoric concedii și indisponibilități</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(person.availabilities ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Nu există înregistrări de disponibilitate.
              </p>
            ) : (
              person.availabilities?.map((av) => (
                <div key={av.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {t.availability[av.availability_type] || av.availability_type}
                    </div>
                    <div className="text-muted-foreground tabular-nums">
                      {formatDateRO(av.start_date)} – {formatDateRO(av.end_date)}
                    </div>
                    {av.reason && <div className="text-muted-foreground">{av.reason}</div>}
                  </div>
                  <StatusBadge status={av.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "audit" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Jurnal modificări fișă</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(person.audit_history ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Nu există modificări înregistrate în audit.
              </p>
            ) : (
              person.audit_history?.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                  <div>
                    <Badge variant="accent" className="text-[10px]">
                      {formatAuditAction(a.action_type)}
                    </Badge>
                    <span className="ml-2 font-medium">@{a.username}</span>
                  </div>
                  <span className="text-muted-foreground tabular-nums">{formatDateTimeRO(a.created_at)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
