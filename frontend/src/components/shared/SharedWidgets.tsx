import * as React from "react";
import { useLocation } from "react-router-dom";
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  FileBarChart2,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  UserCircle2,
  UserCog,
  Users,
  UsersRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n";

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const map: Record<string, { label: string; variant: "success" | "secondary" | "warning" | "danger" | "accent" }> = {
    active: { label: t.status.active, variant: "success" },
    inactive: { label: t.status.inactive, variant: "secondary" },
    on_leave: { label: t.status.on_leave, variant: "warning" },
    temporarily_unavailable: { label: t.status.temporarily_unavailable, variant: "danger" },
    published: { label: t.status.published, variant: "success" },
    draft: { label: t.status.draft, variant: "warning" },
    cancelled: { label: t.status.cancelled, variant: "danger" },
    approved: { label: t.status.approved, variant: "success" },
    pending: { label: t.status.pending, variant: "warning" },
    rejected: { label: t.status.rejected, variant: "danger" },
  };
  const info = map[status] ?? { label: status, variant: "secondary" as const };
  return (
    <Badge variant={info.variant}>
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{
          backgroundColor:
            info.variant === "success"
              ? "#16A36A"
              : info.variant === "warning"
              ? "#E9A23B"
              : info.variant === "danger"
              ? "#DC4545"
              : info.variant === "accent"
              ? "#2878D0"
              : "#64748B",
        }}
      />
      {info.label}
    </Badge>
  );
}

interface RouteHeaderMeta {
  icon: React.ComponentType<{ className?: string }>;
  eyebrow: string;
  accent: string;
}

const ROUTE_HEADER_META: Record<string, RouteHeaderMeta> = {
  "/": { icon: LayoutDashboard, eyebrow: "Operațional", accent: "#2878D0" },
  "/schedule": { icon: CalendarDays, eyebrow: "Planificare ture", accent: "#2878D0" },
  "/personnel": { icon: Users, eyebrow: "Management efective", accent: "#2878D0" },
  "/teams": { icon: UsersRound, eyebrow: "Structură operativă", accent: "#0D9488" },
  "/departments": { icon: Building2, eyebrow: "Organizare unitate", accent: "#2878D0" },
  "/availability": { icon: CalendarClock, eyebrow: "Concedii & disponibilitate", accent: "#E9A23B" },
  "/reports": { icon: FileBarChart2, eyebrow: "Raportare & export", accent: "#2878D0" },
  "/notifications": { icon: Bell, eyebrow: "Centru alerte", accent: "#DC4545" },
  "/users": { icon: UserCog, eyebrow: "Administrare conturi", accent: "#6366F1" },
  "/roles": { icon: ShieldCheck, eyebrow: "Securitate & RBAC", accent: "#6366F1" },
  "/audit-logs": { icon: ClipboardList, eyebrow: "Trasabilitate & audit", accent: "#64748B" },
  "/settings": { icon: Settings, eyebrow: "Configurare sistem", accent: "#2878D0" },
  "/profile": { icon: UserCircle2, eyebrow: "Cont personal", accent: "#2878D0" },
};

function getRouteMeta(pathname: string): RouteHeaderMeta {
  if (ROUTE_HEADER_META[pathname]) return ROUTE_HEADER_META[pathname];
  const matched = Object.keys(ROUTE_HEADER_META).find(
    (key) => key !== "/" && pathname.startsWith(key)
  );
  return matched ? ROUTE_HEADER_META[matched] : ROUTE_HEADER_META["/"];
}

export function PageHeader({
  title,
  subtitle,
  actions,
  icon,
  eyebrow,
  badge,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  eyebrow?: string;
  badge?: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const { setupStatus } = useAuth();
  const meta = getRouteMeta(pathname);
  const Icon = icon || meta.icon;
  const resolvedEyebrow = eyebrow || meta.eyebrow;

  return (
    <section className="relative overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
      {/* Subtle left accent rail */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{
          background: `linear-gradient(180deg, ${meta.accent} 0%, #101C2C 100%)`,
        }}
      />
      {/* Discreet executive radial ambient wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(40,120,208,0.08),transparent_60%)] dark:bg-[radial-gradient(ellipse_at_top_right,rgba(77,166,255,0.12),transparent_60%)]"
      />

      <div className="relative flex flex-col gap-3.5 pl-4 pr-4 py-3.5 sm:pl-5 sm:pr-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
          <div
            className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-[#101C2C] text-white shadow-sm ring-1 ring-black/5 dark:bg-[#24364B] dark:ring-white/10 mt-0.5"
            style={{ boxShadow: `0 4px 12px -4px ${meta.accent}55` }}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-0.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#2878D0] dark:text-[#60A5FA]">
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: meta.accent }}
                />
                {resolvedEyebrow}
              </span>
              {setupStatus?.department_name && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground/80">
                  <span className="opacity-45">·</span>
                  <span>{setupStatus.department_name}</span>
                </span>
              )}
              {badge && (
                <span className="inline-flex items-center rounded-full border border-border/80 bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-foreground/90 tabular-nums">
                  {badge}
                </span>
              )}
            </div>

            <h1 className="text-lg sm:text-xl lg:text-[22px] font-bold tracking-tight text-foreground leading-snug">
              {title}
            </h1>

            {subtitle && (
              <p className="text-xs sm:text-[13px] text-muted-foreground mt-0.5 leading-relaxed line-clamp-2 max-w-3xl">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2.5 border-t border-border/60 lg:pt-0 lg:border-t-0 lg:pl-4">
            {actions}
          </div>
        )}
      </div>
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card/60 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground mb-3">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PaginationControls({
  page,
  pages,
  total,
  onPageChange,
}: {
  page: number;
  pages: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <div className="flex flex-col xs:flex-row items-center justify-between gap-2 pt-3 text-xs text-muted-foreground">
      <span className="tabular-nums">
        Pagina <strong className="text-foreground">{page}</strong> din{" "}
        <strong className="text-foreground">{pages}</strong> ({total} înregistrări)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-md border bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted disabled:opacity-40"
        >
          Anterior
        </button>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(pages, page + 1))}
          disabled={page >= pages}
          className="rounded-md border bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted disabled:opacity-40"
        >
          Următor
        </button>
      </div>
    </div>
  );
}
