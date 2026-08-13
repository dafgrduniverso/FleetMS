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

## Roles

| Role            | Vehicles      | Contracts      | Maintenance | Drivers | Users |
| --------------- | ------------- | -------------- | ----------- | ------- | ----- |
| `ADMIN`         | full + delete | full + delete  | full        | full    | full  |
| `FLEET_MANAGER` | create/edit   | create/edit    | full        | full    | —     |
| `FINANCE`       | read          | read           | read        | read    | —     |
| `EMPLOYEE`      | own vehicle   | own contracts  | —           | —       | —     |

## Environment variables

| Variable                      | Required | Notes                                                        |
| ----------------------------- | -------- | ------------------------------------------------------------ |
| `DATABASE_URL`                | yes      | On Railway use a reference: `${{Postgres.DATABASE_URL}}`     |
| `SECRET_KEY`                  | yes      | Long random string; signs login tokens                        |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no       | Defaults to 480 (8 hours)                                     |
| `COOKIE_SECURE`               | no       | Auto-enabled on Railway; set `0` for local plain HTTP         |

## API

Interactive docs are served at `/api/docs` while the app is running.

## Deployment

Railway builds the `Dockerfile`: Node compiles the frontend, then the Python
image copies the output and serves it. Nothing needs configuring in the
dashboard beyond the environment variables above.
