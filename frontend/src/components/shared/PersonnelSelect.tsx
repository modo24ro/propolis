import React, { useEffect, useMemo, useRef, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronDown, Search, UserRound, X } from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import type { EmploymentStatus, Personnel } from "@/types";

interface PersonnelSelectProps {
  personnel: Personnel[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Optional top clear/empty option label (e.g. "— Tură nealocată (deschisă) —", "Nealocat", "Tot personalul") */
  emptyOptionLabel?: string;
  disabled?: boolean;
  required?: boolean;
  excludeInactive?: boolean;
  showStatus?: boolean;
  /** Allow long names and labels to wrap instead of being clipped. */
  fullLabel?: boolean;
  className?: string;
}

const STATUS_META: Record<EmploymentStatus, { label: string; dot: string; badge: string }> = {
  active: {
    label: "Activ",
    dot: "bg-[#16A36A]",
    badge: "bg-[#16A36A]/12 text-[#16A36A]",
  },
  on_leave: {
    label: "În concediu",
    dot: "bg-[#E9A23B]",
    badge: "bg-[#E9A23B]/15 text-[#B45309] dark:text-[#E9A23B]",
  },
  temporarily_unavailable: {
    label: "Indisponibil",
    dot: "bg-slate-400",
    badge: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
  inactive: {
    label: "Inactiv",
    dot: "bg-[#DC4545]",
    badge: "bg-[#DC4545]/12 text-[#DC4545]",
  },
};

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function PersonnelSelect({
  personnel,
  value,
  onChange,
  placeholder = "Selectați cadrul de poliție...",
  emptyOptionLabel,
  disabled = false,
  required = false,
  excludeInactive = false,
  showStatus = true,
  fullLabel = false,
  className,
}: PersonnelSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visiblePersonnel = useMemo(
    () =>
      excludeInactive
        ? personnel.filter((p) => p.employment_status !== "inactive")
        : personnel,
    [personnel, excludeInactive]
  );

  const selectedPerson = useMemo(
    () => visiblePersonnel.find((p) => String(p.id) === String(value)) || personnel.find((p) => String(p.id) === String(value)) || null,
    [visiblePersonnel, personnel, value]
  );

  const filtered = useMemo(() => {
    const q = normalizeText(search.trim());
    if (!q) return visiblePersonnel;
    return visiblePersonnel.filter((p) => {
      const hay = normalizeText(
        [p.full_name, p.badge_number, p.rank, p.team_name, p.position, p.department_name]
          .filter(Boolean)
          .join(" ")
      );
      return hay.includes(q);
    });
  }, [visiblePersonnel, search]);

  useEffect(() => {
    if (open) {
      setSearch("");
      const idx = visiblePersonnel.findIndex((p) => String(p.id) === String(value));
      setHighlightedIdx(idx >= 0 ? idx : 0);
    }
  }, [open, value, visiblePersonnel]);

  useEffect(() => {
    if (highlightedIdx >= filtered.length) {
      setHighlightedIdx(filtered.length > 0 ? 0 : -1);
    }
  }, [filtered.length, highlightedIdx]);

  const handleSelect = (nextVal: string) => {
    onChange(nextVal);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) setHighlightedIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) setHighlightedIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      const target = filtered[highlightedIdx];
      if (target) {
        e.preventDefault();
        handleSelect(String(target.id));
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="relative w-full">
      {/* Hidden input preserves HTML5 required validation */}
      {required && (
        <input
          type="text"
          value={value}
          onChange={() => {}}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0 w-full opacity-0"
        />
      )}

      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(next) => {
          if (disabled) return;
          setOpen(next);
        }}
      >
        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            onKeyDown={handleKeyDown}
            aria-expanded={open}
            aria-haspopup="listbox"
            className={cn(
              "group flex w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm shadow-[0_1px_2px_rgba(16,28,44,0.04)] ring-offset-background transition-all",
              fullLabel ? "h-auto min-h-10 py-2" : "h-10 py-1.5",
              "hover:border-[#2878D0]/55 hover:bg-muted/20",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]/35 focus-visible:border-[#2878D0]",
              "data-[state=open]:border-[#2878D0] data-[state=open]:ring-2 data-[state=open]:ring-[#2878D0]/20",
              "disabled:cursor-not-allowed disabled:opacity-50",
              className
            )}
          >
            {selectedPerson ? (
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {selectedPerson.photo_url ? (
                  <img
                    src={selectedPerson.photo_url}
                    alt={selectedPerson.full_name}
                    className="h-6 w-6 rounded-full object-cover border shrink-0"
                  />
                ) : (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#101C2C] text-[10px] font-bold text-white dark:bg-[#2878D0]">
                    {getInitials(selectedPerson.full_name)}
                  </span>
                )}
                <div className={cn("flex gap-1.5 min-w-0 flex-1", fullLabel ? "flex-wrap items-center" : "items-center")}>
                  <span className={cn(
                    "font-semibold text-xs sm:text-sm text-foreground",
                    fullLabel ? "min-w-0 flex-1 whitespace-normal break-words leading-snug" : "truncate"
                  )}>
                    {selectedPerson.full_name}
                  </span>
                  <span className="hidden sm:inline-block shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                    {selectedPerson.badge_number}
                  </span>
                  {showStatus && selectedPerson.employment_status !== "active" && (
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                        STATUS_META[selectedPerson.employment_status]?.badge
                      )}
                    >
                      {STATUS_META[selectedPerson.employment_status]?.label}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0 text-muted-foreground">
                <UserRound className="h-4 w-4 shrink-0 opacity-70" />
                <span className={cn("text-xs sm:text-sm", fullLabel ? "whitespace-normal break-words" : "truncate")}>
                  {emptyOptionLabel || placeholder}
                </span>
              </div>
            )}

            <div className="flex items-center gap-1 shrink-0">
              {selectedPerson && emptyOptionLabel && !disabled && (
                <span
                  role="button"
                  tabIndex={-1}
                  title="Resetează selecția"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelect("");
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </span>
              )}
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-[#2878D0]" />
            </div>
          </button>
        </PopoverPrimitive.Trigger>

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              if (window.matchMedia("(pointer: fine)").matches) {
                searchInputRef.current?.focus();
              }
            }}
            onKeyDown={handleKeyDown}
            className={cn(
              "z-[70] pointer-events-auto w-[var(--radix-popover-trigger-width)] min-w-[min(360px,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-border/90 bg-popover text-popover-foreground shadow-xl",
              "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
            )}
          >
            {/* Sticky Search Bar */}
            <div className="border-b bg-muted/25 p-2 space-y-1">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setHighlightedIdx(0);
                  }}
                  placeholder="Caută după nume, grad, matricolă sau echipă..."
                  className="h-8 w-full rounded-lg border border-input bg-background py-1.5 pl-8 pr-7 text-xs outline-none transition-colors focus:border-[#2878D0] focus:ring-2 focus:ring-[#2878D0]/20"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    aria-label="Șterge căutarea"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between px-1 text-[10px] text-muted-foreground">
                <span>
                  {filtered.length}{" "}
                  {filtered.length === 1 ? "cadru disponibil" : "cadre în listă"}
                </span>
                {search && <span>Filtrare activă</span>}
              </div>
            </div>

            {/* Officer Cards List */}
            <div
              role="listbox"
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              className="max-h-[300px] overflow-y-auto overscroll-contain p-1.5 space-y-0.5"
            >
              {emptyOptionLabel && !search.trim() && (
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => handleSelect("")}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors mb-1 border-b pb-2.5",
                    !value
                      ? "bg-[#2878D0]/12 font-semibold text-[#101C2C] dark:text-white"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/40 bg-muted/40">
                      <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                    </span>
                    <span className={cn(fullLabel ? "whitespace-normal break-words" : "truncate")}>{emptyOptionLabel}</span>
                  </div>
                  {!value && <Check className="h-4 w-4 shrink-0 text-[#2878D0]" />}
                </button>
              )}

              {filtered.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                  Niciun cadru de poliție găsit pentru „{search}”.
                </div>
              ) : (
                filtered.map((p, idx) => {
                  const isSelected = String(p.id) === String(value);
                  const isHighlighted = idx === highlightedIdx;
                  const statusMeta = STATUS_META[p.employment_status];

                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(String(p.id))}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                        isSelected
                          ? "bg-[#2878D0]/12 ring-1 ring-inset ring-[#2878D0]/30"
                          : isHighlighted
                          ? "bg-muted/80"
                          : "hover:bg-muted/60"
                      )}
                    >
                      {/* Avatar + Status Dot */}
                      <div className="relative shrink-0">
                        {p.photo_url ? (
                          <img
                            src={p.photo_url}
                            alt={p.full_name}
                            className="h-8 w-8 rounded-full object-cover border"
                          />
                        ) : (
                          <span
                            className={cn(
                              "flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white",
                              isSelected
                                ? "bg-[#2878D0]"
                                : "bg-[#101C2C] dark:bg-[#24364B]"
                            )}
                          >
                            {getInitials(p.full_name)}
                          </span>
                        )}
                        {statusMeta && (
                          <span
                            title={statusMeta.label}
                            className={cn(
                              "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-popover",
                              statusMeta.dot
                            )}
                          />
                        )}
                      </div>

                      {/* 2-line Structured Info */}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "text-xs sm:text-[13px] font-semibold leading-tight",
                              fullLabel ? "min-w-0 flex-1 whitespace-normal break-words" : "truncate",
                              isSelected ? "text-[#101C2C] dark:text-white" : "text-foreground"
                            )}
                          >
                            {p.full_name}
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                            {p.badge_number}
                          </span>
                          {showStatus && p.employment_status !== "active" && statusMeta && (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold",
                                statusMeta.badge
                              )}
                            >
                              {statusMeta.label}
                            </span>
                          )}
                        </div>

                        <div className={cn(
                          "gap-1.5 text-[11px] text-muted-foreground",
                          fullLabel ? "flex flex-wrap items-center" : "flex items-center truncate"
                        )}>
                          <span className={cn(fullLabel ? "whitespace-normal break-words" : "truncate")}>{p.rank}</span>
                          {p.team_name && (
                            <>
                              <span className="opacity-45">·</span>
                              <span className={cn("inline-flex items-center gap-1", fullLabel ? "min-w-0 flex-wrap" : "truncate")}>
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: p.team_color || "#2878D0" }}
                                />
                                <span className={cn(fullLabel ? "whitespace-normal break-words" : "truncate")}>{p.team_name}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-[#2878D0]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </div>
  );
}
