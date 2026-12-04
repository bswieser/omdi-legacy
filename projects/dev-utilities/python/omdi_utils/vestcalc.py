"""Exact Python port of the Solium Stock-Option Vesting Calculator (`VestCalc.java`).

Implements VEST, PERF multiplier, and SALE prior-period LIFO adjustment (`Adjust.java`)
using arbitrary-precision Decimal arithmetic with HALF_UP rounding to 2 decimal places,
matching all 6 original Solium reference test fixtures and TestNG unit tests.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, TextIO, Tuple, Union


TWO_PLACES = Decimal("0.01")


def _to_decimal(value: Union[str, int, float, Decimal]) -> Decimal:
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        return Decimal(str(value))
    return Decimal(value)


def _format_money(value: Decimal) -> str:
    return f"{value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP):.2f}"


@dataclass
class DatedItem:
    """Base class for a dated stock-option transaction (`DatedItem.java`)."""

    uid: str
    date: int  # YYYYMMDD

    @property
    def kind(self) -> str:
        raise NotImplementedError

    def to_dict(self) -> dict:
        raise NotImplementedError


@dataclass
class VestEvent(DatedItem):
    """A vested stock-option grant (`Vest.java`)."""

    shares: int
    strike_price: Decimal

    def __post_init__(self) -> None:
        self.strike_price = _to_decimal(self.strike_price)

    @property
    def kind(self) -> str:
        return "VEST"

    def to_dict(self) -> dict:
        return {
            "type": "VEST",
            "uid": self.uid,
            "date": self.date,
            "shares": self.shares,
            "strike_price": float(self.strike_price),
        }


@dataclass
class PerfEvent(DatedItem):
    """A performance bonus multiplier (`Perf.java`)."""

    multiplier: Decimal

    def __post_init__(self) -> None:
        self.multiplier = _to_decimal(self.multiplier)

    @property
    def kind(self) -> str:
        return "PERF"

    def to_dict(self) -> dict:
        return {
            "type": "PERF",
            "uid": self.uid,
            "date": self.date,
            "multiplier": float(self.multiplier),
        }


@dataclass
class SaleEvent(DatedItem):
    """A share sale transaction (`Sale.java`)."""

    shares: int
    sale_price: Decimal

    def __post_init__(self) -> None:
        self.sale_price = _to_decimal(self.sale_price)

    @property
    def kind(self) -> str:
        return "SALE"

    def to_dict(self) -> dict:
        return {
            "type": "SALE",
            "uid": self.uid,
            "date": self.date,
            "shares": self.shares,
            "sale_price": float(self.sale_price),
        }


@dataclass
class UserVestResult:
    """Computed vested and realized sale gain for a single employee."""

    uid: str
    vested_gain: Decimal
    sale_gain: Decimal

    @property
    def vested_str(self) -> str:
        return _format_money(self.vested_gain)

    @property
    def sale_str(self) -> str:
        return _format_money(self.sale_gain)

    def to_csv_line(self) -> str:
        return f"{self.uid},{self.vested_str},{self.sale_str}"

    def to_dict(self) -> dict:
        return {
            "uid": self.uid,
            "vested_gain": float(self.vested_gain.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)),
            "sale_gain": float(self.sale_gain.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)),
            "vested_formatted": self.vested_str,
            "sale_formatted": self.sale_str,
            "csv": self.to_csv_line(),
        }


class Adjust:
    """Prior-period LIFO adjustment calculator (`Adjust.java`).

    Walks backward from a SaleEvent over prior VestEvents until all sold shares
    are accounted for, computing both the vested backout amount at `market_price`
    and the realized `sale_gain` at `sale_price`.
    """

    def __init__(
        self,
        data: Sequence[DatedItem],
        cursor: int,
        market_price: Union[str, int, float, Decimal],
    ) -> None:
        if not (0 < cursor < len(data) and isinstance(data[cursor], SaleEvent)):
            raise ValueError("Adjust cursor must point to a SaleEvent after at least one prior event")
        self.data = data
        self.market_price = _to_decimal(market_price)
        sale = data[cursor]
        assert isinstance(sale, SaleEvent)
        self.sale_price = sale.sale_price
        self.sold_shares = sale.shares
        self.cursor = cursor - 1
        self.sale_gain = Decimal("0.00")

    def calculate(self) -> Decimal:
        adjustment = Decimal("0.00")
        remaining = self.sold_shares
        cursor = self.cursor

        while cursor >= 0:
            row = self.data[cursor]
            if isinstance(row, VestEvent):
                gain = self.sale_price - row.strike_price
                backout = self.market_price - row.strike_price
                if gain < Decimal("0"):
                    gain = Decimal("0")
                if backout < Decimal("0"):
                    backout = Decimal("0")

                if row.shares >= remaining:
                    self.sale_gain += gain * Decimal(remaining)
                    adjustment += backout * Decimal(remaining)
                    remaining = 0
                    break
                else:
                    self.sale_gain += gain * Decimal(row.shares)
                    adjustment += backout * Decimal(row.shares)
                    remaining -= row.shares
            else:
                raise ValueError("unsure of settlement rules")

            if remaining < 0:
                raise ValueError("can't sell more than you own")
            cursor -= 1

        if remaining > 0:
            raise ValueError("can't sell more than you own")

        return adjustment


@dataclass
class VestCalc:
    """Solium Stock-Option Vesting Calculator (`VestCalc.java`)."""

    transactions: Dict[str, List[DatedItem]] = field(default_factory=dict)
    as_of_date: int = 0
    market_price: Decimal = field(default_factory=lambda: Decimal("0.00"))

    def __post_init__(self) -> None:
        self.market_price = _to_decimal(self.market_price)

    def add_event(self, item: DatedItem) -> None:
        self.transactions.setdefault(item.uid, []).append(item)

    def calculate(self) -> List[UserVestResult]:
        """Compute vested gain and realized sale gain for every user sorted by UID."""
        results: List[UserVestResult] = []
        for uid in sorted(self.transactions.keys()):
            data = self.transactions[uid]
            tvest = Decimal("0.00")
            tsale = Decimal("0.00")

            for i, item in enumerate(data):
                if item.date <= self.as_of_date:
                    if isinstance(item, VestEvent):
                        gain = self.market_price - item.strike_price
                        if gain < Decimal("0"):
                            gain = Decimal("0")
                        tvest += gain * Decimal(item.shares)
                    elif isinstance(item, SaleEvent):
                        adj = Adjust(data, i, self.market_price)
                        tvest -= adj.calculate()
                        tsale += adj.sale_gain
                    elif isinstance(item, PerfEvent):
                        tvest *= item.multiplier

            results.append(
                UserVestResult(
                    uid=uid,
                    vested_gain=tvest.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                    sale_gain=tsale.quantize(TWO_PLACES, rounding=ROUND_HALF_UP),
                )
            )
        return results

    def calculate_csv(self) -> str:
        """Return newline-joined CSV matching `VestCalc.java` stdout."""
        return "\n".join(r.to_csv_line() for r in self.calculate())

    def to_dict(self) -> dict:
        results = self.calculate()
        return {
            "as_of_date": self.as_of_date,
            "market_price": float(self.market_price),
            "results": [r.to_dict() for r in results],
            "csv": "\n".join(r.to_csv_line() for r in results),
        }

    @classmethod
    def from_text(cls, text: str) -> "VestCalc":
        """Parse Solium input format (`VestCalc.read`).

        Format:
            <N>
            VEST,<uid>,<YYYYMMDD>,<shares>,<strike_price>
            PERF,<uid>,<YYYYMMDD>,<multiplier>
            SALE,<uid>,<YYYYMMDD>,<shares>,<sale_price>
            ...
            <as_of_date>,<market_price>
        """
        lines = [line.strip() for line in text.splitlines() if line.strip() != ""]
        if not lines:
            raise ValueError("empty VestCalc input")
        n_rows = int(lines[0])
        if len(lines) < n_rows + 2:
            raise ValueError(f"short input: expected {n_rows} transactions plus footer, got {len(lines) - 1} lines")

        vc = cls()
        for i in range(n_rows):
            row_str = lines[1 + i]
            parts = [p.strip() for p in row_str.split(",")]
            tok = parts[0].upper()
            if tok == "VEST":
                if len(parts) != 5:
                    raise ValueError(f"VEST expected 5 fields, found {len(parts)}")
                vc.add_event(
                    VestEvent(
                        uid=parts[1],
                        date=int(parts[2]),
                        shares=int(parts[3]),
                        strike_price=Decimal(parts[4]),
                    )
                )
            elif tok == "PERF":
                if len(parts) != 4:
                    raise ValueError(f"PERF expected 4 fields, found {len(parts)}")
                vc.add_event(
                    PerfEvent(
                        uid=parts[1],
                        date=int(parts[2]),
                        multiplier=Decimal(parts[3]),
                    )
                )
            elif tok == "SALE":
                if len(parts) != 5:
                    raise ValueError(f"SALE expected 5 fields, found {len(parts)}")
                vc.add_event(
                    SaleEvent(
                        uid=parts[1],
                        date=int(parts[2]),
                        shares=int(parts[3]),
                        sale_price=Decimal(parts[4]),
                    )
                )
            else:
                raise ValueError(f"unknown token {tok}")

        footer = [p.strip() for p in lines[1 + n_rows].split(",")]
        if len(footer) != 2:
            raise ValueError(f"last row expected 2 fields, found {len(footer)}")
        vc.as_of_date = int(footer[0])
        vc.market_price = Decimal(footer[1])
        return vc

    @classmethod
    def from_file(cls, path: Union[str, Path]) -> "VestCalc":
        return cls.from_text(Path(path).read_text(encoding="utf-8"))

    @classmethod
    def from_stream(cls, stream: TextIO) -> "VestCalc":
        return cls.from_text(stream.read())

    @classmethod
    def from_events(
        cls,
        events: Iterable[dict],
        as_of_date: int,
        market_price: Union[str, int, float, Decimal],
    ) -> "VestCalc":
        vc = cls(as_of_date=int(as_of_date), market_price=_to_decimal(market_price))
        for ev in events:
            kind = str(ev["type"]).upper()
            if kind == "VEST":
                vc.add_event(
                    VestEvent(
                        uid=str(ev["uid"]),
                        date=int(ev["date"]),
                        shares=int(ev["shares"]),
                        strike_price=_to_decimal(ev["strike_price"]),
                    )
                )
            elif kind == "PERF":
                vc.add_event(
                    PerfEvent(
                        uid=str(ev["uid"]),
                        date=int(ev["date"]),
                        multiplier=_to_decimal(ev["multiplier"]),
                    )
                )
            elif kind == "SALE":
                vc.add_event(
                    SaleEvent(
                        uid=str(ev["uid"]),
                        date=int(ev["date"]),
                        shares=int(ev["shares"]),
                        sale_price=_to_decimal(ev["sale_price"]),
                    )
                )
            else:
                raise ValueError(f"unknown event type {kind}")
        return vc
