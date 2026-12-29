import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  PlayCircle,
  Save,
  ShieldCheck,
  Sliders,
  Zap,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import type { Department, Personnel, ShiftType, Team } from "@/types";
import {
  createBlankRuleDraft,
  PRIORITY_UI,
  SEVERITY_UI,
  type RuleDraftPayload,
  type RuleMetadataResponse,
  type RuleSeverity,
  type RuleStatus,
  type SchedulingRule,
} from "@/components/rules/types";
import { ConditionBuilder } from "@/components/rules/ConditionBuilder";
import { ActionBuilder } from "@/components/rules/ActionBuilder";
import { RuleSimulator } from "@/components/rules/RuleSimulator";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";

interface RuleBuilderProps {
  initialRule?: SchedulingRule | null;
  initialDraft?: RuleDraftPayload | null;
  metadata: RuleMetadataResponse;
  personnel: Personnel[];
  teams: Team[];
  departments: Department[];
  shiftTypes: ShiftType[];
  onSaved: () => void;
  onCancel: () => void;
}

const STEPS = [
  { id: 1, title: "Informații de bază", icon: Sliders },
  { id: 2, title: "Condiții (CÂND)", icon: GitBranch },
  { id: 3, title: "Acțiuni (ATUNCI/ALTFEL)", icon: Zap },
  { id: 4, title: "Validare & Conflicte", icon: ShieldCheck },
  { id: 5, title: "Simulare live", icon: FlaskConical },
  { id: 6, title: "Salvare", icon: Save },
];

export function RuleBuilder({
  initialRule,
  initialDraft,
  metadata,
  personnel,
  teams,
  departments,
  shiftTypes,
  onSaved,
  onCancel,
}: RuleBuilderProps) {
  const { hasPermission } = useAuth();
  const canActivate = hasPermission("rules.activate");

  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<RuleDraftPayload>(() => {
    if (initialRule) {
      return {
        id: initialRule.id,
        name: initialRule.name,
        description: initialRule.description,
        category: initialRule.category,
        priority: initialRule.priority,
        status: initialRule.status,
        severity: initialRule.severity,
        condition_tree: initialRule.condition_tree,
        then_actions: initialRule.then_actions,
        else_actions: initialRule.else_actions || [],
      };
    }
    if (initialDraft) return initialDraft;
    return createBlankRuleDraft();
  });

  const [validating, setValidating] = useState(false);
  const [validationReport, setValidationReport] = useState<{
    valid: boolean;
    errors: string[];
    conflicts: Array<{ other_rule_id: number; other_rule_name: string; other_rule_priority: number; reason: string }>;
    has_conflicts: boolean;
    summary: { conditions_summary: string; actions_summary: string };
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const runBackendValidation = async () => {
    setValidating(true);
    try {
      const res = await api.post<NonNullable<typeof validationReport>>(
        "/api/v1/rules/validate-definition",
        {
          ...draft,
          exclude_rule_id: initialRule?.id,
        }
      );
      setValidationReport(res);
      return res;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Eroare la validarea definiției.");
      return null;
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    if (step === 4 || step === 6) {
      void runBackendValidation();
    }
  }, [step]);

  const handleSave = async (targetStatus: RuleStatus) => {
    const finalStatus = targetStatus === "active" && !canActivate ? "draft" : targetStatus;
    setSaving(true);
    try {
      const payload = { ...draft, status: finalStatus };
      if (initialRule) {
        const res = await api.put<{ message: string }>(`/api/v1/rules/${initialRule.id}`, payload);
        toast.success(res.message);
      } else {
        const res = await api.post<{ message: string }>("/api/v1/rules", payload);
        toast.success(res.message);
      }
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Salvarea regulii a eșuat.");
    } finally {
      setSaving(false);
    }
  };

  const canProceedNext = () => {
    if (step === 1) return draft.name.trim().length >= 3;
    if (step === 2) return (draft.condition_tree.items || []).length > 0;
    if (step === 3) return draft.then_actions.length > 0;
    if (step === 4) return Boolean(validationReport?.valid);
    return true;
  };

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            <ArrowLeft className="h-4 w-4" /> Înapoi
          </Button>
          <div className="min-w-0">
            <h2 className="text-base font-bold truncate">
              {initialRule ? `Editare regulă: ${initialRule.name} (v${initialRule.version})` : "Creare regulă nouă de programare"}
            </h2>
            <p className="text-xs text-muted-foreground">
              Pasul {step} din 6 · {STEPS[step - 1].title}
            </p>
          </div>
        </div>

        {/* Interactive Stepper */}
        <div className="flex flex-wrap items-center gap-1.5">
          {STEPS.map((st) => {
            const Icon = st.icon;
            const active = st.id === step;
            const done = st.id < step;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStep(st.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all",
                  active
                    ? "border-[#2878D0] bg-[#101C2C] text-white dark:bg-[#2878D0] shadow-sm"
                    : done
                    ? "border-[#16A36A]/35 bg-[#16A36A]/10 text-[#128053] dark:text-[#4ADE80]"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                <span className="hidden xl:inline">{st.title}</span>
                <span className="xl:hidden font-mono">{st.id}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Content */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pasul 1 — Informații de bază</CardTitle>
            <CardDescription>
              Definiți identitatea, categoria, prioritatea de evaluare și nivelul de severitate al regulii.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5 md:col-span-2">
                <Label>Denumire regulă *</Label>
                <Input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Ex: Odihnă minimă 24h după tură de noapte"
                  required
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label>Descriere operațională</Label>
                <Textarea
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  rows={3}
                  placeholder="Explicați scopul acestei reguli și contextul în care trebuie aplicată..."
                />
              </div>

              <div className="space-y-1.5">
                <Label>Categorie *</Label>
                <SelectNative
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                >
                  {metadata.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1.5">
                <Label>Prioritate evaluare *</Label>
                <SelectNative
                  value={String(draft.priority)}
                  onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) })}
                >
                  {metadata.priorities.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1.5">
                <Label>Severitate implicită *</Label>
                <SelectNative
                  value={draft.severity}
                  onChange={(e) => setDraft({ ...draft, severity: e.target.value as RuleSeverity })}
                >
                  {metadata.severities.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} — {s.description}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1.5">
                <Label>Status inițial</Label>
                <SelectNative
                  value={draft.status}
                  disabled={!canActivate}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as RuleStatus })}
                >
                  <option value="draft">Ciornă (neaplicată încă)</option>
                  {canActivate && <option value="active">Activă (se aplică imediat)</option>}
                  <option value="inactive">Inactivă</option>
                </SelectNative>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pasul 2 — Editor vizual de condiții (CÂND / ȘI / SAU / NU)</CardTitle>
            <CardDescription>
              Adăugați oricâte condiții și grupuri imbricate. Toate câmpurile și operatorii sunt validați strict pe server.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConditionBuilder
              tree={draft.condition_tree}
              metadata={metadata}
              personnel={personnel}
              teams={teams}
              departments={departments}
              shiftTypes={shiftTypes}
              onChange={(nextTree) => setDraft({ ...draft, condition_tree: nextTree })}
            />
          </CardContent>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pasul 3 — Acțiuni (ATUNCI / ALTFEL)</CardTitle>
            <CardDescription>
              Selectați restricțiile, operațiunile, notificările sau regulile de validare executate automat.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionBuilder
              thenActions={draft.then_actions}
              elseActions={draft.else_actions}
              metadata={metadata}
              personnel={personnel}
              teams={teams}
              shiftTypes={shiftTypes}
              onChangeThen={(next) => setDraft({ ...draft, then_actions: next })}
              onChangeElse={(next) => setDraft({ ...draft, else_actions: next })}
            />
          </CardContent>
        </Card>
      )}

      {step === 4 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base">Pasul 4 — Validare configurație și detectare conflicte</CardTitle>
              <CardDescription>
                Verifică integritatea logicii și eventualele contradicții față de regulile active existente.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={validating}
              onClick={() => void runBackendValidation()}
            >
              Reverifică
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {validating || !validationReport ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Se validează definiția regulii pe server...
              </div>
            ) : (
              <>
                {validationReport.valid ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[#16A36A]/35 bg-[#16A36A]/10 p-3.5 text-sm font-semibold text-[#128053] dark:text-[#4ADE80]">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    Configurația regulii este validă și respectă toate normele de securitate.
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#DC4545]/40 bg-[#DC4545]/10 p-3.5 space-y-1.5">
                    <div className="text-sm font-bold text-[#DC4545]">
                      Au fost identificate erori de configurare:
                    </div>
                    <ul className="list-disc pl-5 text-xs space-y-1 text-foreground">
                      {validationReport.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {validationReport.has_conflicts && (
                  <div className="rounded-xl border border-[#E9A23B]/50 bg-[#E9A23B]/10 p-3.5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#B45309] dark:text-[#FBBF24]">
                      <AlertTriangle className="h-4 w-4" />
                      Atenție: Reguli contradictorii detectate ({validationReport.conflicts.length})
                    </div>
                    {validationReport.conflicts.map((c, idx) => (
                      <p key={idx} className="text-xs text-foreground">
                        • {c.reason}
                      </p>
                    ))}
                  </div>
                )}

                {/* Human-readable Romanian Summary */}
                <div className="rounded-xl border bg-muted/25 p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Rezumat logic al regulii
                  </div>
                  <div className="space-y-2 text-sm">
                    <div>
                      <span className="inline-block rounded bg-[#2878D0]/15 px-2 py-0.5 font-mono text-[11px] font-bold text-[#2878D0] mr-2">
                        CÂND
                      </span>
                      <span className="font-medium">{validationReport.summary.conditions_summary}</span>
                    </div>
                    <div>
                      <span className="inline-block rounded bg-[#101C2C] text-white dark:bg-[#2878D0] px-2 py-0.5 font-mono text-[11px] font-bold mr-2">
                        ATUNCI
                      </span>
                      <span className="font-medium">{validationReport.summary.actions_summary}</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {step === 5 && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#2878D0]/30 bg-[#2878D0]/8 px-4 py-2.5 text-xs text-foreground">
            Simulați regula <strong>„{draft.name || "Regulă nouă"}”</strong> pe date reale din programul secției înainte de activare. Simularea nu modifică nicio tură.
          </div>
          <RuleSimulator
            personnel={personnel}
            teams={teams}
            shiftTypes={shiftTypes}
            draftRule={draft}
          />
        </div>
      )}

      {step === 6 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pasul 6 — Confirmare și salvare</CardTitle>
            <CardDescription>
              Alegeți dacă salvați regula ca ciornă sau o activați imediat pentru a fi evaluată în planificare.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-lg border p-3">
                <div className="text-[10px] uppercase text-muted-foreground">Denumire</div>
                <div className="font-bold text-sm mt-0.5">{draft.name}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-[10px] uppercase text-muted-foreground">Categorie</div>
                <div className="font-semibold mt-0.5">
                  {metadata.categories.find((c) => c.id === draft.category)?.label || draft.category}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-[10px] uppercase text-muted-foreground">Prioritate</div>
                <div className="mt-1">
                  <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-bold", (PRIORITY_UI[draft.priority] || PRIORITY_UI[3]).badgeClass)}>
                    {(PRIORITY_UI[draft.priority] || PRIORITY_UI[3]).label}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-[10px] uppercase text-muted-foreground">Severitate</div>
                <div className="mt-1">
                  <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-bold", (SEVERITY_UI[draft.severity] || SEVERITY_UI.WARNING).badgeClass)}>
                    {(SEVERITY_UI[draft.severity] || SEVERITY_UI.WARNING).label}
                  </span>
                </div>
              </div>
            </div>

            {validationReport && (
              <div className="rounded-xl border bg-muted/25 p-4 space-y-2 text-xs">
                <div>
                  <strong className="text-[#2878D0]">CÂND:</strong> {validationReport.summary.conditions_summary}
                </div>
                <div>
                  <strong className="text-foreground">ATUNCI:</strong> {validationReport.summary.actions_summary}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
                Anulează
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={saving || (validationReport ? !validationReport.valid : false)}
                onClick={() => void handleSave("draft")}
              >
                <Save className="h-4 w-4" />
                Salvează ca ciornă
              </Button>
              {canActivate && (
                <Button
                  type="button"
                  variant="accent"
                  disabled={saving || (validationReport ? !validationReport.valid : false)}
                  onClick={() => void handleSave("active")}
                >
                  <PlayCircle className="h-4 w-4" />
                  {saving ? "Se salvează..." : "Salvează și activează regula"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Wizard Navigation Footer */}
      {step < 6 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 shadow-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
          >
            <ArrowLeft className="h-4 w-4" /> Pasul anterior
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            Pas {step} / 6
          </span>
          <Button
            type="button"
            variant="accent"
            size="sm"
            disabled={!canProceedNext()}
            onClick={() => setStep((s) => Math.min(6, s + 1))}
          >
            Pasul următor <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
