import React from "react";
import { GitBranch } from "lucide-react";
import type { Department, Personnel, ShiftType, Team } from "@/types";
import type { RuleConditionGroupNode, RuleMetadataResponse } from "@/components/rules/types";
import { ConditionGroup } from "@/components/rules/ConditionGroup";

interface ConditionBuilderProps {
  tree: RuleConditionGroupNode;
  metadata: RuleMetadataResponse;
  personnel: Personnel[];
  teams: Team[];
  departments: Department[];
  shiftTypes: ShiftType[];
  onChange: (next: RuleConditionGroupNode) => void;
}

export function ConditionBuilder({
  tree,
  metadata,
  personnel,
  teams,
  departments,
  shiftTypes,
  onChange,
}: ConditionBuilderProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <GitBranch className="h-4 w-4 text-[#2878D0]" />
        <span>
          Construiți logica regulii combinând condiții individuale și grupuri imbricate cu operatorii{" "}
          <strong className="text-foreground">ȘI (AND)</strong>,{" "}
          <strong className="text-foreground">SAU (OR)</strong> și{" "}
          <strong className="text-foreground">NU (NOT)</strong>.
        </span>
      </div>

      <ConditionGroup
        group={tree}
        depth={0}
        metadata={metadata}
        personnel={personnel}
        teams={teams}
        departments={departments}
        shiftTypes={shiftTypes}
        onChange={onChange}
      />
    </div>
  );
}
