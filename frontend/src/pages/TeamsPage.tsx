import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit2,
  Plus,
  Search,
  Star,
  Trash2,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { cn, getInitials } from "@/lib/utils";
import type { Department, EmploymentStatus, Personnel, Team, TeamMemberSummary } from "@/types";
import { EmptyState, PageHeader, StatusBadge } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { QuickTeamModal } from "@/components/shared/QuickTeamModal";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const MEMBER_STATUS_META: Record<EmploymentStatus, { dot: string; label: string; pill: string }> = {
  active: {
    dot: "bg-[#16A36A]",
    label: "Activ",
    pill: "bg-[#16A36A]/12 text-[#16A36A]",
  },
  on_leave: {
    dot: "bg-[#E9A23B]",
    label: "În concediu",
    pill: "bg-[#E9A23B]/15 text-[#B45309] dark:text-[#E9A23B]",
  },
  temporarily_unavailable: {
    dot: "bg-slate-400",
    label: "Indisponibil",
    pill: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
  inactive: {
    dot: "bg-[#DC4545]",
    label: "Inactiv",
    pill: "bg-[#DC4545]/12 text-[#DC4545]",
  },
};

const MAX_COLLAPSED_MEMBERS = 5;

export function TeamsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const canManage = hasPermission("teams.manage");

  const [quickGroupOpen, setQuickGroupOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Team | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Team | null>(null);
  const [saving, setSaving] = useState(false);

  const expandedTeamIds = Object.fromEntries(
    (searchParams.get("expanded") || "")
      .split(",")
      .filter((id) => /^\d+$/.test(id))
      .map((id) => [Number(id), true])
  ) as Record<number, boolean>;

  // Manage team members modal state
  const [membersModalTeam, setMembersModalTeam] = useState<Team | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [onlyUnassignedOrCurrent, setOnlyUnassignedOrCurrent] = useState(false);
  const [savingMembers, setSavingMembers] = useState(false);

  const [form, setForm] = useState({
    name: "",
    code: "",
    department_id: "",
    leader_personnel_id: "",
    min_staff_per_shift: 2,
    color: "#2878D0",
    description: "",
    is_active: true,
  });

  const { data } = useQuery({
    queryKey: ["teams-list"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams"),
  });
  const { data: deptsData } = useQuery({
    queryKey: ["depts-for-teams"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments"),
  });
  const { data: personnelData } = useQuery({
    queryKey: ["personnel-for-teams"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
  });

  const invalidateAllTeamQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["teams-list"] }),
      qc.invalidateQueries({ queryKey: ["teams-options"] }),
      qc.invalidateQueries({ queryKey: ["teams-schedule"] }),
      qc.invalidateQueries({ queryKey: ["teams-av"] }),
      qc.invalidateQueries({ queryKey: ["personnel"] }),
      qc.invalidateQueries({ queryKey: ["personnel-for-teams"] }),
      qc.invalidateQueries({ queryKey: ["dashboard-overview"] }),
    ]);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: "",
      code: "",
      department_id: "",
      leader_personnel_id: "",
      min_staff_per_shift: 2,
      color: "#2878D0",
      description: "",
      is_active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (t: Team) => {
    setEditing(t);
    setForm({
      name: t.name,
      code: t.code,
      department_id: t.department_id ? String(t.department_id) : "",
      leader_personnel_id: t.leader_personnel_id ? String(t.leader_personnel_id) : "",
      min_staff_per_shift: t.min_staff_per_shift,
      color: t.color,
      description: t.description || "",
      is_active: t.is_active,
    });
    setModalOpen(true);
  };

  const openManageMembers = (tm: Team) => {
    setMembersModalTeam(tm);
    setSelectedMemberIds((tm.members ?? []).map((m) => m.id));
    setMemberSearch("");
    setOnlyUnassignedOrCurrent(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        department_id: form.department_id ? Number(form.department_id) : null,
        leader_personnel_id: form.leader_personnel_id ? Number(form.leader_personnel_id) : null,
        min_staff_per_shift: Number(form.min_staff_per_shift),
      };
      if (editing) {
        await api.put(`/api/v1/teams/${editing.id}`, payload);
        toast.success("Echipă actualizată.");
      } else {
        await api.post("/api/v1/teams", payload);
        toast.success("Echipă creată.");
      }
      setModalOpen(false);
      await invalidateAllTeamQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membersModalTeam) return;
    setSavingMembers(true);
    try {
      await api.put(`/api/v1/teams/${membersModalTeam.id}`, {
        member_ids: selectedMemberIds,
      });
      toast.success(`Membrii echipei „${membersModalTeam.name}” au fost actualizați.`);
      setMembersModalTeam(null);
      await invalidateAllTeamQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Actualizarea membrilor a eșuat.");
    } finally {
      setSavingMembers(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/teams/${deleteTarget.id}`);
      toast.success("Echipă ștearsă.");
      setDeleteTarget(null);
      await invalidateAllTeamQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  const teams = data?.items ?? [];
  const allPersonnel = personnelData?.items ?? [];

  const filteredModalPersonnel = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return allPersonnel.filter((p) => {
      if (
        onlyUnassignedOrCurrent &&
        p.team_id &&
        p.team_id !== membersModalTeam?.id &&
        !selectedMemberIds.includes(p.id)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.badge_number.toLowerCase().includes(q) ||
        p.rank.toLowerCase().includes(q) ||
        (p.team_name || "").toLowerCase().includes(q)
      );
    });
  }, [allPersonnel, memberSearch, onlyUnassignedOrCurrent, membersModalTeam?.id, selectedMemberIds]);

  const sortTeamMembers = (tm: Team): TeamMemberSummary[] => {
    const list = tm.members ?? [];
    if (!tm.leader_personnel_id) return list;
    return [...list].sort((a, b) => {
      if (a.id === tm.leader_personnel_id) return -1;
      if (b.id === tm.leader_personnel_id) return 1;
      return a.full_name.localeCompare(b.full_name, "ro");
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Echipe și Grupe Operative"
        subtitle="Organizarea personalului pe echipe, coordonatori și praguri minime de acoperire zilnică."
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="accent" size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Adaugă echipă
              </Button>
              <Button variant="outline" size="sm" onClick={() => setQuickGroupOpen(true)}>
                <UsersRound className="h-4 w-4" /> Adaugă echipă / grupă
              </Button>
            </div>
          ) : undefined
        }
      />

      {teams.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="Nu există echipe definite"
          description="Creați echipe operative pentru organizarea schimburilor și monitorizarea acoperirii."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((tm) => {
            const members = sortTeamMembers(tm);
            const isExpanded = Boolean(expandedTeamIds[tm.id]);
            const visibleMembers = isExpanded ? members : members.slice(0, MAX_COLLAPSED_MEMBERS);
            const hiddenCount = members.length - visibleMembers.length;

            return (
              <Card key={tm.id} className="overflow-hidden flex flex-col">
                <div className="h-1.5" style={{ backgroundColor: tm.color }} />
                <CardContent className="p-4 space-y-3 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-base truncate">{tm.name}</h3>
                      <div className="text-xs text-muted-foreground font-mono">
                        {tm.code} {tm.department_name ? `· ${tm.department_name}` : ""}
                      </div>
                    </div>
                    <StatusBadge status={tm.is_active ? "active" : "inactive"} />
                  </div>

                  {tm.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{tm.description}</p>
                  )}

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5 text-center text-xs">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Membri</div>
                      <div className="font-bold tabular-nums">{tm.member_count}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Activi</div>
                      <div className="font-bold text-[#16A36A] tabular-nums">
                        {tm.active_member_count}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Minim / zi</div>
                      <div className="font-bold tabular-nums">{tm.min_staff_per_shift}</div>
                    </div>
                  </div>

                  {/* Assigned Personnel Roster */}
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                        Personal alocat ({members.length})
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openManageMembers(tm)}
                          className="inline-flex items-center gap-1 font-medium text-[#2878D0] hover:underline"
                        >
                          <UserPlus className="h-3 w-3" />
                          Gestionează
                        </button>
                      )}
                    </div>

                    {members.length === 0 ? (
                      <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-3 text-center text-xs text-muted-foreground">
                        Nicio persoană alocată acestei grupe.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {visibleMembers.map((m) => {
                          const isLeader = tm.leader_personnel_id === m.id;
                          const stMeta = MEMBER_STATUS_META[m.employment_status];
                          return (
                            <Link
                              key={m.id}
                              to={`/personnel/${m.id}`}
                              className="flex items-center gap-2 rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5 hover:border-[#2878D0]/45 hover:bg-muted/35 transition-colors group"
                            >
                              <div className="relative shrink-0">
                                {m.photo_url ? (
                                  <img
                                    src={m.photo_url}
                                    alt={m.full_name}
                                    className="h-7 w-7 rounded-full object-cover border"
                                  />
                                ) : (
                                  <span
                                    className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold text-white"
                                    style={{ backgroundColor: tm.color || "#101C2C" }}
                                  >
                                    {getInitials(m.full_name)}
                                  </span>
                                )}
                                {stMeta && (
                                  <span
                                    title={stMeta.label}
                                    className={cn(
                                      "absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-card",
                                      stMeta.dot
                                    )}
                                  />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold truncate group-hover:text-[#2878D0] transition-colors">
                                    {m.full_name}
                                  </span>
                                  {isLeader && (
                                    <span
                                      title="Coordonator / Șef echipă"
                                      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#E9A23B]/18 px-1.5 py-0.5 text-[9px] font-bold text-[#B45309] dark:text-[#E9A23B]"
                                    >
                                      <Star className="h-2.5 w-2.5 fill-current" />
                                      Șef
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-muted-foreground truncate">
                                  {m.rank} · <span className="font-mono">{m.badge_number}</span>
                                </div>
                              </div>

                              {m.employment_status !== "active" && stMeta && (
                                <span
                                  className={cn(
                                    "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold",
                                    stMeta.pill
                                  )}
                                >
                                  {stMeta.label}
                                </span>
                              )}
                            </Link>
                          );
                        })}

                        {members.length > MAX_COLLAPSED_MEMBERS && (
                          <button
                            type="button"
                            onClick={() => {
                              const expandedIds = new Set(
                                (searchParams.get("expanded") || "")
                                  .split(",")
                                  .filter((id) => /^\d+$/.test(id))
                                  .map(Number)
                              );
                              if (expandedIds.has(tm.id)) expandedIds.delete(tm.id);
                              else expandedIds.add(tm.id);
                              updateUrlParams({
                                expanded: Array.from(expandedIds).sort((a, b) => a - b).join(",") || null,
                              });
                            }}
                            className="flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold text-[#2878D0] hover:bg-[#2878D0]/8 transition-colors"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" /> Restrânge lista
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3.5 w-3.5" /> Vezi încă {hiddenCount}{" "}
                                {hiddenCount === 1 ? "persoană" : "persoane"}
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-border/60 mt-auto">
                    <span className="text-muted-foreground truncate">
                      Coordonator:{" "}
                      <strong className="text-foreground">{tm.leader_name || "Nealocat"}</strong>
                    </span>
                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Gestionează membri"
                          onClick={() => openManageMembers(tm)}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Editează echipa"
                          onClick={() => openEdit(tm)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Șterge echipa"
                          className="text-[#DC4545]"
                          onClick={() => setDeleteTarget(tm)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Team Metadata Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Editare: ${editing.name}` : "Creare echipă operativă"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Modificați detaliile, coordonatorul sau pragul minim de personal al echipei."
                : "Configurați structura permanentă a unei echipe (fără mutare de personal). Pentru constituirea rapidă a unei grupe cu selecție directă de membri, folosiți „Adaugă echipă / grupă”."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Denumire echipă *</Label>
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
              <div className="space-y-1">
                <Label>Departament</Label>
                <SelectNative
                  value={form.department_id}
                  onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                >
                  <option value="">Fără departament</option>
                  {(deptsData?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Necesar minim personal / zi</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={form.min_staff_per_shift}
                  onChange={(e) => setForm({ ...form, min_staff_per_shift: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Coordonator / Șef echipă</Label>
                <PersonnelSelect
                  personnel={personnelData?.items ?? []}
                  value={form.leader_personnel_id}
                  onChange={(val) => setForm({ ...form, leader_personnel_id: val })}
                  emptyOptionLabel="Nealocat"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Culoare identificare</Label>
                <div className="flex items-center gap-2 max-w-xs">
                  <Input
                    type="color"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    className="h-10 w-14 p-1"
                  />
                  <Input
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                  />
                </div>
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
                Echipă activă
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

      {/* Manage Team Members Modal */}
      <Dialog
        open={Boolean(membersModalTeam)}
        onOpenChange={(o) => !o && setMembersModalTeam(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[#2878D0]" />
              Personal alocat — {membersModalTeam?.name}
            </DialogTitle>
            <DialogDescription>
              Selectați cadrele de poliție care fac parte din această echipă / grupă ({selectedMemberIds.length}{" "}
              {selectedMemberIds.length === 1 ? "persoană selectată" : "persoane selectate"}).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSaveMembers(e)} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Caută după nume, grad, matricolă..."
                  className="h-9 pl-8 text-xs"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyUnassignedOrCurrent}
                  onChange={(e) => setOnlyUnassignedOrCurrent(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2878D0]"
                />
                Doar actuali / fără echipă
              </label>
            </div>

            <div className="min-h-[260px] max-h-[420px] overflow-y-auto rounded-xl border border-border/90 bg-popover p-1.5 space-y-1">
              {filteredModalPersonnel.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  Nu au fost găsite cadre de poliție.
                </div>
              ) : (
                filteredModalPersonnel.map((p) => {
                  const checked = selectedMemberIds.includes(p.id);
                  const isOtherTeam = Boolean(p.team_id && p.team_id !== membersModalTeam?.id);
                  const stMeta = MEMBER_STATUS_META[p.employment_status];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSelectedMemberIds((prev) =>
                          prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                        checked
                          ? "bg-[#2878D0]/12 ring-1 ring-inset ring-[#2878D0]/30"
                          : "hover:bg-muted/60"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                          checked
                            ? "border-[#2878D0] bg-[#2878D0] text-white"
                            : "border-input bg-background"
                        )}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>

                      {/* Avatar + Status Dot */}
                      <div className="relative shrink-0">
                        {p.photo_url ? (
                          <img
                            src={p.photo_url}
                            alt={p.full_name}
                            className="h-8 w-8 rounded-full object-cover border"
                          />
                        ) : (
                          <span
                            className={cn(
                              "flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white",
                              checked ? "bg-[#2878D0]" : "bg-[#101C2C] dark:bg-[#24364B]"
                            )}
                          >
                            {getInitials(p.full_name)}
                          </span>
                        )}
                        {stMeta && (
                          <span
                            title={stMeta.label}
                            className={cn(
                              "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-popover",
                              stMeta.dot
                            )}
                          />
                        )}
                      </div>

                      {/* 2-line Structured Info (matching PersonnelSelect) */}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "text-xs sm:text-[13px] font-semibold leading-tight truncate",
                              checked ? "text-[#101C2C] dark:text-white" : "text-foreground"
                            )}
                          >
                            {p.full_name}
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                            {p.badge_number}
                          </span>
                          {p.employment_status !== "active" && stMeta && (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold",
                                stMeta.pill
                              )}
                            >
                              {stMeta.label}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                          <span className="truncate">{p.rank}</span>
                          <span className="opacity-45">·</span>
                          {isOtherTeam && p.team_name ? (
                            <span className="inline-flex items-center gap-1 truncate">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: p.team_color || "#2878D0" }}
                              />
                              <span className="truncate">Mută din: {p.team_name}</span>
                            </span>
                          ) : p.team_id === membersModalTeam?.id ? (
                            <span className="inline-flex items-center gap-1 text-[#16A36A] font-medium">
                              Membru curent
                            </span>
                          ) : (
                            <span>Fără echipă</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMembersModalTeam(null)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={savingMembers}>
                {savingMembers ? "Se salvează..." : "Salvează membrii"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <QuickTeamModal open={quickGroupOpen} onOpenChange={setQuickGroupOpen} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Ștergere echipă"
        description={`Ștergeți echipa „${deleteTarget?.name}”? Personalul asociat va rămâne în registru fără echipă.`}
        onConfirm={handleDelete}
      />
    </div>
  );
}
