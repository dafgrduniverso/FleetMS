"""
Schema upgrades for databases created before the contract workflow existed.

`Base.metadata.create_all()` adds new *tables* but never touches a table
that already exists, so a deployment that has been running since before
this feature would keep the old `contracts` shape and break on the first
request. Everything here is idempotent and safe to run on every start:
a fresh database passes straight through.

This is deliberately small and hand-rolled — the project has no Alembic
history to build on, and one startup pass beats a migration chain nobody
has ever run.
"""

import re

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from app.models import Contract, ContractEventType, ContractStatus

_SAFE_ENUM_VALUE = re.compile(r"[A-Z_]+")

# Columns added to `contracts` after the original release. The foreign key
# on decided_by_id is only created on fresh databases: SQLite cannot add a
# constraint to an existing table, and the application never relies on it.
_NEW_CONTRACT_COLUMNS = (
    "title",
    "selection_token",
    "selection_token_expires_at",
    "selection_deadline",
    "invitation_sent_at",
    "invitation_email",
    "selected_at",
    "decided_at",
    "decided_by_id",
    "decision_comment",
    "closed_at",
)


def run_migrations(engine: Engine) -> None:
    inspector = inspect(engine)
    if "contracts" not in inspector.get_table_names():
        return  # Brand new database — create_all() already built it correctly.

    _extend_enum(engine, "contractstatus", ContractStatus)
    _extend_enum(engine, "contracteventtype", ContractEventType)
    _add_missing_columns(engine, inspector)
    _make_vehicle_optional(engine)


# ---------------------------------------------------------------------------
# Postgres enum types
# ---------------------------------------------------------------------------

def _extend_enum(engine: Engine, type_name: str, enum_class) -> None:
    """
    Teach an existing Postgres enum type the values added since it was
    created. SQLite stores enums as plain text, so it needs nothing.
    """
    if engine.dialect.name != "postgresql":
        return

    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block that
    # later uses the new value, so each statement gets its own autocommit.
    # The values are inlined rather than bound because Postgres does not
    # accept parameters in this statement; they are our own enum members,
    # and the guard below keeps it that way.
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        exists = connection.execute(
            text("SELECT 1 FROM pg_type WHERE typname = :name"), {"name": type_name}
        ).first()
        if not exists:
            return

        for member in enum_class:
            if not _SAFE_ENUM_VALUE.fullmatch(member.value):
                raise ValueError(f"Unexpected enum value: {member.value!r}")
            connection.execute(
                text(f"ALTER TYPE {type_name} ADD VALUE IF NOT EXISTS '{member.value}'")
            )


# ---------------------------------------------------------------------------
# New columns
# ---------------------------------------------------------------------------

def _add_missing_columns(engine: Engine, inspector) -> None:
    existing = {column["name"] for column in inspector.get_columns("contracts")}
    missing = [name for name in _NEW_CONTRACT_COLUMNS if name not in existing]
    if not missing:
        return

    with engine.begin() as connection:
        for name in missing:
            column = Contract.__table__.columns[name]
            column_type = column.type.compile(engine.dialect)
            connection.execute(text(f"ALTER TABLE contracts ADD COLUMN {name} {column_type}"))
            print(f"✓ contracts.{name} added")

        # Recreate the unique index the model declares on the token.
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_contracts_selection_token "
                "ON contracts (selection_token)"
            )
        )


# ---------------------------------------------------------------------------
# contracts.vehicle_id must become nullable
# ---------------------------------------------------------------------------

def _make_vehicle_optional(engine: Engine) -> None:
    """
    A contract now exists before a car is chosen, so `vehicle_id` has to
    accept NULL. Postgres can relax the constraint in place; SQLite has to
    rebuild the table around it.
    """
    inspector = inspect(engine)
    vehicle_column = next(
        (c for c in inspector.get_columns("contracts") if c["name"] == "vehicle_id"), None
    )
    if vehicle_column is None or vehicle_column["nullable"]:
        return

    if engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE contracts ALTER COLUMN vehicle_id DROP NOT NULL"))
        print("✓ contracts.vehicle_id is now optional")
        return

    if engine.dialect.name != "sqlite":
        print(
            "! contracts.vehicle_id is still NOT NULL and this database cannot be "
            "altered automatically — drop the constraint by hand."
        )
        return

    # SQLite: copy the rows through a freshly created table.
    old_columns = [c["name"] for c in inspector.get_columns("contracts")]
    carried = [name for name in old_columns if name in Contract.__table__.columns]
    column_list = ", ".join(carried)
    # Index names are global in SQLite, so the old ones have to go before
    # the rebuilt table tries to claim them.
    old_indexes = [index["name"] for index in inspector.get_indexes("contracts")]

    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE contracts RENAME TO contracts_legacy"))
        for index_name in old_indexes:
            connection.execute(text(f'DROP INDEX IF EXISTS "{index_name}"'))

    Contract.__table__.create(bind=engine)

    with engine.begin() as connection:
        connection.execute(
            text(f"INSERT INTO contracts ({column_list}) SELECT {column_list} FROM contracts_legacy")
        )
        connection.execute(text("DROP TABLE contracts_legacy"))

    print("✓ contracts table rebuilt — vehicle_id is now optional")
