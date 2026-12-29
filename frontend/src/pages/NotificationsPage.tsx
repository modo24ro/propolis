import React from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, CheckCheck, ExternalLink, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { NOTIFICATION_TYPE_LABELS } from "@/lib/labels";
import { cn, formatDateTimeRO } from "@/lib/utils";
import type { NotificationItem } from "@/types";
import { EmptyState, PageHeader } from "@/components/shared/SharedWidgets";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function NotificationsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { searchParams, updateUrlParams } = useUrlParams();
  const unreadOnly = searchParams.get("unread") === "1";

  const { data, isLoading } = useQuery({
    queryKey: ["notifications-list", unreadOnly],
    queryFn: () =>
      api.get<{ items: NotificationItem[]; unread_count: number }>(
        `/api/v1/notifications?per_page=50${unreadOnly ? "&unread_only=true" : ""}`
      ),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["notifications-list"] });
    void qc.invalidateQueries({ queryKey: ["notifications-topbar"] });
  };

  const handleMarkRead = async (n: NotificationItem, go?: boolean) => {
    if (!n.is_read) {
      await api.post(`/api/v1/notifications/${n.id}/read`);
      invalidate();
    }
    if (go && n.link_url) navigate(n.link_url);
  };

  const handleMarkAllRead = async () => {
    const res = await api.post<{ message: string }>("/api/v1/notifications/read-all");
    toast.success(res.message);
    invalidate();
  };

  const handleDelete = async (id: number) => {
    await api.delete(`/api/v1/notifications/${id}`);
    toast.success("Notificare ștearsă.");
    invalidate();
  };

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Centru de Notificări"
        subtitle="Alerte privind publicarea și modificarea planificărilor, alocări ture, conflicte și modificări de status."
        actions={
          <>
            <Button
              variant={unreadOnly ? "accent" : "outline"}
              size="sm"
              onClick={() => updateUrlParams({ unread: unreadOnly ? null : "1" })}
            >
              {unreadOnly ? "Doar necitite" : "Toate notificările"}
            </Button>
            {(data?.unread_count ?? 0) > 0 && (
              <Button variant="outline" size="sm" onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="h-4 w-4" /> Marchează toate citite
              </Button>
            )}
          </>
        }
      />

      {!isLoading && items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Nu aveți notificări"
          description="Evenimentele importante din planificare și administrare vor apărea aici."
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <Card
              key={n.id}
              className={cn(
                "transition-colors",
                !n.is_read && "border-[#2878D0]/50 bg-[#2878D0]/5"
              )}
            >
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.is_read && <span className="h-2 w-2 rounded-full bg-[#2878D0]" />}
                    <span className="font-semibold text-sm">{n.title}</span>
                    <Badge
                      variant={
                        n.severity === "danger"
                          ? "danger"
                          : n.severity === "warning"
                          ? "warning"
                          : n.severity === "success"
                          ? "success"
                          : "accent"
                      }
                      className="text-[10px]"
                    >
                      {NOTIFICATION_TYPE_LABELS[n.notification_type] || n.notification_type}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{n.message}</p>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateTimeRO(n.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {n.link_url && (
                    <Button variant="outline" size="sm" onClick={() => void handleMarkRead(n, true)}>
                      <ExternalLink className="h-3.5 w-3.5" /> Deschide
                    </Button>
                  )}
                  {!n.is_read && (
                    <Button variant="ghost" size="sm" onClick={() => void handleMarkRead(n, false)}>
                      Citită
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-[#DC4545]"
                    onClick={() => void handleDelete(n.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
