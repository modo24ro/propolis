import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Info,
  Play,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cn, formatDateRO, toISODateLocal } from "@/lib/utils";
import type { Personnel, ShiftType, Team } from "@/types";
import {
  PRIORITY_UI,
  RESULT_UI,
  SEVERITY_UI,
  type ConditionEvalTrace,
  type RuleDraftPayload,
  type RuleSimulationResponse,
  type SchedulingRule,
} from "@/components/rules/types";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";

interface RuleSimulatorProps {
  personnel: Personnel[];
  teams: Team[];
  shiftTypes: ShiftType[];
  rules?: SchedulingRule[];
  initialRuleId?: number | null;
  /** When embedded inside RuleBuilder Step 5, simulates this unsaved draft directly */
  draftRule?: RuleDraftPayload | null;
  compact?: boolean;
}

function formatTraceVal(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "DA" : "NU";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function ConditionTraceTree({ node, depth = 0 }: { node: ConditionEvalTrace; depth?: number }) {
  if (node.type === "group") {
    const opLabel = node.operator === "OR" ? "SAU (OR)" : "ȘI (AND)";
    return (
      <div
        className={cn(
          "rounded-lg border p-2.5 space-y-1.5",
          depth === 0 ? "bg-muted/20" : "bg-background/60 ml-3"
        )}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold">
            {node.negated && (
              <span className="rounded bg-[#DC4545]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#DC4545]">
                NU
              </span>
            )}
            <span className="text-muted-foreground">Grup {opLabel}</span>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold",
              node.result
                ? "bg-[#16A36A]/15 text-[#128053] dark:text-[#4ADE80]"
                : "bg-slate-500/15 text-slate-600 dark:text-slate-300"
            )}
          >
            {node.result ? "ADEVĂRAT" : "FALS"}
          </span>
        </div>
        <div className="space-y-1.5">
          {(node.items || []).map((child, idx) => (
            <ConditionTraceTree key={child.id || idx} node={child} depth={depth + 1} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1.5 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {node.negated && (
            <span className="rounded bg-[#DC4545]/15 px-1 py-0.5 text-[10px] font-bold text-[#DC4545]">
              NU
            </span>
          )}
          <span className="font-semibold text-foreground">{node.field_label || node.field}</span>
          <span className="text-muted-foreground">{node.operator_label || node.operator}</span>
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
            {formatTraceVal(node.expected)}
          </code>
        </div>
        <div className="text-[11px] text-muted-foreground mt-0.5">
          Valoare reală evaluată:{" "}
          <strong className="font-mono text-foreground">{formatTraceVal(node.actual)}</strong>
        </div>
      </div>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold self-start sm:self-center",
          node.result
            ? "bg-[#16A36A]/15 text-[#128053] dark:text-[#4ADE80]"
            : "bg-[#DC4545]/12 text-[#B91C1C] dark:text-[#F87171]"
        )}
      >
        {node.result ? (
          <CheckCircle2 className="h-3 w-3" />
        ) : (
          <XCircle className="h-3 w-3" />
        )}
        {node.result ? "ADEVĂRAT" : "FALS"}
      </span>
    </div>
  );
}

export function RuleSimulator({
  personnel,
  teams,
  shiftTypes,
  rules = [],
  initialRuleId = null,
  draftRule = null,
  compact = false,
}: RuleSimulatorProps) {
  const [scopeRuleId, setScopeRuleId] = useState<string>(initialRuleId ? String(initialRuleId) : "");
  const [includeActiveWithDraft, setIncludeActiveWithDraft] = useState(true);
  const [personnelId, setPersonnelId] = useState<string>("");
  const [shiftDate, setShiftDate] = useState<string>(() => toISODateLocal(new Date()));
  const [shiftTypeId, setShiftTypeId] = useState<string>(() =>
    shiftTypes[0] ? String(shiftTypes[0].id) : ""
  );
  const [startTime, setStartTime] = useState<string>("08:00");
  const [endTime, setEndTime] = useState<string>("16:00");
  const [teamId, setTeamId] = useState<string>("");
  const [operationType, setOperationType] = useState<string>("shift.create");

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RuleSimulationResponse | null>(null);

  useEffect(() => {
    if (initialRuleId) setScopeRuleId(String(initialRuleId));
  }, [initialRuleId]);

  useEffect(() => {
    if (!shiftTypeId && shiftTypes.length > 0) {
      const first = shiftTypes[0];
      setShiftTypeId(String(first.id));
      if (first.default_start_time) setStartTime(first.default_start_time);
      if (first.default_end_time) setEndTime(first.default_end_time);
    }
  }, [shiftTypes, shiftTypeId]);

  const handleShiftTypeChange = (val: string) => {
    setShiftTypeId(val);
    const st = shiftTypes.find((s) => String(s.id) === val);
    if (st?.default_start_time && st?.default_end_time) {
      setStartTime(st.default_start_time);
      setEndTime(st.default_end_time);
    }
  };

  const handlePersonnelChange = (val: string) => {
    setPersonnelId(val);
    const p = personnel.find((item) => String(item.id) === val);
    if (p?.team_id) setTeamId(String(p.team_id));
  };

  const runSimulation = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setRunning(true);
    try {
      const payload: Record<string, unknown> = {
        personnel_id: personnelId ? Number(personnelId) : null,
        shift_date: shiftDate,
        start_time: startTime,
        end_time: endTime,
        shift_type_id: shiftTypeId ? Number(shiftTypeId) : null,
        team_id: teamId ? Number(teamId) : null,
        operation_type: operationType,
      };
      if (draftRule) {
        payload.draft_rule = draftRule;
        payload.include_active_rules = includeActiveWithDraft;
      } else if (scopeRuleId) {
        payload.rule_id = Number(scopeRuleId);
      }

      const res = await api.post<RuleSimulationResponse>("/api/v1/rules/simulate", payload);
      setResult(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Simularea a eșuat.");
    } finally {
      setRunning(false);
    }
  };

  const verdictStyle = result
    ? result.final_decision === "BLOCKED"
      ? "border-[#DC4545]/45 bg-[#DC4545]/8 text-[#B91C1C] dark:text-[#FCA5A5]"
      : result.final_decision === "RESTRICTED"
      ? "border-[#7C3AED]/45 bg-[#7C3AED]/10 text-[#6D28D9] dark:text-[#C4B5FD]"
      : result.final_decision === "WARNING"
      ? "border-[#E9A23B]/45 bg-[#E9A23B]/10 text-[#92400E] dark:text-[#FBBF24]"
      : "border-[#16A36A]/45 bg-[#16A36A]/10 text-[#128053] dark:text-[#4ADE80]"
    : "";

  return (
    <div className={cn("grid gap-4", compact ? "grid-cols-1" : "lg:grid-cols-12")}>
      {/* Simulation Input Panel */}
      <Card className={compact ? "" : "lg:col-span-5"}>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <FlaskConical className="h-4 w-4 text-[#2878D0]" />
            Simulator Reguli de Programare
          </CardTitle>
          <CardDescription>
            Testați evaluarea pe date reale din calendar fără a modifica programul existent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void runSimulation(e)} className="space-y-3.5">
            {!draftRule && (
              <div className="space-y-1">
                <Label>Regulă evaluată</Label>
                <SelectNative value={scopeRuleId} onChange={(e) => setScopeRuleId(e.target.value)}>
                  <option value="">Toate regulile active ({rules.filter((r) => r.status === "active").length})</option>
                  {rules.map((r) => (
                    <option key={r.id} value={r.id}>
                      [P{r.priority}] {r.name} ({r.status === "active" ? "Activă" : r.status === "draft" ? "Ciornă" : "Inactivă"})
                    </option>
                  ))}
                </SelectNative>
              </div>
            )}

            {draftRule && (
              <label className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeActiveWithDraft}
                  onChange={(e) => setIncludeActiveWithDraft(e.target.checked)}
                  className="h-4 w-4 accent-[#2878D0]"
                />
                <span>Include și regulile active existente (pentru detectarea conflictelor)</span>
              </label>
            )}

            <div className="space-y-1">
              <Label>Cadru de poliție propus</Label>
              <PersonnelSelect
                personnel={personnel}
                value={personnelId}
                onChange={handlePersonnelChange}
                emptyOptionLabel="Tură nealocată (fără personal)"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Data turei *</Label>
                <Input
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Tip tură</Label>
                <SelectNative
                  value={shiftTypeId}
                  onChange={(e) => handleShiftTypeChange(e.target.value)}
                >
                  {shiftTypes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Ora început</Label>
                <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Ora sfârșit</Label>
                <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Echipă asignată</Label>
                <SelectNative value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">Fără echipă</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1">
                <Label>Operațiune simulată</Label>
                <SelectNative
                  value={operationType}
                  onChange={(e) => setOperationType(e.target.value)}
                >
                  <option value="shift.create">Alocare / Creare tură</option>
                  <option value="shift.update">Modificare / Mutare tură</option>
                  <option value="schedule.publish">Publicare planificare</option>
                </SelectNative>
              </div>
            </div>

            <Button type="submit" variant="accent" className="w-full" disabled={running}>
              <Play className="h-4 w-4" />
              {running ? "Se simulează..." : "Testează regula"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Simulation Results Trace Panel */}
      <Card className={compact ? "" : "lg:col-span-7"}>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Rezultat simulare și trasabilitate condiții</CardTitle>
          <CardDescription>
            Evaluare deterministă fără modificarea programului real din baza de date.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!result ? (
            <div className="rounded-xl border border-dashed bg-muted/20 p-10 text-center space-y-2">
              <FlaskConical className="h-8 w-8 text-muted-foreground/60 mx-auto" />
              <div className="text-sm font-semibold">Selectați scenariul și apăsați „Testează regula”</div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Veți vedea rezultatul ADEVĂRAT / FALS pentru fiecare condiție, acțiunile declanșate, sugestiile automate și eventualele conflicte între reguli.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Verdict Banner */}
              <div className={cn("rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2", verdictStyle)}>
                <div className="flex items-center gap-2.5">
                  {result.final_decision === "BLOCKED" ? (
                    <ShieldAlert className="h-5 w-5 shrink-0" />
                  ) : result.final_decision === "WARNING" || result.final_decision === "RESTRICTED" ? (
                    <AlertTriangle className="h-5 w-5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-bold">{result.decision_label}</div>
                    <div className="text-[11px] opacity-85">
                      {result.evaluated_count} reguli evaluate · {result.triggered_count} reguli cu acțiuni declanșate
                    </div>
                  </div>
                </div>
                <span className="rounded-full border border-current/25 bg-background/70 px-2.5 py-0.5 font-mono text-[11px] font-bold">
                  {RESULT_UI[result.final_decision]?.label || result.final_decision}
                </span>
              </div>

              {/* Context Metrics Snapshot */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-[10px] text-muted-foreground">Personal & Dată</div>
                  <div className="font-semibold truncate">{result.context_snapshot.personnel_name}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {formatDateRO(result.context_snapshot.shift_date)} · {result.context_snapshot.start_time}–{result.context_snapshot.end_time}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-[10px] text-muted-foreground">Ore săpt. / lună</div>
                  <div className="font-mono font-bold tabular-nums">
                    {result.context_snapshot.weekly_hours}h / {result.context_snapshot.monthly_hours}h
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {result.context_snapshot.consecutive_working_days} zile consec.
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-[10px] text-muted-foreground">Odihnă între ture</div>
                  <div className="font-mono font-bold tabular-nums">
                    {result.context_snapshot.rest_between_shifts !== null
                      ? `${result.context_snapshot.rest_between_shifts}h`
                      : "N/A"}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate">
                    Anterior: {result.context_snapshot.previous_shift_type || "Fără"}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-[10px] text-muted-foreground">Efectiv pe tură</div>
                  <div className="font-mono font-bold tabular-nums">
                    {result.context_snapshot.assigned_count} cadre
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Durată: {result.context_snapshot.duration_hours}h
                  </div>
                </div>
              </div>

              {/* Contradictory Rule Conflicts */}
              {result.conflicts.length > 0 && (
                <div className="rounded-xl border border-[#DC4545]/40 bg-[#DC4545]/8 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#DC4545]">
                    <AlertTriangle className="h-4 w-4" />
                    Conflicte detectate între reguli ({result.conflicts.length})
                  </div>
                  {result.conflicts.map((c, idx) => (
                    <div key={idx} className="text-xs text-foreground space-y-0.5">
                      <p>{c.message}</p>
                      <p className="text-[11px] text-muted-foreground italic">{c.resolution}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Suggestions */}
              {result.suggestions.length > 0 && (
                <div className="rounded-xl border border-[#2878D0]/35 bg-[#2878D0]/8 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#2878D0]">
                    <Sparkles className="h-4 w-4" />
                    Sugestii automate generate de reguli
                  </div>
                  {result.suggestions.map((sug, idx) => (
                    <div key={idx} className="text-xs space-y-1">
                      <div className="font-medium">{sug.message}</div>
                      {sug.candidates && sug.candidates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {sug.candidates.map((cand) => (
                            <span
                              key={cand.personnel_id}
                              className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-0.5 text-[11px] font-medium"
                            >
                              <Users className="h-3 w-3 text-[#2878D0]" />
                              {cand.full_name} ({cand.badge_number})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Detailed Per-Rule Trace */}
              <div className="space-y-3">
                {result.evaluated_rules.length === 0 ? (
                  <div className="rounded-lg border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                    Nu există reguli active de evaluat. Activați cel puțin o regulă sau selectați una din listă.
                  </div>
                ) : (
                  result.evaluated_rules.map((er, idx) => {
                    const prio = PRIORITY_UI[er.rule_priority] || PRIORITY_UI[3];
                    const resUi = RESULT_UI[er.final_result] || RESULT_UI.ALLOWED;
                    return (
                      <div key={`${er.rule_id || "draft"}-${idx}`} className="rounded-xl border p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", prio.badgeClass)}>
                              {prio.short}
                            </span>
                            <span className="font-semibold text-xs sm:text-sm truncate">{er.rule_name}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                er.matched
                                  ? "bg-[#16A36A]/15 text-[#128053] dark:text-[#4ADE80]"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {er.matched ? "CONDIȚII ÎNDEPLINITE" : "NEÎNDEPLINITĂ"}
                            </span>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", resUi.className)}>
                              {resUi.label}
                            </span>
                          </div>
                        </div>

                        <ConditionTraceTree node={er.conditions_trace} />

                        {er.actions_executed.length > 0 ? (
                          <div className="space-y-1.5 pt-1">
                            {er.actions_executed.map((act, aIdx) => {
                              const sevUi = SEVERITY_UI[act.severity] || SEVERITY_UI.INFO;
                              return (
                                <div
                                  key={aIdx}
                                  className={cn(
                                    "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs",
                                    sevUi.borderClass
                                  )}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-bold">
                                      {act.branch}
                                    </span>
                                    <span className="font-semibold">{act.action_label}:</span>
                                    <span className="text-muted-foreground">{act.message}</span>
                                  </div>
                                  <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", sevUi.badgeClass)}>
                                    {sevUi.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Info className="h-3.5 w-3.5" /> {er.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
