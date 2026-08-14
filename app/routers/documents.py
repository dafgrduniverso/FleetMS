"""
Reading a contract PDF before anything is saved.

The manager uploads the contract, the API says what it could read, and
the form is filled in with those values for them to confirm or correct.
Nothing is written to the database here — that happens when they save
the contract, like any other typed-in value.
"""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app import pdf_extract
from app.auth import require_roles
from app.models import Role, User
from app.schemas import DocumentScanOut

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_SCAN_BYTES = 10 * 1024 * 1024


@router.post("/contract-scan", response_model=DocumentScanOut)
async def scan_contract(
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles(Role.ADMIN, Role.FLEET_MANAGER)),
):
    filename = (file.filename or "").lower()
    if not filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF contracts can be read.")

    if file.size is not None and file.size > MAX_SCAN_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 10 MB or smaller.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="That file is empty.")
    if len(data) > MAX_SCAN_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 10 MB or smaller.")

    result = pdf_extract.parse(data)

    if not result.text_found:
        message = (
            "This PDF holds no readable text — it is most likely a scan or a photo. "
            "Fill the vehicle details in by hand; the file can still be attached to the contract."
        )
    elif not result.found:
        message = (
            "The text came through but none of the vehicle details were recognisable. "
            "Fill them in by hand."
        )
    else:
        message = f"Read {len(result.found)} detail(s) from the contract. Check them before saving."

    return DocumentScanOut(**result.as_dict(), message=message)
