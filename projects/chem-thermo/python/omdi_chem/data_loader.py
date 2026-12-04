"""Cached loader for extracted OMDI JSON datasets."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"


@lru_cache(maxsize=4)
def _load_json(filename: str) -> dict[str, Any]:
    path = DATA_DIR / filename
    return json.loads(path.read_text(encoding="utf-8"))


def load_pure_components() -> dict[str, Any]:
    return _load_json("pure_components.json")


def load_elements() -> dict[str, Any]:
    return _load_json("elements.json")


def load_units() -> dict[str, Any]:
    return _load_json("units.json")
