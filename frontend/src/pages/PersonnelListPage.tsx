import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Download,
  Edit2,
  Eye,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { readUrlInt, useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { formatDateRO, getInitials } from "@/lib/utils";
import type { Department, EmploymentStatus, Personnel, Team } from "@/types";
import {
  EmptyState,
  PageHeader,
  PaginationControls,
  StatusBadge,
} from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { QuickTeamModal } from "@/components/shared/QuickTeamModal";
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
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

const personnelSchema = z.object({
  first_name: z.string().min(2, "Prenumele este obligatoriu."),
  last_name: z.string().min(2, "Numele este obligatoriu."),
  badge_number: z.string().min(2, "Numărul de identificare este obligatoriu."),
  rank: z.string().min(2, "Gradul profesional este obligatoriu."),
  position: z.string().min(2, "Funcția este obligatorie."),
  department_id: z.string().optional(),
  team_id: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Email invalid.").or(z.literal("")).optional(),
  employment_status: z.enum(["active", "inactive", "on_leave", "temporarily_unavailable"]),
  hire_date: z.string().optional(),
  notes: z.string().optional(),
});

type PersonnelFormValues = z.infer<typeof personnelSchema>;

const COMMON_RANKS = [
  "Comisar șef de poliție",
  "Comisar de poliție",
  "Subcomisar de poliție",
  "Inspector principal",
  "Inspector de poliție",
  "Subinspector de poliție",
  "Agent șef principal",
  "Agent șef de poliție",
  "Agent șef adjunct",
  "Agent principal de poliție",
  "Agent de poliție",
];

export function PersonnelListPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const search = searchParams.get("q") || "";
  const rankFilter = searchParams.get("rank") || "";
  const teamFilter = searchParams.get("team") || "";
  const statusFilter = searchParams.get("status") || "";
  const rawSortBy = searchParams.get("sort") || "last_name";
  const sortBy = ["last_name", "rank"].includes(rawSortBy) ? rawSortBy : "last_name";
  const sortDir = searchParams.get("dir") === "desc" ? "desc" : "asc";
  const page = readUrlInt(searchParams, "page", 1);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Personnel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Personnel | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [quickTeamOpen, setQuickTeamOpen] = useState(false);

  const queryStr = new URLSearchParams({
    page: String(page),
    per_page: "20",
    sort_by: sortBy,
    sort_dir: sortDir,
    ...(search ? { search } : {}),
    ...(rankFilter ? { rank: rankFilter } : {}),
    ...(teamFilter ? { team_id: teamFilter } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ["personnel", queryStr],
    queryFn: () =>
      api.get<{
        items: Personnel[];
        total: number;
        page: number;
        pages: number;
        ranks: string[];
      }>(`/api/v1/personnel?${queryStr}`),
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-options"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams"),
  });

  const { data: deptsData } = useQuery({
    queryKey: ["departments-options"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments"),
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PersonnelFormValues>({
    resolver: zodResolver(personnelSchema),
    defaultValues: {
      employment_status: "active",
    },
  });

  const openCreate = () => {
    setEditing(null);
    reset({
      first_name: "",
      last_name: "",
      badge_number: "",
      rank: "",
      position: "",
      department_id: "",
      team_id: "",
      phone: "",
      email: "",
      employment_status: "active",
      hire_date: "",
      notes: "",
    });
    setFormOpen(true);
  };

  const openEdit = (p: Personnel) => {
    setEditing(p);
    reset({
      first_name: p.first_name,
      last_name: p.last_name,
      badge_number: p.badge_number,
      rank: p.rank,
      position: p.position,
      department_id: p.department_id ? String(p.department_id) : "",
      team_id: p.team_id ? String(p.team_id) : "",
      phone: p.phone || "",
      email: p.email || "",
      employment_status: p.employment_status,
      hire_date: p.hire_date || "",
      notes: p.notes || "",
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: PersonnelFormValues) => {
    const payload = {
      ...values,
      department_id: values.department_id ? Number(values.department_id) : null,
      team_id: values.team_id ? Number(values.team_id) : null,
      hire_date: values.hire_date || null,
    };
    try {
      if (editing) {
        await api.put(`/api/v1/personnel/${editing.id}`, payload);
        toast.success("Fișa de personal a fost actualizată.");
      } else {
        await api.post("/api/v1/personnel", payload);
        toast.success("Persoană adăugată în registru.");
      }
      setFormOpen(false);
      await qc.invalidateQueries({ queryKey: ["personnel"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la salvare.");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/v1/personnel/${deleteTarget.id}`);
      toast.success("Fișa de personal a fost ștearsă.");
      setDeleteTarget(null);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
      await qc.invalidateQueries({ queryKey: ["personnel"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergere eșuată.");
    }
  };

  const handleBulkAction = async (
    action: "set_status" | "set_team" | "delete",
    extra?: Record<string, unknown>
  ) => {
    if (selectedIds.length === 0) return;
    try {
      const res = await api.post<{ message: string }>("/api/v1/personnel/bulk", {
        ids: selectedIds,
        action,
        ...extra,
      });
      toast.success(res.message);
      setSelectedIds([]);
      setBulkDeleteOpen(false);
      await qc.invalidateQueries({ queryKey: ["personnel"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Operațiune bulk eșuată.");
    }
  };

  const handleCsvImport = async () => {
    if (!importFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      const res = await api.upload<{ message: string; errors: { row: number; error: string }[] }>(
        "/api/v1/personnel/import-csv",
        fd
      );
      toast.success(res.message);
      if (res.errors?.length) {
        toast.warning(`${res.errors.length} rânduri au avut erori și au fost omise.`);
      }
      setImportOpen(false);
      setImportFile(null);
      await qc.invalidateQueries({ queryKey: ["personnel"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Import CSV eșuat.");
    } finally {
      setImporting(false);
    }
  };

  const downloadCsvTemplate = () => {
    const csv =
      "\ufeffbadge_number,last_name,first_name,rank,position,department_code,team_code,phone,email,employment_status,hire_date,notes\n" +
      "IS-S4-100,Popa,Vasile,Agent de poliție,Agent ordine publică,OP-01,OP-ALPHA,0740111222,vasile.popa@demo.local,active,15.01.2024,Notă exemplu\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "model_import_personal.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const items = data?.items ?? [];
  const allSelected = items.length > 0 && items.every((i) => selectedIds.includes(i.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((i) => i.id));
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
        title="Registru Personal Poliție"
        subtitle="Gestionare efective, grade profesionale, echipe, status operațional și import/export CSV."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open("/api/v1/personnel/export-csv", "_blank")}
            >
              <Download className="h-4 w-4" />
              <span className="hidden xs:inline">Export CSV</span>
            </Button>
            {hasPermission("personnel.create") && (
              <>
                <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="h-4 w-4" />
                  <span className="hidden xs:inline">Import CSV</span>
                </Button>
                <Button variant="accent" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Adaugă personal
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-3 sm:p-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => updateUrlParams({ q: e.target.value || null, page: null }, { replace: true })}
              placeholder="Caută după nume, matricolă, grad sau funcție..."
              className="pl-9"
            />
          </div>
          <SelectNative
            value={rankFilter}
            onChange={(e) => updateUrlParams({ rank: e.target.value || null, page: null })}
          >
            <option value="">Toate gradele</option>
            {(data?.ranks ?? []).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </SelectNative>
          <SelectNative
            value={teamFilter}
            onChange={(e) => updateUrlParams({ team: e.target.value || null, page: null })}
          >
            <option value="">Toate echipele</option>
            {(teamsData?.items ?? []).map((tm) => (
              <option key={tm.id} value={tm.id}>
                {tm.name}
              </option>
            ))}
          </SelectNative>
          <SelectNative
            value={statusFilter}
            onChange={(e) => updateUrlParams({ status: e.target.value || null, page: null })}
          >
            <option value="">Toate statusurile</option>
            <option value="active">Activ</option>
            <option value="on_leave">În concediu</option>
            <option value="temporarily_unavailable">Indisponibil temporar</option>
            <option value="inactive">Inactiv</option>
          </SelectNative>
        </CardContent>
      </Card>

      {/* Bulk Selection Bar */}
      {selectedIds.length > 0 && hasPermission("personnel.edit") && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2878D0]/40 bg-[#2878D0]/10 px-4 py-2.5 text-xs">
          <span className="font-semibold">
            {selectedIds.length} persoane selectate
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <SelectNative
              className="h-8 w-auto text-xs"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  void handleBulkAction("set_status", { employment_status: e.target.value });
                  e.target.value = "";
                }
              }}
            >
              <option value="">Schimbă status...</option>
              <option value="active">Activ</option>
              <option value="on_leave">În concediu</option>
              <option value="temporarily_unavailable">Indisponibil temporar</option>
              <option value="inactive">Inactiv</option>
            </SelectNative>
            <SelectNative
              className="h-8 w-auto text-xs"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  void handleBulkAction("set_team", { team_id: Number(e.target.value) });
                  e.target.value = "";
                }
              }}
            >
              <option value="">Mută în echipă...</option>
              {(teamsData?.items ?? []).map((tm) => (
                <option key={tm.id} value={tm.id}>
                  {tm.name}
                </option>
              ))}
            </SelectNative>
            {hasPermission("personnel.delete") && (
              <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)}>
                <Trash2 className="h-3.5 w-3.5" />
                Șterge selecția
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
              Deselectează
            </Button>
          </div>
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Nu au fost găsite cadre de poliție"
          description="Ajustați filtrele de căutare sau înregistrați un nou membru al personalului."
          action={
            hasPermission("personnel.create") ? (
              <Button variant="accent" size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Adaugă personal
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="w-10 px-3 py-3">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 accent-[#2878D0]"
                      />
                    </th>
                    <th className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("last_name")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Personal <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("rank")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Grad & Funcție <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3">Echipă</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Program Asignat</th>
                    <th className="px-3 py-3 text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/35 transition-colors">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(p.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                            )
                          }
                          className="h-4 w-4 accent-[#2878D0]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Link to={`/personnel/${p.id}`} className="flex items-center gap-3 group">
                          {p.photo_url ? (
                            <img
                              src={p.photo_url}
                              alt={p.full_name}
                              className="h-9 w-9 rounded-full object-cover border"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-xs font-bold text-white dark:bg-[#2878D0]">
                              {getInitials(p.full_name)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold group-hover:text-[#2878D0] transition-colors">
                              {p.full_name}
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {p.badge_number}
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-xs">{p.rank}</div>
                        <div className="text-xs text-muted-foreground">{p.position}</div>
                      </td>
                      <td className="px-3 py-3">
                        {p.team_name ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.team_color || "#2878D0" }}
                            />
                            {p.team_name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={p.employment_status} />
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {p.schedule_summary ? (
                          <div className="space-y-0.5">
                            <div className="tabular-nums font-medium">
                              {p.schedule_summary.weekly_shifts} ture · {p.schedule_summary.weekly_hours}h / săpt.
                            </div>
                            {p.schedule_summary.next_shift ? (
                              <div className="text-[11px] text-muted-foreground tabular-nums">
                                Urm.: {formatDateRO(p.schedule_summary.next_shift.shift_date)}{" "}
                                ({p.schedule_summary.next_shift.start_time}–{p.schedule_summary.next_shift.end_time})
                              </div>
                            ) : (
                              <div className="text-[11px] text-muted-foreground">Fără ture viitoare</div>
                            )}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button variant="ghost" size="icon-sm" asChild title="Vezi profil">
                            <Link to={`/personnel/${p.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                          {hasPermission("personnel.edit") && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => openEdit(p)}
                              title="Editează"
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                          )}
                          {hasPermission("personnel.delete") && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setDeleteTarget(p)}
                              className="text-[#DC4545] hover:text-[#DC4545]"
                              title="Șterge"
                            >
                              <Trash2 className="h-4 w-4" />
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

          {/* Mobile & Foldable Responsive Tactical Cards */}
          <div className="grid gap-3 md:hidden">
            {items.map((p) => (
              <Card key={p.id}>
                <CardContent className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/personnel/${p.id}`} className="flex items-center gap-2.5 min-w-0">
                      {p.photo_url ? (
                        <img
                          src={p.photo_url}
                          alt={p.full_name}
                          className="h-10 w-10 rounded-full object-cover border shrink-0"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-xs font-bold text-white dark:bg-[#2878D0]">
                          {getInitials(p.full_name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{p.full_name}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {p.rank} · <span className="font-mono">{p.badge_number}</span>
                        </div>
                      </div>
                    </Link>
                    <StatusBadge status={p.employment_status} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs rounded-md bg-muted/40 p-2.5">
                    <div>
                      <span className="text-[10px] uppercase text-muted-foreground block">Funcție</span>
                      <span className="font-medium line-clamp-1">{p.position}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-muted-foreground block">Echipă</span>
                      <span className="font-medium line-clamp-1">{p.team_name || "—"}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase text-muted-foreground block">Program Săptămânal</span>
                      <span className="tabular-nums font-medium">
                        {p.schedule_summary?.weekly_shifts ?? 0} ture · {p.schedule_summary?.weekly_hours ?? 0}h
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button variant="outline" size="sm" asChild>
                      <Link to={`/personnel/${p.id}`}>Profil</Link>
                    </Button>
                    {hasPermission("personnel.edit") && (
                      <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                        Editează
                      </Button>
                    )}
                    {hasPermission("personnel.delete") && (
                      <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(p)}>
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

      {/* Create / Edit Personnel Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Editare: ${editing.full_name}` : "Înregistrare personal nou"}</DialogTitle>
            <DialogDescription>
              Completați datele administrative și operaționale ale cadrului de poliție.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nume *</Label>
                <Input {...register("last_name")} placeholder="Popescu" />
                {errors.last_name && <p className="text-[11px] text-[#DC4545]">{errors.last_name.message}</p>}
              </div>
              <div className="space-y-1">
                <Label>Prenume *</Label>
                <Input {...register("first_name")} placeholder="Andrei" />
                {errors.first_name && <p className="text-[11px] text-[#DC4545]">{errors.first_name.message}</p>}
              </div>
              <div className="space-y-1">
                <Label>Număr identificare / Matricolă *</Label>
                <Input {...register("badge_number")} placeholder="IS-S4-025" />
                {errors.badge_number && <p className="text-[11px] text-[#DC4545]">{errors.badge_number.message}</p>}
              </div>
              <div className="space-y-1">
                <Label>Grad profesional *</Label>
                <Input {...register("rank")} list="psm-ranks-list" placeholder="Ex: Agent principal de poliție" />
                <datalist id="psm-ranks-list">
                  {COMMON_RANKS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
                {errors.rank && <p className="text-[11px] text-[#DC4545]">{errors.rank.message}</p>}
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Funcție *</Label>
                <Input {...register("position")} placeholder="Ex: Agent ordine publică" />
                {errors.position && <p className="text-[11px] text-[#DC4545]">{errors.position.message}</p>}
              </div>
              <div className="space-y-1">
                <Label>Departament</Label>
                <SelectNative
                  value={watch("department_id") || ""}
                  onChange={(e) => setValue("department_id", e.target.value, { shouldDirty: true })}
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
                <div className="flex items-center justify-between">
                  <Label>Echipă / Grupă de lucru</Label>
                  {hasPermission("teams.manage") && (
                    <button
                      type="button"
                      onClick={() => setQuickTeamOpen(true)}
                      className="text-[11px] font-medium text-[#2878D0] hover:underline"
                    >
                      + Echipă nouă
                    </button>
                  )}
                </div>
                <SelectNative
                  value={watch("team_id") || ""}
                  onChange={(e) => setValue("team_id", e.target.value, { shouldDirty: true })}
                >
                  <option value="">Fără echipă</option>
                  {(teamsData?.items ?? []).map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Telefon (opțional)</Label>
                <Input {...register("phone")} placeholder="0740 000 000" />
              </div>
              <div className="space-y-1">
                <Label>Email (opțional)</Label>
                <Input type="email" {...register("email")} placeholder="prenume.nume@unitate.local" />
                {errors.email && <p className="text-[11px] text-[#DC4545]">{errors.email.message}</p>}
              </div>
              <div className="space-y-1">
                <Label>Status angajare</Label>
                <SelectNative
                  value={watch("employment_status") || "active"}
                  onChange={(e) =>
                    setValue(
                      "employment_status",
                      e.target.value as PersonnelFormValues["employment_status"],
                      { shouldDirty: true }
                    )
                  }
                >
                  <option value="active">Activ</option>
                  <option value="on_leave">În concediu</option>
                  <option value="temporarily_unavailable">Indisponibil temporar</option>
                  <option value="inactive">Inactiv</option>
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Data încadrării</Label>
                <Input type="date" {...register("hire_date")} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Observații / Note</Label>
                <Textarea {...register("notes")} rows={3} placeholder="Informații suplimentare, calificări, atestate..." />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Anulează
              </Button>
              <Button type="submit" variant="accent" disabled={isSubmitting}>
                {isSubmitting ? "Se salvează..." : editing ? "Salvează modificările" : "Înregistrează"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV Import Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Import personal din CSV</DialogTitle>
            <DialogDescription>
              Încărcați un fișier CSV codificat UTF-8. Înregistrările cu aceeași matricolă vor fi actualizate automat.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button variant="outline" size="sm" onClick={downloadCsvTemplate}>
              <Download className="h-3.5 w-3.5" />
              Descarcă model CSV
            </Button>
            <Input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
            />
            {importFile && (
              <Badge variant="accent">{importFile.name}</Badge>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Anulează
            </Button>
            <Button
              variant="accent"
              disabled={!importFile || importing}
              onClick={() => void handleCsvImport()}
            >
              {importing ? "Se importă..." : "Pornește importul"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Confirmare ștergere personal"
        description={`Sigur doriți să ștergeți fișa pentru ${deleteTarget?.full_name} (${deleteTarget?.badge_number})? Turele asociate vor deveni nealocate.`}
        confirmLabel="Șterge definitiv"
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Ștergere multiplă personal"
        description={`Sigur doriți să ștergeți cele ${selectedIds.length} fișe de personal selectate?`}
        confirmLabel="Șterge selecția"
        onConfirm={() => handleBulkAction("delete")}
      />

      <QuickTeamModal
        open={quickTeamOpen}
        onOpenChange={setQuickTeamOpen}
        compact
        onCreated={(team) => {
          const val = String(team.id);
          setValue("team_id", val, { shouldDirty: true });
          requestAnimationFrame(() => setValue("team_id", val, { shouldDirty: true }));
        }}
      />
    </div>
  );
}
