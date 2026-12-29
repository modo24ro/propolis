import React, { useState } from "react";
import { ChevronDown, ChevronRight, FolderPlus, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Department, Personnel, ShiftType, Team } from "@/types";
import {
  createEmptyCondition,
  createEmptyGroup,
  type LogicalOperator,
  type RuleConditionGroupNode,
  type RuleConditionNode,
  type RuleMetadataResponse,
} from "@/components/rules/types";
import { ConditionRow } from "@/components/rules/ConditionRow";
import { Button } from "@/components/ui/button";

interface ConditionGroupProps {
  group: RuleConditionGroupNode;
  depth?: number;
  metadata: RuleMetadataResponse;
  personnel: Personnel[];
  teams: Team[];
  departments: Department[];
  shiftTypes: ShiftType[];
  onChange: (next: RuleConditionGroupNode) => void;
  onRemove?: () => void;
}

export function ConditionGroup({
  group,
  depth = 0,
  metadata,
  personnel,
  teams,
  departments,
  shiftTypes,
  onChange,
  onRemove,
}: ConditionGroupProps) {
  const [collapsed, setCollapsed] = useState(false);

  const isAnd = group.operator === "AND";

  const setOperator = (op: LogicalOperator) => {
    onChange({ ...group, operator: op });
  };

  const toggleNegated = () => {
    onChange({ ...group, negated: !group.negated });
  };

  const updateChild = (idx: number, nextChild: RuleConditionNode | RuleConditionGroupNode) => {
    const nextItems = [...group.items];
    nextItems[idx] = nextChild;
    onChange({ ...group, items: nextItems });
  };

  const removeChild = (idx: number) => {
    const nextItems = group.items.filter((_, i) => i !== idx);
    onChange({ ...group, items: nextItems });
  };

  const addCondition = () => {
    onChange({ ...group, items: [...group.items, createEmptyCondition()] });
    setCollapsed(false);
  };

  const addNestedGroup = () => {
    onChange({
      ...group,
      items: [...group.items, createEmptyGroup(isAnd ? "OR" : "AND")],
    });
    setCollapsed(false);
  };

  return (
    <div
      className={cn(
        "rounded-xl border transition-all",
        depth === 0
          ? "border-[#2878D0]/35 bg-muted/20 p-3 sm:p-4"
          : isAnd
          ? "border-[#2878D0]/35 bg-[#2878D0]/[0.03] p-3"
          : "border-[#E9A23B]/45 bg-[#E9A23B]/[0.04] p-3",
        group.negated && "border-[#DC4545]/50 ring-1 ring-[#DC4545]/20"
      )}
    >
      {/* Group Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/60">
        <div className="flex flex-wrap items-center gap-2">
          {depth > 0 && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="rounded p-1 hover:bg-muted text-muted-foreground"
              aria-label={collapsed ? "Extinde grupul" : "Restrânge grupul"}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          )}

          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {depth === 0 ? "CÂND (DACĂ)" : `Grup imbricat #${depth}`}
          </span>

          {/* AND / OR Pill Toggle */}
          <div className="inline-flex rounded-lg border bg-background p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => setOperator("AND")}
              className={cn(
                "rounded-md px-2.5 py-1 text-[11px] font-bold transition-all",
                isAnd
                  ? "bg-[#101C2C] text-white dark:bg-[#2878D0]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              ȘI (AND)
            </button>
            <button
              type="button"
              onClick={() => setOperator("OR")}
              className={cn(
                "rounded-md px-2.5 py-1 text-[11px] font-bold transition-all",
                !isAnd
                  ? "bg-[#E9A23B] text-[#101C2C]"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              SAU (OR)
            </button>
          </div>

          {/* Group NOT Toggle */}
          <button
            type="button"
            onClick={toggleNegated}
            title="Neagă întregul grup de condiții (NOT)"
            className={cn(
              "rounded-md border px-2 py-1 text-[11px] font-bold uppercase transition-all",
              group.negated
                ? "border-[#DC4545] bg-[#DC4545] text-white"
                : "border-input bg-background text-muted-foreground hover:text-foreground"
            )}
          >
            {group.negated ? "NU (Grup negat)" : "NU"}
          </button>

          <span className="hidden sm:inline text-[11px] text-muted-foreground">
            {isAnd ? "Toate condițiile trebuie să fie adevărate" : "Cel puțin o condiție trebuie să fie adevărată"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={addCondition}>
            <Plus className="h-3.5 w-3.5" /> Condiție
          </Button>
          {depth < 4 && (
            <Button type="button" variant="outline" size="sm" onClick={addNestedGroup}>
              <FolderPlus className="h-3.5 w-3.5" /> Grup (AND/OR)
            </Button>
          )}
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-[#DC4545]"
              onClick={onRemove}
              title="Elimină grupul"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Group Items with Visual Connector Rail */}
      {!collapsed && (
        <div className="mt-3 space-y-2.5 pl-2 sm:pl-3 border-l-2 border-[#2878D0]/30">
          {group.items.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-background/60 p-4 text-center text-xs text-muted-foreground">
              Grup fără condiții. Adăugați o condiție sau un grup imbricat.
            </div>
          ) : (
            group.items.map((item, idx) => (
              <React.Fragment key={item.id || idx}>
                {idx > 0 && (
                  <div className="flex items-center gap-2 -my-1">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        isAnd
                          ? "bg-[#2878D0]/12 text-[#2878D0]"
                          : "bg-[#E9A23B]/18 text-[#B45309] dark:text-[#FBBF24]"
                      )}
                    >
                      {isAnd ? "ȘI (AND)" : "SAU (OR)"}
                    </span>
                    <div className="h-px flex-1 bg-border/60" />
                  </div>
                )}

                {item.type === "group" ? (
                  <ConditionGroup
                    group={item}
                    depth={depth + 1}
                    metadata={metadata}
                    personnel={personnel}
                    teams={teams}
                    departments={departments}
                    shiftTypes={shiftTypes}
                    onChange={(next) => updateChild(idx, next)}
                    onRemove={() => removeChild(idx)}
                  />
                ) : (
                  <ConditionRow
                    condition={item}
                    metadata={metadata}
                    personnel={personnel}
                    teams={teams}
                    departments={departments}
                    shiftTypes={shiftTypes}
                    onChange={(next) => updateChild(idx, next)}
                    onRemove={() => removeChild(idx)}
                    canRemove={depth > 0 || group.items.length > 1}
                  />
                )}
              </React.Fragment>
            ))
          )}
        </div>
      )}
    </div>
  );
}
