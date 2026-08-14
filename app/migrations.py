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

from app.models import (
    Contract, ContractEventType, ContractStatus, Vehicle, VehicleSource
)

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

#: Added when vehicle profiles stopped being typed in by hand.
_NEW_VEHICLE_COLUMNS = ("vin", "source")

#: Columns that used to be mandatory. A contract may now name a car whose
#: year or fuel nobody has stated, and a contract exists before a car is
#: chosen at all.
_RELAXED_COLUMNS = (
    ("contracts", "vehicle_id"),
    ("vehicles", "year"),
    ("vehicles", "fuel_type"),
)


def run_migrations(engine: Engine) -> None:
    inspector = inspect(engine)
    if "contracts" not in inspector.get_table_names():
        return  # Brand new database — create_all() already built it correctly.

    _extend_enum(engine, "contractstatus", ContractStatus)
    _extend_enum(engine, "contracteventtype", ContractEventType)
    _extend_enum(engine, "vehiclesource", VehicleSource)
    _add_missing_columns(engine, inspector)

    for table_name, column_name in _RELAXED_COLUMNS:
        _drop_not_null(engine, table_name, column_name)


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
    _add_columns(engine, inspector, Contract.__table__, _NEW_CONTRACT_COLUMNS)
    _add_columns(engine, inspector, Vehicle.__table__, _NEW_VEHICLE_COLUMNS)

    with engine.begin() as connection:
        # Recreate the indexes the models declare on the new columns.
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_contracts_selection_token "
                "ON contracts (selection_token)"
            )
        )
        connection.execute(
            text("CREATE INDEX IF NOT EXISTS ix_vehicles_vin ON vehicles (vin)")
        )

    # Rows that predate the column were all typed in by hand.
    with engine.begin() as connection:
        connection.execute(
            text(f"UPDATE vehicles SET source = '{VehicleSource.MANUAL.value}' WHERE source IS NULL")
        )


def _add_columns(engine: Engine, inspector, table, names: tuple[str, ...]) -> None:
    existing = {column["name"] for column in inspector.get_columns(table.name)}
    missing = [name for name in names if name not in existing]
    if not missing:
        return

    with engine.begin() as connection:
        for name in missing:
            column = table.columns[name]
            # An enum column needs its Postgres type to exist first —
            # create_all() never made it, because the table was already there.
            if hasattr(column.type, "create"):
                column.type.create(bind=connection, checkfirst=True)

            column_type = column.type.compile(engine.dialect)
            connection.execute(
                text(f"ALTER TABLE {table.name} ADD COLUMN {name} {column_type}")
            )
            print(f"✓ {table.name}.{name} added")


# ---------------------------------------------------------------------------
# Columns that used to be mandatory
# ---------------------------------------------------------------------------

_MODEL_TABLES = {"contracts": Contract.__table__, "vehicles": Vehicle.__table__}


def _drop_not_null(engine: Engine, table_name: str, column_name: str) -> None:
    """
    Let a column accept NULL. Postgres relaxes the constraint in place;
    SQLite cannot, so the table is rebuilt around the new definition.
    """
    inspector = inspect(engine)
    if table_name not in inspector.get_table_names():
        return

    column = next(
        (c for c in inspector.get_columns(table_name) if c["name"] == column_name), None
    )
    if column is None or column["nullable"]:
        return

    if engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(
                text(f"ALTER TABLE {table_name} ALTER COLUMN {column_name} DROP NOT NULL")
            )
        print(f"✓ {table_name}.{column_name} is now optional")
        return

    if engine.dialect.name != "sqlite":
        print(
            f"! {table_name}.{column_name} is still NOT NULL and this database cannot be "
            "altered automatically — drop the constraint by hand."
        )
        return

    _rebuild_sqlite_table(engine, inspector, table_name)
    print(f"✓ {table_name} rebuilt — {column_name} is now optional")


def _rebuild_sqlite_table(engine: Engine, inspector, table_name: str) -> None:
    """Copy the rows through a freshly created table with the current shape."""
    table = _MODEL_TABLES[table_name]
    legacy = f"{table_name}_legacy"

    carried = [c["name"] for c in inspector.get_columns(table_name) if c["name"] in table.columns]
    column_list = ", ".join(carried)
    # Index names are global in SQLite, so the old ones have to go before
    # the rebuilt table tries to claim them.
    old_indexes = [index["name"] for index in inspector.get_indexes(table_name)]

    with engine.begin() as connection:
        # Without this pragma SQLite helpfully rewrites every foreign key
        # that points at this table to follow the rename — which would
        # leave other tables referencing the copy we are about to drop.
        connection.execute(text("PRAGMA legacy_alter_table=ON"))
        connection.execute(text(f"ALTER TABLE {table_name} RENAME TO {legacy}"))
        connection.execute(text("PRAGMA legacy_alter_table=OFF"))
        for index_name in old_indexes:
            connection.execute(text(f'DROP INDEX IF EXISTS "{index_name}"'))

    table.create(bind=engine)

    with engine.begin() as connection:
        connection.execute(
            text(f"INSERT INTO {table_name} ({column_list}) SELECT {column_list} FROM {legacy}")
        )
        connection.execute(text(f"DROP TABLE {legacy}"))
