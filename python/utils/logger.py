"""Developer-friendly logger.

Format includes call-site so messages tell the reader *where* the issue is,
and call sites should embed *why* and *hint* in the message string itself,
e.g.:
    log.error("[mod] [func] failed to X: %s. Hint: try Y.", err)
"""

from __future__ import annotations

import logging
import sys

_FORMATTER = logging.Formatter(
    fmt="[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s",
    datefmt="%H:%M:%S",
)


def get_logger(name: str) -> logging.Logger:
    # Logging must never crash the caller — fall back to a sentinel name.
    if not isinstance(name, str) or not name:
        name = "inner_gate"
    log = logging.getLogger(name)
    if not log.handlers:
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(_FORMATTER)
        log.addHandler(handler)
        log.setLevel(logging.DEBUG)
        log.propagate = False
    return log
