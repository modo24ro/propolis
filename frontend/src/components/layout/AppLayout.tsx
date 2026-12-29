import React, { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  UserCog,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { cn, formatDateRO, getInitials } from "@/lib/utils";
import type { NotificationItem } from "@/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BrandLogo } from "@/components/shared/BrandLogo";

interface NavItem {
  to: string;
  labelKey: keyof ReturnType<typeof useI18n>["t"]["nav"];
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
  section: "operations" | "organization" | "administration";
}

const NAV_ITEMS: NavItem[] = [
  { to: "/", labelKey: "dashboard", icon: LayoutDashboard, permission: "dashboard.view", section: "operations" },
  { to: "/schedule", labelKey: "schedule", icon: CalendarDays, permission: "schedules.view", section: "operations" },
  { to: "/personnel", labelKey: "personnel", icon: Users, permission: "personnel.view", section: "organization" },
  { to: "/teams", labelKey: "teams", icon: UsersRound, permission: "teams.view", section: "organization" },
  { to: "/departments", labelKey: "departments", icon: Building2, permission: "departments.view", section: "organization" },
  { to: "/availability", labelKey: "availability", icon: CalendarClock, permission: "availability.view", section: "organization" },
  { to: "/reports", labelKey: "reports", icon: FileBarChart2, permission: "reports.view", section: "operations" },
  { to: "/notifications", labelKey: "notifications", icon: Bell, section: "operations" },
  { to: "/users", labelKey: "users", icon: UserCog, permission: "users.view", section: "administration" },
  { to: "/roles", labelKey: "roles", icon: ShieldCheck, permission: "roles.view", section: "administration" },
  { to: "/audit-logs", labelKey: "audit", icon: ClipboardList, permission: "audit.view", section: "administration" },
  { to: "/settings", labelKey: "settings", icon: Settings, permission: "settings.manage", section: "administration" },
];

export function AppLayout() {
  const { user, setupStatus, hasPermission, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem("psm_sidebar") === "collapsed");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => !item.permission || hasPermission(item.permission)),
    [hasPermission]
  );

  // Notifications polling (every 30s)
  const { data: notifData, refetch: refetchNotifs } = useQuery({
    queryKey: ["notifications-topbar"],
    queryFn: () =>
      api.get<{ items: NotificationItem[]; unread_count: number }>("/api/v1/notifications?per_page=8"),
    refetchInterval: 30000,
    enabled: Boolean(user),
  });

  // Global search query
  const { data: searchResults } = useQuery({
    queryKey: ["global-search", searchTerm],
    queryFn: () =>
      api.get<{
        personnel: { id: number; label: string; sublabel: string; url: string }[];
        teams: { id: number; label: string; sublabel: string; url: string }[];
        departments: { id: number; label: string; sublabel: string; url: string }[];
        users: { id: number; label: string; sublabel: string; url: string }[];
      }>(`/api/v1/search?q=${encodeURIComponent(searchTerm)}`),
    enabled: searchOpen && searchTerm.trim().length >= 2,
  });

  // Keyboard shortcut Ctrl+K / Cmd+K for quick command search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("psm_sidebar", next ? "collapsed" : "expanded");
      return next;
    });
  };

  const currentNav = visibleNav.find((n) =>
    n.to === "/" ? location.pathname === "/" : location.pathname.startsWith(n.to)
  );
  const pageTitle = currentNav
    ? t.nav[currentNav.labelKey]
    : location.pathname.startsWith("/profile")
    ? t.nav.profile
    : setupStatus?.app_name || "Police Staff Manager";

  const todayFormatted = formatDateRO(new Date());
  const unreadCount = notifData?.unread_count ?? 0;

  const groupedSections: { key: NavItem["section"]; label: string }[] = [
    { key: "operations", label: t.nav.sectionOperations },
    { key: "organization", label: t.nav.sectionOrganization },
    { key: "administration", label: t.nav.sectionAdministration },
  ];

  const handleMarkRead = async (id: number, linkUrl?: string | null) => {
    await api.post(`/api/v1/notifications/${id}/read`);
    void refetchNotifs();
    setNotifOpen(false);
    if (linkUrl) navigate(linkUrl);
  };

  const renderSidebarLinks = (isCollapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
      {groupedSections.map((sec) => {
        const items = visibleNav.filter((i) => i.section === sec.key);
        if (items.length === 0) return null;
        return (
          <div key={sec.key} className="space-y-1">
            {!isCollapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400/80">
                {sec.label}
              </div>
            )}
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  title={isCollapsed ? t.nav[item.labelKey] : undefined}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all min-h-[42px]",
                      isCollapsed && "justify-center px-2",
                      isActive
                        ? "bg-[#2878D0] text-white shadow-sm"
                        : "text-slate-300 hover:bg-[#24364B] hover:text-white"
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!isCollapsed && <span className="truncate">{t.nav[item.labelKey]}</span>}
                  {!isCollapsed && item.to === "/notifications" && unreadCount > 0 && (
                    <span className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#DC4545] px-1.5 text-[10px] font-bold text-white tabular-nums">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-[100dvh] bg-background text-foreground">
      {/* Desktop Persistent Collapsible Left Sidebar */}
      <aside
        className={cn(
          "no-print hidden lg:flex lg:flex-col shrink-0 bg-[#101C2C] text-white border-r border-[#24364B] transition-[width] duration-200 sticky top-0 h-[100dvh]",
          collapsed ? "w-[72px]" : "w-[260px]"
        )}
      >
        <div className="flex min-h-[84px] items-center justify-center border-b border-[#24364B] px-2.5 py-2.5">
          <Link
            to="/"
            className={cn("flex items-center justify-center min-w-0", !collapsed && "w-full")}
            title={setupStatus?.department_name || "ProPolIS — Police Staff Manager"}
          >
            {collapsed ? (
              <BrandLogo variant="icon" className="h-11 w-11" />
            ) : (
              <BrandLogo variant="full" onDark className="w-full" imgClassName="w-full h-auto" />
            )}
          </Link>
        </div>

        {renderSidebarLinks(collapsed)}

        <div className="border-t border-[#24364B] p-2.5">
          <button
            type="button"
            onClick={toggleCollapse}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#24364B] hover:text-white transition-colors"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            {!collapsed && <span>Restrânge meniu</span>}
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Slide-out Navigation Drawer */}
      {mobileDrawerOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0A111C]/70 backdrop-blur-[2px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-[280px] max-w-[86vw] flex-col bg-[#101C2C] text-white shadow-2xl h-[100dvh]">
            <div className="flex min-h-[80px] items-center justify-between gap-2 border-b border-[#24364B] px-3 py-2.5">
              <Link to="/" className="min-w-0 flex-1">
                <BrandLogo variant="full" onDark className="w-full" imgClassName="w-full h-auto" />
              </Link>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-md p-2 text-slate-300 hover:bg-[#24364B]"
                aria-label="Închide meniu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {renderSidebarLinks(false)}

            <div className="border-t border-[#24364B] p-3 flex items-center justify-between gap-2">
              <Link
                to="/profile"
                className="flex items-center gap-2.5 min-w-0 text-sm hover:opacity-90"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2878D0] text-xs font-bold">
                  {getInitials(user?.full_name)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{user?.full_name}</div>
                  <div className="truncate text-[11px] text-slate-400">
                    {user?.roles?.[0]?.name}
                  </div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-md p-2 text-slate-300 hover:bg-[#DC4545] hover:text-white transition-colors"
                title={t.nav.logout}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-2 border-b bg-card/95 backdrop-blur px-3 sm:px-5 psm-cover-compact">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-background hover:bg-muted"
              aria-label="Deschide meniu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="hidden lg:flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate max-w-[220px]">
                  {setupStatus?.department_name || "Secția 4 Poliție Iași"}
                </span>
                <span>/</span>
                <span className="font-semibold text-foreground truncate">{pageTitle}</span>
              </div>
              <div className="text-sm sm:text-base font-semibold tracking-tight truncate lg:hidden">
                {pageTitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Global Quick Search */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-9 items-center justify-between gap-2.5 rounded-md border bg-background px-3 text-xs text-muted-foreground hover:bg-muted transition-colors md:w-[300px] lg:w-[360px] xl:w-[420px]"
              title="Căutare rapidă (Ctrl+K)"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline truncate">
                  {t.common.quickSearchPlaceholder.replace(/\s*\(Ctrl\+K\)$/, "")}
                </span>
              </span>
              <kbd className="hidden md:inline-flex shrink-0 items-center rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                Ctrl+K
              </kbd>
            </button>

            {/* Current Date pill (DD.MM.YYYY) */}
            <div className="hidden xl:flex h-9 items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 text-xs font-medium tabular-nums text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5 text-[#2878D0]" />
              {todayFormatted}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-md border bg-background hover:bg-muted"
              title={theme === "dark" ? "Mod luminos" : "Mod întunecat"}
              aria-label="Comută tema"
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-[#E9A23B]" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileMenuOpen(false);
                }}
                className="relative flex h-9 w-9 items-center justify-center rounded-md border bg-background hover:bg-muted"
                aria-label="Notificări"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC4545] px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-[310px] sm:w-[360px] max-w-[92vw] rounded-xl border bg-popover shadow-xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b px-4 py-2.5">
                    <span className="text-xs font-semibold">{t.nav.notifications}</span>
                    <Link
                      to="/notifications"
                      className="text-xs font-medium text-[#2878D0] hover:underline"
                    >
                      Vezi toate
                    </Link>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y">
                    {(notifData?.items ?? []).length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">
                        Nu există notificări recente.
                      </div>
                    ) : (
                      (notifData?.items ?? []).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void handleMarkRead(n.id, n.link_url)}
                          className={cn(
                            "w-full text-left px-4 py-3 hover:bg-muted/60 transition-colors flex flex-col gap-0.5",
                            !n.is_read && "bg-[#2878D0]/5"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold line-clamp-1">{n.title}</span>
                            {!n.is_read && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-[#2878D0]" />
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex h-9 items-center gap-2 rounded-md border bg-background px-1.5 sm:pr-2.5 hover:bg-muted transition-colors"
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#101C2C] text-[11px] font-bold text-white dark:bg-[#2878D0]">
                  {getInitials(user?.full_name)}
                </div>
                <div className="hidden md:flex flex-col justify-center text-left leading-none">
                  <div className="text-[11px] font-semibold leading-tight max-w-[130px] truncate">
                    {user?.full_name}
                  </div>
                  <div className="text-[10px] leading-tight text-muted-foreground max-w-[130px] truncate">
                    {user?.roles?.[0]?.name || "Utilizator"}
                  </div>
                </div>
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border bg-popover p-1.5 shadow-xl z-50">
                  <div className="px-2.5 py-2 border-b mb-1">
                    <div className="text-xs font-semibold truncate">{user?.full_name}</div>
                    <div className="text-[11px] text-muted-foreground truncate">@{user?.username}</div>
                  </div>
                  <Link
                    to="/profile"
                    className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs hover:bg-muted"
                  >
                    <UserCog className="h-4 w-4" />
                    {t.nav.profile}
                  </Link>
                  {hasPermission("settings.manage") && (
                    <Link
                      to="/settings"
                      className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs hover:bg-muted"
                    >
                      <Settings className="h-4 w-4" />
                      {t.nav.settings}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[#DC4545] hover:bg-[#DC4545]/10"
                  >
                    <LogOut className="h-4 w-4" />
                    {t.nav.logout}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas — full edge-to-edge width */}
        <main className="flex-1 px-3 py-3 sm:px-4 sm:py-4 lg:px-5 lg:py-5 pb-24 lg:pb-6 psm-cover-compact w-full min-w-0">
          <Outlet />
        </main>

        {/* Dedicated Mobile / Foldable Bottom Navigation Bar */}
        <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-card/95 backdrop-blur pb-safe">
          <div className="grid grid-cols-5 h-14">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
                  isActive ? "text-[#2878D0]" : "text-muted-foreground"
                )
              }
            >
              <LayoutDashboard className="h-5 w-5" />
              <span className="truncate max-w-full px-1">Tablou</span>
            </NavLink>
            <NavLink
              to="/schedule"
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
                  isActive ? "text-[#2878D0]" : "text-muted-foreground"
                )
              }
            >
              <CalendarDays className="h-5 w-5" />
              <span className="truncate max-w-full px-1">Calendar</span>
            </NavLink>
            <NavLink
              to="/personnel"
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
                  isActive ? "text-[#2878D0]" : "text-muted-foreground"
                )
              }
            >
              <Users className="h-5 w-5" />
              <span className="truncate max-w-full px-1">Personal</span>
            </NavLink>
            <NavLink
              to="/reports"
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
                  isActive ? "text-[#2878D0]" : "text-muted-foreground"
                )
              }
            >
              <FileBarChart2 className="h-5 w-5" />
              <span className="truncate max-w-full px-1">Rapoarte</span>
            </NavLink>
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-muted-foreground"
            >
              <Menu className="h-5 w-5" />
              <span className="truncate max-w-full px-1">{t.nav.more}</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Global Command Search Modal (Ctrl+K) */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-lg p-4">
          <DialogHeader>
            <DialogTitle className="text-base">Căutare rapidă în sistem</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              autoFocus
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Introduceți nume polițist, matricolă, echipă sau utilizator..."
            />
            {searchTerm.trim().length < 2 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                Introduceți cel puțin 2 caractere pentru căutare instantanee.
              </p>
            ) : (
              <div className="space-y-3 max-h-72 overflow-y-auto">
                {(["personnel", "teams", "departments", "users"] as const).map((group) => {
                  const list = searchResults?.[group] ?? [];
                  if (list.length === 0) return null;
                  const labels = {
                    personnel: "Personal",
                    teams: "Echipe",
                    departments: "Departamente",
                    users: "Utilizatori",
                  };
                  return (
                    <div key={group} className="space-y-1">
                      <div className="text-[11px] font-semibold uppercase text-muted-foreground px-1">
                        {labels[group]}
                      </div>
                      {list.map((item) => (
                        <button
                          key={`${group}-${item.id}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchTerm("");
                            navigate(item.url);
                          }}
                          className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted"
                        >
                          <span className="font-medium truncate">{item.label}</span>
                          <span className="text-xs text-muted-foreground shrink-0 ml-2">
                            {item.sublabel}
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })}
                {searchResults &&
                  searchResults.personnel.length === 0 &&
                  searchResults.teams.length === 0 &&
                  searchResults.departments.length === 0 &&
                  searchResults.users.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Nu au fost găsite rezultate pentru „{searchTerm}”.
                    </p>
                  )}
              </div>
            )}
          </div>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setSearchOpen(false)}>
              {t.common.close}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
