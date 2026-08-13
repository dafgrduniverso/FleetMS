"""
Production entry point.

Reads the port from the environment inside Python rather than taking it
as a command-line argument, so the start command carries no `$PORT` that
a runner might hand over without a shell to expand it.

    python -m app.server
"""

import os

import uvicorn


def main() -> None:
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT") or 8000),
        forwarded_allow_ips="*",  # Railway terminates TLS in front of us
    )


if __name__ == "__main__":
    main()
