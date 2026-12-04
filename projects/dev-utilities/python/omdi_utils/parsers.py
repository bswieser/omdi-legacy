"""Core Utilities & Parsers (`OMDIUtil`, `omdi2/OmdiUtil`, `XYPlot/com/octavian/{util,xml}`).

Includes:
1. `DateParser`: Multi-format date/time parser -> `YYYYMMDDHHMMSS` integer + ISO-8601
   (matches every test case in `DateParserTest.java`).
2. `XMLElement`, `XMLAttribute`, `XMLReader`, `XMLWriter`, `XMLUtil`: Hand-rolled 9-state
   XML parser, pretty-printer, and dot/index/hash path resolver (`XMLTest.java`).
3. `GUID` & `Memory`: 16-byte network-byte-order GUID (`IP[4] + epoch_ms[8] + counter[4]`)
   with `generate`, `to_string`, `from_string`, and field decoding (`GUID.java`, `Memory.java`).
4. `NumberScanner`: 8x5 state-transition DFA number classifier/scanner (`NumberScanner.java`,
   with legacy whitespace-loop and substring bugs fixed).
5. `StringUtil`: Left/Center/Right string padding (`StringUtil.java`).
"""

from __future__ import annotations

import datetime
import re
import socket
import struct
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple, Union


# =============================================================================
# 1. Multi-Format DateParser (`com/octavian/util/DateParser.java`)
# =============================================================================

class DateParseError(ValueError):
    """Raised when `DateParser` cannot parse a date/time string."""


class DateParser:
    """Multi-format date/time parser returning `YYYYMMDDHHMMSS` integers."""

    MOTAB = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
    DYTAB = (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)

    def __init__(self, date_str: str, min_year: int = 1968) -> None:
        self.date_str = date_str.strip()
        self.min_year = min_year
        self.state = 0
        self.has_year = False
        self.has_month = False
        self.has_day = False
        self.has_hour = False
        self.has_minute = False
        self.has_second = False
        self.has_ampm = False
        self.year = 0
        self.month = 1
        self.day = 1
        self.hour = 0
        self.minute = 0
        self.second = 0
        self.is_pm = False

    @staticmethod
    def _tokenize(text: str, delimiters: str) -> List[str]:
        return [tok for tok in re.split(f"[{re.escape(delimiters)}]+", text) if tok]

    @staticmethod
    def _to24(hour: int, is_pm: bool) -> int:
        if hour == 12:
            return 12 if is_pm else 0
        return (12 + hour) if is_pm else hour

    def _check_ampm(self, tok: str) -> int:
        rv = 0
        for i, ch in enumerate(tok):
            if ch.isdigit():
                rv = rv * 10 + (ord(ch) - ord("0"))
            else:
                suffix = tok[i:].upper()
                if suffix == "AM":
                    self.has_ampm = True
                    self.is_pm = False
                elif suffix == "PM":
                    self.has_ampm = True
                    self.is_pm = True
                else:
                    raise DateParseError(f"AM/PM bad '{suffix}'")
                break
        return rv

    def _decode_date_token(self, tok: str) -> None:
        toklen = len(tok)
        if self.state == 0:
            if toklen == 4 and tok.isdigit():
                self.has_year = True
                self.year = int(tok)
            elif toklen in (1, 2) and tok.isdigit():
                self.has_month = True
                self.month = int(tok)
            else:
                raise DateParseError(f"no year or month: {tok!r}")
        elif self.state == 1:
            if toklen == 3:
                if self.has_month:
                    self.has_month = False
                    self.has_day = True
                    self.day = self.month
                upper = tok.upper()
                if upper in self.MOTAB:
                    self.has_month = True
                    self.month = self.MOTAB.index(upper) + 1
                else:
                    raise DateParseError(f"bad month '{upper}'")
            elif toklen in (1, 2) and tok.isdigit():
                dm = int(tok)
                if self.has_year:
                    self.has_month = True
                    self.month = dm
                else:
                    self.has_day = True
                    self.day = dm
            else:
                raise DateParseError(f"no month or day: {tok!r}")
        elif self.state == 2:
            if toklen == 4 and tok.isdigit():
                self.has_year = True
                self.year = int(tok)
            elif toklen in (1, 2) and tok.isdigit():
                self.has_day = True
                self.day = int(tok)
            else:
                raise DateParseError(f"no year or day: {tok!r}")

    def _validate(self, check_date: bool = True, check_time: bool = True) -> None:
        if check_date:
            if self.has_year and self.year < self.min_year:
                raise DateParseError(f"bad year: {self.year}")
            if self.has_month and not (1 <= self.month <= 12):
                raise DateParseError(f"bad month: {self.month}")
            if self.has_day and not (1 <= self.day <= self.DYTAB[self.month - 1]):
                raise DateParseError(f"bad day: {self.day}")
        if check_time:
            if self.has_hour and not (0 <= self.hour <= 23):
                raise DateParseError(f"bad hour: {self.hour}")
            if self.has_minute and not (0 <= self.minute <= 59):
                raise DateParseError(f"bad minute: {self.minute}")
            if self.has_second and not (0 <= self.second <= 59):
                raise DateParseError(f"bad second: {self.second}")
            if self.has_ampm and self.hour > 12:
                raise DateParseError(f"bad AM/PM hour: {self.hour}")

    def _decode_datetime(self) -> int:
        tokens = self._tokenize(self.date_str, "/-. :")
        if not tokens:
            raise DateParseError("empty date string")
        for tok in tokens:
            if self.state in (0, 1, 2):
                self._decode_date_token(tok)
            elif self.state == 3:
                self.has_hour = True
                self.hour = self._check_ampm(tok)
            elif self.state == 4:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                self.has_minute = True
                self.minute = self._check_ampm(tok)
            elif self.state == 5:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                self.has_second = True
                self.second = self._check_ampm(tok)
            elif self.state == 6:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                x = self._check_ampm(tok)
                if x != 0:
                    raise DateParseError(f"too much: {x}")
            else:
                raise DateParseError("input overrun")
            self.state += 1

        self._validate(check_date=True, check_time=True)
        h24 = self._to24(self.hour, self.is_pm) if self.has_ampm else self.hour
        return (
            self.year * 10_000_000_000
            + self.month * 100_000_000
            + self.day * 1_000_000
            + h24 * 10_000
            + self.minute * 100
            + self.second
        )

    def _decode_date(self) -> int:
        tokens = self._tokenize(self.date_str, "/-. :")
        if not tokens:
            raise DateParseError("empty date string")
        for tok in tokens:
            if self.state in (0, 1, 2):
                self._decode_date_token(tok)
            else:
                raise DateParseError("input overrun")
            self.state += 1
        self._validate(check_date=True, check_time=False)
        return (self.year * 10_000 + self.month * 100 + self.day) * 1_000_000

    def _decode_time(self) -> int:
        tokens = self._tokenize(self.date_str, ":. ")
        if not tokens:
            raise DateParseError("empty time string")
        for tok in tokens:
            if self.state == 0:
                self.has_hour = True
                self.hour = self._check_ampm(tok)
            elif self.state == 1:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                self.has_minute = True
                self.minute = self._check_ampm(tok)
            elif self.state == 2:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                self.has_second = True
                self.second = self._check_ampm(tok)
            elif self.state == 3:
                if self.has_ampm:
                    raise DateParseError("has AM/PM")
                x = self._check_ampm(tok)
                if x != 0:
                    raise DateParseError(f"too much: {x}")
            else:
                raise DateParseError("input overrun")
            self.state += 1
        self._validate(check_date=False, check_time=True)
        h24 = self._to24(self.hour, self.is_pm) if self.has_ampm else self.hour
        return h24 * 10_000 + self.minute * 100 + self.second

    @classmethod
    def parse(cls, date_str: str, min_year: int = 1968) -> int:
        return cls(date_str, min_year=min_year)._decode_datetime()

    @classmethod
    def parse_date(cls, date_str: str, min_year: int = 1968) -> int:
        return cls(date_str, min_year=min_year)._decode_date()

    @classmethod
    def parse_time(cls, time_str: str) -> int:
        return cls(time_str)._decode_time()

    @staticmethod
    def to_iso(long_date: int) -> str:
        s = f"{long_date:014d}"
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}T{s[8:10]}:{s[10:12]}:{s[12:14]}"

    @classmethod
    def parse_with_details(cls, date_str: str, min_year: int = 1968) -> dict:
        val = cls.parse(date_str, min_year=min_year)
        return {
            "input": date_str,
            "long_date": val,
            "iso8601": cls.to_iso(val),
            "year": val // 10_000_000_000,
            "month": (val // 100_000_000) % 100,
            "day": (val // 1_000_000) % 100,
            "hour": (val // 10_000) % 100,
            "minute": (val // 100) % 100,
            "second": val % 100,
        }


# =============================================================================
# 2. Hand-Rolled State-Machine XML Parser/Writer (`com/octavian/xml/*`)
# =============================================================================

@dataclass
class XMLAttribute:
    name: str = ""
    value: Optional[str] = None


@dataclass
class XMLElement:
    tag: Optional[str] = None
    data: Optional[str] = None
    attributes: Dict[str, XMLAttribute] = field(default_factory=dict)
    elements: List["XMLElement"] = field(default_factory=list)
    parent: Optional["XMLElement"] = field(default=None, repr=False)

    def set_attribute(self, name: str, value: Optional[str]) -> XMLAttribute:
        attr = XMLAttribute(name=name, value=value)
        self.attributes[name] = attr
        return attr

    def get_attribute(self, name: str) -> Optional[XMLAttribute]:
        return self.attributes.get(name)

    def add_element(self, elem: Union["XMLElement", str]) -> "XMLElement":
        node = XMLElement(tag=elem) if isinstance(elem, str) else elem
        node.parent = self
        self.elements.append(node)
        return node

    def get_element(self, index: int) -> "XMLElement":
        return self.elements[index]

    def to_dict(self) -> dict:
        return {
            "tag": self.tag,
            "data": self.data,
            "attributes": {k: v.value for k, v in self.attributes.items()},
            "elements": [e.to_dict() for e in self.elements],
        }


class XMLReader:
    """9-state hand-rolled XML parser (`com/octavian/xml/XMLReader.java`)."""

    def __init__(self, text: str) -> None:
        self._text = text
        self._pos = 0
        self._last = ""
        self._state = 1
        self._stack: List[XMLElement] = []
        self._attribute: Optional[XMLAttribute] = None
        self.comments: List[str] = []

    def _read(self) -> bool:
        if self._pos >= len(self._text):
            self._last = ""
            return False
        self._last = self._text[self._pos]
        self._pos += 1
        return True

    def _peek(self) -> XMLElement:
        return self._stack[-1]

    def parse(self) -> XMLElement:
        """Parse XML and return the dummy root container (matching `XMLReader.java`)."""
        self._stack = [XMLElement()]
        self._state = 1
        handlers = {
            1: self._get_data,
            2: self._get_open_tag,
            3: self._get_close_tag,
            4: self._get_attribute,
            5: self._is_quote,
            6: self._get_quoted_value,
            7: self._get_value,
            8: self._get_comment,
            9: self._end_tag,
            10: self._get_pi,
        }
        while self._state > 0:
            fn = handlers.get(self._state)
            self._state = fn() if fn else 0
        return self._stack[0]

    def _get_data(self) -> int:
        buf: List[str] = []
        while self._read():
            if self._last == "<":
                data = "".join(buf).strip()
                if data:
                    self._peek().data = data
                return 2
            buf.append(self._last)
        return -1

    def _get_open_tag(self) -> int:
        buf: List[str] = []
        while self._read():
            c = self._last
            if c == "/":
                if not buf:
                    return 3
                self._stack.append(XMLElement(tag="".join(buf), parent=self._peek()))
                return 9
            elif c == ">":
                self._stack.append(XMLElement(tag="".join(buf), parent=self._peek()))
                return 1
            elif c.isspace():
                self._stack.append(XMLElement(tag="".join(buf), parent=self._peek()))
                return 4
            elif c == "!" and not buf:
                return 8
            elif c == "?" and not buf:
                return 10
            else:
                buf.append(c)
        return -1

    def _get_close_tag(self) -> int:
        while self._read():
            if self._last == ">":
                if len(self._stack) > 1:
                    elem = self._stack.pop()
                    self._peek().elements.append(elem)
                return 1
        return -1

    def _get_attribute(self) -> int:
        buf: List[str] = []
        while self._read():
            c = self._last
            if c.isspace():
                if buf:
                    attr = XMLAttribute(name="".join(buf))
                    self._attribute = attr
                    self._peek().attributes[attr.name] = attr
                    buf.clear()
                continue
            elif c == "=":
                attr = XMLAttribute(name="".join(buf))
                self._attribute = attr
                self._peek().attributes[attr.name] = attr
                return 5
            elif c == "/":
                if buf:
                    attr = XMLAttribute(name="".join(buf))
                    self._attribute = attr
                    self._peek().attributes[attr.name] = attr
                return 9
            elif c == ">":
                if buf:
                    attr = XMLAttribute(name="".join(buf))
                    self._attribute = attr
                    self._peek().attributes[attr.name] = attr
                return 1
            else:
                buf.append(c)
        return -1

    def _is_quote(self) -> int:
        while self._read():
            if self._last.isspace():
                continue
            if self._last in ('"', "'"):
                self._quote_char = self._last
                return 6
            return 7
        return -1

    def _get_quoted_value(self) -> int:
        buf: List[str] = []
        qchar = getattr(self, "_quote_char", '"')
        while self._read():
            if self._last == qchar:
                if self._attribute is not None:
                    self._attribute.value = "".join(buf)
                return 4
            buf.append(self._last)
        return -1

    def _get_value(self) -> int:
        buf: List[str] = [self._last]
        while self._read():
            c = self._last
            if c.isspace():
                if self._attribute is not None:
                    self._attribute.value = "".join(buf)
                return 4
            elif c == "/":
                if self._attribute is not None:
                    self._attribute.value = "".join(buf)
                return 9
            elif c == ">":
                if self._attribute is not None:
                    self._attribute.value = "".join(buf)
                return 1
            else:
                buf.append(c)
        return -1

    def _end_tag(self) -> int:
        if self._read() and self._last == ">":
            if len(self._stack) > 1:
                elem = self._stack.pop()
                self._peek().elements.append(elem)
            return 1
        return -1

    def _get_comment(self) -> int:
        buf: List[str] = []
        while self._read():
            buf.append(self._last)
            if len(buf) >= 3 and "".join(buf[-3:]) == "-->":
                raw = "".join(buf)
                comment_body = raw[2:-3].strip() if raw.startswith("--") else raw[:-3].strip()
                self.comments.append(comment_body)
                return 1
        return -1

    def _get_pi(self) -> int:
        prev = ""
        while self._read():
            if prev == "?" and self._last == ">":
                return 1
            prev = self._last
        return -1


class XMLWriter:
    """Compact and pretty-printed XML serializer (`com/octavian/xml/XMLWriter.java`)."""

    @staticmethod
    def write_all(elem: XMLElement) -> str:
        """Compact XML output matching `XMLWriter.writeAll`."""
        if elem.tag is None:
            return "".join(XMLWriter.write_all(child) for child in elem.elements)
        attrs = "".join(
            f' {a.name}="{a.value or ""}"' for a in elem.attributes.values()
        )
        has_data = bool(elem.data and elem.data.strip())
        if not has_data and not elem.elements:
            return f"<{elem.tag}{attrs}/>"
        inner = "".join(XMLWriter.write_all(c) for c in elem.elements)
        if has_data:
            inner += elem.data or ""
        return f"<{elem.tag}{attrs}>{inner}</{elem.tag}>"

    @classmethod
    def write_pretty(cls, elem: XMLElement, indent: int = 2, _level: int = 0) -> str:
        """Indented pretty-printed XML."""
        if elem.tag is None:
            return "\n".join(cls.write_pretty(c, indent, _level) for c in elem.elements)
        pad = " " * (indent * _level)
        attrs = "".join(
            f' {a.name}="{a.value or ""}"' for a in elem.attributes.values()
        )
        has_data = bool(elem.data and elem.data.strip())
        if not has_data and not elem.elements:
            return f"{pad}<{elem.tag}{attrs}/>"
        if not elem.elements:
            return f"{pad}<{elem.tag}{attrs}>{elem.data}</{elem.tag}>"
        lines = [f"{pad}<{elem.tag}{attrs}>"]
        for c in elem.elements:
            lines.append(cls.write_pretty(c, indent, _level + 1))
        if has_data:
            lines.append(f"{' ' * (indent * (_level + 1))}{elem.data}")
        lines.append(f"{pad}</{elem.tag}>")
        return "\n".join(lines)


class XMLUtil:
    """Path resolution & tree search helpers (`com/octavian/xml/XMLUtil.java`)."""

    @staticmethod
    def is_empty(s: Optional[str]) -> bool:
        return s is None or len(s.strip()) == 0

    @staticmethod
    def is_equal(a: Optional[str], b: Optional[str]) -> bool:
        return (a or "").strip() == (b or "").strip()

    @classmethod
    def get_element(cls, elem: XMLElement, spec: str) -> Optional[XMLElement]:
        index = 0
        tag = spec
        if "[" in spec:
            start = spec.index("[")
            end = spec.find("]", start)
            if end == -1:
                return None
            index = int(spec[start + 1 : end])
            tag = spec[:start]
        seen = 0
        for child in elem.elements:
            if cls.is_equal(tag, child.tag):
                if seen == index:
                    return child
                seen += 1
        return None

    @classmethod
    def resolve(cls, elem: XMLElement, path: str) -> Optional[Union[XMLElement, XMLAttribute]]:
        """Resolve `ELEMENT.ELEMENT[idx]` or `ELEMENT.ELEMENT#ATTRIBUTE`."""
        get_attr = False
        cur: Optional[XMLElement] = elem
        for token in re.split(r"([.#])", path):
            if not token or cur is None:
                continue
            if token == ".":
                get_attr = False
            elif token == "#":
                get_attr = True
            else:
                if get_attr:
                    return cur.attributes.get(token)
                cur = cls.get_element(cur, token)
        return cur

    @classmethod
    def find(cls, elem: XMLElement, tag: str, data: Optional[str] = None) -> List[XMLElement]:
        results: List[XMLElement] = []
        stack = [elem]
        while stack:
            node = stack.pop()
            if cls.is_equal(node.tag, tag):
                if data is None or cls.is_equal(node.data, data):
                    results.append(node)
            for child in node.elements:
                stack.append(child)
        return results

    @classmethod
    def find_by_attribute(
        cls, elem: XMLElement, attribute: str, value: Optional[str] = None
    ) -> List[XMLElement]:
        results: List[XMLElement] = []
        stack = [elem]
        while stack:
            node = stack.pop()
            attr = node.attributes.get(attribute)
            if attr is not None:
                if value is None or cls.is_equal(attr.value, value):
                    results.append(node)
            for child in node.elements:
                stack.append(child)
        return results


# =============================================================================
# 3. Memory & 16-Byte GUID (`omdi2/Java/OmdiUtil/Memory.java`, `GUID.java`)
# =============================================================================

class Memory:
    """Big-endian byte packing/unpacking utilities (`Memory.java`)."""

    @staticmethod
    def memcmp(a: bytes, b: bytes) -> bool:
        return a == b

    @staticmethod
    def long_to_bytes(val: int) -> bytes:
        return struct.pack(">Q", val & 0xFFFFFFFFFFFFFFFF)

    @staticmethod
    def bytes_to_long(data: bytes, offset: int = 0) -> int:
        return struct.unpack_from(">Q", data, offset)[0]

    @staticmethod
    def int_to_bytes(val: int) -> bytes:
        return struct.pack(">I", val & 0xFFFFFFFF)

    @staticmethod
    def bytes_to_int(data: bytes, offset: int = 0) -> int:
        return struct.unpack_from(">I", data, offset)[0]

    @staticmethod
    def short_to_bytes(val: int) -> bytes:
        return struct.pack(">H", val & 0xFFFF)

    @staticmethod
    def bytes_to_short(data: bytes, offset: int = 0) -> int:
        return struct.unpack_from(">H", data, offset)[0]

    @staticmethod
    def double_to_bytes(val: float) -> bytes:
        return struct.pack(">d", val)

    @staticmethod
    def bytes_to_double(data: bytes, offset: int = 0) -> float:
        return struct.unpack_from(">d", data, offset)[0]


class GUID:
    """16-byte OMDI GUID: 4-byte IPv4 + 8-byte epoch ms + 4-byte session counter."""

    _counter: int = 0

    def __init__(self, guts: bytes) -> None:
        if len(guts) != 16:
            raise ValueError("GUID requires exactly 16 bytes")
        self.guts = bytes(guts)

    @classmethod
    def generate(
        cls,
        ip: Optional[str] = None,
        timestamp_ms: Optional[int] = None,
        counter: Optional[int] = None,
    ) -> "GUID":
        if ip is None:
            try:
                ip = socket.gethostbyname(socket.gethostname())
            except OSError:
                ip = "127.0.0.1"
        ip_bytes = socket.inet_aton(ip)
        if counter is None:
            cls._counter += 1
            cnt = cls._counter
        else:
            cnt = counter
        ts = int(time.time() * 1000) if timestamp_ms is None else int(timestamp_ms)
        guts = ip_bytes + Memory.long_to_bytes(ts) + Memory.int_to_bytes(cnt)
        return cls(guts)

    def to_string(self) -> str:
        """32-character uppercase hex string matching `GUID.toString()`."""
        return self.guts.hex().upper()

    @classmethod
    def from_string(cls, hex_str: str) -> "GUID":
        cleaned = hex_str.strip().replace("-", "")
        if len(cleaned) != 32:
            raise ValueError("GUID string must be 32 hex characters")
        return cls(bytes.fromhex(cleaned))

    def decode(self) -> dict:
        ip_str = socket.inet_ntoa(self.guts[0:4])
        ts_ms = Memory.bytes_to_long(self.guts, 4)
        counter = Memory.bytes_to_int(self.guts, 12)
        try:
            iso = datetime.datetime.fromtimestamp(
                ts_ms / 1000.0, tz=datetime.timezone.utc
            ).isoformat()
        except (OSError, OverflowError, ValueError):
            iso = None
        return {
            "hex": self.to_string(),
            "ip": ip_str,
            "timestamp_ms": ts_ms,
            "iso_utc": iso,
            "counter": counter,
        }

    def __eq__(self, other: object) -> bool:
        return isinstance(other, GUID) and self.guts == other.guts

    def __str__(self) -> str:
        return self.to_string()


# =============================================================================
# 4. NumberScanner DFA (`omdi2/Java/OmdiUtil/NumberScanner.java`)
# =============================================================================

class NumberScanner:
    """State-transition table numeric token scanner (`NumberScanner.java`)."""

    NOT_A_NUMBER = -1
    INT = 3
    DOUBLE = 6

    # Exact 8x5 DFA transition table from NumberScanner.java:
    # Columns: 0=digit, 1=E/e, 2=+/-, 3='.', 4=whitespace/EOF
    # Terminal accept states: 8=INT, 9=DOUBLE, -1=NOT_A_NUMBER
    ST_TAB = (
        (1, -1, 2, 7, -1),
        (1, 4, -1, 3, 8),
        (1, -1, -1, 7, -1),
        (3, 4, -1, -1, 9),
        (6, -1, 5, -1, -1),
        (6, -1, -1, -1, -1),
        (6, -1, -1, -1, 9),
        (3, -1, -1, -1, -1),
    )

    def __init__(self, text: str, idx: int = 0) -> None:
        self.text = text
        self.idx = idx
        self.last_token: str = ""

    def scan(self) -> int:
        if self.text is None:
            return self.NOT_A_NUMBER
        n = len(self.text)
        while self.idx < n and self.text[self.idx].isspace():
            self.idx += 1
        if self.idx >= n:
            self.last_token = ""
            return self.NOT_A_NUMBER

        start = self.idx
        state = 0
        while 0 <= state < 8:
            if self.idx < n:
                c = self.text[self.idx]
                self.idx += 1
                if c.isspace() or c == "\x00":
                    trans = 4
                elif c in ("E", "e"):
                    trans = 1
                elif c in ("+", "-"):
                    trans = 2
                elif c == ".":
                    trans = 3
                elif "0" <= c <= "9":
                    trans = 0
                else:
                    # Consume rest of invalid token up to whitespace
                    while self.idx < n and not self.text[self.idx].isspace():
                        self.idx += 1
                    self.last_token = self.text[start : self.idx].strip()
                    return self.NOT_A_NUMBER
            else:
                trans = 4
            state = self.ST_TAB[state][trans]

        self.last_token = self.text[start : self.idx].strip()
        if state == 8:
            return self.INT
        if state == 9:
            return self.DOUBLE
        # Skip remaining non-whitespace characters of rejected token
        while self.idx < n and not self.text[self.idx].isspace():
            self.idx += 1
        self.last_token = self.text[start : self.idx].strip()
        return self.NOT_A_NUMBER

    def create(self) -> Optional[Union[int, float]]:
        kind = self.scan()
        if kind == self.INT:
            return int(self.last_token)
        if kind == self.DOUBLE:
            return float(self.last_token)
        return None

    def scan_all(self) -> List[dict]:
        """Scan every whitespace-delimited token and classify via the DFA."""
        results: List[dict] = []
        while self.idx < len(self.text):
            while self.idx < len(self.text) and self.text[self.idx].isspace():
                self.idx += 1
            if self.idx >= len(self.text):
                break
            kind = self.scan()
            if kind == self.INT:
                results.append({"token": self.last_token, "kind": "INT", "value": int(self.last_token)})
            elif kind == self.DOUBLE:
                results.append({"token": self.last_token, "kind": "DOUBLE", "value": float(self.last_token)})
            else:
                results.append({"token": self.last_token, "kind": "NOT_A_NUMBER", "value": None})
        return results


# =============================================================================
# 5. StringUtil (`omdi2/Java/OmdiUtil/StringUtil.java`)
# =============================================================================

class StringUtil:
    """String alignment & padding utility (`StringUtil.java`)."""

    PAD_LEFT = -1
    PAD_CENTER = 0
    PAD_RIGHT = 1

    @classmethod
    def pad(cls, pad_char: str, pad_len: int, pad_dir: int, pad_str: str) -> Optional[str]:
        if pad_len < 1 or len(pad_char) != 1:
            return None
        diff = pad_len - len(pad_str)
        if diff <= 0:
            return pad_str
        if pad_dir == cls.PAD_LEFT:
            return (pad_char * diff) + pad_str
        if pad_dir == cls.PAD_RIGHT:
            return pad_str + (pad_char * diff)
        if pad_dir == cls.PAD_CENTER:
            left = diff >> 1
            right = diff - left
            return (pad_char * left) + pad_str + (pad_char * right)
        return None
