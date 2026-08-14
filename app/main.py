"""
Application entry point.

Serves the JSON API under /api and the compiled React single-page app
for everything else, so the whole system runs as one service on one
origin — no CORS configuration needed in production.

Run the API with:  python -m uvicorn app.main:app --reload
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.database import engine
from app.migrations import run_migrations
from app.models import Base
from app.routers import auth, contracts, documents, drivers, maintenance, users, vehicles
from app.seed import seed_admin

# Create all tables if they don't exist yet
Base.metadata.create_all(bind=engine)

# Bring tables created by an earlier version up to the current shape
run_migrations(engine)

# Seed the first admin user so the system is usable on first launch
seed_admin()

app = FastAPI(title="Fleet Management System", docs_url="/api/docs", openapi_url="/api/openapi.json")

# Register the API routers. The public contract-selection routes go first:
# `/api/contracts/selection/{token}` has to be matched before the contract
# router claims it as `/api/contracts/{contract_id}`.
app.include_router(contracts.public_router)
app.include_router(auth.router)
app.include_router(vehicles.router)
app.include_router(drivers.router)
app.include_router(maintenance.router)
app.include_router(contracts.router)
app.include_router(documents.router)
app.include_router(users.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Static frontend
#
# `frontend/dist` is produced by `npm run build` during the Docker image
# build. Vite fingerprints everything under /assets, so those files are
# safe to cache forever; index.html must never be cached or browsers will
# keep loading a stale bundle after a deploy.
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
DIST_DIR = BASE_DIR.parent / "frontend" / "dist"
INDEX_FILE = DIST_DIR / "index.html"

if (DIST_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    """
    Hand every non-API route to the React app so client-side routing works
    on a hard refresh or a pasted deep link.
    """
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found.")

    # Serve real files (favicon, robots.txt, …) straight from the build output
    candidate = (DIST_DIR / full_path).resolve()
    if full_path and candidate.is_file() and candidate.is_relative_to(DIST_DIR.resolve()):
        return FileResponse(candidate)

    if not INDEX_FILE.is_file():
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Frontend build not found. Run `npm install && npm run build` "
                          "in ./frontend, or use the Vite dev server on port 5173."
            },
        )

    return FileResponse(INDEX_FILE, headers={"Cache-Control": "no-cache"})
