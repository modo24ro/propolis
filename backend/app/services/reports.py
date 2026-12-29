import csv
import io
import math
import os
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from xml.sax.saxutils import escape

from app.models.organization import Department, Personnel, PersonnelAvailability, Team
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


def _weekend_minutes_for_shift(shift: Shift, tz_name: str) -> int:
    zone = ZoneInfo(tz_name)
    start = shift.start_datetime
    end = shift.end_datetime
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    cursor = start.astimezone(timezone.utc)
    end_utc = end.astimezone(timezone.utc)
    weekend_seconds = 0.0
    while cursor < end_utc:
        local_cursor = cursor.astimezone(zone)
        next_day_local = datetime.combine(local_cursor.date() + timedelta(days=1), time.min, tzinfo=zone)
        segment_end = min(end_utc, next_day_local.astimezone(timezone.utc))
        if local_cursor.weekday() >= 5:
            weekend_seconds += (segment_end - cursor).total_seconds()
        cursor = segment_end
    return int(round(weekend_seconds / 60))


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


def export_personnel_schedule_pdf(
    start_date: date,
    end_date: date,
    department_id: int | None = None,
    team_id: int | None = None,
    personnel_id: int | None = None,
) -> bytes:
    """Export shift schedules with a new section starting on a page per officer."""
    if end_date < start_date:
        raise ValueError("Data de sfârșit trebuie să fie după data de început.")

    people_query = Personnel.query
    if department_id:
        people_query = people_query.filter(Personnel.department_id == department_id)
    if team_id:
        people_query = people_query.filter(Personnel.team_id == team_id)
    if personnel_id:
        people_query = people_query.filter(Personnel.id == personnel_id)
    people = people_query.order_by(Personnel.last_name.asc(), Personnel.first_name.asc()).all()
    if not people:
        raise ValueError("Nu există polițiști pentru filtrele selectate.")

    person_ids = [person.id for person in people]
    shifts = (
        Shift.query.filter(
            Shift.personnel_id.in_(person_ids),
            Shift.status != "cancelled",
            Shift.shift_date >= start_date,
            Shift.shift_date <= end_date,
        )
        .order_by(Shift.personnel_id.asc(), Shift.shift_date.asc(), Shift.start_datetime.asc())
        .all()
    )
    shifts_by_person: dict[int, list[Shift]] = {person_id: [] for person_id in person_ids}
    for shift in shifts:
        if shift.personnel_id in shifts_by_person:
            shifts_by_person[shift.personnel_id].append(shift)

    reg_font, bold_font = _register_unicode_fonts()
    tz_name = get_setting("timezone", "Europe/Bucharest")
    dept_name = get_setting("department_name", "Secția 4 Poliție Iași")
    app_name = get_setting("app_name", "ProPolIS")
    generated_at = datetime.now(ZoneInfo(tz_name)).strftime("%d.%m.%Y %H:%M")
    page_size = landscape(A4)
    margin = 12 * mm
    out = io.BytesIO()
    doc = SimpleDocTemplate(
        out,
        pagesize=page_size,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=13 * mm,
        bottomMargin=14 * mm,
        title=f"Program ture personal {_fmt_date(start_date)} - {_fmt_date(end_date)}",
        author=dept_name,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PersonnelScheduleTitle",
        parent=styles["Heading1"],
        fontName=bold_font,
        fontSize=15,
        leading=19,
        textColor=colors.HexColor("#101C2C"),
        spaceAfter=2 * mm,
    )
    person_style = ParagraphStyle(
        "PersonnelSchedulePerson",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#24364B"),
        spaceAfter=1 * mm,
    )
    meta_style = ParagraphStyle(
        "PersonnelScheduleMeta",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#475569"),
        spaceAfter=3 * mm,
    )
    cell_style = ParagraphStyle(
        "PersonnelScheduleCell",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=7.5,
        leading=9,
        textColor=colors.HexColor("#101C2C"),
    )
    head_style = ParagraphStyle(
        "PersonnelScheduleHead",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=7.5,
        leading=9,
        textColor=colors.white,
    )
    small_style = ParagraphStyle(
        "PersonnelScheduleSummary",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#101C2C"),
    )

    story = []
    avail_width = page_size[0] - 2 * margin
    col_widths = [24 * mm, 31 * mm, 17 * mm, 47 * mm, 40 * mm, 74 * mm, 24 * mm]
    # Keep the table within the printable area if the paper size or margins change.
    width_total = sum(col_widths)
    if width_total > avail_width:
        scale = avail_width / width_total
        col_widths = [width * scale for width in col_widths]

    for index, person in enumerate(people):
        if index:
            story.append(PageBreak())

        person_shifts = shifts_by_person[person.id]
        total_minutes = sum(shift.duration_minutes for shift in person_shifts)
        night_count = sum(
            1
            for shift in person_shifts
            if shift.shift_type and (shift.shift_type.code == "NIGHT" or shift.shift_type.crosses_midnight)
        )
        department = person.department.name if person.department else dept_name
        team = person.team.name if person.team else "Fără echipă"

        story.append(Paragraph(escape(department), meta_style))
        story.append(Paragraph("Programul turelor", title_style))
        story.append(Paragraph(escape(person.full_name), person_style))
        story.append(
            Paragraph(
                f"Matricolă: <b>{escape(person.badge_number or '—')}</b>"
                f" &nbsp;|&nbsp; Grad: <b>{escape(person.rank or '—')}</b>"
                f" &nbsp;|&nbsp; Funcție: <b>{escape(person.position or '—')}</b>"
                f" &nbsp;|&nbsp; Echipă: <b>{escape(team)}</b>",
                meta_style,
            )
        )
        story.append(
            Paragraph(
                f"Perioadă: <b>{_fmt_date(start_date)} – {_fmt_date(end_date)}</b>"
                f" &nbsp;|&nbsp; Generat la: <b>{generated_at}</b>",
                meta_style,
            )
        )

        summary = Table(
            [[
                Paragraph(f"Ture planificate: <b>{len(person_shifts)}</b>", small_style),
                Paragraph(f"Total ore: <b>{total_minutes / 60:.1f} h</b>", small_style),
                Paragraph(f"Ture de noapte: <b>{night_count}</b>", small_style),
            ]],
            colWidths=[avail_width / 3] * 3,
        )
        summary.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F5F8")),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.extend([summary, Spacer(1, 4 * mm)])

        table_data = [[
            Paragraph(label, head_style)
            for label in ("Data", "Interval", "Ore", "Tip tură", "Echipă", "Locație / sector", "Status")
        ]]
        for shift in person_shifts:
            shift_data = shift.to_dict(tz_name=tz_name)
            interval = f"{shift_data['start_time']} – {shift_data['end_time']}"
            if shift_data["crosses_midnight"]:
                interval += " (+1 zi)"
            values = [
                _fmt_date(shift.shift_date),
                interval,
                f"{shift.duration_minutes / 60:.1f} h",
                shift.shift_type.name if shift.shift_type else "—",
                shift.team.name if shift.team else "Fără echipă",
                shift.location or "—",
                STATUS_LABELS.get(shift.status, shift.status),
            ]
            table_data.append([Paragraph(escape(str(value)), cell_style) for value in values])

        if not person_shifts:
            table_data.append(
                [Paragraph("Nu există ture planificate pentru perioada selectată.", cell_style)]
                + [""] * 6
            )

        shifts_table = Table(table_data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
        shifts_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#101C2C")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F3F5F8")]),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(shifts_table)

    def _draw_footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont(reg_font, 7.5)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(margin, 8 * mm, f"{app_name} — {dept_name} (Document de uz intern)")
        canvas.drawRightString(page_size[0] - margin, 8 * mm, f"Pagina {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return out.getvalue()


def export_monthly_roster_pdf(
    start_date: date,
    end_date: date,
    department_id: int | None = None,
    team_id: int | None = None,
    column_preferences: dict | None = None,
) -> bytes:
    """Export a compact, landscape monthly roster with daily shift counts."""
    if end_date < start_date:
        raise ValueError("Data de sfârșit trebuie să fie după data de început.")
    if start_date.year != end_date.year or start_date.month != end_date.month:
        raise ValueError("Graficul lunar trebuie să acopere o singură lună.")
    tz_name = get_setting("timezone", "Europe/Bucharest")
    roster_code_aliases = {"MORNING": "S1", "AFTERNOON": "S2", "NIGHT": "S3"}
    valid_column_ids = {"rank", "s1", "s2", "s3", "norm", "planned", "weekend"}
    valid_metrics = {
        "plannedHours", "normHours", "weekendHours", "weekdayHours", "balanceHours",
        "shiftCount", "s1", "s2", "s3", "coDays", "cmDays", "cpDays",
    }
    valid_operators = {"+", "-", "*", "/"}
    default_column_preferences = {
        "visibleColumnIds": ["s1", "s2", "s3", "norm", "planned", "weekend"],
        "customColumns": [],
    }
    if column_preferences is None:
        column_preferences = default_column_preferences
    if not isinstance(column_preferences, dict):
        raise ValueError("Configurația coloanelor nu este validă.")
    requested_visible = column_preferences.get("visibleColumnIds", default_column_preferences["visibleColumnIds"])
    requested_custom = column_preferences.get("customColumns", [])
    if not isinstance(requested_visible, list) or not isinstance(requested_custom, list):
        raise ValueError("Configurația coloanelor nu este validă.")
    if any(not isinstance(column_id, str) or column_id not in valid_column_ids for column_id in requested_visible):
        raise ValueError("Configurația conține o coloană necunoscută.")
    if len(requested_custom) > 8:
        raise ValueError("Poți exporta cel mult 8 coloane personalizate în același PDF.")
    visible_column_ids = [
        column_id
        for column_id in ("rank", "s1", "s2", "s3", "norm", "planned", "weekend")
        if column_id in set(requested_visible)
    ]
    custom_columns: list[dict[str, str]] = []
    for column in requested_custom:
        if not isinstance(column, dict):
            raise ValueError("Definiția unei coloane personalizate nu este validă.")
        name = column.get("name")
        left_metric = column.get("leftMetric")
        operator = column.get("operator")
        right_metric = column.get("rightMetric")
        if (
            not isinstance(name, str) or not name.strip() or len(name) > 40
            or not isinstance(left_metric, str) or left_metric not in valid_metrics
            or not isinstance(operator, str) or operator not in valid_operators
            or not isinstance(right_metric, str) or right_metric not in valid_metrics
        ):
            raise ValueError("Definiția unei coloane personalizate nu este validă.")
        custom_columns.append({
            "name": name.strip(),
            "leftMetric": left_metric,
            "operator": operator,
            "rightMetric": right_metric,
        })

    people_query = Personnel.query.filter(Personnel.employment_status != "inactive")
    if department_id:
        people_query = people_query.filter(Personnel.department_id == department_id)
    if team_id:
        people_query = people_query.filter(Personnel.team_id == team_id)
    people = people_query.order_by(Personnel.last_name.asc(), Personnel.first_name.asc()).all()
    if not people:
        raise ValueError("Nu există angajați activi pentru filtrele selectate.")

    shift_types = ShiftType.query.filter_by(is_active=True).order_by(ShiftType.sort_order.asc(), ShiftType.name.asc()).all()
    person_ids = [person.id for person in people]
    shifts_query = Shift.query.filter(
        Shift.shift_date >= start_date,
        Shift.shift_date <= end_date,
        Shift.status != "cancelled",
    )
    if department_id:
        shifts_query = shifts_query.filter(Shift.department_id == department_id)
    if team_id:
        shifts_query = shifts_query.filter(Shift.team_id == team_id)
    shifts = shifts_query.order_by(Shift.shift_date.asc(), Shift.start_datetime.asc()).all()
    allowed_person_ids = set(person_ids)
    shifts_by_person_day: dict[tuple[int, date], list[Shift]] = {}
    counts_by_type_day: dict[tuple[int, date], int] = {}
    planned_minutes_by_person: dict[int, int] = {person_id: 0 for person_id in person_ids}
    weekend_minutes_by_person: dict[int, int] = {person_id: 0 for person_id in person_ids}
    shift_totals_by_person: dict[int, dict[str, int]] = {
        person_id: {"S1": 0, "S2": 0, "S3": 0} for person_id in person_ids
    }
    daily_total: dict[date, int] = {}
    for shift in shifts:
        if shift.shift_date < start_date or shift.shift_date > end_date:
            continue
        daily_total[shift.shift_date] = daily_total.get(shift.shift_date, 0) + 1
        counts_by_type_day[(shift.shift_type_id, shift.shift_date)] = counts_by_type_day.get(
            (shift.shift_type_id, shift.shift_date), 0
        ) + 1
        if shift.personnel_id in allowed_person_ids:
            key = (shift.personnel_id, shift.shift_date)
            shifts_by_person_day.setdefault(key, []).append(shift)
            planned_minutes_by_person[shift.personnel_id] += shift.duration_minutes
            weekend_minutes_by_person[shift.personnel_id] += _weekend_minutes_for_shift(shift, tz_name)
            code = (shift.shift_type.code if shift.shift_type else "").upper()
            roster_code = roster_code_aliases.get(code, code)
            if roster_code in shift_totals_by_person[shift.personnel_id]:
                shift_totals_by_person[shift.personnel_id][roster_code] += 1

    dates: list[date] = []
    cur = start_date
    while cur <= end_date:
        dates.append(cur)
        cur += timedelta(days=1)
    business_days = sum(1 for day in dates if day.weekday() < 5)
    norm_hours = business_days * 8
    leave_rows = PersonnelAvailability.query.filter(
        PersonnelAvailability.personnel_id.in_(person_ids),
        PersonnelAvailability.status.in_(("approved", "pending")),
        PersonnelAvailability.availability_type.in_(("vacation", "medical_leave", "parental_leave")),
        PersonnelAvailability.start_date <= end_date,
        PersonnelAvailability.end_date >= start_date,
    ).all()
    leave_weekdays_by_person: dict[int, set[date]] = {}
    leave_codes_by_person_day: dict[tuple[int, date], set[str]] = {}
    leave_people_by_code_day: dict[tuple[str, date], set[int]] = {}
    code_by_leave_type = {"vacation": "CO", "medical_leave": "CM", "parental_leave": "CP"}
    for availability in leave_rows:
        for day in dates:
            if not (availability.start_date <= day <= availability.end_date):
                continue
            leave_code = code_by_leave_type[availability.availability_type]
            leave_codes_by_person_day.setdefault((availability.personnel_id, day), set()).add(leave_code)
            leave_people_by_code_day.setdefault((leave_code, day), set()).add(availability.personnel_id)
            if availability.status == "approved" and day.weekday() < 5:
                leave_weekdays_by_person.setdefault(availability.personnel_id, set()).add(day)
    norm_hours_by_person = {
        person_id: max(0, norm_hours - len(leave_weekdays_by_person.get(person_id, set())) * 8)
        for person_id in person_ids
    }
    person_metrics: dict[int, dict[str, float]] = {}
    for person_id in person_ids:
        planned_hours = planned_minutes_by_person[person_id] / 60
        weekend_hours = weekend_minutes_by_person[person_id] / 60
        leave_days = {
            code: sum(1 for day in dates if code in leave_codes_by_person_day.get((person_id, day), set()))
            for code in ("CO", "CM", "CP")
        }
        person_metrics[person_id] = {
            "plannedHours": planned_hours,
            "normHours": float(norm_hours_by_person[person_id]),
            "weekendHours": weekend_hours,
            "weekdayHours": planned_hours - weekend_hours,
            "balanceHours": planned_hours - norm_hours_by_person[person_id],
            "shiftCount": float(sum(len(shifts_by_person_day.get((person_id, day), [])) for day in dates)),
            "s1": float(shift_totals_by_person[person_id]["S1"]),
            "s2": float(shift_totals_by_person[person_id]["S2"]),
            "s3": float(shift_totals_by_person[person_id]["S3"]),
            "coDays": float(leave_days["CO"]),
            "cmDays": float(leave_days["CM"]),
            "cpDays": float(leave_days["CP"]),
        }

    total_metrics = {
        metric: sum(values[metric] for values in person_metrics.values())
        for metric in valid_metrics
    }

    def evaluate_custom_column(column: dict[str, str], metrics: dict[str, float]) -> float:
        left = metrics[column["leftMetric"]]
        right = metrics[column["rightMetric"]]
        operator = column["operator"]
        value = left + right if operator == "+" else left - right if operator == "-" else left * right if operator == "*" else (left / right if right else 0)
        return value if math.isfinite(value) else 0

    def format_metric(value: float) -> str:
        return str(int(value)) if value.is_integer() else f"{value:.1f}"

    reg_font, bold_font = _register_unicode_fonts()
    dept_name = get_setting("department_name", "ProPolIS")
    month_names_ro = (
        "ianuarie", "februarie", "martie", "aprilie", "mai", "iunie",
        "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie",
    )
    month_label = f"{month_names_ro[start_date.month - 1]} {start_date.year}"
    page_size = landscape(A3)
    margin = 6 * mm
    out = io.BytesIO()
    doc = SimpleDocTemplate(
        out,
        pagesize=page_size,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=8 * mm,
        bottomMargin=10 * mm,
        title=f"Grafic lunar de serviciu — {month_label}",
        author=dept_name,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "MonthlyRosterTitle",
        parent=styles["Heading1"],
        fontName=bold_font,
        fontSize=11,
        leading=13,
        alignment=1,
        textColor=colors.HexColor("#101C2C"),
        spaceAfter=1 * mm,
    )
    subtitle_style = ParagraphStyle(
        "MonthlyRosterSubtitle",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=7,
        leading=9,
        alignment=1,
        textColor=colors.HexColor("#475569"),
        spaceAfter=2 * mm,
    )
    header_style = ParagraphStyle(
        "MonthlyRosterHeader",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=5.5,
        leading=6.4,
        alignment=1,
        textColor=colors.white,
    )
    cell_style = ParagraphStyle(
        "MonthlyRosterCell",
        parent=styles["Normal"],
        fontName=reg_font,
        fontSize=5.5,
        leading=6.4,
        textColor=colors.HexColor("#101C2C"),
    )
    name_style = ParagraphStyle(
        "MonthlyRosterName",
        parent=cell_style,
        fontName=bold_font,
        fontSize=5.8,
    )
    day_style = ParagraphStyle(
        "MonthlyRosterDay",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=5.2,
        leading=6,
        alignment=1,
        textColor=colors.HexColor("#101C2C"),
    )
    total_style = ParagraphStyle(
        "MonthlyRosterTotal",
        parent=styles["Normal"],
        fontName=bold_font,
        fontSize=5.6,
        leading=6.4,
        alignment=1,
        textColor=colors.HexColor("#101C2C"),
    )

    day_names = ("Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du")
    summary_labels = {
        "s1": "Total<br/>S1",
        "s2": "Total<br/>S2",
        "s3": "Total<br/>S3",
        "norm": "Normă<br/>ore",
        "planned": "Planificate /<br/>total lună",
        "weekend": "Weekend /<br/>total lună",
    }
    summary_column_ids = [column_id for column_id in visible_column_ids if column_id != "rank"]
    identity_column_count = 3 if "rank" in visible_column_ids else 2

    def summary_value(column_id: str, metrics: dict[str, float]) -> str:
        if column_id == "s1":
            return format_metric(metrics["s1"])
        if column_id == "s2":
            return format_metric(metrics["s2"])
        if column_id == "s3":
            return format_metric(metrics["s3"])
        if column_id == "norm":
            return format_metric(metrics["normHours"])
        if column_id == "planned":
            return f"{metrics['plannedHours']:.1f} / {metrics['normHours']:.1f}"
        return f"{metrics['weekendHours']:.1f} / {metrics['normHours']:.1f}"

    table_data: list[list[object]] = [[
        Paragraph("Nr.", header_style),
        Paragraph("Nume și prenume", header_style),
        *([Paragraph("Grad / funcție", header_style)] if "rank" in visible_column_ids else []),
        *[Paragraph(f"{day_names[day.weekday()]}<br/>{day.day}", header_style) for day in dates],
        *[Paragraph(summary_labels[column_id], header_style) for column_id in summary_column_ids],
        *[Paragraph(escape(column["name"]), header_style) for column in custom_columns],
    ]]

    for index, person in enumerate(people, start=1):
        row: list[object] = [
            Paragraph(str(index), day_style),
            Paragraph(escape(person.full_name or "—"), name_style),
        ]
        if "rank" in visible_column_ids:
            row.append(Paragraph(escape(person.rank or person.position or "—"), cell_style))
        for day in dates:
            cell_shifts = shifts_by_person_day.get((person.id, day), [])
            cell_codes = []
            if cell_shifts:
                for shift in cell_shifts:
                    shift_type = shift.shift_type
                    code = (shift_type.code if shift_type else "TURĂ").upper()
                    known = {**roster_code_aliases, "STANDARD": "STD", "SPECIAL": "SP", "CUSTOM": "C"}
                    cell_codes.append(known.get(code, code[:4]))
            cell_codes.extend(sorted(leave_codes_by_person_day.get((person.id, day), set())))
            if not cell_codes:
                row.append(Paragraph("", day_style))
                continue
            row.append(Paragraph("<br/>".join(escape(code) for code in cell_codes), day_style))
        metrics = person_metrics[person.id]
        row.extend(Paragraph(summary_value(column_id, metrics), total_style) for column_id in summary_column_ids)
        row.extend(
            Paragraph(format_metric(evaluate_custom_column(column, metrics)), total_style)
            for column in custom_columns
        )
        table_data.append(row)

    for shift_type in shift_types:
        display_code = roster_code_aliases.get(shift_type.code.upper(), shift_type.code.upper())
        row = [
            Paragraph("", day_style),
            Paragraph(f"Schimbul {escape(shift_type.name)} ({escape(display_code)})", cell_style),
        ]
        if "rank" in visible_column_ids:
            row.append(Paragraph("", cell_style))
        for day in dates:
            count = counts_by_type_day.get((shift_type.id, day), 0)
            row.append(Paragraph(str(count) if count else "", day_style))
        row.extend([Paragraph("", day_style) for _ in range(len(summary_column_ids) + len(custom_columns))])
        table_data.append(row)

    for leave_code, leave_name in (("CO", "Concediu de odihnă"), ("CM", "Concediu medical"), ("CP", "Concediu parental")):
        row = [
            Paragraph("", day_style),
            Paragraph(f"{escape(leave_name)} ({leave_code})", cell_style),
        ]
        if "rank" in visible_column_ids:
            row.append(Paragraph("", cell_style))
        for day in dates:
            people_on_leave = leave_people_by_code_day.get((leave_code, day), set())
            row.append(Paragraph(str(len(people_on_leave)) if people_on_leave else "0", day_style))
        row.extend([Paragraph("", day_style) for _ in range(len(summary_column_ids) + len(custom_columns))])
        table_data.append(row)

    total_row = [
        Paragraph("", day_style),
        Paragraph("Total lunar", total_style),
    ]
    if "rank" in visible_column_ids:
        total_row.append(Paragraph("", day_style))
    total_row.extend(Paragraph(str(daily_total.get(day, 0)), total_style) for day in dates)
    total_row.extend(Paragraph(summary_value(column_id, total_metrics), total_style) for column_id in summary_column_ids)
    total_row.extend(
        Paragraph(format_metric(evaluate_custom_column(column, total_metrics)), total_style)
        for column in custom_columns
    )
    table_data.append(total_row)

    avail_width = page_size[0] - 2 * margin
    fixed_widths = [8 * mm, (45 if len(custom_columns) > 4 else 55) * mm]
    if "rank" in visible_column_ids:
        fixed_widths.append(18 * mm)
    summary_widths = {"s1": 9 * mm, "s2": 9 * mm, "s3": 9 * mm, "norm": 12 * mm, "planned": 20 * mm, "weekend": 20 * mm}
    trailing_widths = [summary_widths[column_id] for column_id in summary_column_ids]
    trailing_widths.extend([13 * mm] * len(custom_columns))
    day_width = max(4.5 * mm, (avail_width - sum(fixed_widths) - sum(trailing_widths)) / max(1, len(dates)))
    col_widths = fixed_widths + [day_width] * len(dates) + trailing_widths
    table = Table(table_data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
    day_start_column = identity_column_count
    summary_start_column = identity_column_count + len(dates)
    summary_end_column = summary_start_column + len(summary_column_ids) + len(custom_columns) - 1
    table_style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#24364B")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("BACKGROUND", (0, 1), (-1, len(people)), colors.white),
        ("BACKGROUND", (0, len(people) + 1), (-1, -2), colors.HexColor("#F1F4F7")),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#DCEBFA")),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#AAB5C1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (0, 0), (0, -1), "CENTER"),
        ("ALIGN", (day_start_column, 0), (-1, -1), "CENTER"),
        ("LEFTPADDING", (0, 0), (-1, -1), 1.2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 1.2),
        ("TOPPADDING", (0, 0), (-1, -1), 1.6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6),
    ]
    for offset, column_id in enumerate(summary_column_ids):
        column_index = summary_start_column + offset
        background = "#EEF2F6" if column_id in {"s1", "s2", "s3", "norm"} else "#FFF3D6" if column_id == "planned" else "#DCE7C8"
        table_style.append(("BACKGROUND", (column_index, 1), (column_index, -1), colors.HexColor(background)))
    if custom_columns:
        table_style.append(("BACKGROUND", (summary_start_column + len(summary_column_ids), 1), (summary_end_column, -1), colors.HexColor("#F1EAFE")))
    for day_index, day in enumerate(dates):
        if day.weekday() >= 5:
            column_index = day_start_column + day_index
            table_style.extend([
                ("BACKGROUND", (column_index, 1), (column_index, -1), colors.HexColor("#C5D88F")),
                ("BACKGROUND", (column_index, 0), (column_index, 0), colors.HexColor("#8FAA48")),
                ("TEXTCOLOR", (column_index, 0), (column_index, 0), colors.HexColor("#17220C")),
            ])
    table.setStyle(TableStyle(table_style))

    weekday_label = f"Normă: 8 ore × {business_days} zile lucrătoare, minus zilele aprobate CO / CM / CP"
    legend = " · ".join(f"{roster_code_aliases.get(st.code.upper(), st.code.upper())}: {st.name}" for st in shift_types)
    story = [
        Paragraph("GRAFICUL LUNAR DE SERVICIU", title_style),
        Paragraph(f"{escape(dept_name)} · {escape(month_label)}", subtitle_style),
        table,
        Spacer(1, 2 * mm),
        Paragraph(escape(weekday_label + " · Orele planificate sunt calculate din durata turelor salvate."), subtitle_style),
        Paragraph(escape(legend), ParagraphStyle("MonthlyRosterLegend", parent=subtitle_style, fontSize=5.8, leading=7, spaceAfter=0)),
    ]

    def draw_footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont(reg_font, 5.8)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawRightString(page_size[0] - margin, 4 * mm, f"Generat în ProPolIS · Pagina {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=draw_footer, onLaterPages=draw_footer)
    return out.getvalue()
