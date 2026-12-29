import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Copy,
  Edit2,
  Eye,
  FlaskConical,
  GitBranch,
  History,
  ListOrdered,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { readUrlInt, useUrlParams } from "@/lib/urlParams";
import { useAuth } from "@/contexts/AuthContext";
import { cn, formatDateTimeRO } from "@/lib/utils";
import type { Department, Personnel, ShiftType, Team } from "@/types";
import {
  PRIORITY_UI,
  SEVERITY_UI,
  type RuleDraftPayload,
  type RuleMetadataResponse,
  type SchedulingRule,
} from "@/components/rules/types";
import { RuleBuilder } from "@/components/rules/RuleBuilder";
import { RuleTemplates } from "@/components/rules/RuleTemplates";
import { RulePriorityManager } from "@/components/rules/RulePriorityManager";
import { RuleSimulator } from "@/components/rules/RuleSimulator";
import { RuleExecutionHistory } from "@/components/rules/RuleExecutionHistory";
import { EmptyState, PageHeader, PaginationControls } from "@/components/shared/SharedWidgets";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type RulesTab = "rules" | "templates" | "priorities" | "simulator" | "history";

export function RulesDashboard() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();

  const canCreate = hasPermission("rules.create");
  const canEdit = hasPermission("rules.edit");
  const canDelete = hasPermission("rules.delete");
  const canActivate = hasPermission("rules.activate");
  const canSimulate = hasPermission("rules.simulate");
  const canManagePriorities = hasPermission("rules.manage_priorities");

  const rawTab = searchParams.get("tab");
  const validTabs: RulesTab[] = ["rules", "templates", "priorities", "simulator", "history"];
  const activeTab: RulesTab =
    rawTab && validTabs.includes(rawTab as RulesTab) && (rawTab !== "simulator" || canSimulate)
      ? (rawTab as RulesTab)
      : "rules";
  const setActiveTab = (tab: RulesTab) => updateUrlParams({ tab: tab === "rules" ? null : tab });
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<SchedulingRule | null>(null);
  const [templateDraft, setTemplateDraft] = useState<RuleDraftPayload | null>(null);
  const [viewingRule, setViewingRule] = useState<SchedulingRule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchedulingRule | null>(null);
  const rawSimRuleId = searchParams.get("rule");
  const simRuleId = rawSimRuleId && /^\d+$/.test(rawSimRuleId) ? Number(rawSimRuleId) : null;

  // Filters & sorting
  const search = searchParams.get("q") || "";
  const categoryFilter = searchParams.get("category") || "";
  const statusFilter = searchParams.get("status") || "";
  const rawSortBy = searchParams.get("sort") || "priority";
  const sortBy: "priority" | "name" | "last_executed_at" =
    rawSortBy === "name" || rawSortBy === "last_executed_at" ? rawSortBy : "priority";
  const sortDir = searchParams.get("dir") === "desc" ? "desc" : "asc";
  const page = readUrlInt(searchParams, "page", 1);

  const qs = new URLSearchParams({
    page: String(page),
    per_page: "20",
    sort_by: sortBy,
    sort_dir: sortDir,
    ...(search ? { search } : {}),
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
  }).toString();

  const { data: metaData } = useQuery({
    queryKey: ["rules-metadata"],
    queryFn: () => api.get<RuleMetadataResponse>("/api/v1/rules/metadata"),
    staleTime: 300_000,
  });

  const { data: rulesData, isLoading } = useQuery({
    queryKey: ["scheduling-rules", qs],
    queryFn: () =>
      api.get<{
        items: SchedulingRule[];
        total: number;
        page: number;
        pages: number;
        stats: {
          total: number;
          active: number;
          inactive: number;
          with_conflicts: number;
          executed_last_operation: number;
        };
      }>(`/api/v1/rules?${qs}`),
  });

  // Unfiltered list for Priorities manager & Simulator dropdown
  const { data: allRulesData } = useQuery({
    queryKey: ["scheduling-rules-all"],
    queryFn: () => api.get<{ items: SchedulingRule[] }>("/api/v1/rules?per_page=100&sort_by=priority&sort_dir=asc"),
  });

  const { data: personnelData } = useQuery({
    queryKey: ["rules-personnel"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
  });
  const { data: teamsData } = useQuery({
    queryKey: ["rules-teams"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams"),
  });
  const { data: deptsData } = useQuery({
    queryKey: ["rules-depts"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments"),
  });
  const { data: shiftTypesData } = useQuery({
    queryKey: ["rules-shift-types"],
    queryFn: () => api.get<{ items: ShiftType[] }>("/api/v1/shifts/types"),
  });

  const invalidateRules = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["scheduling-rules"] }),
      qc.invalidateQueries({ queryKey: ["scheduling-rules-all"] }),
      qc.invalidateQueries({ queryKey: ["rule-executions"] }),
    ]);
  };

  const openNewRule = () => {
    setEditingRule(null);
    setTemplateDraft(null);
    setBuilderOpen(true);
  };

  const openEditRule = (r: SchedulingRule) => {
    setTemplateDraft(null);
    setEditingRule(r);
    setBuilderOpen(true);
  };

  const openFromTemplateDraft = (draft: RuleDraftPayload) => {
    setEditingRule(null);
    setTemplateDraft(draft);
    setBuilderOpen(true);
  };

  const handleToggleStatus = async (r: SchedulingRule) => {
    const nextStatus = r.status === "active" ? "inactive" : "active";
    try {
      const res = await api.patch<{ message: string }>(`/api/v1/rules/${r.id}/status`, {
        status: nextStatus,
      });
      toast.success(res.message);
      await invalidateRules();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Nu s-a putut schimba statusul.");
    }
  };

  const handleDuplicate = async (r: SchedulingRule) => {
    try {
      const res = await api.post<{ message: string }>(`/api/v1/rules/${r.id}/duplicate`);
      toast.success(res.message);
      await invalidateRules();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Duplicarea a eșuat.");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await api.delete<{ message: string }>(`/api/v1/rules/${deleteTarget.id}`);
      toast.success(res.message);
      setDeleteTarget(null);
      await invalidateRules();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Ștergerea a eșuat.");
    }
  };

  const handleTestRule = (r: SchedulingRule) => {
    updateUrlParams({ rule: r.id, tab: "simulator" });
  };

  const toggleSort = (col: "priority" | "name" | "last_executed_at") => {
    updateUrlParams({
      sort: col,
      dir: sortBy === col && sortDir === "asc" ? "desc" : "asc",
      page: null,
    });
  };

  const items = rulesData?.items ?? [];
  const allRules = allRulesData?.items ?? items;
  const stats = rulesData?.stats ?? {
    total: 0,
    active: 0,
    inactive: 0,
    with_conflicts: 0,
    executed_last_operation: 0,
  };
  const personnel = personnelData?.items ?? [];
  const teams = teamsData?.items ?? [];
  const departments = deptsData?.items ?? [];
  const shiftTypes = shiftTypesData?.items ?? [];

  const getCategoryLabel = (catId: string) =>
    metaData?.categories.find((c) => c.id === catId)?.label || catId;

  const renderStatusPill = (r: SchedulingRule) => {
    if (r.has_conflict) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#DC4545]/35 bg-[#DC4545]/12 px-2 py-0.5 text-[10px] font-bold text-[#DC4545]">
          <AlertTriangle className="h-3 w-3" /> Conflict
        </span>
      );
    }
    if (r.status === "active") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#16A36A]/30 bg-[#16A36A]/12 px-2 py-0.5 text-[10px] font-bold text-[#128053] dark:text-[#4ADE80]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#16A36A]" /> Activă
        </span>
      );
    }
    if (r.status === "draft") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#E9A23B]/35 bg-[#E9A23B]/15 px-2 py-0.5 text-[10px] font-bold text-[#B45309] dark:text-[#FBBF24]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#E9A23B]" /> Ciornă
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" /> Inactivă
      </span>
    );
  };

  if (builderOpen && metaData) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Reguli de programare"
          subtitle="Editor vizual de reguli logice (CÂND / ȘI / SAU / NU → ATUNCI / ALTFEL)."
        />
        <RuleBuilder
          initialRule={editingRule}
          initialDraft={templateDraft}
          metadata={metaData}
          personnel={personnel}
          teams={teams}
          departments={departments}
          shiftTypes={shiftTypes}
          onCancel={() => setBuilderOpen(false)}
          onSaved={() => {
            setBuilderOpen(false);
            setEditingRule(null);
            setTemplateDraft(null);
            setActiveTab("rules");
            void invalidateRules();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reguli de programare"
        subtitle="Configurează automat condițiile și restricțiile aplicate programului de lucru."
        actions={
          canCreate ? (
            <Button variant="accent" size="sm" onClick={openNewRule}>
              <Plus className="h-4 w-4" /> Creează regulă nouă
            </Button>
          ) : undefined
        }
      />

      {/* 5 Statistics KPI Cards */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {[
          {
            label: "Total reguli",
            value: stats.total,
            icon: GitBranch,
            iconBg: "bg-[#101C2C]/10 dark:bg-[#2878D0]/20 text-[#101C2C] dark:text-[#7BB8F7]",
          },
          {
            label: "Reguli active",
            value: stats.active,
            icon: CheckCircle2,
            iconBg: "bg-[#16A36A]/12 text-[#16A36A]",
          },
          {
            label: "Inactive / Ciorne",
            value: stats.inactive,
            icon: PauseCircle,
            iconBg: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
          },
          {
            label: "Reguli cu conflicte",
            value: stats.with_conflicts,
            icon: AlertTriangle,
            iconBg:
              stats.with_conflicts > 0
                ? "bg-[#DC4545]/12 text-[#DC4545]"
                : "bg-[#16A36A]/12 text-[#16A36A]",
          },
          {
            label: "Executate ultima operațiune",
            value: stats.executed_last_operation,
            icon: Activity,
            iconBg: "bg-[#2878D0]/12 text-[#2878D0]",
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label}>
              <CardContent className="p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-muted-foreground truncate">
                    {card.label}
                  </div>
                  <div className="mt-0.5 text-2xl font-bold tabular-nums">{card.value}</div>
                </div>
                <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", card.iconBg)}>
                  <Icon className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl border bg-card p-1.5 shadow-sm">
        {(
          [
            { id: "rules" as RulesTab, label: `Reguli configurate (${stats.total})`, icon: GitBranch, visible: true },
            {
              id: "templates" as RulesTab,
              label: `Șabloane (${metaData?.templates.length ?? 7})`,
              icon: Sparkles,
              visible: true,
            },
            { id: "priorities" as RulesTab, label: "Priorități & Ordine", icon: ListOrdered, visible: true },
            { id: "simulator" as RulesTab, label: "Simulator", icon: FlaskConical, visible: canSimulate },
            { id: "history" as RulesTab, label: "Istoric execuții", icon: History, visible: true },
          ] as const
        )
          .filter((tab) => tab.visible)
          .map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-all",
                  activeTab === tab.id
                    ? "bg-[#101C2C] text-white shadow-sm dark:bg-[#2878D0]"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
      </div>

      {/* TAB 1: Configured Rules List */}
      {activeTab === "rules" && (
        <div className="space-y-4">
          <Card>
            <CardContent className="p-3 sm:p-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => updateUrlParams({ q: e.target.value || null, page: null }, { replace: true })}
                  placeholder="Caută după denumire, descriere..."
                  className="pl-9"
                />
              </div>
              <SelectNative
                value={categoryFilter}
                onChange={(e) => updateUrlParams({ category: e.target.value || null, page: null })}
              >
                <option value="">Toate categoriile</option>
                {(metaData?.categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </SelectNative>
              <SelectNative
                value={statusFilter}
                onChange={(e) => updateUrlParams({ status: e.target.value || null, page: null })}
              >
                <option value="">Toate statusurile</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="draft">Ciorne</option>
              </SelectNative>
            </CardContent>
          </Card>

          {isLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={GitBranch}
              title="Nu există reguli de programare configurate"
              description="Creați o regulă nouă cu editorul vizual IF / AND / OR / THEN sau porniți rapid dintr-un șablon predefinit."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {canCreate && (
                    <Button variant="accent" size="sm" onClick={openNewRule}>
                      <Plus className="h-4 w-4" /> Creează regulă nouă
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setActiveTab("templates")}>
                    <Sparkles className="h-4 w-4" /> Vezi șabloanele
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <Card className="hidden lg:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b bg-muted/50 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort("name")}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            Denumire regulă <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-3.5 py-3">Categorie</th>
                        <th className="px-3.5 py-3">Condiții (CÂND)</th>
                        <th className="px-3.5 py-3">Acțiuni (ATUNCI)</th>
                        <th className="px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort("priority")}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            Prioritate <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-3.5 py-3">Status</th>
                        <th className="px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSort("last_executed_at")}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            Ultima execuție <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-3.5 py-3 text-right">Acțiuni</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {items.map((r) => {
                        const prio = PRIORITY_UI[r.priority] || PRIORITY_UI[3];
                        const sev = SEVERITY_UI[r.severity] || SEVERITY_UI.WARNING;
                        return (
                          <tr
                            key={r.id}
                            className={cn(
                              "hover:bg-muted/35 transition-colors",
                              r.has_conflict && "bg-[#DC4545]/[0.03]"
                            )}
                          >
                            <td className="px-3.5 py-3 max-w-[230px]">
                              <div className="font-semibold text-xs sm:text-sm truncate">{r.name}</div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold", sev.badgeClass)}>
                                  {sev.label}
                                </span>
                                <span className="font-mono text-[10px] text-muted-foreground">v{r.version}</span>
                              </div>
                            </td>
                            <td className="px-3.5 py-3 text-xs text-muted-foreground whitespace-nowrap">
                              {getCategoryLabel(r.category)}
                            </td>
                            <td className="px-3.5 py-3 max-w-[260px]">
                              <p className="text-xs text-muted-foreground line-clamp-2" title={r.conditions_summary}>
                                {r.conditions_summary}
                              </p>
                            </td>
                            <td className="px-3.5 py-3 max-w-[220px]">
                              <p className="text-xs font-medium line-clamp-2" title={r.actions_summary}>
                                {r.actions_summary}
                              </p>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", prio.badgeClass)}>
                                {prio.short}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">{renderStatusPill(r)}</td>
                            <td className="px-3.5 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                              {r.last_executed_at ? formatDateTimeRO(r.last_executed_at) : "Neexecutată"}
                            </td>
                            <td className="px-3.5 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title="Vezi detalii"
                                  onClick={() => setViewingRule(r)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </Button>
                                {canSimulate && (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Testează regula"
                                    className="text-[#2878D0]"
                                    onClick={() => handleTestRule(r)}
                                  >
                                    <FlaskConical className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {canEdit && (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Editează"
                                    onClick={() => openEditRule(r)}
                                  >
                                    <Edit2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {canCreate && (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Duplică"
                                    onClick={() => void handleDuplicate(r)}
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {canActivate && (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title={r.status === "active" ? "Dezactivează" : "Activează"}
                                    className={r.status === "active" ? "text-[#E9A23B]" : "text-[#16A36A]"}
                                    onClick={() => void handleToggleStatus(r)}
                                  >
                                    {r.status === "active" ? (
                                      <PauseCircle className="h-3.5 w-3.5" />
                                    ) : (
                                      <PlayCircle className="h-3.5 w-3.5" />
                                    )}
                                  </Button>
                                )}
                                {canDelete && (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Șterge"
                                    className="text-[#DC4545]"
                                    onClick={() => setDeleteTarget(r)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Mobile & Tablet Cards */}
              <div className="lg:hidden space-y-3">
                {items.map((r) => {
                  const prio = PRIORITY_UI[r.priority] || PRIORITY_UI[3];
                  const sev = SEVERITY_UI[r.severity] || SEVERITY_UI.WARNING;
                  return (
                    <Card
                      key={r.id}
                      className={cn("overflow-hidden", r.has_conflict && "border-[#DC4545]/50")}
                    >
                      <div className="h-1" style={{ backgroundColor: sev.dotColor }} />
                      <CardContent className="p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm">{r.name}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {getCategoryLabel(r.category)} · v{r.version}
                            </div>
                          </div>
                          {renderStatusPill(r)}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", prio.badgeClass)}>
                            {prio.short}
                          </span>
                          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", sev.badgeClass)}>
                            {sev.label}
                          </span>
                        </div>

                        <div className="rounded-lg bg-muted/35 p-2.5 text-xs space-y-1">
                          <div>
                            <strong className="text-[#2878D0]">CÂND:</strong>{" "}
                            <span className="text-muted-foreground">{r.conditions_summary}</span>
                          </div>
                          <div>
                            <strong>ATUNCI:</strong> <span>{r.actions_summary}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                          <span className="text-[11px] text-muted-foreground">
                            {r.last_executed_at ? formatDateTimeRO(r.last_executed_at) : "Neexecutată"}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <Button variant="outline" size="sm" onClick={() => setViewingRule(r)}>
                              <Eye className="h-3.5 w-3.5" /> Detalii
                            </Button>
                            {canSimulate && (
                              <Button variant="outline" size="sm" onClick={() => handleTestRule(r)}>
                                <FlaskConical className="h-3.5 w-3.5" /> Testează
                              </Button>
                            )}
                            {canEdit && (
                              <Button variant="outline" size="icon-sm" onClick={() => openEditRule(r)}>
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canActivate && (
                              <Button
                                variant="outline"
                                size="icon-sm"
                                onClick={() => void handleToggleStatus(r)}
                              >
                                {r.status === "active" ? (
                                  <PauseCircle className="h-3.5 w-3.5 text-[#E9A23B]" />
                                ) : (
                                  <PlayCircle className="h-3.5 w-3.5 text-[#16A36A]" />
                                )}
                              </Button>
                            )}
                            {canDelete && (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-[#DC4545]"
                                onClick={() => setDeleteTarget(r)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {rulesData && (
                <PaginationControls
                  page={rulesData.page}
                  pages={rulesData.pages}
                  total={rulesData.total}
                  onPageChange={(nextPage) => updateUrlParams({ page: nextPage > 1 ? nextPage : null })}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: Rule Templates */}
      {activeTab === "templates" && metaData && (
        <RuleTemplates
          metadata={metaData}
          canCreate={canCreate}
          onCustomizeTemplate={openFromTemplateDraft}
          onCreatedQuick={() => {
            void invalidateRules();
            setActiveTab("rules");
          }}
        />
      )}

      {/* TAB 3: Priorities & Execution Order */}
      {activeTab === "priorities" && metaData && (
        <RulePriorityManager
          rules={allRules}
          metadata={metaData}
          canManage={canManagePriorities}
          onSaved={() => void invalidateRules()}
        />
      )}

      {/* TAB 4: Simulator */}
      {activeTab === "simulator" && canSimulate && (
        <RuleSimulator
          personnel={personnel}
          teams={teams}
          shiftTypes={shiftTypes}
          rules={allRules}
          initialRuleId={simRuleId}
        />
      )}

      {/* TAB 5: Immutable Execution History */}
      {activeTab === "history" && <RuleExecutionHistory />}

      {/* View Rule Details Dialog */}
      <Dialog open={Boolean(viewingRule)} onOpenChange={(o) => !o && setViewingRule(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-[#2878D0]" />
              {viewingRule?.name}
            </DialogTitle>
            <DialogDescription>
              {viewingRule?.description || "Detalii complete ale regulii de programare."}
            </DialogDescription>
          </DialogHeader>

          {viewingRule && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {renderStatusPill(viewingRule)}
                <span className={cn("rounded-full border px-2 py-0.5 font-bold", (PRIORITY_UI[viewingRule.priority] || PRIORITY_UI[3]).badgeClass)}>
                  {(PRIORITY_UI[viewingRule.priority] || PRIORITY_UI[3]).label}
                </span>
                <span className={cn("rounded-full border px-2 py-0.5 font-bold", (SEVERITY_UI[viewingRule.severity] || SEVERITY_UI.WARNING).badgeClass)}>
                  {(SEVERITY_UI[viewingRule.severity] || SEVERITY_UI.WARNING).label}
                </span>
                <span className="font-mono text-muted-foreground">
                  v{viewingRule.version} · {viewingRule.execution_count} execuții
                </span>
              </div>

              <div className="rounded-xl border bg-muted/25 p-3.5 space-y-2">
                <div>
                  <strong className="text-[#2878D0]">CÂND (Condiții):</strong>{" "}
                  <span>{viewingRule.conditions_summary}</span>
                </div>
                <div>
                  <strong>ATUNCI / ALTFEL (Acțiuni):</strong>{" "}
                  <span>{viewingRule.actions_summary}</span>
                </div>
              </div>

              {viewingRule.has_conflict && viewingRule.conflict_details.length > 0 && (
                <div className="rounded-xl border border-[#DC4545]/40 bg-[#DC4545]/8 p-3 space-y-1">
                  <div className="font-bold text-[#DC4545]">Conflicte identificate:</div>
                  {viewingRule.conflict_details.map((c, i) => (
                    <p key={i}>{c.reason}</p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground border-t pt-3">
                <div>UUID: <span className="font-mono">{viewingRule.uuid}</span></div>
                <div>Creat de: {viewingRule.created_by_name || "—"}</div>
                <div>Actualizat: {formatDateTimeRO(viewingRule.updated_at)}</div>
                <div>Ultima execuție: {viewingRule.last_executed_at ? formatDateTimeRO(viewingRule.last_executed_at) : "—"}</div>
              </div>
            </div>
          )}

          <DialogFooter className="flex-wrap gap-2">
            {viewingRule && canSimulate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const target = viewingRule;
                  setViewingRule(null);
                  handleTestRule(target);
                }}
              >
                <FlaskConical className="h-4 w-4" /> Testează regula
              </Button>
            )}
            {viewingRule && canEdit && (
              <Button
                variant="accent"
                size="sm"
                onClick={() => {
                  const target = viewingRule;
                  setViewingRule(null);
                  openEditRule(target);
                }}
              >
                <Edit2 className="h-4 w-4" /> Editează regula
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setViewingRule(null)}>
              Închide
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Ștergere regulă de programare"
        description={`Sigur doriți să ștergeți regula „${deleteTarget?.name}”? Istoricul execuțiilor anterioare va rămâne păstrat în jurnalul imutabil.`}
        onConfirm={handleDelete}
      />
    </div>
  );
}
