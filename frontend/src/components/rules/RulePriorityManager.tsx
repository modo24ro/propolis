import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Save,
  ShieldAlert,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  PRIORITY_UI,
  SEVERITY_UI,
  type RuleMetadataResponse,
  type SchedulingRule,
} from "@/components/rules/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectNative } from "@/components/ui/input";

interface RulePriorityManagerProps {
  rules: SchedulingRule[];
  metadata: RuleMetadataResponse;
  canManage: boolean;
  onSaved: () => void;
}

export function RulePriorityManager({
  rules,
  metadata,
  canManage,
  onSaved,
}: RulePriorityManagerProps) {
  const [ordered, setOrdered] = useState<SchedulingRule[]>(rules);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setOrdered(
      [...rules].sort((a, b) => a.priority - b.priority || a.sort_order - b.sort_order || a.id - b.id)
    );
    setDirty(false);
  }, [rules]);

  const moveItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= ordered.length || fromIdx === toIdx) return;
    const next = [...ordered];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setOrdered(next);
    setDirty(true);
  };

  const changePriority = (id: number, newPriority: number) => {
    setOrdered((prev) =>
      prev.map((r) => (r.id === id ? { ...r, priority: newPriority } : r))
    );
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = ordered.map((r, idx) => ({
        id: r.id,
        priority: r.priority,
        sort_order: idx + 1,
      }));
      const res = await api.put<{ message: string }>("/api/v1/rules/priorities", {
        items: payload,
      });
      toast.success(res.message);
      setDirty(false);
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Salvarea priorităților a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base">Ordine de evaluare și priorități</CardTitle>
          <CardDescription>
            Regulile sunt evaluate determinist de la Prioritate 1 (Critică) spre 5 (Informativă). O regulă blocantă are întotdeauna precedență față de una permisivă.
          </CardDescription>
        </div>
        {canManage && (
          <Button
            type="button"
            variant="accent"
            size="sm"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
          >
            <Save className="h-4 w-4" />
            {saving ? "Se salvează..." : "Salvează ordinea"}
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-2">
        {ordered.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
            Nu există reguli configurate pentru prioritizare.
          </div>
        ) : (
          ordered.map((r, idx) => {
            const prio = PRIORITY_UI[r.priority] || PRIORITY_UI[3];
            const sev = SEVERITY_UI[r.severity] || SEVERITY_UI.WARNING;

            return (
              <div
                key={r.id}
                draggable={canManage}
                onDragStart={() => setDraggedIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIdx(idx);
                }}
                onDragLeave={() => setDragOverIdx((prev) => (prev === idx ? null : prev))}
                onDrop={() => {
                  if (draggedIdx !== null) moveItem(draggedIdx, idx);
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                }}
                className={cn(
                  "flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl border p-3 transition-all select-none",
                  r.status === "active" ? "bg-card" : "bg-muted/25 opacity-75",
                  r.has_conflict && "border-[#DC4545]/50",
                  dragOverIdx === idx && draggedIdx !== idx && "border-[#2878D0] ring-2 ring-[#2878D0]/20",
                  draggedIdx === idx && "opacity-40"
                )}
              >
                <div className="flex items-start md:items-center gap-2.5 min-w-0 flex-1">
                  {canManage && (
                    <GripVertical className="h-4 w-4 text-muted-foreground shrink-0 cursor-grab active:cursor-grabbing mt-0.5 md:mt-0" />
                  )}
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-xs font-bold text-muted-foreground">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold truncate">{r.name}</span>
                      <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", sev.badgeClass)}>
                        {sev.label}
                      </span>
                      {r.status !== "active" && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {r.status === "draft" ? "Ciornă" : "Inactivă"}
                        </span>
                      )}
                      {r.has_conflict && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#DC4545]/12 px-2 py-0.5 text-[10px] font-bold text-[#DC4545]">
                          <AlertTriangle className="h-3 w-3" /> Conflict
                        </span>
                      )}
                    </div>
                    {r.conditions_summary && (
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {r.conditions_summary}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 shrink-0">
                  {canManage ? (
                    <>
                      <div className="w-[210px]">
                        <SelectNative
                          className="h-8 text-xs"
                          value={String(r.priority)}
                          onChange={(e) => changePriority(r.id, Number(e.target.value))}
                        >
                          {metadata.priorities.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </SelectNative>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, idx - 1)}
                        title="Mută mai sus"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={idx === ordered.length - 1}
                        onClick={() => moveItem(idx, idx + 1)}
                        title="Mută mai jos"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : (
                    <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-bold", prio.badgeClass)}>
                      {prio.label}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}

        {ordered.some((r) => r.has_conflict) && (
          <div className="mt-3 rounded-xl border border-[#DC4545]/35 bg-[#DC4545]/8 p-3 text-xs flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-[#DC4545] shrink-0 mt-0.5" />
            <span>
              Există reguli active marcate cu <strong>Conflict</strong>. Revizuiți condițiile și acțiunile lor contradictorii; până la remediere, regulile blocante au prioritate automată.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
