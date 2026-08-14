# Fleet MS

Fleet management system — vehicles, drivers, contracts and maintenance,
with role-based access.

- **Backend:** FastAPI + SQLAlchemy, exposing a JSON API under `/api`
- **Frontend:** React + TypeScript + Vite + Tailwind
- **Deployment:** one Docker image, one service, one URL — FastAPI serves
  the compiled frontend, so there is no CORS to configure

## Running locally

You need two terminals: the API and the Vite dev server.

**Terminal 1 — API**

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # then edit SECRET_KEY
uvicorn app.main:app --reload
```

**Terminal 2 — frontend**

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The dev server proxies `/api` to the API on
port 8000, so logins and cookies behave exactly as they do in production.

On first launch the database is created and seeded with an admin account:

```
email:    admin@fleet.local
password: admin1234
```

Change that password immediately after signing in.

### Running the production build locally

```bash
cd frontend && npm run build && cd ..
uvicorn app.main:app
```

FastAPI now serves the built app from `frontend/dist` at http://localhost:8000.

## Contracts, end to end

A contract is the record of one car assigned to one person, tracked from the
first email to the day the keys come back.

```
DRAFT ──send invitation──▶ AWAITING_SELECTION ──driver picks a car──▶ PENDING_APPROVAL
  └── manager assigns a car directly ──────────────────────────────────────┐
                                                                           ▼
   EXPIRED ◀──close── ACTIVE ◀──approve──────────────────────────────────────
```

1. **Draft.** A manager creates the contract for a registered user: title,
   dates, notes, an optional deadline and — optionally — a shortlist of cars
   the person may choose from. No vehicle is assigned yet.
2. **Invitation.** Sending it emails that user the contract details and a
   personal link. The contract moves to *awaiting selection*.
3. **Selection.** The link opens a page that needs no login (the token in the
   URL stands in for the session) listing the cars on offer. They pick one, or
   decline. Signed-in users can do the same from the contract page.
4. **Approval.** A manager approves or rejects. Approval is what marks the
   vehicle *in use* and makes the contract active; rejection sends it back for
   another choice using the same link.
5. **Close.** Closing or cancelling hands the vehicle back to the fleet.

Rejecting a choice reopens the same link; approving, cancelling or declining
kills it, so a forwarded email can never reopen a settled contract. Resending
an invitation always mints a fresh link and retires the previous one.

Every one of those steps is written to the contract's timeline — who did what
and when, including failed emails — and **any contract can carry documents**
(PDF, images, Office files, archives; 10 MB each). Attachments are stored in
the database, not on disk, so they survive a redeploy.

### Email

Set `SMTP_HOST` and friends (see `.env.example`) to send for real. With it
unset, messages are printed to the server log and the invitation dialog shows
the selection link for you to pass on by hand — the whole flow is usable
without a mail server.

## Roles

| Role            | Vehicles      | Contracts             | Maintenance | Drivers | Users |
| --------------- | ------------- | --------------------- | ----------- | ------- | ----- |
| `ADMIN`         | full + delete | full + delete         | full        | full    | full  |
| `FLEET_MANAGER` | create/edit   | full workflow         | full        | full    | —     |
| `FINANCE`       | read          | read                  | read        | read    | —     |
| `EMPLOYEE`      | own vehicle   | own: choose, attach   | —           | —       | —     |

## Environment variables

| Variable                      | Required | Notes                                                        |
| ----------------------------- | -------- | ------------------------------------------------------------ |
| `DATABASE_URL`                | yes      | On Railway use a reference: `${{Postgres.DATABASE_URL}}`     |
| `SECRET_KEY`                  | yes      | Long random string; signs login tokens                        |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no       | Defaults to 480 (8 hours)                                     |
| `COOKIE_SECURE`               | no       | Auto-enabled on Railway; set `0` for local plain HTTP         |
| `SMTP_HOST`                   | no       | Unset means emails are logged, not sent                       |
| `SMTP_PORT`                   | no       | Defaults to 587 (or 465 with `SMTP_TLS=ssl`)                  |
| `SMTP_USER` / `SMTP_PASSWORD` | no       | Omit for a relay that needs no authentication                 |
| `SMTP_TLS`                    | no       | `starttls` (default), `ssl` or `none`                         |
| `MAIL_FROM` / `MAIL_FROM_NAME`| no       | Sender address; defaults to `SMTP_USER`                       |
| `APP_BASE_URL`                | no       | Origin used in email links; detected on Railway               |

## API

Interactive docs are served at `/api/docs` while the app is running.

The contract workflow adds:

| Endpoint                                          | What it does                          |
| ------------------------------------------------- | ------------------------------------- |
| `POST /api/contracts/{id}/invitation`             | Emails the driver, opens the selection |
| `POST /api/contracts/{id}/selection`              | Choose a vehicle while signed in       |
| `POST /api/contracts/{id}/decision`               | Approve or reject the choice           |
| `POST /api/contracts/{id}/close` / `/cancel`      | End the contract, free the vehicle     |
| `POST /api/contracts/{id}/attachments`            | Upload a document (multipart)          |
| `GET /api/contracts/selection/{token}`            | The offer behind an emailed link — no auth |

## Database changes

Tables are created on startup, and `app/migrations.py` brings a database from
an earlier release up to the current shape on the way — adding the new contract
columns, extending the Postgres enum types and making `contracts.vehicle_id`
optional. It is idempotent, so a fresh database passes straight through and an
existing deployment upgrades itself on its next boot.

## Deployment

Railway builds the `Dockerfile`: Node compiles the frontend, then the Python
image copies the output and serves it. Nothing needs configuring in the
dashboard beyond the environment variables above.
