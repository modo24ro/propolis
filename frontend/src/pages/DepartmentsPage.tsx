import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Edit2, MapPin, Plus, Trash2, User } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type { Department, Personnel } from "@/types";
import { EmptyState, PageHeader, StatusBadge } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function matchHeadPersonnelId(headName: string | null | undefined, personnel: Personnel[]): string {
  if (!headName) return "";
  const normHead = normalizeText(headName);
  if (!normHead) return "";
  const found = personnel.find((p) => {
    const lf = normalizeText(p.full_name);
    const fl = normalizeText(`${p.first_name} ${p.last_name}`);
    return normHead.includes(lf) || normHead.includes(fl);
  });
  return found ? String(found.id) : "";
}

export function DepartmentsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission("departments.manage");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    code: "",
    head_personnel_id: "",
    head_name: "",
    location: "",
    description: "",
    is_active: true,
  });

  const { data } = useQuery({
    queryKey: ["departments-list"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments"),
  });

  const { data: personnelData } = useQuery({
    queryKey: ["personnel-for-depts"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
  });

  const personnelList = personnelData?.items ?? [];
  const personnelById = useMemo(
    () => new Map(personnelList.map((p) => [String(p.id), p])),
    [personnelList]
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: "",
      code: "",
      head_personnel_id: "",
      head_name: "",
      location: "",
      description: "",
      is_active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    const matchedId = matchHeadPersonnelId(d.head_name, personnelList);
    setForm({
      name: d.name,
      code: d.code,
      head_personnel_id: matchedId,
      head_name: d.head_name || "",
      location: d.location || "",
      description: d.description || "",
      is_active: d.is_active,
    });
    setModalOpen(true);
  };

  const handleHeadChange = (personnelId: string) => {
    const person = personnelId ? personnelById.get(personnelId) : undefined;
    setForm((prev) => ({
      ...prev,
      head_personnel_id: personnelId,
      head_name: person ? `${person.rank} ${person.full_name}` : "",
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        code: form.code,
        head_name: form.head_name,
        location: form.location,
        description: form.description,
        is_active: form.is_active,
      };
      if (editing) {
        await api.put(`/api/v1/departments/${editing.id}`, payload);
        toast.success("Departament actualizat.");
      } else {
        await api.post("/api/v1/departments", payload);
        toast.success("Departament creat.");
      }
      setModalOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["departments-list"] }),
        qc.invalidateQueries({ queryKey: ["departments-options"] }),
        qc.invalidateQueries({ queryKey: ["depts-for-teams"] }),
        qc.invalidateQueries({ queryKey: ["depts-quick-team"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/departments/${deleteTarget.id}`);
      toast.success("Departament șters.");
      setDeleteTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["departments-list"] }),
        qc.invalidateQueries({ queryKey: ["departments-options"] }),
        qc.invalidateQueries({ queryKey: ["depts-for-teams"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Departamente și Compartimente"
        subtitle="Structura organizatorică a unității de poliție."
        actions={
          canManage ? (
            <Button variant="accent" size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Adaugă departament
            </Button>
          ) : undefined
        }
      />

      {items.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="Niciun departament configurat"
          description="Adăugați departamentele și birourile secției de poliție."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((d) => (
            <Card key={d.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-base truncate">{d.name}</h3>
                    <span className="font-mono text-xs text-muted-foreground">{d.code}</span>
                  </div>
                  <StatusBadge status={d.is_active ? "active" : "inactive"} />
                </div>
                {d.description && <p className="text-xs text-muted-foreground">{d.description}</p>}
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                  {d.head_name && (
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-[#2878D0]" /> {d.head_name}
                    </span>
                  )}
                  {d.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {d.location}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between border-t pt-2.5 text-xs">
                  <div className="flex gap-4 tabular-nums">
                    <span>
                      <strong>{d.team_count}</strong> echipe
                    </span>
                    <span>
                      <strong>{d.personnel_count}</strong> personal
                    </span>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(d)}>
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-[#DC4545]"
                        onClick={() => setDeleteTarget(d)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Editare: ${editing.name}` : "Adăugare departament"}</DialogTitle>
            <DialogDescription>
              Configurați datele departamentului și desemnați șeful departamentului din personalul înregistrat.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Denumire *</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Cod *</Label>
                <Input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Șef departament</Label>
                <PersonnelSelect
                  personnel={personnelList}
                  value={form.head_personnel_id}
                  onChange={handleHeadChange}
                  emptyOptionLabel="Nealocat"
                  excludeInactive
                />
                {!form.head_personnel_id && form.head_name && (
                  <p className="text-[11px] text-muted-foreground">
                    Valoare anterioară: <strong>{form.head_name}</strong> (selectați un cadru din listă pentru a înlocui)
                  </p>
                )}
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Locație / Sediu</Label>
                <Input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Ex: Etaj 1, Corp A"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Descriere</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={2}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium sm:col-span-2">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 accent-[#2878D0]"
                />
                Departament activ
              </label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? "Se salvează..." : "Salvează"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Ștergere departament"
        description={`Sigur doriți să ștergeți departamentul „${deleteTarget?.name}”?`}
        onConfirm={handleDelete}
      />
    </div>
  );
}
