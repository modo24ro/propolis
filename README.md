# Police Staff Manager

**Enterprise Police Personnel Management & Shift Scheduling System**  
Inspirat de structura operațională a unei secții de poliție din România (*Secția 4 Poliție Iași*).

---

## Prezentare Generală

**Police Staff Manager** este o aplicație web enterprise, 100% responsive (desktop, laptop, tabletă, telefoane iOS/Android și dispozitive pliabile precum Samsung Galaxy Z Fold în ambele moduri), destinată administrării personalului de poliție, controlului accesului bazat pe roluri (RBAC), planificării operative a turelor și raportării oficiale.

- **Limbă interfață:** Română (cu suport i18n pregătit și comutabil pentru Engleză)
- **Fus orar implicit:** `Europe/Bucharest`
- **Format dată / oră:** `DD.MM.YYYY` / format `24h`

---

## Arhitectură și Tehnologii

```text
├── backend/              # Flask REST API, SQLAlchemy 2, Alembic Migrations, Gunicorn
├── frontend/             # React 18, TypeScript, Vite, Tailwind CSS, FullCalendar, Recharts
├── nginx/                # Reverse proxy, security headers, gzip, HTTPS/TLS template
├── postgres/             # Inițializare PostgreSQL și scripturi backup/restore
├── docker-compose.yml    # Orchestrare Docker Compose v2 (Postgres, Redis, Backend, Frontend, Nginx)
└── .env.example          # Variabile de configurare mediu
```

### Module Funcționale
1. **Setup Wizard Inițial** — Activ exclusiv înainte de crearea primului Super Administrator; blocat permanent ulterior (`403 Forbidden`).
2. **Autentificare & Sesiuni** — Cookie-uri HttpOnly JWT + protecție CSRF (double-submit `X-CSRF-TOKEN`), Argon2id hashing, limitare rate login (Flask-Limiter + Redis), blocare temporară după încercări eșuate, gestionare sesiuni active și istoric autentificări.
3. **RBAC Granular** — 5 roluri implicite (*Super Administrator*, *Administrator*, *Supervisor / Coordinator*, *Operator*, *Viewer*) + roluri personalizate, matrice permisiuni pe module și validare strictă pe backend.
4. **Personal & Profile Modulare** — Evidență completă, fotografii profil, căutare, filtre, acțiuni bulk, import/export CSV UTF-8.
5. **Motor Planificare Ture** — 5 vizualizări calendar (*Zilnic*, *Săptămânal*, *Lunar*, *Pe Personal*, *Pe Echipe*), intervale arbitrare, suport ture peste miezul nopții (`22:00 – 06:00`), drag & drop, redimensionare, copiere tură, duplicare zi/săptămână, panou alocare rapidă.
6. **Detectare Automată Conflicte** — Blocare strictă suprapuneri de ture și personal inactiv; avertismente pentru odihnă insuficientă, depășire durată tură / limită săptămânală, indisponibilitate și sub-acoperire echipe; suprascriere exclusiv cu confirmare explicită, motiv obligatoriu și înregistrare în Jurnalul de Audit.
7. **Rapoarte și Export** — 8 tipuri de rapoarte operaționale cu export **PDF** (diacritice românești Unicode), **Excel (.xlsx)**, **CSV** și **vizualizare tipăribilă**.
8. **Notificări & Jurnal Audit Imutabil** — Alerte interne în timp real și jurnal complet (valoare anterioară vs. valoare nouă, IP, timestamp).

---

## Pornire Rapidă cu Docker Compose v2

### 1. Configurare variabile de mediu (recomandat pentru producție)

```bash
cp .env.example .env
```

Editați `.env` și înlocuiți cheile `SECRET_KEY`, `JWT_SECRET_KEY` și `POSTGRES_PASSWORD` cu valori sigure generate aleatoriu.

### 2. Construire și pornire servicii

```bash
docker compose up -d --build
```

Aplicația pornește automat:
- **PostgreSQL 16** (cu volum persistent `postgres_data`)
- **Redis 7** (rate limiting & caching)
- **Backend Flask + Gunicorn** (rulează automat migrările Alembic `flask db upgrade` la pornire)
- **Frontend React/Vite** (build de producție optimizat)
- **Nginx Reverse Proxy** (expus implicit pe portul `8084`, configurabil prin `APP_HTTP_PORT`)

### 3. Inițializare Administrator

Deschideți browserul la:

```text
http://localhost:8084
```

La prima accesare va apărea **Wizard-ul de Inițializare** în 4 pași unde configurați unitatea și creați contul inițial **Super Administrator** (opțional cu date demonstrative sintetice pentru testare).

---

## Securitate și HTTPS (Producție)

1. Pentru producție cu TLS/HTTPS:
   - Plasați certificatele TLS în directorul montat la `/etc/nginx/certs/` (`fullchain.pem`, `privkey.pem`).
   - Utilizați șablonul `nginx/ssl.conf.template` ca configurație Nginx.
   - Setați `JWT_COOKIE_SECURE=true` în `.env`.
2. **Nu introduceți date reale clasificate sau credențiale instituționale** în mediile de test/dezvoltare.

---

## Backup și Restaurare Bază de Date

```bash
# Creare backup comprimat (.sql.gz) cu retenție automată 30 zile
./postgres/backup.sh

# Restaurare dintr-o arhivă
./postgres/restore.sh postgres/backups/police_staff_manager_YYYYMMDD_HHMMSS.sql.gz
```

---

## Dezvoltare Locală și Teste

### Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
pytest -v
```

### Frontend
```bash
cd frontend
npm install
npm run dev
npm run build
```
