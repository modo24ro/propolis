import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Download, Eye, Search } from "lucide-react";
import { api } from "@/lib/api";
import { formatAuditAction, formatAuditEntity } from "@/lib/labels";
import { readUrlInt, useUrlParams } from "@/lib/urlParams";
import { formatDateTimeRO } from "@/lib/utils";
import type { AuditLogEntry } from "@/types";
import {
  EmptyState,
  PageHeader,
  PaginationControls,
} from "@/components/shared/SharedWidgets";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AuditLogsPage() {
  const { searchParams, updateUrlParams } = useUrlParams();
  const search = searchParams.get("q") || "";
  const entityType = searchParams.get("entity") || "";
  const actionType = searchParams.get("action") || "";
  const startDate = searchParams.get("from") || "";
  const endDate = searchParams.get("to") || "";
  const page = readUrlInt(searchParams, "page", 1);
  const [inspectEntry, setInspectEntry] = useState<AuditLogEntry | null>(null);

  const qs = new URLSearchParams({
    page: String(page),
    per_page: "30",
    ...(search ? { search } : {}),
    ...(entityType ? { entity_type: entityType } : {}),
    ...(actionType ? { action_type: actionType } : {}),
    ...(startDate ? { start_date: startDate } : {}),
    ...(endDate ? { end_date: endDate } : {}),
  }).toString();

  const { data } = useQuery({
    queryKey: ["audit-logs", qs],
    queryFn: () =>
      api.get<{
        items: AuditLogEntry[];
        total: number;
        page: number;
        pages: number;
        entity_types: string[];
        action_types: string[];
      }>(`/api/v1/audit-logs?${qs}`),
  });

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Jurnal de Audit (Imutabil)"
        subtitle="Înregistrare completă și nemodificabilă a tuturor acțiunilor administrative, planificărilor și suprascrierilor."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`/api/v1/audit-logs/export?${qs}`, "_blank")}
          >
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        }
      />

      <Card>
        <CardContent className="p-3 sm:p-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => updateUrlParams({ q: e.target.value || null, page: null }, { replace: true })}
              placeholder="Caută acțiune, utilizator, descriere, IP..."
              className="pl-9"
            />
          </div>
          <SelectNative
            value={entityType}
            onChange={(e) => updateUrlParams({ entity: e.target.value || null, page: null })}
          >
            <option value="">Toate entitățile</option>
            {(data?.entity_types ?? []).map((et) => (
              <option key={et} value={et}>
                {formatAuditEntity(et)}
              </option>
            ))}
          </SelectNative>
          <SelectNative
            value={actionType}
            onChange={(e) => updateUrlParams({ action: e.target.value || null, page: null })}
          >
            <option value="">Toate acțiunile</option>
            {(data?.action_types ?? []).map((at) => (
              <option key={at} value={at}>
                {formatAuditAction(at)}
              </option>
            ))}
          </SelectNative>
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => updateUrlParams({ from: e.target.value || null, page: null })}
              title="De la"
            />
            <Input
              type="date"
              value={endDate}
              onChange={(e) => updateUrlParams({ to: e.target.value || null, page: null })}
              title="Până la"
            />
          </div>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Nicio intrare de audit"
          description="Modificați criteriile de filtrare pentru a vizualiza jurnalul."
        />
      ) : (
        <>
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/50 text-left uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Data / Ora</th>
                    <th className="px-3 py-3">Utilizator</th>
                    <th className="px-3 py-3">Acțiune</th>
                    <th className="px-3 py-3">Entitate afectată</th>
                    <th className="px-3 py-3">Adresă IP</th>
                    <th className="px-3 py-3 text-right">Detalii</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((a) => (
                    <tr key={a.id} className="hover:bg-muted/35">
                      <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">
                        {formatDateTimeRO(a.created_at)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold">@{a.username}</td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            a.action_type.includes("override") || a.action_type.includes("delete") || a.action_type.includes("locked")
                              ? "danger"
                              : "accent"
                          }
                          className="text-[10px]"
                        >
                          {formatAuditAction(a.action_type)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-muted-foreground">{formatAuditEntity(a.entity_type)}</span>
                        {a.entity_label && <span className="ml-1.5 font-medium">· {a.entity_label}</span>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-muted-foreground">{a.ip_address || "—"}</td>
                      <td className="px-3 py-2.5 text-right">
                        <Button variant="ghost" size="icon-sm" onClick={() => setInspectEntry(a)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-2.5 md:hidden">
            {items.map((a) => (
              <Card key={a.id} onClick={() => setInspectEntry(a)} className="cursor-pointer">
                <CardContent className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="accent" className="text-[10px]">
                      {formatAuditAction(a.action_type)}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {formatDateTimeRO(a.created_at)}
                    </span>
                  </div>
                  <div className="font-medium">
                    @{a.username} · {a.entity_label || formatAuditEntity(a.entity_type)}
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">IP: {a.ip_address || "—"}</div>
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

      {/* JSON Diff Inspector Dialog */}
      <Dialog open={Boolean(inspectEntry)} onOpenChange={(o) => !o && setInspectEntry(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">
              Audit #{inspectEntry?.id} — {inspectEntry?.action_type}
            </DialogTitle>
          </DialogHeader>
          {inspectEntry && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border bg-muted/40 p-3">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Utilizator</span>
                  <strong>@{inspectEntry.username}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Data / Ora</span>
                  <strong className="tabular-nums">{formatDateTimeRO(inspectEntry.created_at)}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Entitate</span>
                  <strong>{inspectEntry.entity_type} #{inspectEntry.entity_id || "—"}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Adresă IP</span>
                  <strong className="font-mono">{inspectEntry.ip_address || "—"}</strong>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <div className="font-semibold text-muted-foreground">Valoare anterioară</div>
                  <pre className="max-h-64 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-[11px]">
                    {inspectEntry.previous_value
                      ? JSON.stringify(inspectEntry.previous_value, null, 2)
                      : "—"}
                  </pre>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-muted-foreground">Valoare nouă</div>
                  <pre className="max-h-64 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-[11px]">
                    {inspectEntry.new_value
                      ? JSON.stringify(inspectEntry.new_value, null, 2)
                      : "—"}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
