import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  History,
  Search,
  ShieldAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { readUrlInt, useUrlParams } from "@/lib/urlParams";
import { cn, formatDateRO, formatDateTimeRO } from "@/lib/utils";
import {
  OPERATION_LABELS_RO,
  RESULT_UI,
  SEVERITY_UI,
  type RuleExecutionItem,
} from "@/components/rules/types";
import { EmptyState, PaginationControls } from "@/components/shared/SharedWidgets";
import { Card, CardContent } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export function RuleExecutionHistory() {
  const { searchParams, updateUrlParams } = useUrlParams();
  const search = searchParams.get("historyQ") || "";
  const resultFilter = searchParams.get("historyResult") || "";
  const matchedOnly = searchParams.get("historyMatched") === "1";
  const page = readUrlInt(searchParams, "historyPage", 1);
  const expandedValue = searchParams.get("historyExpanded");
  const expandedId = expandedValue && /^\d+$/.test(expandedValue) ? Number(expandedValue) : null;

  const qs = new URLSearchParams({
    page: String(page),
    per_page: "20",
    ...(search ? { search } : {}),
    ...(resultFilter ? { result: resultFilter } : {}),
    ...(matchedOnly ? { matched_only: "true" } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ["rule-executions", qs],
    queryFn: () =>
      api.get<{
        items: RuleExecutionItem[];
        total: number;
        page: number;
        pages: number;
      }>(`/api/v1/rules/executions?${qs}`),
  });

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 sm:p-4 grid gap-2.5 sm:grid-cols-3 items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => updateUrlParams({ historyQ: e.target.value || null, historyPage: null }, { replace: true })}
              placeholder="Caută regulă, personal, utilizator..."
              className="pl-9"
            />
          </div>
          <SelectNative
            value={resultFilter}
            onChange={(e) => updateUrlParams({ historyResult: e.target.value || null, historyPage: null })}
          >
            <option value="">Toate rezultatele</option>
            <option value="BLOCKED">Blocată</option>
            <option value="RESTRICTED">Restricționat</option>
            <option value="WARNING">Avertisment</option>
            <option value="INFO">Informativ</option>
            <option value="ALLOWED">Permisă</option>
          </SelectNative>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={matchedOnly}
              onChange={(e) => updateUrlParams({ historyMatched: e.target.checked ? "1" : null, historyPage: null })}
              className="h-4 w-4 accent-[#2878D0]"
            />
            Doar execuții unde condițiile au fost îndeplinite
          </label>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={History}
          title="Nicio execuție înregistrată"
          description="Istoricul imutabil al evaluărilor va apărea aici automat când se creează, editează sau publică ture cu reguli active."
        />
      ) : (
        <div className="space-y-2">
          {items.map((ex) => {
            const resUi = RESULT_UI[ex.final_result] || RESULT_UI.ALLOWED;
            const sevUi = SEVERITY_UI[ex.severity] || SEVERITY_UI.INFO;
            const expanded = expandedId === ex.id;

            return (
              <Card key={ex.id} className="overflow-hidden">
                <CardContent className="p-3.5 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm truncate">{ex.rule_name}</span>
                        <span className="font-mono text-[10px] rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                          v{ex.rule_version} · P{ex.rule_priority}
                        </span>
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", resUi.className)}>
                          {resUi.label}
                        </span>
                        {ex.override_requested && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E9A23B]/15 px-2 py-0.5 text-[10px] font-bold text-[#B45309] dark:text-[#FBBF24]">
                            <ShieldAlert className="h-3 w-3" /> Suprascrisă
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Personal: <strong className="text-foreground">{ex.personnel_name || "Nealocată"}</strong>
                        </span>
                        <span>·</span>
                        <span>Operațiune: {OPERATION_LABELS_RO[ex.operation_type] || ex.operation_type}</span>
                        {ex.target_date && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{formatDateRO(ex.target_date)}</span>
                          </>
                        )}
                        <span>·</span>
                        <span>Inițiat de @{ex.triggered_by_username}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatDateTimeRO(ex.executed_at)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateUrlParams({ historyExpanded: expanded ? null : ex.id })}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium hover:bg-muted"
                      >
                        Detalii {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {ex.explanation && (
                    <p className="text-xs text-muted-foreground">{ex.explanation}</p>
                  )}

                  {ex.override_requested && ex.override_reason && (
                    <div className="rounded-lg border border-[#E9A23B]/35 bg-[#E9A23B]/8 px-3 py-1.5 text-xs">
                      <strong>Motiv suprascriere:</strong> {ex.override_reason}
                    </div>
                  )}

                  {expanded && (
                    <div className="mt-2 rounded-lg border bg-muted/25 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">Severitate:</span>
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", sevUi.badgeClass)}>
                          {sevUi.label}
                        </span>
                        <span className="font-semibold ml-2">Condiții îndeplinite:</span>
                        <span>{ex.matched ? "DA" : "NU"}</span>
                      </div>
                      {ex.actions_executed.length > 0 && (
                        <div>
                          <div className="font-semibold mb-1">Acțiuni executate:</div>
                          <ul className="list-disc pl-5 space-y-0.5 text-muted-foreground">
                            {ex.actions_executed.map((a, idx) => (
                              <li key={idx}>
                                <strong className="text-foreground">[{a.branch}] {a.action_label}</strong> — {a.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div>
                        <div className="font-semibold mb-1">Arbore condiții evaluate (snapshot imutabil):</div>
                        <pre className="max-h-48 overflow-auto rounded bg-background p-2 font-mono text-[10px] border">
                          {JSON.stringify(ex.conditions_evaluated, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {data && (
        <PaginationControls
          page={data.page}
          pages={data.pages}
          total={data.total}
          onPageChange={(nextPage) => updateUrlParams({ historyPage: nextPage > 1 ? nextPage : null })}
        />
      )}
    </div>
  );
}
