import React from "react";
import { ArrowRight, Plus, Trash2, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Personnel, ShiftType, Team } from "@/types";
import {
  createEmptyAction,
  SEVERITY_UI,
  type RuleActionItem,
  type RuleMetadataResponse,
  type RuleSeverity,
} from "@/components/rules/types";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";

interface ActionBuilderProps {
  thenActions: RuleActionItem[];
  elseActions: RuleActionItem[];
  metadata: RuleMetadataResponse;
  personnel: Personnel[];
  teams: Team[];
  shiftTypes: ShiftType[];
  onChangeThen: (next: RuleActionItem[]) => void;
  onChangeElse: (next: RuleActionItem[]) => void;
}

export function ActionBuilder({
  thenActions,
  elseActions,
  metadata,
  personnel,
  teams,
  shiftTypes,
  onChangeThen,
  onChangeElse,
}: ActionBuilderProps) {
  const actionsByCategory = React.useMemo(() => {
    const map = new Map<string, { label: string; items: typeof metadata.actions }>();
    for (const a of metadata.actions) {
      const existing = map.get(a.category);
      if (existing) existing.items.push(a);
      else map.set(a.category, { label: a.category_label, items: [a] });
    }
    return Array.from(map.values());
  }, [metadata.actions]);

  const renderBranch = (
    branch: "THEN" | "ELSE",
    list: RuleActionItem[],
    onUpdate: (next: RuleActionItem[]) => void
  ) => {
    const isThen = branch === "THEN";

    const updateAt = (idx: number, patch: Partial<RuleActionItem>) => {
      const next = [...list];
      next[idx] = { ...next[idx], ...patch };
      onUpdate(next);
    };

    const updateParam = (idx: number, key: string, val: unknown) => {
      const next = [...list];
      next[idx] = {
        ...next[idx],
        params: { ...(next[idx].params || {}), [key]: val },
      };
      onUpdate(next);
    };

    const handleTypeChange = (idx: number, newType: string) => {
      const meta = metadata.actions.find((a) => a.id === newType);
      updateAt(idx, {
        action_type: newType,
        severity: meta?.default_severity || (isThen ? "WARNING" : "INFO"),
        params: newType === "restrict_to_team" ? { team_id: "personnel_team" } : {},
      });
    };

    return (
      <div
        className={cn(
          "rounded-xl border p-3.5 sm:p-4 space-y-3",
          isThen
            ? "border-[#2878D0]/35 bg-[#2878D0]/[0.03]"
            : "border-border bg-muted/20"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border/60">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider",
                isThen
                  ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                  : "bg-muted text-foreground"
              )}
            >
              {isThen ? <Zap className="h-3.5 w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />}
              {isThen ? "ATUNCI (THEN)" : "ALTFEL (ELSE – Opțional)"}
            </span>
            <span className="text-xs text-muted-foreground">
              {isThen
                ? "Acțiuni executate când condițiile sunt îndeplinite"
                : "Acțiuni alternative când condițiile NU sunt îndeplinite"}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onUpdate([...list, createEmptyAction(isThen ? "display_warning" : "allow_assignment")])
            }
          >
            <Plus className="h-3.5 w-3.5" /> Adaugă acțiune
          </Button>
        </div>

        {list.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-background/60 p-4 text-center text-xs text-muted-foreground">
            {isThen
              ? "Adăugați cel puțin o acțiune în ramura ATUNCI (THEN)."
              : "Nicio acțiune alternativă configurată (programarea continuă normal dacă regula nu se aplică)."}
          </div>
        ) : (
          <div className="space-y-3">
            {list.map((act, idx) => {
              const meta = metadata.actions.find((a) => a.id === act.action_type);
              const paramsList = meta?.params || [];
              const sevUi = SEVERITY_UI[act.severity] || SEVERITY_UI.WARNING;

              return (
                <div
                  key={act.id || idx}
                  className={cn(
                    "rounded-lg border bg-card p-3 space-y-3 shadow-sm",
                    sevUi.borderClass
                  )}
                >
                  <div className="grid gap-3 md:grid-cols-12 items-end">
                    <div className="md:col-span-5 space-y-1">
                      <Label>Tip acțiune *</Label>
                      <SelectNative
                        value={act.action_type}
                        onChange={(e) => handleTypeChange(idx, e.target.value)}
                      >
                        {actionsByCategory.map((cat) => (
                          <optgroup key={cat.label} label={cat.label}>
                            {cat.items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </SelectNative>
                    </div>

                    <div className="md:col-span-4 space-y-1">
                      <Label>Severitate *</Label>
                      <SelectNative
                        value={act.severity}
                        onChange={(e) =>
                          updateAt(idx, { severity: e.target.value as RuleSeverity })
                        }
                      >
                        {metadata.severities.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label} ({s.id})
                          </option>
                        ))}
                      </SelectNative>
                    </div>

                    <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                          sevUi.badgeClass
                        )}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: sevUi.dotColor }}
                        />
                        {sevUi.label}
                      </span>
                      {(list.length > 1 || !isThen) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-[#DC4545]"
                          onClick={() => onUpdate(list.filter((_, i) => i !== idx))}
                          title="Elimină acțiunea"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Action-specific parameters */}
                  {paramsList.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 rounded-lg bg-muted/30 p-2.5 border border-border/60">
                      {paramsList.includes("target_personnel_id") && (
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Cadru vizat (opțional – ex. blochează Persoana C)</Label>
                          <PersonnelSelect
                            personnel={personnel}
                            value={String(act.params?.target_personnel_id ?? "")}
                            onChange={(v) =>
                              updateParam(idx, "target_personnel_id", v ? Number(v) : null)
                            }
                            emptyOptionLabel="Oricare cadru din alocare"
                          />
                        </div>
                      )}

                      {paramsList.includes("team_id") && (
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Echipă permisă</Label>
                          <SelectNative
                            value={String(act.params?.team_id ?? "personnel_team")}
                            onChange={(e) =>
                              updateParam(
                                idx,
                                "team_id",
                                e.target.value === "personnel_team"
                                  ? "personnel_team"
                                  : Number(e.target.value)
                              )
                            }
                          >
                            <option value="personnel_team">Echipa proprie a cadrului (dinamic)</option>
                            {teams.map((tm) => (
                              <option key={tm.id} value={tm.id}>
                                {tm.name}
                              </option>
                            ))}
                          </SelectNative>
                        </div>
                      )}

                      {paramsList.includes("min_rest_hours") && (
                        <div className="space-y-1">
                          <Label>Odihnă minimă obligatorie (ore)</Label>
                          <Input
                            type="number"
                            min={1}
                            max={72}
                            value={String(act.params?.min_rest_hours ?? 12)}
                            onChange={(e) =>
                              updateParam(idx, "min_rest_hours", Number(e.target.value))
                            }
                          />
                        </div>
                      )}

                      {paramsList.includes("max_hours") && (
                        <div className="space-y-1">
                          <Label>Limită maximă ore</Label>
                          <Input
                            type="number"
                            min={1}
                            max={250}
                            value={String(act.params?.max_hours ?? 48)}
                            onChange={(e) => updateParam(idx, "max_hours", Number(e.target.value))}
                          />
                        </div>
                      )}

                      {paramsList.includes("shift_type_code") && (
                        <div className="space-y-1">
                          <Label>Tip tură restricționat</Label>
                          <SelectNative
                            value={String(act.params?.shift_type_code ?? "")}
                            onChange={(e) => updateParam(idx, "shift_type_code", e.target.value)}
                          >
                            <option value="">Oricare tip de tură</option>
                            {shiftTypes.map((st) => (
                              <option key={st.id} value={st.code}>
                                {st.name}
                              </option>
                            ))}
                          </SelectNative>
                        </div>
                      )}

                      {paramsList.includes("suggested_shift_type_code") && (
                        <div className="space-y-1">
                          <Label>Tip tură sugerat</Label>
                          <SelectNative
                            value={String(act.params?.suggested_shift_type_code ?? "STANDARD")}
                            onChange={(e) =>
                              updateParam(idx, "suggested_shift_type_code", e.target.value)
                            }
                          >
                            {shiftTypes.map((st) => (
                              <option key={st.id} value={st.code}>
                                {st.name}
                              </option>
                            ))}
                          </SelectNative>
                        </div>
                      )}

                      {paramsList.includes("days_offset") && (
                        <div className="space-y-1">
                          <Label>Zile decalaj sugerat (+zile)</Label>
                          <Input
                            type="number"
                            min={1}
                            max={30}
                            value={String(act.params?.days_offset ?? 1)}
                            onChange={(e) =>
                              updateParam(idx, "days_offset", Number(e.target.value))
                            }
                          />
                        </div>
                      )}

                      {paramsList.includes("min_required") && (
                        <div className="space-y-1">
                          <Label>Efectiv minim necesar pe tură</Label>
                          <Input
                            type="number"
                            min={1}
                            max={50}
                            value={String(act.params?.min_required ?? 3)}
                            onChange={(e) =>
                              updateParam(idx, "min_required", Number(e.target.value))
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Custom explanation message */}
                  <div className="space-y-1">
                    <Label>Mesaj / Explicație afișată în planificare</Label>
                    <Input
                      value={act.message}
                      onChange={(e) => updateAt(idx, { message: e.target.value })}
                      placeholder="Ex: Efectiv insuficient pentru această tură / Intervalul de odihnă nu este respectat."
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {renderBranch("THEN", thenActions, onChangeThen)}
      {renderBranch("ELSE", elseActions, onChangeElse)}
    </div>
  );
}
