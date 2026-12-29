import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import type { PermissionItem, RoleItem } from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const MODULE_LABELS: Record<string, string> = {
  dashboard: "Tablou de Bord",
  users: "Utilizatori",
  roles: "Roluri și Permisiuni",
  personnel: "Personal",
  departments: "Departamente",
  teams: "Echipe",
  availability: "Disponibilitate",
  schedules: "Planificări și Ture",
  rules: "Reguli de Programare",
  reports: "Rapoarte",
  notifications: "Notificări",
  audit: "Jurnal Audit",
  settings: "Setări Sistem",
};

export function RolesPermissionsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const canManage = hasPermission("roles.manage");

  const rawSelectedRoleId = searchParams.get("role");
  const selectedRoleId = rawSelectedRoleId && /^\d+$/.test(rawSelectedRoleId) ? Number(rawSelectedRoleId) : null;
  const setSelectedRoleId = (id: number | null) => updateUrlParams({ role: id });
  const [checkedPerms, setCheckedPerms] = useState<Set<string>>(new Set());
  const [roleDesc, setRoleDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: "", description: "", priority: 30 });
  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);

  const { data: rolesData } = useQuery({
    queryKey: ["roles-matrix"],
    queryFn: () => api.get<{ items: RoleItem[] }>("/api/v1/roles"),
  });

  const { data: permsData } = useQuery({
    queryKey: ["permissions-catalog"],
    queryFn: () =>
      api.get<{ items: PermissionItem[]; grouped: Record<string, PermissionItem[]> }>(
        "/api/v1/roles/permissions"
      ),
  });

  const roles = rolesData?.items ?? [];
  const grouped = permsData?.grouped ?? {};

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0] || null;

  useEffect(() => {
    if (activeRole) {
      setSelectedRoleId(activeRole.id);
      setCheckedPerms(new Set(activeRole.permissions));
      setRoleDesc(activeRole.description);
    }
  }, [activeRole?.id]);

  const togglePerm = (code: string) => {
    if (!canManage || activeRole?.slug === "super_admin") return;
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleModule = (modulePerms: PermissionItem[]) => {
    if (!canManage || activeRole?.slug === "super_admin") return;
    const allChecked = modulePerms.every((p) => checkedPerms.has(p.code));
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      for (const p of modulePerms) {
        if (allChecked) next.delete(p.code);
        else next.add(p.code);
      }
      return next;
    });
  };

  const handleSaveRole = async () => {
    if (!activeRole) return;
    setSaving(true);
    try {
      await api.put(`/api/v1/roles/${activeRole.id}`, {
        description: roleDesc,
        permissions: Array.from(checkedPerms),
      });
      toast.success(`Permisiunile pentru „${activeRole.name}” au fost salvate.`);
      await qc.invalidateQueries({ queryKey: ["roles-matrix"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Salvarea a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post<{ item: RoleItem }>("/api/v1/roles", {
        ...newRoleForm,
        permissions: ["dashboard.view", "schedules.view", "notifications.view"],
      });
      toast.success("Rol personalizat creat.");
      setCreateOpen(false);
      setNewRoleForm({ name: "", description: "", priority: 30 });
      await qc.invalidateQueries({ queryKey: ["roles-matrix"] });
      setSelectedRoleId(res.item.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Crearea a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/roles/${deleteTarget.id}`);
      toast.success("Rol șters.");
      setDeleteTarget(null);
      setSelectedRoleId(null);
      await qc.invalidateQueries({ queryKey: ["roles-matrix"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Roluri și Matrice Permisiuni (RBAC)"
        subtitle="Control granular al accesului validat strict pe backend pentru fiecare rol și modul operațional."
        actions={
          canManage ? (
            <Button variant="accent" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Rol nou
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-5 lg:grid-cols-12 items-start">
        {/* Roles List */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Roluri definite ({roles.length})</CardTitle>
            <CardDescription>Selectați un rol pentru a configura permisiunile.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRoleId(r.id)}
                className={cn(
                  "w-full text-left rounded-lg border p-3 transition-all flex items-start justify-between gap-2",
                  activeRole?.id === r.id
                    ? "border-[#2878D0] bg-[#2878D0]/8 shadow-sm"
                    : "hover:bg-muted/40"
                )}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[#2878D0] shrink-0" />
                    <span className="truncate">{r.name}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    {r.permissions.length} permisiuni · {r.user_count} utilizatori
                  </div>
                </div>
                {r.is_system && (
                  <Badge variant="secondary" className="text-[10px]">
                    Sistem
                  </Badge>
                )}
              </button>
            ))}
          </CardContent>
        </Card>

        {/* Permissions Matrix */}
        {activeRole && (
          <Card className="lg:col-span-8">
            <CardHeader className="border-b flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {activeRole.name}
                  {activeRole.slug === "super_admin" && (
                    <Badge variant="default">
                      <Lock className="h-3 w-3" /> Acces complet protejat
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="mt-1">{activeRole.description}</CardDescription>
              </div>
              {canManage && (
                <div className="flex items-center gap-2 shrink-0">
                  {!activeRole.is_system && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setDeleteTarget(activeRole)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Șterge
                    </Button>
                  )}
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() => void handleSaveRole()}
                    disabled={saving}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? "Se salvează..." : "Salvează permisiunile"}
                  </Button>
                </div>
              )}
            </CardHeader>

            <CardContent className="p-4 sm:p-5 space-y-5">
              {canManage && activeRole.slug !== "super_admin" && (
                <div className="space-y-1">
                  <Label>Descriere rol</Label>
                  <Input value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} />
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                {Object.entries(grouped).map(([modKey, perms]) => {
                  const allSelected = perms.every((p) => checkedPerms.has(p.code));
                  return (
                    <div key={modKey} className="rounded-lg border p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between border-b pb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                          {MODULE_LABELS[modKey] || modKey}
                        </span>
                        {canManage && activeRole.slug !== "super_admin" && (
                          <button
                            type="button"
                            onClick={() => toggleModule(perms)}
                            className="text-[11px] font-medium text-[#2878D0] hover:underline"
                          >
                            {allSelected ? "Deselectează tot" : "Selectează tot"}
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {perms.map((p) => {
                          const isChecked =
                            activeRole.slug === "super_admin" || checkedPerms.has(p.code);
                          return (
                            <label
                              key={p.code}
                              className={cn(
                                "flex items-start gap-2.5 text-xs",
                                canManage && activeRole.slug !== "super_admin"
                                  ? "cursor-pointer"
                                  : "opacity-80"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!canManage || activeRole.slug === "super_admin"}
                                onChange={() => togglePerm(p.code)}
                                className="mt-0.5 h-4 w-4 accent-[#2878D0]"
                              />
                              <div className="min-w-0">
                                <div className="font-medium leading-tight">{p.name}</div>
                                <div className="font-mono text-[10px] text-muted-foreground">
                                  {p.code}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Create Role Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Creare rol personalizat</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateRole(e)} className="space-y-3.5">
            <div className="space-y-1">
              <Label>Denumire rol *</Label>
              <Input
                value={newRoleForm.name}
                onChange={(e) => setNewRoleForm({ ...newRoleForm, name: e.target.value })}
                placeholder="Ex: Coordonator Dispecerat"
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Descriere</Label>
              <Textarea
                value={newRoleForm.description}
                onChange={(e) => setNewRoleForm({ ...newRoleForm, description: e.target.value })}
                rows={2}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                Creează rol
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Ștergere rol"
        description={`Sigur doriți să ștergeți rolul „${deleteTarget?.name}”?`}
        onConfirm={handleDeleteRole}
      />
    </div>
  );
}
