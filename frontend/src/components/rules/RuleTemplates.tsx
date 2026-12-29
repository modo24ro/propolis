import React, { useState } from "react";
import { toast } from "sonner";
import { CopyPlus, Sliders, Sparkles } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  PRIORITY_UI,
  SEVERITY_UI,
  type RuleDraftPayload,
  type RuleMetadataResponse,
  type RuleTemplateItem,
} from "@/components/rules/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface RuleTemplatesProps {
  metadata: RuleMetadataResponse;
  canCreate: boolean;
  onCustomizeTemplate: (draft: RuleDraftPayload) => void;
  onCreatedQuick: () => void;
}

export function RuleTemplates({
  metadata,
  canCreate,
  onCustomizeTemplate,
  onCreatedQuick,
}: RuleTemplatesProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleQuickCreate = async (tpl: RuleTemplateItem) => {
    setBusyId(tpl.id);
    try {
      const res = await api.post<{ message: string }>(`/api/v1/rules/from-template/${tpl.id}`, {
        status: "draft",
      });
      toast.success(res.message);
      onCreatedQuick();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Nu s-a putut crea regula din șablon.");
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenInBuilder = (tpl: RuleTemplateItem) => {
    onCustomizeTemplate({
      name: tpl.name,
      description: tpl.description,
      category: tpl.category,
      priority: tpl.priority,
      status: "draft",
      severity: tpl.severity,
      condition_tree: JSON.parse(JSON.stringify(tpl.condition_tree)),
      then_actions: JSON.parse(JSON.stringify(tpl.then_actions)),
      else_actions: JSON.parse(JSON.stringify(tpl.else_actions || [])),
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#2878D0]/30 bg-[#2878D0]/8 px-4 py-3 text-xs text-foreground flex items-start gap-2.5">
        <Sparkles className="h-4 w-4 text-[#2878D0] shrink-0 mt-0.5" />
        <div>
          <strong>Bibliotecă șabloane configurabile:</strong> Toate exemplele de mai jos sunt puncte de pornire configurabile de administratori conform politicilor interne ale unității (nu reprezintă reguli legale fixe). Puteți personaliza complet pragurile, echipele, personalul și acțiunile înainte de activare.
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {metadata.templates.map((tpl, idx) => {
          const prio = PRIORITY_UI[tpl.priority] || PRIORITY_UI[3];
          const sev = SEVERITY_UI[tpl.severity] || SEVERITY_UI.WARNING;
          const catLabel =
            metadata.categories.find((c) => c.id === tpl.category)?.label || tpl.category;

          return (
            <Card key={tpl.id} className="flex flex-col overflow-hidden">
              <div className="h-1" style={{ backgroundColor: sev.dotColor }} />
              <CardHeader className="pb-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                  <span className="font-mono text-[10px] font-bold uppercase text-muted-foreground">
                    Șablon #{idx + 1} · {catLabel}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", prio.badgeClass)}>
                      P{tpl.priority}
                    </span>
                    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", sev.badgeClass)}>
                      {sev.label}
                    </span>
                  </div>
                </div>
                <CardTitle className="text-sm sm:text-base leading-snug">{tpl.name}</CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  {tpl.description}
                </CardDescription>
              </CardHeader>

              <CardContent className="mt-auto pt-2 flex flex-wrap items-center justify-end gap-2 border-t bg-muted/20">
                {canCreate && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === tpl.id}
                      onClick={() => void handleQuickCreate(tpl)}
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      {busyId === tpl.id ? "Se creează..." : "Creează ciornă"}
                    </Button>
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={() => handleOpenInBuilder(tpl)}
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      Personalizează
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
