import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Search, Star, UsersRound } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cn, getInitials } from "@/lib/utils";
import type { Department, Personnel, Team } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";

interface QuickTeamModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (team: Team) => void;
  /** Compact inline mode (used inside Personnel / Shift modals without bulk member picker) */
  compact?: boolean;
}

const COLOR_PRESETS = [
  "#2878D0",
  "#0D9488",
  "#16A36A",
  "#6366F1",
  "#D97706",
  "#DC4545",
  "#7C3AED",
  "#0284C7",
];

interface GroupTemplate {
  id: string;
  label: string;
  defaultName: string;
  codePrefix: string;
  color: string;
  description: string;
}

const WORK_GROUP_TEMPLATES: GroupTemplate[] = [
  {
    id: "patrol",
    label: "Grupă Patrulare",
    defaultName: "Grupă Patrulare Sector",
    codePrefix: "GR-PAT",
    color: "#2878D0",
    description: "Grupă operativă de patrulare și menținere a ordinii publice.",
  },
  {
    id: "intervention",
    label: "Intervenție 112",
    defaultName: "Grupă Intervenție 112",
    codePrefix: "GR-112",
    color: "#DC4545",
    description: "Grupă de intervenție rapidă la apelurile de urgență 112.",
  },
  {
    id: "cfl",
    label: "Cercetare (CFL)",
    defaultName: "Grupă Cercetare la Fața Locului",
    codePrefix: "GR-CFL",
    color: "#7C3AED",
    description: "Grupă de cercetare la fața locului și investigații operative.",
  },
  {
    id: "special",
    label: "Misiune Specială",
    defaultName: "Grupă Misiune Specială",
    codePrefix: "GR-MS",
    color: "#D97706",
    description: "Grupă constituită temporar pentru acțiuni și misiuni speciale.",
  },
  {
    id: "dispatch",
    label: "Dispecerat",
    defaultName: "Grupă Dispecerat Operativ",
    codePrefix: "GR-DISP",
    color: "#0D9488",
    description: "Grupă de coordonare dispecerat și monitorizare comunicații.",
  },
];

function suggestTeamCode(name: string, prefix?: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .trim()
    .toUpperCase();
  if (!cleaned) return prefix || "";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (prefix) {
    const suffix = words[words.length - 1]?.slice(0, 4) || "";
    return suffix && !prefix.endsWith(suffix) ? `${prefix}-${suffix}` : prefix;
  }
  if (words.length === 1) return words[0].slice(0, 10);
  return `${words[0].slice(0, 2)}-${words.slice(1).join("").slice(0, 8)}`;
}

export function QuickTeamModal({
  open,
  onOpenChange,
  onCreated,
  compact = false,
}: QuickTeamModalProps) {
  const qc = useQueryClient();
  const [selectedTemplate, setSelectedTemplate] = useState<string>("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [departmentId, setDepartmentId] = useState("");
  const [leaderId, setLeaderId] = useState("");
  const [minStaff, setMinStaff] = useState(2);
  const [color, setColor] = useState("#2878D0");
  const [description, setDescription] = useState("");

  // Work-group member allocation state (non-compact mode)
  const [memberSearch, setMemberSearch] = useState("");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const { data: deptsData } = useQuery({
    queryKey: ["depts-quick-team"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments?active_only=true"),
    enabled: open,
  });

  const { data: personnelData } = useQuery({
    queryKey: ["personnel-quick-team"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setSelectedTemplate("");
      setName("");
      setCode("");
      setCodeTouched(false);
      setDepartmentId("");
      setLeaderId("");
      setMinStaff(2);
      setColor("#2878D0");
      setDescription("");
      setMemberSearch("");
      setOnlyUnassigned(false);
      setSelectedMemberIds([]);
    }
  }, [open]);

  const activePersonnel = useMemo(
    () => (personnelData?.items ?? []).filter((p) => p.employment_status !== "inactive"),
    [personnelData?.items]
  );

  const filteredPersonnel = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return activePersonnel.filter((p) => {
      if (onlyUnassigned && p.team_id) return false;
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.badge_number.toLowerCase().includes(q) ||
        p.rank.toLowerCase().includes(q) ||
        (p.team_name || "").toLowerCase().includes(q)
      );
    });
  }, [activePersonnel, memberSearch, onlyUnassigned]);

  const applyTemplate = (tpl: GroupTemplate) => {
    setSelectedTemplate(tpl.id);
    setName(tpl.defaultName);
    setCode(`${tpl.codePrefix}-${Math.floor(10 + Math.random() * 89)}`);
    setCodeTouched(false);
    setColor(tpl.color);
    setDescription(tpl.description);
  };

  const toggleMember = (pid: number) => {
    setSelectedMemberIds((prev) => {
      const exists = prev.includes(pid);
      const next = exists ? prev.filter((id) => id !== pid) : [...prev, pid];
      if (exists && leaderId === String(pid)) {
        setLeaderId("");
      }
      if (!compact && next.length > 0) {
        setMinStaff(next.length);
      }
      return next;
    });
  };

  const setLeaderFromMember = (pid: number) => {
    if (!selectedMemberIds.includes(pid)) {
      setSelectedMemberIds((prev) => [...prev, pid]);
    }
    setLeaderId((prev) => (prev === String(pid) ? "" : String(pid)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || code.trim().length < 2) {
      toast.error("Introduceți denumirea și codul grupei.");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ message: string; item: Team; assigned_count?: number }>(
        "/api/v1/teams",
        {
          name: name.trim(),
          code: code.trim().toUpperCase(),
          department_id: departmentId ? Number(departmentId) : null,
          leader_personnel_id: leaderId ? Number(leaderId) : null,
          min_staff_per_shift: Number(minStaff),
          color,
          description: description.trim(),
          is_active: true,
          ...(!compact && selectedMemberIds.length > 0 ? { member_ids: selectedMemberIds } : {}),
        }
      );
      toast.success(
        res.assigned_count && res.assigned_count > 0
          ? `Grupa „${res.item.name}” a fost creată cu ${res.assigned_count} membri alocați.`
          : `Echipa „${res.item.name}” a fost creată.`
      );
      onOpenChange(false);
      for (const key of [
        ["teams-options"],
        ["teams-schedule"],
        ["teams-list"],
        ["teams-av"],
        ["rep-teams"],
      ]) {
        qc.setQueryData<{ items: Team[] } | undefined>(key, (old) =>
          old && !old.items.some((t) => t.id === res.item.id)
            ? { ...old, items: [...old.items, res.item] }
            : old
        );
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["teams-list"] }),
        qc.invalidateQueries({ queryKey: ["teams-options"] }),
        qc.invalidateQueries({ queryKey: ["teams-schedule"] }),
        qc.invalidateQueries({ queryKey: ["teams-av"] }),
        qc.invalidateQueries({ queryKey: ["rep-teams"] }),
        qc.invalidateQueries({ queryKey: ["personnel"] }),
        qc.invalidateQueries({ queryKey: ["personnel-quick-team"] }),
        qc.invalidateQueries({ queryKey: ["personnel-for-teams"] }),
        qc.invalidateQueries({ queryKey: ["dashboard-overview"] }),
      ]);
      onCreated?.(res.item);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Crearea grupei a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={compact ? "max-w-lg" : "max-w-2xl"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersRound className="h-5 w-5 text-[#2878D0]" />
            {compact
              ? "Adăugare rapidă Echipă / Grupă"
              : "Formare Grupă de Lucru (cu alocare personal)"}
          </DialogTitle>
          <DialogDescription>
            {compact
              ? "Creați rapid o echipă operativă disponibilă imediat în selecție."
              : "Constituiți rapid o grupă operativă pornind de la un șablon și alocați direct membrii din personal într-un singur pas."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {/* Operational Work Group Templates (full mode only) */}
          {!compact && (
            <div className="space-y-1.5">
              <Label>Șablon rapid grupă (opțional)</Label>
              <div className="flex flex-wrap gap-1.5">
                {WORK_GROUP_TEMPLATES.map((tpl) => {
                  const active = selectedTemplate === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      style={
                        active
                          ? { backgroundColor: tpl.color, borderColor: tpl.color, color: "#FFFFFF" }
                          : undefined
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-all",
                        !active && "bg-background hover:bg-muted"
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: active ? "#FFFFFF" : tpl.color }}
                      />
                      {tpl.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label>{compact ? "Denumire echipă *" : "Denumire grupă de lucru *"}</Label>
              <Input
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!codeTouched) setCode(suggestTeamCode(val));
                }}
                placeholder={compact ? "Ex: Echipa Operativă Charlie" : "Ex: Grupă Patrulare Sector 3"}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Cod *</Label>
              <Input
                value={code}
                onChange={(e) => {
                  setCodeTouched(true);
                  setCode(e.target.value.toUpperCase());
                }}
                placeholder={compact ? "OP-CHARLIE" : "GR-PAT-03"}
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Departament</Label>
              <SelectNative
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">Fără departament</option>
                {(deptsData?.items ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectNative>
            </div>
            {compact ? (
              <div className="space-y-1">
                <Label>Coordonator / Șef echipă</Label>
                <PersonnelSelect
                  personnel={activePersonnel}
                  value={leaderId}
                  onChange={setLeaderId}
                  emptyOptionLabel="Nealocat"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label>Culoare identificare</Label>
                <div className="flex items-center gap-1.5 pt-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{ backgroundColor: c }}
                      className={cn(
                        "h-6 w-6 rounded-full transition-transform",
                        color === c
                          ? "scale-110 ring-2 ring-offset-2 ring-foreground"
                          : "opacity-80 hover:opacity-100"
                      )}
                      title={c}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {compact && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Necesar minim personal / zi</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={minStaff}
                  onChange={(e) => setMinStaff(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label>Culoare identificare</Label>
                <div className="flex items-center gap-1.5 pt-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{ backgroundColor: c }}
                      className={cn(
                        "h-6 w-6 rounded-full transition-transform",
                        color === c
                          ? "scale-110 ring-2 ring-offset-2 ring-foreground"
                          : "opacity-80 hover:opacity-100"
                      )}
                      title={c}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Direct Multi-Select Personnel Assignment (full Work-Group mode only) */}
          {!compact && (
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold">
                    Alocare directă membri ({selectedMemberIds.length} selectați)
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Bifați cadrele pentru această grupă. Apăsați ★ pentru a desemna coordonatorul.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyUnassigned}
                    onChange={(e) => setOnlyUnassigned(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#2878D0]"
                  />
                  Doar fără echipă
                </label>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Caută cadru după nume, grad, matricolă sau echipă curentă..."
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-border/90 bg-popover p-1.5 space-y-1">
                {filteredPersonnel.length === 0 ? (
                  <div className="p-4 text-center text-xs text-muted-foreground">
                    Niciun cadru de poliție găsit.
                  </div>
                ) : (
                  filteredPersonnel.map((p) => {
                    const checked = selectedMemberIds.includes(p.id);
                    const isLeader = leaderId === String(p.id);
                    const statusDot =
                      p.employment_status === "active"
                        ? "bg-[#16A36A]"
                        : p.employment_status === "on_leave"
                        ? "bg-[#E9A23B]"
                        : "bg-slate-400";
                    return (
                      <div
                        key={p.id}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors",
                          checked
                            ? "bg-[#2878D0]/12 ring-1 ring-inset ring-[#2878D0]/30"
                            : "hover:bg-muted/60"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => toggleMember(p.id)}
                          className="flex flex-1 items-center gap-2.5 text-left min-w-0"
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
                            <span
                              className={cn(
                                "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-popover",
                                statusDot
                              )}
                            />
                          </div>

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
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                              <span className="truncate">{p.rank}</span>
                              <span className="opacity-45">·</span>
                              {p.team_name ? (
                                <span className="inline-flex items-center gap-1 truncate">
                                  <span
                                    className="h-2 w-2 rounded-full shrink-0"
                                    style={{ backgroundColor: p.team_color || "#2878D0" }}
                                  />
                                  <span className="truncate">{p.team_name}</span>
                                </span>
                              ) : (
                                <span>Fără echipă</span>
                              )}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setLeaderFromMember(p.id)}
                          title={
                            isLeader
                              ? "Coordonator grupă (click pentru a elimina)"
                              : "Desemnează coordonator / șef grupă"
                          }
                          className={cn(
                            "inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition-colors shrink-0",
                            isLeader
                              ? "bg-[#E9A23B]/18 text-[#B45309] dark:text-[#E9A23B]"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          <Star className={cn("h-3 w-3", isLeader && "fill-current")} />
                          {isLeader ? "Șef grupă" : "Șef"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label>Descriere / Misiune (opțional)</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Zonă de responsabilitate, tip misiuni..."
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Anulează
            </Button>
            <Button type="submit" variant="accent" disabled={saving}>
              {saving
                ? "Se creează..."
                : !compact && selectedMemberIds.length > 0
                ? `Creează grupa (${selectedMemberIds.length} membri)`
                : compact
                ? "Creează echipa"
                : "Creează grupa"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
