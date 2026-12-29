import * as React from "react";
import { AlertTriangle, Loader2, ShieldAlert, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "destructive" | "default" | "accent";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Anulează",
  variant = "destructive",
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = React.useState(false);
  const isBusy = loading || submitting;
  const isDestructive = variant === "destructive";
  const resolvedConfirmLabel = confirmLabel || (isDestructive ? "Șterge" : "Confirmă");

  const handleConfirmClick = async () => {
    try {
      setSubmitting(true);
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isBusy && onOpenChange(next)}>
      <DialogContent className="max-w-[540px] p-0 sm:p-0 overflow-hidden gap-0 border-border/90 shadow-2xl">
        {/* Top contextual accent stripe (flush edge-to-edge) */}
        <div
          aria-hidden="true"
          className={cn(
            "h-1.5 w-full",
            isDestructive
              ? "bg-gradient-to-r from-[#DC4545] via-[#EF4444] to-[#B91C1C]"
              : variant === "accent"
              ? "bg-gradient-to-r from-[#2878D0] to-[#101C2C]"
              : "bg-gradient-to-r from-[#101C2C] to-[#24364B]"
          )}
        />

        {/* Main Body */}
        <div className="px-6 pt-6 pb-5">
          <DialogHeader className="space-y-0 pr-8">
            <div className="flex items-start gap-4">
              <div
                className={cn(
                  "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset mt-0.5",
                  isDestructive
                    ? "bg-[#DC4545]/10 text-[#DC4545] ring-[#DC4545]/25"
                    : "bg-[#2878D0]/10 text-[#2878D0] ring-[#2878D0]/25"
                )}
              >
                {isDestructive ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldAlert className="h-5 w-5" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div
                  className={cn(
                    "text-[10px] font-bold uppercase tracking-[0.14em]",
                    isDestructive
                      ? "text-[#DC4545]"
                      : "text-[#2878D0] dark:text-[#60A5FA]"
                  )}
                >
                  {isDestructive ? "Confirmare acțiune ireversibilă" : "Confirmare acțiune"}
                </div>
                <DialogTitle className="text-lg font-bold tracking-tight leading-snug text-foreground">
                  {title}
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground leading-relaxed pt-0.5">
                  {description}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {isDestructive && (
            <div className="mt-5 flex items-center gap-2.5 rounded-lg border border-[#DC4545]/20 bg-[#DC4545]/5 px-3.5 py-2.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#DC4545]" />
              <span>Operațiunea este înregistrată în jurnalul de audit și nu poate fi anulată.</span>
            </div>
          )}
        </div>

        {/* Elevated Tinted Footer (flush edge-to-edge) */}
        <div className="flex flex-col-reverse gap-2.5 border-t bg-muted/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isBusy}
            className="bg-background"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            onClick={() => void handleConfirmClick()}
            disabled={isBusy}
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isDestructive ? (
              <Trash2 className="h-4 w-4" />
            ) : null}
            {isBusy ? "Se procesează..." : resolvedConfirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
