"""Inner Gate — Python backend entry point.

Phase 1: minimal WebSocket server. The Electron renderer connects here and
exchanges JSON-serialized messages. All damage, collision and AI logic lives
under this module and is rendering-agnostic, so it can later be lifted into
a cloud server (e.g. FastAPI) without code changes.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from comms.ws_handler import serve_forever
from utils.logger import get_logger

LOG = get_logger(__name__)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Inner Gate Python backend")
    parser.add_argument("--host", default="127.0.0.1", help="bind host")
    parser.add_argument("--port", type=int, default=8765, help="bind port (1..65535)")
    args = parser.parse_args(argv)

    if not isinstance(args.host, str) or not args.host:
        raise ValueError(
            f"[server.py] [parse_args] invalid host: {args.host!r}. "
            "Hint: pass a non-empty string like '127.0.0.1'."
        )
    if not (1 <= args.port <= 65535):
        raise ValueError(
            f"[server.py] [parse_args] port out of range: {args.port}. "
            "Hint: must be 1..65535."
        )
    return args


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv if argv is not None else sys.argv[1:])
    except (SystemExit, ValueError) as err:
        LOG.error("[server.py] [main] argument parsing failed: %s", err)
        return 2

    try:
        asyncio.run(serve_forever(host=args.host, port=args.port))
    except KeyboardInterrupt:
        LOG.info("[server.py] [main] interrupted by user, shutting down.")
        return 0
    except Exception as err:  # noqa: BLE001 — top-level guard, must log and exit
        LOG.exception(
            "[server.py] [main] fatal error: %s. "
            "Hint: confirm port %d is free and 'websockets' is installed "
            "(npm run py:install).",
            err, args.port,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
