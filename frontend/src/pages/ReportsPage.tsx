import { useQuery } from "@tanstack/react-query";
import { CalendarDays, FileBarChart2, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { api } from "@/lib/api";
import { useUrlParams } from "@/lib/urlParams";
import { REPORT_SUMMARY_LABELS } from "@/lib/labels";
import { addDays, getMondayOfWeek, toISODateLocal } from "@/lib/utils";
import type { Department, Personnel, ReportPreview, Team } from "@/types";
import { PageHeader } from "@/components/shared/SharedWidgets";
import { PersonnelSelect } from "@/components/shared/PersonnelSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const REPORT_TYPES = [
  { id: "daily_schedule", label: "Program zilnic personal" },
  { id: "weekly_schedule", label: "Program săptămânal personal" },
  { id: "monthly_schedule", label: "Program lunar personal" },
  { id: "personnel_activity", label: "Activitate individuală personal" },
  { id: "team_activity", label: "Activitate pe echipe" },
  { id: "working_hours", label: "Total ore lucrate planificate" },
  { id: "shift_distribution", label: "Distribuție ture pe tipuri" },
  { id: "scheduling_conflicts", label: "Conflicte și neconformități planificare" },
];

export function ReportsPage() {
  const mon = getMondayOfWeek(new Date());
  const { searchParams, updateUrlParams } = useUrlParams();
  const rawReportType = searchParams.get("type") || "weekly_schedule";
  const reportType = REPORT_TYPES.some((item) => item.id === rawReportType) ? rawReportType : "weekly_schedule";
  const startDate = searchParams.get("start") || toISODateLocal(mon);
  const endDate = searchParams.get("end") || toISODateLocal(addDays(mon, 6));
  const departmentId = searchParams.get("department") || "";
  const teamId = searchParams.get("team") || "";
  const personnelId = searchParams.get("personnel") || "";

  const qs = new URLSearchParams({
    type: reportType,
    start_date: startDate,
    end_date: reportType === "daily_schedule" ? startDate : endDate,
    ...(departmentId ? { department_id: departmentId } : {}),
    ...(teamId ? { team_id: teamId } : {}),
    ...(personnelId ? { personnel_id: personnelId } : {}),
  }).toString();

  const { data: report, isLoading } = useQuery({
    queryKey: ["report-preview", qs],
    queryFn: () => api.get<ReportPreview>(`/api/v1/reports/preview?${qs}`),
  });

  const { data: deptsData } = useQuery({
    queryKey: ["rep-depts"],
    queryFn: () => api.get<{ items: Department[] }>("/api/v1/departments"),
  });
  const { data: teamsData } = useQuery({
    queryKey: ["rep-teams"],
    queryFn: () => api.get<{ items: Team[] }>("/api/v1/teams"),
  });
  const { data: personnelData } = useQuery({
    queryKey: ["rep-personnel"],
    queryFn: () => api.get<{ items: Personnel[] }>("/api/v1/personnel?per_page=200"),
  });

  const triggerExport = (format: "pdf" | "xlsx" | "csv") => {
    window.open(`/api/v1/reports/export?${qs}&format=${format}`, "_blank");
  };

  const triggerPersonnelScheduleExport = () => {
    const exportParams = new URLSearchParams({
      type: "personnel_activity",
      start_date: startDate,
      end_date: reportType === "daily_schedule" ? startDate : endDate,
      ...(departmentId ? { department_id: departmentId } : {}),
      ...(teamId ? { team_id: teamId } : {}),
      ...(reportType === "personnel_activity" && personnelId ? { personnel_id: personnelId } : {}),
    });
    window.open(`/api/v1/reports/personnel-schedule-pdf?${exportParams}`, "_blank");
  };

  const handlePrint = () => {
    const prevTitle = document.title;
    if (report) {
      document.title = `${report.department_name} — ${report.title} (${report.period})`;
    }
    window.print();
    window.setTimeout(() => {
      document.title = prevTitle;
    }, 300);
  };

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Rapoarte Operaționale și Export"
          subtitle="Generați rapoarte detaliate cu formatare oficială, export PDF, Excel, CSV și vizualizare tipăribilă."
          actions={
            <>
              <Button variant="accent" size="sm" onClick={() => triggerExport("pdf")}>
                <FileText className="h-4 w-4" /> Export PDF
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={triggerPersonnelScheduleExport}
                title="Exportă turele din perioada selectată, cu pagină separată pentru fiecare polițist"
              >
                <CalendarDays className="h-4 w-4" /> PDF program ture
              </Button>
              <Button variant="outline" size="sm" onClick={() => triggerExport("xlsx")}>
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </Button>
              <Button variant="outline" size="sm" onClick={() => triggerExport("csv")}>
                CSV
              </Button>
              <Button variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="h-4 w-4" /> Tipărește
              </Button>
            </>
          }
        />
      </div>

      {/* Filters Panel */}
      <Card className="no-print">
        <CardContent className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1 lg:col-span-2">
            <Label>Tip raport</Label>
            <SelectNative
              value={reportType}
              onChange={(e) => {
                const next = e.target.value;
                const today = new Date();
                if (next === "daily_schedule") {
                  const iso = toISODateLocal(today);
                  updateUrlParams({ type: next, start: iso, end: iso });
                } else if (next === "monthly_schedule") {
                  const f = new Date(today.getFullYear(), today.getMonth(), 1);
                  const l = new Date(today.getFullYear(), today.getMonth() + 1, 0);
                  updateUrlParams({ type: next, start: toISODateLocal(f), end: toISODateLocal(l) });
                } else updateUrlParams({ type: next });
              }}
            >
              {REPORT_TYPES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="space-y-1">
            <Label>Data început</Label>
            <Input type="date" value={startDate} onChange={(e) => updateUrlParams({ start: e.target.value || null })} />
          </div>
          <div className="space-y-1">
            <Label>Data sfârșit</Label>
            <Input
              type="date"
              value={reportType === "daily_schedule" ? startDate : endDate}
              disabled={reportType === "daily_schedule"}
              onChange={(e) => updateUrlParams({ end: e.target.value || null })}
            />
          </div>
          <div className="space-y-1">
            <Label>Departament</Label>
            <SelectNative value={departmentId} onChange={(e) => updateUrlParams({ department: e.target.value || null })}>
              <option value="">Toate</option>
              {(deptsData?.items ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="space-y-1">
            <Label>Echipă / Personal</Label>
            <SelectNative value={teamId} onChange={(e) => updateUrlParams({ team: e.target.value || null })}>
              <option value="">Toate echipele</option>
              {(teamsData?.items ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectNative>
          </div>
          {reportType === "personnel_activity" && (
            <div className="space-y-1 sm:col-span-2">
              <Label>Filtru cadru de poliție</Label>
              <PersonnelSelect
                personnel={personnelData?.items ?? []}
                value={personnelId}
                onChange={(value) => updateUrlParams({ personnel: value || null })}
                emptyOptionLabel="Tot personalul"
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Printable Report Preview Sheet */}
      <Card className="print-area">
        {isLoading ? (
          <CardContent className="p-6 space-y-3">
            <Skeleton className="h-7 w-72" />
            <Skeleton className="h-64 w-full" />
          </CardContent>
        ) : report ? (
          <>
            <CardHeader className="border-b bg-muted/25">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#2878D0]">
                    {report.department_name}
                  </div>
                  <CardTitle className="text-lg sm:text-xl mt-0.5 flex items-center gap-2">
                    <FileBarChart2 className="h-5 w-5 no-print" />
                    {report.title}
                  </CardTitle>
                </div>
                <div className="text-xs text-muted-foreground sm:text-right tabular-nums space-y-0.5">
                  <div>
                    Perioadă: <strong className="text-foreground">{report.period}</strong>
                  </div>
                  <div>Generat la: {report.generated_at}</div>
                </div>
              </div>

              {/* Summary KPIs */}
              {Object.keys(report.summary).length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3">
                  {Object.entries(report.summary).map(([k, v]) => (
                    <div key={k} className="rounded-lg border bg-card px-3 py-2">
                      <div className="text-[10px] uppercase text-muted-foreground">
                        {REPORT_SUMMARY_LABELS[k] || k.replace(/_/g, " ")}
                      </div>
                      <div className="text-lg font-bold tabular-nums">{v}</div>
                    </div>
                  ))}
                </div>
              )}
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b bg-[#101C2C] text-white">
                    <tr>
                      {report.columns.map((c) => (
                        <th key={c.key} className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {report.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={report.columns.length}
                          className="px-4 py-10 text-center text-muted-foreground"
                        >
                          Nu există date pentru perioada și filtrele selectate.
                        </td>
                      </tr>
                    ) : (
                      report.rows.map((row, idx) => (
                        <tr key={idx} className="even:bg-muted/25">
                          {report.columns.map((c) => (
                            <td key={c.key} className="px-3 py-2.5 tabular-nums">
                              {String(row[c.key] ?? "—")}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </>
        ) : null}
      </Card>
    </div>
  );
}
