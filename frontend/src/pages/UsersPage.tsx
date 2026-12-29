import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Edit2,
  KeyRound,
  LockOpen,
  LogOut,
  Plus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { readUrlInt, useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { formatDateRO, formatDateTimeRO } from "@/lib/utils";
import type { PermissionItem, RoleItem, User } from "@/types";
import {
  EmptyState,
  PageHeader,
  PaginationControls,
} from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function UsersPage() {
  const { user: currentUser, hasPermission, setUser } = useAuth();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const search = searchParams.get("q") || "";
  const roleFilter = searchParams.get("role") || "";
  const statusFilter = searchParams.get("status") || "";
  const sortBy = searchParams.get("sort") || "created_at";
  const sortDir = searchParams.get("dir") === "asc" ? "asc" : "desc";
  const page = readUrlInt(searchParams, "page", 1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<User | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");
  const [permTarget, setPermTarget] = useState<User | null>(null);
  const [directPerms, setDirectPerms] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
    role_id: "",
    is_active: true,
  });

  const qs = new URLSearchParams({
    page: String(page),
    per_page: "20",
    sort_by: sortBy,
    sort_dir: sortDir,
    ...(search ? { search } : {}),
    ...(roleFilter ? { role_id: roleFilter } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
  }).toString();

  const { data } = useQuery({
    queryKey: ["users-list", qs],
    queryFn: () =>
      api.get<{ items: User[]; total: number; page: number; pages: number }>(`/api/v1/users?${qs}`),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const { data: rolesData } = useQuery({
    queryKey: ["roles-for-users"],
    queryFn: () => api.get<{ items: RoleItem[] }>("/api/v1/roles"),
  });

  const { data: permsData } = useQuery({
    queryKey: ["perms-for-users"],
    queryFn: () => api.get<{ items: PermissionItem[] }>("/api/v1/roles/permissions"),
    enabled: Boolean(permTarget),
  });

  const roles = rolesData?.items ?? [];
  const items = data?.items ?? [];

  const getLoginIpLabel = (u: User) => {
    const activeIps = Array.from(
      new Set((u.active_sessions ?? []).map((session) => session.ip_address).filter(Boolean))
    );
    if (u.is_logged_in && activeIps.length > 0) return `IP activ: ${activeIps.join(", ")}`;
    if (u.last_login_ip) return `Ultimul IP: ${u.last_login_ip}`;
    return "IP: —";
  };

  const openCreate = () => {
    setEditing(null);
    const defRole = roles.find((r) => r.slug === "operator") || roles[0];
    setForm({
      full_name: "",
      username: "",
      email: "",
      password: "",
      role_id: defRole ? String(defRole.id) : "",
      is_active: true,
    });
    setFormOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setForm({
      full_name: u.full_name,
      username: u.username,
      email: u.email,
      password: "",
      role_id: u.roles[0] ? String(u.roles[0].id) : "",
      is_active: u.is_active,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/api/v1/users/${editing.id}`, {
          full_name: form.full_name,
          email: form.email,
          role_ids: form.role_id ? [Number(form.role_id)] : [],
          is_active: form.is_active,
        });
        toast.success("Cont utilizator actualizat.");
      } else {
        await api.post("/api/v1/users", {
          full_name: form.full_name,
          username: form.username,
          email: form.email,
          password: form.password,
          role_ids: form.role_id ? [Number(form.role_id)] : [],
          is_active: form.is_active,
        });
        toast.success("Cont utilizator creat.");
      }
      setFormOpen(false);
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await api.put(`/api/v1/users/${u.id}`, { is_active: !u.is_active });
      toast.success(u.is_active ? "Cont dezactivat." : "Cont activat.");
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Operațiunea a eșuat.");
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    try {
      const result = await api.post<{ message: string }>(
        `/api/v1/users/${disconnectTarget.id}/disconnect`
      );
      toast.success(result.message);
      setDisconnectTarget(null);
      if (disconnectTarget.id === currentUser?.id) {
        setUser(null);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Deconectarea utilizatorului a eșuat.");
    }
  };

  const handleUnlock = async (u: User) => {
    try {
      await api.put(`/api/v1/users/${u.id}`, { unlock: true });
      toast.success(`Contul @${u.username} a fost deblocat.`);
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la deblocare.");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSaving(true);
    try {
      const res = await api.post<{ message: string }>(
        `/api/v1/users/${resetTarget.id}/reset-password`,
        { new_password: resetPasswordVal }
      );
      toast.success(res.message);
      setResetTarget(null);
      setResetPasswordVal("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Resetarea parolei a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  const openDirectPerms = (u: User) => {
    const map: Record<string, boolean> = {};
    for (const dp of u.direct_permissions ?? []) {
      map[dp.code] = dp.granted;
    }
    setDirectPerms(map);
    setPermTarget(u);
  };

  const saveDirectPerms = async () => {
    if (!permTarget) return;
    setSaving(true);
    try {
      await api.put(`/api/v1/users/${permTarget.id}`, {
        direct_permissions: Object.entries(directPerms).map(([code, granted]) => ({ code, granted })),
      });
      toast.success("Permisiunile suplimentare au fost actualizate.");
      setPermTarget(null);
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/users/${deleteTarget.id}`);
      toast.success("Utilizator șters.");
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ["users-list"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  const toggleSort = (col: string) => {
    updateUrlParams({
      sort: col,
      dir: sortBy === col && sortDir === "asc" ? "desc" : "asc",
      page: null,
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Administrare Utilizatori"
        subtitle="Gestionarea conturilor de acces, rolurilor, stării de activare și securității parolelor."
        actions={
          hasPermission("users.create") ? (
            <Button variant="accent" size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Adaugă utilizator
            </Button>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-3 sm:p-4 grid gap-2.5 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => updateUrlParams({ q: e.target.value || null, page: null }, { replace: true })}
              placeholder="Caută după nume, utilizator sau email..."
              className="pl-9"
            />
          </div>
          <SelectNative value={roleFilter} onChange={(e) => updateUrlParams({ role: e.target.value || null, page: null })}>
            <option value="">Toate rolurile</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectNative>
          <SelectNative value={statusFilter} onChange={(e) => updateUrlParams({ status: e.target.value || null, page: null })}>
            <option value="">Toate statusurile</option>
            <option value="active">Activi</option>
            <option value="inactive">Inactivi</option>
            <option value="locked">Blocați temporar</option>
          </SelectNative>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon={UserCog}
          title="Nu există utilizatori"
          description="Modificați filtrele sau creați un nou cont de utilizator."
        />
      ) : (
        <>
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50 text-left text-xs font-semibold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">
                      <button type="button" onClick={() => toggleSort("full_name")} className="inline-flex items-center gap-1">
                        Nume complet <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3">Utilizator / Email</th>
                    <th className="px-3 py-3">Rol</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Autentificare / IP</th>
                    <th className="px-3 py-3">Creat la</th>
                    <th className="px-3 py-3 text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {items.map((u) => (
                    <tr key={u.id} className="hover:bg-muted/35">
                      <td className="px-3 py-3 font-semibold">{u.full_name}</td>
                      <td className="px-3 py-3">
                        <div className="font-mono font-medium">@{u.username}</div>
                        <div className="text-muted-foreground">{u.email}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <Badge key={r.id} variant={r.slug === "super_admin" ? "default" : "accent"}>
                              {r.name}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {u.is_locked ? (
                          <Badge variant="danger">Blocat temporar</Badge>
                        ) : u.is_active ? (
                          <Badge variant="success">Activ</Badge>
                        ) : (
                          <Badge variant="secondary">Dezactivat</Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <Badge variant={u.is_logged_in ? "success" : "secondary"}>
                            {u.is_logged_in ? "Conectat" : "Deconectat"}
                          </Badge>
                          <span className="text-muted-foreground">{formatDateTimeRO(u.last_login_at)}</span>
                        </div>
                        <div className="mt-1 break-all font-mono text-[10px] text-muted-foreground">
                          {getLoginIpLabel(u)}
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums text-muted-foreground">
                        {formatDateRO(u.created_at)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-0.5">
                          {hasPermission("users.edit") && (
                            <>
                              <Button variant="ghost" size="icon-sm" onClick={() => openEdit(u)} title="Editează">
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPasswordVal("");
                                }}
                                title="Resetează parola"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </Button>
                              {u.is_logged_in && (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => setDisconnectTarget(u)}
                                  title="Deconectează utilizatorul"
                                >
                                  <LogOut className="h-3.5 w-3.5 text-[#DC4545]" />
                                </Button>
                              )}
                              {hasPermission("roles.manage") && !u.is_superadmin && (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => openDirectPerms(u)}
                                  title="Permisiuni individuale"
                                >
                                  <Shield className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {u.is_locked && (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => void handleUnlock(u)}
                                  title="Deblochează cont"
                                >
                                  <LockOpen className="h-3.5 w-3.5 text-[#16A36A]" />
                                </Button>
                              )}
                              {u.id !== currentUser?.id && (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => void toggleActive(u)}
                                  title={u.is_active ? "Dezactivează" : "Activează"}
                                >
                                  {u.is_active ? (
                                    <UserX className="h-3.5 w-3.5 text-[#E9A23B]" />
                                  ) : (
                                    <UserCheck className="h-3.5 w-3.5 text-[#16A36A]" />
                                  )}
                                </Button>
                              )}
                            </>
                          )}
                          {hasPermission("users.delete") && u.id !== currentUser?.id && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="text-[#DC4545]"
                              onClick={() => setDeleteTarget(u)}
                              title="Șterge"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Cards */}
          <div className="grid gap-3 md:hidden">
            {items.map((u) => (
              <Card key={u.id}>
                <CardContent className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{u.full_name}</div>
                      <div className="font-mono text-muted-foreground">@{u.username}</div>
                      <div className="text-muted-foreground truncate">{u.email}</div>
                    </div>
                    <Badge variant={u.is_locked ? "danger" : u.is_active ? "success" : "secondary"}>
                      {u.is_locked ? "Blocat" : u.is_active ? "Activ" : "Inactiv"}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {u.roles.map((r) => (
                      <Badge key={r.id} variant="accent">
                        {r.name}
                      </Badge>
                    ))}
                  </div>
                  <div className="space-y-1 border-t pt-2">
                    <div className="flex items-center gap-2">
                      <Badge variant={u.is_logged_in ? "success" : "secondary"}>
                        {u.is_logged_in ? "Conectat" : "Deconectat"}
                      </Badge>
                      <span className="text-muted-foreground">{formatDateTimeRO(u.last_login_at)}</span>
                    </div>
                    <div className="break-all font-mono text-[10px] text-muted-foreground">
                      {getLoginIpLabel(u)}
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5 pt-1 border-t">
                    {hasPermission("users.edit") && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => openEdit(u)}>
                          Editează
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPasswordVal("");
                          }}
                        >
                          Parolă
                        </Button>
                        {u.is_logged_in && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDisconnectTarget(u)}
                          >
                            <LogOut className="h-3.5 w-3.5 text-[#DC4545]" />
                            Deconectează
                          </Button>
                        )}
                      </>
                    )}
                    {hasPermission("users.delete") && u.id !== currentUser?.id && (
                      <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(u)}>
                        Șterge
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <PaginationControls
            page={data?.page ?? 1}
            pages={data?.pages ?? 1}
            total={data?.total ?? 0}
            onPageChange={(nextPage) => updateUrlParams({ page: nextPage > 1 ? nextPage : null })}
          />
        </>
      )}

      {/* Create / Edit User Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? `Editare @${editing.username}` : "Creare cont utilizator"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
            <div className="space-y-1">
              <Label>Nume complet *</Label>
              <Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required />
            </div>
            {!editing && (
              <div className="space-y-1">
                <Label>Nume utilizator *</Label>
                <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
              </div>
            )}
            <div className="space-y-1">
              <Label>Email *</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </div>
            {!editing && (
              <div className="space-y-1">
                <Label>Parolă inițială * (min. 10 caractere complexe)</Label>
                <Input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                />
              </div>
            )}
            <div className="space-y-1">
              <Label>Rol asignat *</Label>
              <SelectNative value={form.role_id} onChange={(e) => setForm({ ...form, role_id: e.target.value })}>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </SelectNative>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 accent-[#2878D0]"
              />
              Cont activ
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? "Se salvează..." : "Salvează"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog open={Boolean(resetTarget)} onOpenChange={(o) => !o && setResetTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resetare parolă pentru @{resetTarget?.username}</DialogTitle>
            <DialogDescription>
              Sesiunile active ale utilizatorului vor fi revocate imediat.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-4">
            <div className="space-y-1">
              <Label>Parolă nouă (minim 10 caractere, litere mari/mici, cifră, simbol)</Label>
              <Input
                type="password"
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                Resetează parola
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Individual User Permissions Override Dialog */}
      <Dialog open={Boolean(permTarget)} onOpenChange={(o) => !o && setPermTarget(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Permisiuni suplimentare: {permTarget?.full_name}</DialogTitle>
            <DialogDescription>
              Acordați permisiuni individuale suplimentare peste rolul de bază al utilizatorului.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto grid gap-2 sm:grid-cols-2 text-xs">
            {(permsData?.items ?? []).map((p) => {
              const checked = Boolean(directPerms[p.code]);
              return (
                <label
                  key={p.code}
                  className="flex items-start gap-2 rounded border p-2 cursor-pointer hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = { ...directPerms };
                      if (e.target.checked) next[p.code] = true;
                      else delete next[p.code];
                      setDirectPerms(next);
                    }}
                    className="mt-0.5 h-4 w-4 accent-[#2878D0]"
                  />
                  <div>
                    <div className="font-medium">{p.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{p.code}</div>
                  </div>
                </label>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermTarget(null)}>
              Anulează
            </Button>
            <Button variant="accent" onClick={() => void saveDirectPerms()} disabled={saving}>
              Salvează permisiunile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Confirmare ștergere utilizator"
        description={`Sigur doriți să ștergeți contul „${deleteTarget?.full_name}” (@${deleteTarget?.username})?`}
        onConfirm={handleDelete}
      />
      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        onOpenChange={(o) => !o && setDisconnectTarget(null)}
        title="Deconectare utilizator"
        description={disconnectTarget?.id === currentUser?.id
          ? "Sesiunea ta va fi închisă, vei fi delogat și trimis la pagina de autentificare."
          : `Sesiunile active ale contului @${disconnectTarget?.username} vor fi revocate. Utilizatorul va fi scos din aplicație la următoarea cerere.`}
        confirmLabel="Deconectează"
        variant="default"
        onConfirm={handleDisconnect}
      />
    </div>
  );
}
