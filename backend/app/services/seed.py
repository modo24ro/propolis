from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from app.extensions import db
from app.models.auth import Permission, Role
from app.models.organization import Department, Personnel, PersonnelAvailability, Team
from app.models.scheduling import Shift, ShiftType
from app.models.system import ApplicationSetting
from app.security.rbac import DEFAULT_PERMISSIONS, DEFAULT_ROLES
from app.services.settings_helper import DEFAULT_SETTINGS

DEFAULT_SHIFT_TYPES = [
    {
        "name": "Tură de dimineață",
        "code": "MORNING",
        "color": "#2878D0",
        "default_start_time": "06:00",
        "default_end_time": "14:00",
        "crosses_midnight": False,
        "description": "Interval operativ de dimineață (06:00 – 14:00)",
        "sort_order": 1,
    },
    {
        "name": "Tură de după-amiază",
        "code": "AFTERNOON",
        "color": "#E9A23B",
        "default_start_time": "14:00",
        "default_end_time": "22:00",
        "crosses_midnight": False,
        "description": "Interval operativ de după-amiază (14:00 – 22:00)",
        "sort_order": 2,
    },
    {
        "name": "Tură de noapte",
        "code": "NIGHT",
        "color": "#1E293B",
        "default_start_time": "22:00",
        "default_end_time": "06:00",
        "crosses_midnight": True,
        "description": "Interval operativ de noapte cu traversare miezul nopții (22:00 – 06:00)",
        "sort_order": 3,
    },
    {
        "name": "Tură standard",
        "code": "STANDARD",
        "color": "#16A36A",
        "default_start_time": "08:00",
        "default_end_time": "16:00",
        "crosses_midnight": False,
        "description": "Program administrativ și operativ standard (08:00 – 16:00)",
        "sort_order": 4,
    },
    {
        "name": "Misiune specială",
        "code": "SPECIAL",
        "color": "#DC4545",
        "default_start_time": "09:00",
        "default_end_time": "17:00",
        "crosses_midnight": False,
        "description": "Acțiuni operative, razii, pază obiective sau misiuni speciale",
        "sort_order": 5,
    },
    {
        "name": "Interval personalizat",
        "code": "CUSTOM",
        "color": "#7C3AED",
        "default_start_time": None,
        "default_end_time": None,
        "crosses_midnight": False,
        "description": "Interval orar arbitrar definit manual",
        "sort_order": 6,
    },
]


def seed_rbac_and_defaults() -> dict:
    """Idempotently seed permissions, default roles, shift types, and settings."""
    perm_map: dict[str, Permission] = {}
    for code, name, module, desc in DEFAULT_PERMISSIONS:
        perm = Permission.query.filter_by(code=code).first()
        if not perm:
            perm = Permission(code=code, name=name, module=module, description=desc)
            db.session.add(perm)
            db.session.flush()
        perm_map[code] = perm

    role_map: dict[str, Role] = {}
    for role_cfg in DEFAULT_ROLES:
        role = Role.query.filter_by(slug=role_cfg["slug"]).first()
        if not role:
            role = Role(
                name=role_cfg["name"],
                slug=role_cfg["slug"],
                description=role_cfg["description"],
                is_system=role_cfg["is_system"],
                priority=role_cfg["priority"],
            )
            role.permissions = [perm_map[c] for c in role_cfg["permissions"] if c in perm_map]
            db.session.add(role)
            db.session.flush()
        role_map[role.slug] = role

    for st_cfg in DEFAULT_SHIFT_TYPES:
        st = ShiftType.query.filter_by(code=st_cfg["code"]).first()
        if not st:
            st = ShiftType(**st_cfg)
            db.session.add(st)

    for key, (val, vtype, cat, desc) in DEFAULT_SETTINGS.items():
        row = ApplicationSetting.query.filter_by(key=key).first()
        if not row:
            db.session.add(
                ApplicationSetting(
                    key=key,
                    value=val,
                    value_type=vtype,
                    category=cat,
                    description=desc,
                )
            )

    db.session.flush()
    return {"permissions": perm_map, "roles": role_map}


def seed_demo_data(created_by_id: int | None = None, tz_name: str = "Europe/Bucharest") -> None:
    """Seed realistic synthetic demonstration data inspired by Secția 4 Poliție Iași."""
    if Department.query.count() > 0 or Personnel.query.count() > 0:
        return

    tz = ZoneInfo(tz_name)

    departments_data = [
        ("Ordine Publică și Siguranță Civică", "OP-01", "Comisar șef Popescu Andrei (Demo)", "Etaj 1, Corp A", "Patrulare stradală, intervenții 112 și menținerea ordinii publice."),
        ("Investigații Criminale", "IC-02", "Subcomisar Ionescu Elena (Demo)", "Etaj 2, Corp A", "Cercetare penală, documentare dosare și investigații operative."),
        ("Poliție de Proximitate", "PP-03", "Inspector principal Dumitru Radu (Demo)", "Parter, Corp B", "Relația cu comunitatea, prevenire și mediere locală."),
        ("Dispecerat și Coordonare Operativă", "DC-04", "Agent șef principal Marin Mihai (Demo)", "Parter, Corp A", "Recepție sesizări, monitorizare patrule și dispecerizare."),
    ]
    depts: dict[str, Department] = {}
    for name, code, head, loc, desc in departments_data:
        d = Department(name=name, code=code, head_name=head, location=loc, description=desc, is_active=True)
        db.session.add(d)
        db.session.flush()
        depts[code] = d

    teams_data = [
        ("Echipa Operativă Alpha", "OP-ALPHA", "OP-01", 3, "#2878D0", "Patrulare auto și intervenție rapidă Sector 1 – Tătărași Nord."),
        ("Echipa Operativă Bravo", "OP-BRAVO", "OP-01", 3, "#0D9488", "Patrulare pedestră și siguranță publică Sector 2 – Metalurgie."),
        ("Grupa Investigații 1", "IC-G1", "IC-02", 2, "#6366F1", "Investigații infracțiuni contra patrimoniului și persoanei."),
        ("Compartiment Proximitate", "PP-PROX", "PP-03", 2, "#16A36A", "Polițiști de proximitate arondați zonelor rezidențiale."),
        ("Tura Dispecerat", "DC-DISP", "DC-04", 2, "#D97706", "Asigurare permanență 24/7 în dispeceratul secției."),
    ]
    teams: dict[str, Team] = {}
    for name, code, dcode, min_staff, color, desc in teams_data:
        t = Team(
            name=name,
            code=code,
            department_id=depts[dcode].id,
            min_staff_per_shift=min_staff,
            color=color,
            description=desc,
            is_active=True,
        )
        db.session.add(t)
        db.session.flush()
        teams[code] = t

    personnel_rows = [
        # (first, last, badge, rank, position, dept_code, team_code, phone, email, status, hire_date)
        ("Andrei", "Popescu", "IS-S4-001", "Comisar șef de poliție", "Șef Birou Ordine Publică", "OP-01", "OP-ALPHA", "0740 101 001", "andrei.popescu@demo.local", "active", date(2014, 5, 12)),
        ("Cristian", "Munteanu", "IS-S4-002", "Agent șef principal", "Șef schimb patrulare", "OP-01", "OP-ALPHA", "0740 101 002", "cristian.munteanu@demo.local", "active", date(2016, 9, 1)),
        ("Vlad", "Stanciu", "IS-S4-003", "Agent principal de poliție", "Agent ordine publică", "OP-01", "OP-ALPHA", "0740 101 003", "vlad.stanciu@demo.local", "active", date(2019, 3, 15)),
        ("Ioana", "Gheorghe", "IS-S4-004", "Agent de poliție", "Agent ordine publică", "OP-01", "OP-ALPHA", "0740 101 004", "ioana.gheorghe@demo.local", "active", date(2022, 11, 1)),
        ("Bogdan", "Rusu", "IS-S4-005", "Agent șef de poliție", "Coordonator patrulă", "OP-01", "OP-BRAVO", "0740 101 005", "bogdan.rusu@demo.local", "active", date(2017, 2, 20)),
        ("Alexandru", "Diaconu", "IS-S4-006", "Agent principal de poliție", "Agent intervenție", "OP-01", "OP-BRAVO", "0740 101 006", "alexandru.diaconu@demo.local", "active", date(2020, 7, 1)),
        ("Maria", "Ciobanu", "IS-S4-007", "Agent de poliție", "Agent patrulare", "OP-01", "OP-BRAVO", "0740 101 007", "maria.ciobanu@demo.local", "on_leave", date(2021, 6, 15)),
        ("Ștefan", "Lungu", "IS-S4-008", "Agent de poliție", "Agent patrulare", "OP-01", "OP-BRAVO", "0740 101 008", "stefan.lungu@demo.local", "active", date(2023, 1, 10)),
        ("Elena", "Ionescu", "IS-S4-009", "Subcomisar de poliție", "Ofițer specialist investigații", "IC-02", "IC-G1", "0740 101 009", "elena.ionescu@demo.local", "active", date(2015, 8, 1)),
        ("Gabriel", "Tudor", "IS-S4-010", "Inspector de poliție", "Ofițer investigații criminale", "IC-02", "IC-G1", "0740 101 010", "gabriel.tudor@demo.local", "active", date(2018, 10, 5)),
        ("Raluca", "Nistor", "IS-S4-011", "Subinspector de poliție", "Ofițer cercetare penală", "IC-02", "IC-G1", "0740 101 011", "raluca.nistor@demo.local", "active", date(2022, 7, 15)),
        ("Radu", "Dumitru", "IS-S4-012", "Inspector principal", "Coordonator proximitate", "PP-03", "PP-PROX", "0740 101 012", "radu.dumitru@demo.local", "active", date(2016, 4, 1)),
        ("Anca", "Vasilescu", "IS-S4-013", "Agent șef adjunct", "Polițist de proximitate", "PP-03", "PP-PROX", "0740 101 013", "anca.vasilescu@demo.local", "active", date(2019, 9, 12)),
        ("Florin", "Bălan", "IS-S4-014", "Agent principal de poliție", "Polițist de proximitate", "PP-03", "PP-PROX", "0740 101 014", "florin.balan@demo.local", "temporarily_unavailable", date(2020, 2, 1)),
        ("Mihai", "Marin", "IS-S4-015", "Agent șef principal", "Dispecer șef", "DC-04", "DC-DISP", "0740 101 015", "mihai.marin@demo.local", "active", date(2013, 11, 1)),
        ("Diana", "Călin", "IS-S4-016", "Agent principal de poliție", "Operator dispecerat", "DC-04", "DC-DISP", "0740 101 016", "diana.calin@demo.local", "active", date(2021, 3, 1)),
        ("Cosmin", "Enache", "IS-S4-017", "Agent de poliție", "Operator dispecerat", "DC-04", "DC-DISP", "0740 101 017", "cosmin.enache@demo.local", "active", date(2023, 6, 1)),
        ("Sorin", "Petrescu", "IS-S4-018", "Agent șef de poliție", "Agent logistică (rezervă)", "OP-01", "OP-ALPHA", "0740 101 018", "sorin.petrescu@demo.local", "inactive", date(2012, 1, 15)),
    ]

    officers: list[Personnel] = []
    for row in personnel_rows:
        p = Personnel(
            first_name=row[0],
            last_name=row[1],
            badge_number=row[2],
            rank=row[3],
            position=row[4],
            department_id=depts[row[5]].id,
            team_id=teams[row[6]].id,
            phone=row[7],
            email=row[8],
            employment_status=row[9],
            hire_date=row[10],
            notes="Date demonstrative sintetice.",
        )
        db.session.add(p)
        db.session.flush()
        officers.append(p)

    # Assign team leaders
    teams["OP-ALPHA"].leader_personnel_id = officers[0].id
    teams["OP-BRAVO"].leader_personnel_id = officers[4].id
    teams["IC-G1"].leader_personnel_id = officers[8].id
    teams["PP-PROX"].leader_personnel_id = officers[11].id
    teams["DC-DISP"].leader_personnel_id = officers[14].id

    today = datetime.now(tz).date()
    month_start = today.replace(day=1)
    week_start = today - timedelta(days=today.weekday())

    # Track unavailable (non-available, non-rejected) dates per officer so seeded shifts stay conflict-free
    unavailable_days: set[tuple[int, date]] = set()
    availabilities_to_add: list[PersonnelAvailability] = []

    def _register_availability(
        officer: Personnel,
        av_type: str,
        s_date: date,
        e_date: date,
        reason: str,
        status: str = "approved",
    ) -> None:
        if e_date < s_date:
            return
        availabilities_to_add.append(
            PersonnelAvailability(
                personnel_id=officer.id,
                availability_type=av_type,
                start_date=s_date,
                end_date=e_date,
                status=status,
                reason=reason,
                created_by_id=created_by_id,
            )
        )
        if status != "rejected" and av_type != "available":
            cur = s_date
            while cur <= e_date:
                unavailable_days.add((officer.id, cur))
                cur += timedelta(days=1)

    # 1. Historical availabilities / leaves from earlier in the current month (up to week_start - 1)
    past_cutoff = week_start - timedelta(days=1)
    past_leave_specs = [
        (officers[2], "vacation", 2, 6, "Concediu anual de odihnă efectuat."),
        (officers[5], "medical_leave", 8, 10, "Concediu medical înregistrat (certificat CM)."),
        (officers[9], "training", 9, 11, "Stagiu de perfecționare procedură penală."),
        (officers[15], "unavailable", 11, 12, "Zile libere recuperate conform graficului."),
        (officers[4], "detached", 14, 16, "Detașare temporară sprijin misiune IPJ Iași."),
        (officers[10], "parental_leave", 16, 20, "Concediu maternal / paternal aprobat."),
        (officers[12], "vacation", 19, 23, "Concediu de odihnă planificat."),
        (officers[1], "training", 22, 23, "Instruire tactică și conducere defensivă."),
        (officers[16], "medical_leave", 24, 25, "Concediu medical de scurtă durată."),
    ]
    for off, av_type, start_day, end_day, reason in past_leave_specs:
        s_d = month_start + timedelta(days=start_day - 1)
        e_d = min(month_start + timedelta(days=end_day - 1), past_cutoff)
        if s_d <= past_cutoff and e_d >= s_d:
            _register_availability(off, av_type, s_d, e_d, reason, status="approved")

    # 2. Current & upcoming availabilities
    _register_availability(
        officers[6],
        "vacation",
        week_start,
        week_start + timedelta(days=6),
        "Concediu anual de odihnă aprobat.",
        status="approved",
    )
    _register_availability(
        officers[13],
        "medical_leave",
        today - timedelta(days=1),
        today + timedelta(days=4),
        "Concediu medical înregistrat.",
        status="approved",
    )
    _register_availability(
        officers[3],
        "training",
        week_start + timedelta(days=9),
        week_start + timedelta(days=11),
        "Curs perfecționare tactică polițienească.",
        status="pending",
    )

    db.session.add_all(availabilities_to_add)

    st_map = {st.code: st for st in ShiftType.query.all()}

    def _add_shift_on_date(
        officer: Personnel | None,
        team_code: str,
        st_code: str,
        s_date: date,
        start_hm: str,
        end_hm: str,
        loc: str,
        status: str = "published",
        notes: str = "",
    ) -> None:
        if officer is not None and (officer.id, s_date) in unavailable_days:
            return
        sh, sm = map(int, start_hm.split(":"))
        eh, em = map(int, end_hm.split(":"))
        start_local = datetime.combine(s_date, time(sh, sm), tzinfo=tz)
        end_date = s_date + timedelta(days=1) if (eh, em) <= (sh, sm) else s_date
        end_local = datetime.combine(end_date, time(eh, em), tzinfo=tz)
        dur = int((end_local - start_local).total_seconds() // 60)
        team_obj = teams[team_code]
        db.session.add(
            Shift(
                personnel_id=officer.id if officer else None,
                team_id=team_obj.id,
                department_id=team_obj.department_id,
                shift_type_id=st_map[st_code].id,
                shift_date=s_date,
                start_datetime=start_local.astimezone(timezone.utc),
                end_datetime=end_local.astimezone(timezone.utc),
                duration_minutes=dur,
                location=loc,
                notes=notes,
                status=status,
                created_by_id=created_by_id,
                updated_by_id=created_by_id,
            )
        )

    def _seed_day_schedule(s_date: date, is_past: bool) -> None:
        dow = s_date.weekday()
        # OP-ALPHA: rotating morning/afternoon (max 5 days / 40h per officer) + night every 2nd night
        if dow < 5:
            _add_shift_on_date(officers[1], "OP-ALPHA", "MORNING", s_date, "06:00", "14:00", "Sector 1 – Patrulă Auto 01")
            _add_shift_on_date(officers[2], "OP-ALPHA", "AFTERNOON", s_date, "14:00", "22:00", "Sector 1 – Patrulă Auto 02")
        else:
            _add_shift_on_date(officers[0], "OP-ALPHA", "MORNING", s_date, "06:00", "14:00", "Sector 1 – Patrulă Auto 01")
        if dow in (0, 2, 4, 6):
            _add_shift_on_date(officers[3], "OP-ALPHA", "NIGHT", s_date, "22:00", "06:00", "Sector 1 – Patrulă Noapte")

        # OP-BRAVO
        if dow < 5:
            _add_shift_on_date(officers[4], "OP-BRAVO", "MORNING", s_date, "06:00", "14:00", "Sector 2 – Metalurgie")
            _add_shift_on_date(officers[5], "OP-BRAVO", "AFTERNOON", s_date, "14:00", "22:00", "Sector 2 – Piața Chirilă")
        if is_past and dow in (5, 6):
            _add_shift_on_date(officers[6], "OP-BRAVO", "MORNING", s_date, "06:00", "14:00", "Sector 2 – Metalurgie")
        elif is_past and dow in (1, 3):
            _add_shift_on_date(officers[6], "OP-BRAVO", "AFTERNOON", s_date, "14:00", "22:00", "Sector 2 – Patrulă Pedestră")
        if dow in (1, 3, 5):
            _add_shift_on_date(officers[7], "OP-BRAVO", "NIGHT", s_date, "22:00", "06:00", "Sector 2 – Intervenție 112")

        # Investigations & Proximity Mon-Fri
        if dow < 5:
            _add_shift_on_date(officers[8], "IC-G1", "STANDARD", s_date, "08:00", "16:00", "Birou Investigații Et. 2")
            _add_shift_on_date(officers[9], "IC-G1", "STANDARD", s_date, "08:00", "16:00", "Birou Investigații Et. 2")
            _add_shift_on_date(officers[10], "IC-G1", "STANDARD", s_date, "08:00", "16:00", "Birou Cercetare Penală")
            _add_shift_on_date(officers[11], "PP-PROX", "STANDARD", s_date, "08:00", "16:00", "Zona Proximitate Nord")
            _add_shift_on_date(officers[12], "PP-PROX", "STANDARD", s_date, "09:00", "17:00", "Zona Proximitate Sud")
            if is_past:
                _add_shift_on_date(officers[13], "PP-PROX", "STANDARD", s_date, "08:00", "16:00", "Zona Proximitate Est")

        # Dispatch coverage (5 days each + rotating night)
        if dow < 5:
            _add_shift_on_date(officers[14], "DC-DISP", "MORNING", s_date, "06:00", "14:00", "Dispecerat Central Secția 4")
            _add_shift_on_date(officers[15], "DC-DISP", "AFTERNOON", s_date, "14:00", "22:00", "Dispecerat Central Secția 4")
        if dow in (0, 2, 4, 6):
            _add_shift_on_date(officers[16], "DC-DISP", "NIGHT", s_date, "22:00", "06:00", "Dispecerat Central Secția 4")

        # Periodic special operational missions earlier in the month
        if is_past and dow == 2 and s_date.day <= 21:
            _add_shift_on_date(
                officers[0],
                "OP-ALPHA",
                "SPECIAL",
                s_date,
                "10:00",
                "14:00",
                "Acțiune preventivă – Zonă Comercială",
                status="published",
                notes="Acțiune operativă finalizată conform planului lunar.",
            )

    # Seed historical days from 1st of the current month up to the day before week_start
    cur_date = month_start
    while cur_date < week_start:
        _seed_day_schedule(cur_date, is_past=True)
        cur_date += timedelta(days=1)

    # Seed current week operational schedule across 7 days
    for d in range(7):
        _seed_day_schedule(week_start + timedelta(days=d), is_past=False)

    # Add 2 unassigned open shifts & 1 special assignment for current-week operational visibility
    _add_shift_on_date(
        None,
        "OP-ALPHA",
        "SPECIAL",
        today,
        "18:00",
        "23:00",
        "Misiune Specială – Zonă Stadion",
        status="draft",
        notes="Necesită alocare agent disponibil.",
    )
    _add_shift_on_date(
        None,
        "DC-DISP",
        "NIGHT",
        week_start + timedelta(days=min(6, today.weekday() + 1)),
        "22:00",
        "06:00",
        "Dispecerat Central Secția 4",
        status="draft",
        notes="Tură nealocată pentru acoperire noapte.",
    )
    _add_shift_on_date(
        officers[0],
        "OP-ALPHA",
        "SPECIAL",
        week_start + timedelta(days=min(4, today.weekday())),
        "10:00",
        "14:00",
        "Coordonare operațională teren",
        status="published",
        notes="Verificare dispozitiv de ordine publică.",
    )

    db.session.flush()
