"""OMDI Developer Utilities & Codecs (modernized Python suite).

Ports five legacy subsystems from Octavian Micro Development Inc. / Solium:
1. Solium Stock-Option Vesting Calculator (`vestcalc`)
2. Balanced n-ary Partner Genealogy Tree & Reports (`genealogy`)
3. Cryptography & Legacy Encoders: 64-bit DES, KeyUtil, UUCoder, Sun .au mu-law (`codecs`)
4. Core Parsers & Utilities: DateParser, XMLReader/Writer, GUID, NumberScanner, StringUtil (`parsers`)
5. SQLite Schema Inspector, Query Runner & Consulting Portfolio HTML Dumper (`sql_inspector`)
"""

from .vestcalc import (
    VestCalc,
    VestEvent,
    PerfEvent,
    SaleEvent,
    DatedItem,
    Adjust,
    UserVestResult,
)
from .genealogy import (
    GenealogyTree,
    TreeNode,
    PartnerData,
    SaleRecord,
)
from .codecs import (
    DESCipher,
    KeyUtil,
    UUCoder,
    SunAudioCodec,
    UTAB_LINEAR8_TO_MULAW,
)
from .parsers import (
    DateParser,
    DateParseError,
    XMLAttribute,
    XMLElement,
    XMLReader,
    XMLWriter,
    XMLUtil,
    GUID,
    Memory,
    NumberScanner,
    StringUtil,
)
from .sql_inspector import (
    SQLInspector,
    create_sample_db,
    inspect_schema,
    run_query,
    query_to_html,
    dump_portfolio_html,
    dump_portfolio_legacy_html,
)

__all__ = [
    "VestCalc",
    "VestEvent",
    "PerfEvent",
    "SaleEvent",
    "DatedItem",
    "Adjust",
    "UserVestResult",
    "GenealogyTree",
    "TreeNode",
    "PartnerData",
    "SaleRecord",
    "DESCipher",
    "KeyUtil",
    "UUCoder",
    "SunAudioCodec",
    "UTAB_LINEAR8_TO_MULAW",
    "DateParser",
    "DateParseError",
    "XMLAttribute",
    "XMLElement",
    "XMLReader",
    "XMLWriter",
    "XMLUtil",
    "GUID",
    "Memory",
    "NumberScanner",
    "StringUtil",
    "SQLInspector",
    "create_sample_db",
    "inspect_schema",
    "run_query",
    "query_to_html",
    "dump_portfolio_html",
    "dump_portfolio_legacy_html",
]
