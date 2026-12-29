import React from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Department, Personnel, ShiftType, Team } from "@/types";
import type { RuleConditionNode, RuleMetadataResponse } from "@/components/rules/types";
import { Input, SelectNative } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";

interface ConditionRowProps {
  condition: RuleConditionNode;
  metadata: RuleMetadataResponse;
  personnel: Personnel[];
  teams: Team[];
  departments: Department[];
  shiftTypes: ShiftType[];
  onChange: (next: RuleConditionNode) => void;
  onRemove: () => void;
  canRemove: boolean;
}

function getDefaultValueForField(fieldType: string, operator: string): unknown {
  if (fieldType === "boolean") return true;
  if (fieldType === "number") return operator === "between" ? { min: 0, max: 12 } : 0;
  if (fieldType === "date") {
    if (operator === "date_between") return { start: "", end: "" };
    if (operator === "date_weekday") return 6;
    return new Date().toISOString().slice(0, 10);
  }
  if (fieldType === "weekday") return 6;
  if (fieldType === "shift_type_select") return "NIGHT";
  if (fieldType === "employment_status") return "active";
  if (fieldType === "availability_status") return "vacation";
  if (fieldType === "time" || fieldType === "time_interval") {
    if (operator === "duration_gt" || operator === "duration_lt") return 8;
    if (operator === "time_overlaps" || operator === "time_within_interval") {
      return { start: "22:00", end: "06:00" };
    }
    return "08:00";
  }
  if (fieldType === "personnel_presence") return { personnel_id: "" };
  if (fieldType === "personnel_pair") return { person_a_id: "", person_b_id: "" };
  if (fieldType === "team_count") return { team_id: "", count: 2 };
  if (fieldType === "rank_count") return { rank: "", count: 1 };
  return "";
}

export function ConditionRow({
  condition,
  metadata,
  personnel,
  teams,
  departments,
  shiftTypes,
  onChange,
  onRemove,
  canRemove,
}: ConditionRowProps) {
  const fieldMeta =
    metadata.fields.find((f) => f.id === condition.field) || metadata.fields[0];
  const fieldType = fieldMeta?.type || "text";
  const operators = metadata.operators_by_type[fieldType] || metadata.operators_by_type.text || [];

  // Group fields by category for optgroup rendering
  const fieldsByCategory = React.useMemo(() => {
    const groups = new Map<string, { label: string; items: typeof metadata.fields }>();
    for (const f of metadata.fields) {
      const existing = groups.get(f.category);
      if (existing) existing.items.push(f);
      else groups.set(f.category, { label: f.category_label, items: [f] });
    }
    return Array.from(groups.values());
  }, [metadata.fields]);

  const handleFieldChange = (newFieldId: string) => {
    const nextMeta = metadata.fields.find((f) => f.id === newFieldId);
    const nextType = nextMeta?.type || "text";
    const nextOps = metadata.operators_by_type[nextType] || [];
    const nextOp = nextOps[0]?.id || "eq";
    onChange({
      ...condition,
      field: newFieldId,
      operator: nextOp,
      value: getDefaultValueForField(nextType, nextOp),
    });
  };

  const handleOperatorChange = (newOp: string) => {
    const needsReset =
      newOp === "between" ||
      condition.operator === "between" ||
      newOp === "date_between" ||
      condition.operator === "date_between" ||
      newOp === "date_weekday" ||
      condition.operator === "date_weekday" ||
      newOp === "time_overlaps" ||
      newOp === "time_within_interval" ||
      newOp === "duration_gt" ||
      newOp === "duration_lt";

    onChange({
      ...condition,
      operator: newOp,
      value: needsReset ? getDefaultValueForField(fieldType, newOp) : condition.value,
    });
  };

  const renderValueControl = () => {
    if (fieldType === "boolean") {
      return (
        <div className="flex h-10 items-center rounded-lg border border-dashed bg-muted/30 px-3 text-xs text-muted-foreground">
          {condition.operator === "is_true" ? "Condiție booleană: DA (Adevărat)" : "Condiție booleană: NU (Fals)"}
        </div>
      );
    }

    if (fieldType === "number") {
      if (condition.operator === "between") {
        const obj = (typeof condition.value === "object" && condition.value !== null
          ? condition.value
          : { min: 0, max: 12 }) as { min?: number | string; max?: number | string };
        return (
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="number"
              step="any"
              placeholder="Min"
              value={obj.min ?? ""}
              onChange={(e) =>
                onChange({ ...condition, value: { ...obj, min: e.target.value === "" ? "" : Number(e.target.value) } })
              }
            />
            <Input
              type="number"
              step="any"
              placeholder="Max"
              value={obj.max ?? ""}
              onChange={(e) =>
                onChange({ ...condition, value: { ...obj, max: e.target.value === "" ? "" : Number(e.target.value) } })
              }
            />
          </div>
        );
      }
      return (
        <Input
          type="number"
          step="any"
          placeholder="Valoare numerică..."
          value={condition.value === null || condition.value === undefined ? "" : String(condition.value)}
          onChange={(e) =>
            onChange({
              ...condition,
              value: e.target.value === "" ? "" : Number(e.target.value),
            })
          }
        />
      );
    }

    if (fieldType === "date") {
      if (condition.operator === "date_weekday") {
        return (
          <SelectNative
            value={String(condition.value ?? 6)}
            onChange={(e) => onChange({ ...condition, value: Number(e.target.value) })}
          >
            {metadata.weekdays.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </SelectNative>
        );
      }
      if (condition.operator === "date_between") {
        const obj = (typeof condition.value === "object" && condition.value !== null
          ? condition.value
          : { start: "", end: "" }) as { start?: string; end?: string };
        return (
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="date"
              value={obj.start || ""}
              onChange={(e) => onChange({ ...condition, value: { ...obj, start: e.target.value } })}
            />
            <Input
              type="date"
              value={obj.end || ""}
              onChange={(e) => onChange({ ...condition, value: { ...obj, end: e.target.value } })}
            />
          </div>
        );
      }
      return (
        <Input
          type="date"
          value={String(condition.value || "")}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
        />
      );
    }

    if (fieldType === "weekday") {
      return (
        <SelectNative
          value={String(condition.value ?? 6)}
          onChange={(e) => onChange({ ...condition, value: Number(e.target.value) })}
        >
          {metadata.weekdays.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </SelectNative>
      );
    }

    if (fieldType === "time" || fieldType === "time_interval") {
      if (condition.operator === "duration_gt" || condition.operator === "duration_lt") {
        return (
          <Input
            type="number"
            step="0.5"
            min={0}
            placeholder="Ore..."
            value={String(condition.value ?? "")}
            onChange={(e) =>
              onChange({ ...condition, value: e.target.value === "" ? "" : Number(e.target.value) })
            }
          />
        );
      }
      if (condition.operator === "time_overlaps" || condition.operator === "time_within_interval") {
        const obj = (typeof condition.value === "object" && condition.value !== null
          ? condition.value
          : { start: "22:00", end: "06:00" }) as { start?: string; end?: string };
        return (
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="time"
              value={obj.start || ""}
              onChange={(e) => onChange({ ...condition, value: { ...obj, start: e.target.value } })}
            />
            <Input
              type="time"
              value={obj.end || ""}
              onChange={(e) => onChange({ ...condition, value: { ...obj, end: e.target.value } })}
            />
          </div>
        );
      }
      return (
        <Input
          type="time"
          value={String(condition.value || "08:00")}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
        />
      );
    }

    if (fieldType === "personnel_select") {
      return (
        <PersonnelSelect
          personnel={personnel}
          value={String(condition.value ?? "")}
          onChange={(v) => onChange({ ...condition, value: v ? Number(v) : "" })}
          placeholder="Selectați cadrul de poliție..."
        />
      );
    }

    if (fieldType === "personnel_presence") {
      const pid =
        typeof condition.value === "object" && condition.value !== null
          ? String((condition.value as { personnel_id?: unknown }).personnel_id ?? "")
          : String(condition.value ?? "");
      return (
        <PersonnelSelect
          personnel={personnel}
          value={pid}
          onChange={(v) =>
            onChange({ ...condition, value: { personnel_id: v ? Number(v) : "" } })
          }
          placeholder="Selectați cadrul verificat..."
        />
      );
    }

    if (fieldType === "personnel_pair") {
      const obj = (typeof condition.value === "object" && condition.value !== null
        ? condition.value
        : { person_a_id: "", person_b_id: "" }) as {
        person_a_id?: number | string | null;
        person_b_id?: number | string | null;
      };
      return (
        <div className="grid gap-1.5 sm:grid-cols-2">
          <PersonnelSelect
            personnel={personnel}
            value={String(obj.person_a_id ?? "")}
            onChange={(v) =>
              onChange({
                ...condition,
                value: { ...obj, person_a_id: v ? Number(v) : "" },
              })
            }
            placeholder="Persoana A..."
          />
          <PersonnelSelect
            personnel={personnel}
            value={String(obj.person_b_id ?? "")}
            onChange={(v) =>
              onChange({
                ...condition,
                value: { ...obj, person_b_id: v ? Number(v) : "" },
              })
            }
            placeholder="Persoana B..."
          />
        </div>
      );
    }

    if (fieldType === "team_select") {
      return (
        <SelectNative
          value={String(condition.value ?? "")}
          onChange={(e) => onChange({ ...condition, value: e.target.value ? Number(e.target.value) : "" })}
        >
          <option value="">Selectați echipa...</option>
          {teams.map((tm) => (
            <option key={tm.id} value={tm.id}>
              {tm.name}
            </option>
          ))}
        </SelectNative>
      );
    }

    if (fieldType === "department_select") {
      return (
        <SelectNative
          value={String(condition.value ?? "")}
          onChange={(e) => onChange({ ...condition, value: e.target.value ? Number(e.target.value) : "" })}
        >
          <option value="">Selectați departamentul...</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectNative>
      );
    }

    if (fieldType === "shift_type_select") {
      return (
        <SelectNative
          value={String(condition.value ?? "")}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
        >
          <option value="">Selectați tipul de tură...</option>
          {shiftTypes.map((st) => (
            <option key={st.id} value={st.code}>
              {st.name}
            </option>
          ))}
        </SelectNative>
      );
    }

    if (fieldType === "employment_status") {
      return (
        <SelectNative
          value={String(condition.value || "active")}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
        >
          <option value="active">Activ</option>
          <option value="on_leave">În concediu</option>
          <option value="temporarily_unavailable">Indisponibil temporar</option>
          <option value="inactive">Inactiv</option>
        </SelectNative>
      );
    }

    if (fieldType === "availability_status") {
      return (
        <SelectNative
          value={String(condition.value || "vacation")}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
        >
          <option value="available">Disponibil</option>
          <option value="vacation">Concediu de odihnă</option>
          <option value="medical_leave">Concediu medical</option>
          <option value="parental_leave">Concediu maternal / paternal</option>
          <option value="training">Curs / Instruire</option>
          <option value="detached">Detașat</option>
          <option value="unavailable">Indisponibil temporar</option>
        </SelectNative>
      );
    }

    if (fieldType === "team_count") {
      const obj = (typeof condition.value === "object" && condition.value !== null
        ? condition.value
        : { team_id: "", count: 2 }) as { team_id?: number | string; count?: number | string };
      return (
        <div className="grid grid-cols-3 gap-1.5">
          <div className="col-span-2">
            <SelectNative
              value={String(obj.team_id ?? "")}
              onChange={(e) =>
                onChange({
                  ...condition,
                  value: { ...obj, team_id: e.target.value ? Number(e.target.value) : "" },
                })
              }
            >
              <option value="">Echipă...</option>
              {teams.map((tm) => (
                <option key={tm.id} value={tm.id}>
                  {tm.name}
                </option>
              ))}
            </SelectNative>
          </div>
          <Input
            type="number"
            min={0}
            placeholder="Nr."
            value={obj.count ?? ""}
            onChange={(e) =>
              onChange({
                ...condition,
                value: { ...obj, count: e.target.value === "" ? "" : Number(e.target.value) },
              })
            }
          />
        </div>
      );
    }

    if (fieldType === "rank_count") {
      const obj = (typeof condition.value === "object" && condition.value !== null
        ? condition.value
        : { rank: "", count: 1 }) as { rank?: string; count?: number | string };
      return (
        <div className="grid grid-cols-3 gap-1.5">
          <div className="col-span-2">
            <Input
              placeholder="Grad (ex: Agent șef)"
              value={obj.rank || ""}
              onChange={(e) => onChange({ ...condition, value: { ...obj, rank: e.target.value } })}
            />
          </div>
          <Input
            type="number"
            min={0}
            placeholder="Nr."
            value={obj.count ?? ""}
            onChange={(e) =>
              onChange({
                ...condition,
                value: { ...obj, count: e.target.value === "" ? "" : Number(e.target.value) },
              })
            }
          />
        </div>
      );
    }

    return (
      <Input
        value={String(condition.value ?? "")}
        onChange={(e) => onChange({ ...condition, value: e.target.value })}
        placeholder="Introduceți valoarea..."
      />
    );
  };

  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-2.5 sm:p-3 transition-all shadow-[0_1px_2px_rgba(16,28,44,0.03)]",
        condition.negated && "border-[#DC4545]/45 bg-[#DC4545]/[0.03]"
      )}
    >
      <div className="grid gap-2 lg:grid-cols-12 items-start">
        {/* NOT Toggle */}
        <div className="lg:col-span-1 flex items-center justify-between lg:justify-start gap-2">
          <button
            type="button"
            onClick={() => onChange({ ...condition, negated: !condition.negated })}
            title="Neagă această condiție (NU / NOT)"
            className={cn(
              "h-10 rounded-lg border px-2.5 text-[11px] font-bold uppercase tracking-wide transition-all",
              condition.negated
                ? "border-[#DC4545] bg-[#DC4545] text-white shadow-sm"
                : "border-input bg-muted/40 text-muted-foreground hover:text-foreground hover:border-[#DC4545]/50"
            )}
          >
            NU
          </button>
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden text-[#DC4545]"
              onClick={onRemove}
              title="Elimină condiția"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Field Selector */}
        <div className="lg:col-span-4">
          <SelectNative value={condition.field} onChange={(e) => handleFieldChange(e.target.value)}>
            {fieldsByCategory.map((grp) => (
              <optgroup key={grp.label} label={grp.label}>
                {grp.items.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectNative>
        </div>

        {/* Operator Selector */}
        <div className="lg:col-span-3">
          <SelectNative
            value={condition.operator}
            onChange={(e) => handleOperatorChange(e.target.value)}
          >
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.label}
              </option>
            ))}
          </SelectNative>
        </div>

        {/* Dynamic Value Control */}
        <div className="lg:col-span-3">{renderValueControl()}</div>

        {/* Remove button (desktop) */}
        <div className="hidden lg:flex lg:col-span-1 justify-end items-center h-10">
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-[#DC4545]"
              onClick={onRemove}
              title="Elimină condiția"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
