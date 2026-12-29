import csv
import io
import os
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.models.organization import Department, Personnel, Team
from app.models.scheduling import Shift, ShiftType
from app.services.scheduling import analyze_schedule_range
from app.services.settings_helper import get_setting

_FONTS_REGISTERED = False


def _register_unicode_fonts() -> tuple[str, str]:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return ("DejaVuSans", "DejaVuSans-Bold")

    candidates = [
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
    ]
    for reg_path, bold_path in candidates:
        if os.path.exists(reg_path) and os.path.exists(bold_path):
            pdfmetrics.registerFont(TTFont("DejaVuSans", reg_path))
            pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", bold_path))
            _FONTS_REGISTERED = True
            return ("DejaVuSans", "DejaVuSans-Bold")
    return ("Helvetica", "Helvetica-Bold")


REPORT_TITLES = {
    "daily_schedule": "Program Zilnic al Personalului",
    "weekly_schedule": "Program Săptămânal al Personalului",
    "monthly_schedule": "Program Lunar al Personalului",
    "personnel_activity": "Raport Activitate Individuală Personal",
    "team_activity": "Raport Activitate pe Echipe",
    "working_hours": "Situație Total Ore Lucrate Planificate",
    "shift_distribution": "Distribuția Turelor pe Tipuri",
    "scheduling_conflicts": "Raport Conflicte și Neconformități Planificare",
}

STATUS_LABELS = {
    "published": "Publicată",
    "draft": "Ciornă",
    "cancelled": "Anulată",
}


def _fmt_date(d: date | str | None) -> str:
    if not d:
        return "-"
    if isinstance(d, str):
        try:
            d = date.fromisoformat(d[:10])
        except ValueError:
            return d
    return d.strftime("%d.%m.%Y")


def generate_report_data(
    report_type: str,
    start_date: date,
    end_date: date,
    department_id: int | None = None,
    team_id: int | None = None,
    personnel_id: int | None = None,
) -> dict:
    tz_name = get_setting("timezone", "Europe/Bucharest")
    tz = ZoneInfo(tz_name)
    dept_name = get_setting("department_name", "Secția 4 Poliție Iași")
    app_name = get_setting("app_name", "Police Staff Manager")
    generated_at = datetime.now(tz).strftime("%d.%m.%Y %H:%M")

    # Normalize period for daily/weekly/monthly convenience
    if report_type == "daily_schedule":
        end_date = start_date
    elif report_type == "weekly_schedule" and end_date < start_date:
        end_date = start_date + timedelta(days=6)

    q = Shift.query.filter(
        Shift.status != "cancelled",
        Shift.shift_date >= start_date,
        Shift.shift_date <= end_date,
    )
    if department_id:
        q = q.filter(Shift.department_id == department_id)
    if team_id:
        q = q.filter(Shift.team_id == team_id)
    if personnel_id:
        q = q.filter(Shift.personnel_id == personnel_id)

    shifts = q.order_by(Shift.shift_date.asc(), Shift.start_datetime.asc()).all()

    columns: list[dict] = []
    rows: list[dict] = []
    summary: dict = {}

    if report_type in {"daily_schedule", "weekly_schedule", "monthly_schedule"}:
        columns = [
            {"key": "date", "label": "Data"},
            {"key": "interval", "label": "Interval Orar"},
            {"key": "duration", "label": "Ore"},
            {"key": "personnel", "label": "Personal"},
            {"key": "rank", "label": "Grad"},
            {"key": "shift_type", "label": "Tip Tură"},
            {"key": "team", "label": "Echipă"},
            {"key": "location", "label": "Locație / Sector"},
            {"key": "status", "label": "Status"},
        ]
        total_minutes = 0
        unassigned = 0
        for s in shifts:
            d = s.to_dict(tz_name=tz_name)
            total_minutes += s.duration_minutes
            if not s.personnel_id:
                unassigned += 1
            rows.append(
                {
                    "date": _fmt_date(s.shift_date),
                    "interval": f"{d['start_time']} – {d['end_time']}" + (" (+1)" if d["crosses_midnight"] else ""),
                    "duration": f"{d['duration_hours']:.1f}h",
                    "personnel": d["personnel_name"] or "Nealocată",
                    "rank": d["personnel_rank"] or "-",
                    "shift_type": d["shift_type_name"] or "-",
                    "team": d["team_name"] or "-",
                    "location": d["location"] or "-",
                    "status": STATUS_LABELS.get(d["status"], d["status"]),
                }
            )
        summary = {
            "total_shifts": len(shifts),
            "total_hours": round(total_minutes / 60.0, 2),
            "unassigned_shifts": unassigned,
            "unique_personnel": len({s.personnel_id for s in shifts if s.personnel_id}),
        }

    elif report_type in {"personnel_activity", "working_hours"}:
        columns = [
            {"key": "badge", "label": "Matricolă / ID"},
            {"key": "personnel", "label": "Nume și Prenume"},
            {"key": "rank", "label": "Grad Profesional"},
            {"key": "team", "label": "Echipă"},
            {"key": "shift_count", "label": "Nr. Ture"},
            {"key": "night_shifts", "label": "Ture Noapte"},
            {"key": "total_hours", "label": "Total Ore"},
            {"key": "avg_hours", "label": "Medie Ore / Tură"},
        ]
        pq = Personnel.query
        if department_id:
            pq = pq.filter(Personnel.department_id == department_id)
        if team_id:
            pq = pq.filter(Personnel.team_id == team_id)
        if personnel_id:
            pq = pq.filter(Personnel.id == personnel_id)
        people = pq.order_by(Personnel.last_name.asc(), Personnel.first_name.asc()).all()

        stats: dict[int, dict] = {}
        for s in shifts:
            if not s.personnel_id:
                continue
            st = stats.setdefault(s.personnel_id, {"count": 0, "minutes": 0, "night": 0})
            st["count"] += 1
            st["minutes"] += s.duration_minutes
            if s.shift_type and (s.shift_type.code == "NIGHT" or s.shift_type.crosses_midnight):
                st["night"] += 1

        grand_hours = 0.0
        for p in people:
            st = stats.get(p.id, {"count": 0, "minutes": 0, "night": 0})
            if report_type == "personnel_activity" and personnel_id is None and st["count"] == 0 and p.employment_status == "inactive":
                continue
            hrs = round(st["minutes"] / 60.0, 2)
            grand_hours += hrs
            avg = round(hrs / st["count"], 2) if st["count"] > 0 else 0.0
            rows.append(
                {
                    "badge": p.badge_number,
                    "personnel": p.full_name,
                    "rank": p.rank,
                    "team": p.team.name if p.team else "-",
                    "shift_count": st["count"],
                    "night_shifts": st["night"],
                    "total_hours": f"{hrs:.1f}h",
                    "avg_hours": f"{avg:.1f}h",
                    "_hours_num": hrs,
                }
            )
        summary = {
            "total_personnel": len(rows),
            "total_shifts": sum(r["shift_count"] for r in rows),
            "total_hours": round(grand_hours, 2),
            "avg_hours_per_person": round(grand_hours / len(rows), 2) if rows else 0.0,
        }

    elif report_type == "team_activity":
        columns = [
            {"key": "code", "label": "Cod Echipă"},
            {"key": "team", "label": "Denumire Echipă"},
            {"key": "department", "label": "Departament"},
            {"key": "active_members", "label": "Personal Activ"},
            {"key": "min_staff", "label": "Necesar Minim/Zi"},
            {"key": "shift_count", "label": "Ture Planificate"},
            {"key": "unassigned", "label": "Ture Nealocate"},
            {"key": "total_hours", "label": "Total Ore"},
        ]
        tq = Team.query
        if department_id:
            tq = tq.filter(Team.department_id == department_id)
        if team_id:
            tq = tq.filter(Team.id == team_id)
        teams = tq.order_by(Team.name.asc()).all()

        t_stats: dict[int, dict] = {}
        for s in shifts:
            if not s.team_id:
                continue
            st = t_stats.setdefault(s.team_id, {"count": 0, "minutes": 0, "unassigned": 0})
            st["count"] += 1
            st["minutes"] += s.duration_minutes
            if not s.personnel_id:
                st["unassigned"] += 1

        for t in teams:
            st = t_stats.get(t.id, {"count": 0, "minutes": 0, "unassigned": 0})
            hrs = round(st["minutes"] / 60.0, 2)
            rows.append(
                {
                    "code": t.code,
                    "team": t.name,
                    "department": t.department.name if t.department else "-",
                    "active_members": t.members.filter_by(employment_status="active").count(),
                    "min_staff": t.min_staff_per_shift,
                    "shift_count": st["count"],
                    "unassigned": st["unassigned"],
                    "total_hours": f"{hrs:.1f}h",
                    "_hours_num": hrs,
                }
            )
        summary = {
            "total_teams": len(rows),
            "total_shifts": sum(r["shift_count"] for r in rows),
            "total_hours": round(sum(r["_hours_num"] for r in rows), 2),
        }

    elif report_type == "shift_distribution":
        columns = [
            {"key": "code", "label": "Cod"},
            {"key": "shift_type", "label": "Tip Tură"},
            {"key": "default_interval", "label": "Interval Implicit"},
            {"key": "shift_count", "label": "Număr Ture"},
            {"key": "percentage", "label": "Pondere (%)"},
            {"key": "total_hours", "label": "Total Ore"},
        ]
        st_types = ShiftType.query.order_by(ShiftType.sort_order.asc()).all()
        counts: dict[int, dict] = {}
        for s in shifts:
            entry = counts.setdefault(s.shift_type_id, {"count": 0, "minutes": 0})
            entry["count"] += 1
            entry["minutes"] += s.duration_minutes

        total_s = len(shifts)
        for st_obj in st_types:
            c = counts.get(st_obj.id, {"count": 0, "minutes": 0})
            pct = round((c["count"] / total_s) * 100.0, 1) if total_s > 0 else 0.0
            hrs = round(c["minutes"] / 60.0, 2)
            rows.append(
                {
                    "code": st_obj.code,
                    "shift_type": st_obj.name,
                    "default_interval": f"{st_obj.default_start_time} – {st_obj.default_end_time}" if st_obj.default_start_time else "Personalizat",
                    "shift_count": c["count"],
                    "percentage": f"{pct:.1f}%",
                    "total_hours": f"{hrs:.1f}h",
                    "_color": st_obj.color,
                    "_count_num": c["count"],
                }
            )
        summary = {
            "total_shifts": total_s,
            "total_hours": round(sum(s.duration_minutes for s in shifts) / 60.0, 2),
        }

    elif report_type == "scheduling_conflicts":
        analysis = analyze_schedule_range(
            start_date=start_date,
            end_date=end_date,
            team_id=team_id,
            department_id=department_id,
            tz_name=tz_name,
        )
        columns = [
            {"key": "date", "label": "Data"},
            {"key": "severity", "label": "Severitate"},
            {"key": "type", "label": "Tip Neconformitate"},
            {"key": "subject", "label": "Personal / Echipă"},
            {"key": "message", "label": "Detalii"},
        ]
        type_labels = {
            "overlap": "Suprapunere tură",
            "insufficient_rest": "Odihnă insuficientă",
            "max_shift_hours": "Depășire durată tură",
            "max_weekly_hours": "Depășire ore săptămânale",
            "personnel_unavailable": "Personal indisponibil",
            "unassigned": "Tură nealocată",
            "understaffed": "Sub-acoperire echipă",
        }
        for c in analysis["conflicts"]:
            rows.append(
                {
                    "date": _fmt_date(c.get("date")),
                    "severity": "Critic" if c.get("severity") == "error" else "Avertisment",
                    "type": type_labels.get(c.get("type", ""), c.get("type", "")),
                    "subject": c.get("personnel_name", "-"),
                    "message": c.get("message", ""),
                }
            )
        for u in analysis["unassigned_shifts"]:
            rows.append(
                {
                    "date": _fmt_date(u.get("shift_date")),
                    "severity": "Avertisment",
                    "type": type_labels["unassigned"],
                    "subject": u.get("team_name") or "-",
                    "message": f"Tură {u.get('shift_type_name')} ({u.get('start_time')}–{u.get('end_time')}) fără personal alocat.",
                }
            )
        for us in analysis["understaffed_teams"]:
            rows.append(
                {
                    "date": _fmt_date(us.get("date")),
                    "severity": "Avertisment",
                    "type": type_labels["understaffed"],
                    "subject": us.get("team_name", "-"),
                    "message": f"Alocați {us['assigned_count']} din minim {us['min_staff_per_shift']} (deficit {us['deficit']}).",
                }
            )
        summary = {
            "conflicts": analysis["conflict_count"],
            "unassigned_shifts": analysis["unassigned_count"],
            "understaffed_days": analysis["understaffed_count"],
            "unscheduled_personnel": analysis["unscheduled_count"],
        }
    else:
        raise ValueError(f"Tip de raport necunoscut: {report_type}")

    return {
        "report_type": report_type,
        "title": REPORT_TITLES.get(report_type, "Raport Operațional"),
        "app_name": app_name,
        "department_name": dept_name,
        "period": f"{_fmt_date(start_date)} – {_fmt_date(end_date)}",
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "generated_at": generated_at,
        "columns": columns,
        "rows": rows,
        "summary": summary,
    }


def export_report_csv(report_data: dict) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([f"{report_data['department_name']} — {report_data['title']}"])
    writer.writerow([f"Perioadă: {report_data['period']}", f"Generat la: {report_data['generated_at']}"])
    writer.writerow([])
    cols = report_data["columns"]
    writer.writerow([c["label"] for c in cols])
    for row in report_data["rows"]:
        writer.writerow([row.get(c["key"], "") for c in cols])
    # UTF-8 BOM so Microsoft Excel displays Romanian diacritics accurately
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def export_report_excel(report_data: dict) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Raport"

    navy_fill = PatternFill(start_color="101C2C", end_color="101C2C", fill_type="solid")
    slate_fill = PatternFill(start_color="24364B", end_color="24364B", fill_type="solid")
    zebra_fill = PatternFill(start_color="F3F5F8", end_color="F3F5F8", fill_type="solid")
    title_font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    sub_font = Font(name="Calibri", size=10, color="E2E8F0")
    header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10, color="101C2C")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    cols = report_data["columns"]
    num_cols = max(len(cols), 1)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=num_cols)
    ws.cell(1, 1, f"{report_data['department_name']} — {report_data['title']}").font = title_font
    ws.cell(1, 1).fill = navy_fill
    ws.cell(1, 1).alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 28

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=num_cols)
    ws.cell(2, 1, f"Perioadă raportare: {report_data['period']}   |   Generat la: {report_data['generated_at']}").font = sub_font
    ws.cell(2, 1).fill = slate_fill
    ws.cell(2, 1).alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 20

    # Header row
    header_row = 4
    for idx, col in enumerate(cols, start=1):
        cell = ws.cell(header_row, idx, col["label"])
        cell.font = header_font
        cell.fill = navy_fill
        cell.alignment = Alignment(horizontal="left", vertical="center")
        cell.border = thin_border
    ws.row_dimensions[header_row].height = 22

    # Data rows
    for r_idx, row in enumerate(report_data["rows"], start=header_row + 1):
        is_alt = (r_idx - header_row) % 2 == 0
        for c_idx, col in enumerate(cols, start=1):
            val = row.get(col["key"], "")
            cell = ws.cell(r_idx, c_idx, val)
            cell.font = body_font
            cell.border = thin_border
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            if is_alt:
                cell.fill = zebra_fill

    # Auto-fit column widths
    for c_idx, col in enumerate(cols, start=1):
        max_len = len(str(col["label"]))
        for row in report_data["rows"]:
            max_len = max(max_len, len(str(row.get(col["key"], ""))))
        ws.column_dimensions[get_column_letter(c_idx)].width = min(max(max_len + 4, 14), 44)

    ws.freeze_panes = "A5"
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_report_pdf(report_data: dict) -> bytes:
    reg_font, bold_font = _register_unicode_fonts()
    buf = io.BytesIO()
    page_size = landscape(A4)

    doc = SimpleDocTemplate(
        buf,
        pagesize=page_size,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=18 * mm,
        bottomMargin=16 * mm,
        title=report_data["title"],
        author=report_data["department_name"],
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PsmTitle",
        parent=styles["Heading1"],
        fontName=bold_font,
        fontSize=14,
        leading=18,
        textColor=colors.HexColor("#101C2C"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "PsmMeta",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    cell_style = ParagraphStyle(
        "PsmCell",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#101C2C"),
    )
    head_cell_style = ParagraphStyle(
        "PsmHeadCell",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=8.5,
        leading=10.5,
        textColor=colors.white,
    )

    story = [
        Paragraph(f"{report_data['department_name']} — {report_data['title']}", title_style),
        Paragraph(
            f"Perioadă raportare: <b>{report_data['period']}</b> &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"Generat la: <b>{report_data['generated_at']}</b> &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"Total înregistrări: <b>{len(report_data['rows'])}</b>",
            meta_style,
        ),
    ]

    cols = report_data["columns"]
    table_data = [[Paragraph(str(c["label"]), head_cell_style) for c in cols]]
    for row in report_data["rows"]:
        table_data.append(
            [Paragraph(str(row.get(c["key"], "") or "-"), cell_style) for c in cols]
        )

    if len(table_data) == 1:
        table_data.append([Paragraph("Nu există date pentru perioada și filtrele selectate.", cell_style)] + [""] * (len(cols) - 1))

    avail_width = page_size[0] - 28 * mm
    col_width = avail_width / max(len(cols), 1)
    tbl = Table(table_data, colWidths=[col_width] * len(cols), repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#101C2C")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F3F5F8")]),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(tbl)
    story.append(Spacer(1, 6 * mm))

    def _draw_footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont(reg_font, 8)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(14 * mm, 9 * mm, f"ProPolIS — {report_data['department_name']} (Document de uz intern)")
        canvas.drawRightString(page_size[0] - 14 * mm, 9 * mm, f"Pagina {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buf.getvalue()
