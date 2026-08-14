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
   dates, notes and an optional deadline. The car is either **named on the
   contract** — typed in, or read straight out of the contract PDF — or left
   for the driver to choose from a shortlist.
2. **Invitation.** Sending it hands a Power Automate flow the contract details
   and a personal link; the flow emails them. The contract moves to *awaiting
   selection*.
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

## Vehicles come from contracts

There is no "new vehicle" form. A profile appears the first time a contract
names a plate the system has not seen — whether that plate was typed into the
contract form or read out of the PDF — so the fleet list is exactly the set of
cars the company holds paperwork for. Profiles can still be corrected by hand
(odometer, status, a colour nobody wrote down), and the same plate on a later
contract reuses the profile, filling in blanks without overwriting what is
already known.

Anything a contract does not state — year, fuel, VIN — stays empty rather than
being guessed at.

### Reading the contract PDF

On the new-contract form, upload the contract and its details are pulled out:
plate, chassis number, make, model, year, fuel and the term dates. The values
land in the form for you to check before saving, and the file is attached to
the contract once you do.

Extraction reads the PDF's text layer, looking for labelled values first
(*Matrícula*, *Chassis*, *Marca*, *Modelo*, *Início*…) and falling back to
patterns that cannot easily be confused — a plate, a 17-character VIN. It
handles Portuguese and English contracts. Nothing is guessed: a field the
document does not clearly state comes back empty.

A **scanned or photographed** contract has no text layer, so nothing can be
read from it. The form says so plainly and you fill the details in yourself;
the file still attaches. Making scans readable would mean adding OCR
(Tesseract), which is not installed.

## Notifications through Power Automate

Fleet MS never talks to a mail server. It POSTs one JSON document to a Power
Automate flow, and the flow sends the mail from the account it already runs
as — so no mailbox credentials are stored here and nothing needs opening up
beyond a single outbound HTTPS call.

**Setting the flow up**

1. Create a flow with the **When an HTTP request is received** trigger.
2. Paste the schema below into *Request Body JSON Schema*.
3. Add **Send an email (V2)**: *To* → `to`, *Subject* → `subject`,
   *Body* → `html_body` (switch the body to HTML).
4. Save, copy the generated POST URL into `POWER_AUTOMATE_URL`.

```jsonc
{
  "kind": "contract_invitation",     // or contract_vehicle_selected,
                                     // contract_declined, contract_decision
  "to": "rita@example.com",
  "subject": "Choose your vehicle — Sales team car",
  "html_body": "<!doctype html>…",   // ready to send as-is
  "text_body": "Hello Rita, …",
  "link": "https://fleet.example.com/contracts/select/<token>",
  "context": {                       // the same facts, field by field, for a
    "contract_id": 12,               // flow that composes its own message or
    "title": "Sales team car",       // branches on the content
    "driver_name": "Rita Silva",
    "driver_email": "rita@example.com",
    "start_date": "2026-09-01",
    "end_date": "2027-09-01",
    "selection_deadline": "2026-08-25",
    "notes": "Mostly city driving.",
    "requested_by": "Ana Costa",
    "vehicles": [{ "plate": "AA-52-QF", "brand": "Renault", "model": "Clio" }]
  }
}
```

Set `POWER_AUTOMATE_KEY` and the request also carries an `x-fleetms-key`
header, for a flow that checks a shared secret on top of the signature in its
URL.

With `POWER_AUTOMATE_URL` unset, messages are printed to the server log and
the invitation dialog shows the selection link for you to pass on by hand —
the whole workflow is usable before the flow exists. If the flow is
unreachable or returns an error, the contract still advances and the failure
is recorded on its timeline.

## Roles

| Role            | Vehicles      | Contracts             | Maintenance | Drivers | Users |
| --------------- | ------------- | --------------------- | ----------- | ------- | ----- |
| `ADMIN`         | edit + delete | full + delete         | full        | full    | full  |
| `FLEET_MANAGER` | edit          | full workflow         | full        | full    | —     |
| `FINANCE`       | read          | read                  | read        | read    | —     |
| `EMPLOYEE`      | own vehicle   | own: choose, attach   | —           | —       | —     |

Nobody creates a vehicle: profiles come from contracts (see above).

## Environment variables

| Variable                      | Required | Notes                                                        |
| ----------------------------- | -------- | ------------------------------------------------------------ |
| `DATABASE_URL`                | yes      | On Railway use a reference: `${{Postgres.DATABASE_URL}}`     |
| `SECRET_KEY`                  | yes      | Long random string; signs login tokens                        |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no       | Defaults to 480 (8 hours)                                     |
| `COOKIE_SECURE`               | no       | Auto-enabled on Railway; set `0` for local plain HTTP         |
| `POWER_AUTOMATE_URL`          | no       | The flow's POST URL. Unset means messages are logged, not sent |
| `POWER_AUTOMATE_KEY`          | no       | Optional shared secret, sent as `x-fleetms-key`               |
| `POWER_AUTOMATE_TIMEOUT`      | no       | Seconds to wait for the flow (default 15)                     |
| `APP_BASE_URL`                | no       | Origin used in email links; detected on Railway               |

## API

Interactive docs are served at `/api/docs` while the app is running.

The contract workflow adds:

| Endpoint                                          | What it does                          |
| ------------------------------------------------- | ------------------------------------- |
| `POST /api/contracts/{id}/invitation`             | Asks the flow to email the driver      |
| `POST /api/contracts/{id}/selection`              | Choose a vehicle while signed in       |
| `POST /api/contracts/{id}/decision`               | Approve or reject the choice           |
| `POST /api/contracts/{id}/close` / `/cancel`      | End the contract, free the vehicle     |
| `POST /api/contracts/{id}/attachments`            | Upload a document (multipart)          |
| `GET /api/contracts/selection/{token}`            | The offer behind an emailed link — no auth |
| `POST /api/documents/contract-scan`               | Read a contract PDF, save nothing       |
| `GET /api/users/assignable`                       | Who a contract can be raised for        |

## Database changes

Tables are created on startup, and `app/migrations.py` brings a database from
an earlier release up to the current shape on the way: it adds the new contract
and vehicle columns, extends the Postgres enum types, and relaxes the columns
that used to be mandatory — `contracts.vehicle_id` (a contract exists before a
car is chosen) and `vehicles.year` / `vehicles.fuel_type` (a contract may not
state them). Existing vehicles are marked as `MANUAL` profiles.

It is idempotent, so a fresh database passes straight through and an existing
deployment upgrades itself on its next boot. Postgres relaxes columns in place;
SQLite cannot, so those tables are rebuilt and the rows copied across.

## Deployment

Railway builds the `Dockerfile`: Node compiles the frontend, then the Python
image copies the output and serves it. Nothing needs configuring in the
dashboard beyond the environment variables above.
