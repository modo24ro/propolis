import React, { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Team } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";

interface DuplicateScheduleModalProps {
  open: boolean;
  mode: "day" | "week";
  defaultSourceDate: string;
  defaultTargetDate: string;
  teams: Team[];
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}

export function DuplicateScheduleModal({
  open,
  mode,
  defaultSourceDate,
  defaultTargetDate,
  teams,
  onOpenChange,
  onCompleted,
}: DuplicateScheduleModalProps) {
  const [sourceDate, setSourceDate] = useState(defaultSourceDate);
  const [targetDate, setTargetDate] = useState(defaultTargetDate);
  const [teamId, setTeamId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  React.useEffect(() => {
    if (open) {
      setSourceDate(defaultSourceDate);
      setTargetDate(defaultTargetDate);
      setTeamId("");
    }
  }, [open, defaultSourceDate, defaultTargetDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const endpoint = mode === "day" ? "/api/v1/shifts/duplicate-day" : "/api/v1/shifts/duplicate-week";
      const payload =
        mode === "day"
          ? { source_date: sourceDate, target_date: targetDate, team_id: teamId ? Number(teamId) : null }
          : {
              source_week_start: sourceDate,
              target_week_start: targetDate,
              team_id: teamId ? Number(teamId) : null,
            };
      const res = await api.post<{ message: string; skipped_count: number }>(endpoint, payload);
      toast.success(res.message);
      onOpenChange(false);
      onCompleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Duplicarea a eșuat.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-[#2878D0]" />
            {mode === "day" ? "Duplicare program zilnic" : "Duplicare program săptămânal"}
          </DialogTitle>
          <DialogDescription>
            {mode === "day"
              ? "Copiază toate turele valide dintr-o zi în altă zi ca ciorne, verificând automat conflictele."
              : "Copiază întregul program al unei săptămâni (7 zile de la data de început) în săptămâna destinație."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{mode === "day" ? "Ziua sursă" : "Început săptămână sursă (Luni)"}</Label>
              <Input type="date" value={sourceDate} onChange={(e) => setSourceDate(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>{mode === "day" ? "Ziua destinație" : "Început săptămână destinație"}</Label>
              <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} required />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Filtru echipă (opțional)</Label>
            <SelectNative value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Toate echipele</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectNative>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Anulează
            </Button>
            <Button type="submit" variant="accent" disabled={submitting}>
              {submitting ? "Se duplică..." : "Execută duplicarea"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
