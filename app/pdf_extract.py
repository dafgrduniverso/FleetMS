"""
Reading the car out of a contract PDF.

Vehicle leasing contracts are dense, but the details worth having are
written next to labels — Matrícula, Chassis, Marca, Modelo. This pulls the
text out with pypdf and looks for those labels first, falling back to
patterns that are hard to mistake for anything else (a licence plate, a
17-character VIN).

Nothing here guesses. A field the document does not clearly state comes
back empty for someone to fill in, because a wrong plate on a contract is
worse than a blank one. The result is a suggestion shown for confirmation,
never something saved on its own.

Scanned contracts hold no text layer at all. Those return
`text_found=False`, and the caller says so plainly rather than pretending
the document was unreadable for some other reason.
"""

import io
import re
from dataclasses import asdict, dataclass, field
from datetime import date
from typing import Any, Optional

from pypdf import PdfReader

#: Enough pages to cover the front matter and the vehicle schedule; a
#: 90-page framework agreement is not worth scanning end to end.
MAX_PAGES = 12


@dataclass
class ExtractedContract:
    text_found: bool = False
    pages: int = 0
    plate: Optional[str] = None
    vin: Optional[str] = None
    brand: Optional[str] = None
    model: Optional[str] = None
    year: Optional[int] = None
    fuel_type: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    #: Names of the fields actually found, so the UI can say what it read.
    found: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["start_date"] = self.start_date.isoformat() if self.start_date else None
        data["end_date"] = self.end_date.isoformat() if self.end_date else None
        return data


# ---------------------------------------------------------------------------
# Text
# ---------------------------------------------------------------------------

def extract_text(data: bytes) -> tuple[str, int]:
    """Returns the document's text and its page count. Never raises."""
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = reader.pages[:MAX_PAGES]
        return "\n".join(page.extract_text() or "" for page in pages), len(reader.pages)
    except Exception:  # noqa: BLE001 — a corrupt or encrypted file reads as empty
        return "", 0


# ---------------------------------------------------------------------------
# Vocabulary
# ---------------------------------------------------------------------------

#: Makes common in European fleets. Multi-word makes come first so the
#: longer name wins over its first word.
BRANDS = (
    "Alfa Romeo", "Aston Martin", "Land Rover", "Mercedes-Benz", "Mercedes",
    "Abarth", "Audi", "BMW", "BYD", "Citroën", "Citroen", "Cupra", "Dacia",
    "DS", "Fiat", "Ford", "Honda", "Hyundai", "Isuzu", "Iveco", "Jaguar",
    "Jeep", "Kia", "Lexus", "Mazda", "MG", "MINI", "Mitsubishi", "Nissan",
    "Opel", "Peugeot", "Polestar", "Porsche", "Renault", "Seat", "Škoda",
    "Skoda", "Smart", "SsangYong", "Subaru", "Suzuki", "Tesla", "Toyota",
    "Volkswagen", "VW", "Volvo",
)

FUELS = {
    "PETROL": ("gasolina", "petrol", "gasoline", "benzina"),
    "DIESEL": ("gasóleo", "gasoleo", "diesel", "dísel"),
    "ELECTRIC": ("eléctrico", "elétrico", "electrico", "electric", "bev"),
    "HYBRID": ("híbrido", "hibrido", "hybrid", "phev"),
}

PLATE_LABELS = ("matrícula", "matricula", "licence plate", "license plate", "plate", "registration")
VIN_LABELS = ("chassis", "chassi", "vin", "n.º de quadro", "numero de quadro")
BRAND_LABELS = ("marca", "make", "brand")
MODEL_LABELS = ("modelo", "model", "versão", "versao")
YEAR_LABELS = ("ano", "year", "ano do modelo")
START_LABELS = ("início", "inicio", "data de início", "start date", "commencement", "válido de")
END_LABELS = ("fim", "termo", "data de fim", "end date", "expiry", "válido até", "vencimento")

#: Portuguese plates have been six characters in three pairs since 1937 —
#: 00-00-AA, AA-00-00, 00-AA-00 and today's AA-00-AA all match this.
PLATE_RE = re.compile(r"\b([A-Z0-9]{2}-[A-Z0-9]{2}-[A-Z0-9]{2})\b")
# I, O and Q are never used in a VIN, which keeps this from matching prose.
VIN_RE = re.compile(r"\b([A-HJ-NPR-Z0-9]{17})\b")
YEAR_RE = re.compile(r"\b(19[89]\d|20[0-4]\d)\b")
DATE_RE = re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b")


# ---------------------------------------------------------------------------
# Field parsing
# ---------------------------------------------------------------------------

def _value_after_label(text: str, labels: tuple[str, ...]) -> Optional[str]:
    """
    The text following `Label:` on the same line.

    PDF text extraction often runs a whole table row together, so this
    takes what is left of the line and lets the caller pattern-match it.
    """
    for line in text.splitlines():
        lowered = line.lower()
        for label in labels:
            position = lowered.find(label)
            if position == -1:
                continue
            remainder = line[position + len(label):].lstrip(" :\t.–-")
            if remainder.strip():
                return remainder.strip()
    return None


def _find_plate(text: str) -> Optional[str]:
    labelled = _value_after_label(text, PLATE_LABELS)
    if labelled:
        match = PLATE_RE.search(labelled.upper())
        if match:
            return match.group(1)

    match = PLATE_RE.search(text.upper())
    return match.group(1) if match else None


def _find_vin(text: str) -> Optional[str]:
    labelled = _value_after_label(text, VIN_LABELS)
    if labelled:
        match = VIN_RE.search(labelled.upper())
        if match:
            return match.group(1)

    match = VIN_RE.search(text.upper())
    return match.group(1) if match else None


def _find_brand_and_model(text: str) -> tuple[Optional[str], Optional[str]]:
    """
    The make is matched against a known list; the model is whatever sits
    beside it, since no list of models could ever be complete.
    """
    labelled_brand = _value_after_label(text, BRAND_LABELS)
    labelled_model = _value_after_label(text, MODEL_LABELS)

    brand = None
    haystacks = [h for h in (labelled_brand, text) if h]
    for haystack in haystacks:
        for candidate in BRANDS:
            if re.search(rf"\b{re.escape(candidate)}\b", haystack, re.IGNORECASE):
                brand = candidate
                break
        if brand:
            break

    model = None
    if labelled_model:
        model = _clean_model(labelled_model, brand)
    elif brand:
        # "Marca/Modelo: Renault Clio 1.5 dCi" — take what follows the make.
        match = re.search(rf"\b{re.escape(brand)}\b[\s:–-]*([^\n]{{0,40}})", text, re.IGNORECASE)
        if match:
            model = _clean_model(match.group(1), brand)

    return brand, model


def _clean_model(raw: str, brand: Optional[str]) -> Optional[str]:
    """Trim a model down to its first couple of words, minus the make."""
    text = raw.strip(" :\t.–-")
    if brand:
        text = re.sub(rf"^\s*{re.escape(brand)}\b[\s:–-]*", "", text, flags=re.IGNORECASE)

    # Stop at the next label on the same run of text ("Clio Matrícula ...")
    for label in PLATE_LABELS + VIN_LABELS + YEAR_LABELS:
        text = re.split(rf"\b{re.escape(label)}\b", text, flags=re.IGNORECASE)[0]

    words = [word for word in text.split() if word not in {"-", "–", ":"}][:3]
    cleaned = " ".join(words).strip(" ,;.-")
    return cleaned or None


def _find_year(text: str) -> Optional[int]:
    labelled = _value_after_label(text, YEAR_LABELS)
    if labelled:
        match = YEAR_RE.search(labelled)
        if match:
            return int(match.group(1))
    return None


def _find_fuel(text: str) -> Optional[str]:
    lowered = text.lower()
    for fuel, words in FUELS.items():
        if any(word in lowered for word in words):
            return fuel
    return None


def _parse_date(raw: str) -> Optional[date]:
    match = DATE_RE.search(raw)
    if not match:
        return None
    try:
        if match.group(1):
            day, month, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
        else:
            year, month, day = int(match.group(4)), int(match.group(5)), int(match.group(6))
        return date(year, month, day)
    except ValueError:
        return None


def parse(data: bytes) -> ExtractedContract:
    """Read what the document states about the car and the term."""
    text, pages = extract_text(data)
    result = ExtractedContract(text_found=bool(text.strip()), pages=pages)
    if not result.text_found:
        return result

    result.plate = _find_plate(text)
    result.vin = _find_vin(text)
    result.brand, result.model = _find_brand_and_model(text)
    result.year = _find_year(text)
    result.fuel_type = _find_fuel(text)

    start_raw = _value_after_label(text, START_LABELS)
    end_raw = _value_after_label(text, END_LABELS)
    result.start_date = _parse_date(start_raw) if start_raw else None
    result.end_date = _parse_date(end_raw) if end_raw else None

    result.found = [
        name
        for name in ("plate", "vin", "brand", "model", "year", "fuel_type", "start_date", "end_date")
        if getattr(result, name) is not None
    ]
    return result
