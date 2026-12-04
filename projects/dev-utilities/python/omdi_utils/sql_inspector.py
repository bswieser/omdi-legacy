"""SQLite Schema Inspector, Safe Query Runner & Consulting Portfolio HTML Dumper.

Modernizes `omdi/SQLTest/` (`SQLTest.java`, `SQLQuery.java`, `ProjectEditor.java`,
`ProjectDump.java`, `projectdump.htm`) using Python's zero-dependency `sqlite3`
seeded with the authentic 9-table Octavian Micro Development Inc. consulting
portfolio database reconstructed from `ProjectEditor.java` & `projectdump.htm`.
"""

from __future__ import annotations

import html
import re
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS client_conf (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS scope_conf (
    id INTEGER PRIMARY KEY,
    scope TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS project_conf (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    stop_date TEXT,
    description TEXT NOT NULL,
    sub_project_of INTEGER REFERENCES project_conf(id),
    scope_id INTEGER REFERENCES scope_conf(id),
    client_id INTEGER NOT NULL REFERENCES client_conf(id)
);

CREATE TABLE IF NOT EXISTS technology_conf (
    id INTEGER PRIMARY KEY,
    keyword TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS technology_xref (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES project_conf(id) ON DELETE CASCADE,
    technology_id INTEGER NOT NULL REFERENCES technology_conf(id) ON DELETE CASCADE,
    UNIQUE(project_id, technology_id)
);

CREATE TABLE IF NOT EXISTS resource_conf (
    id INTEGER PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS resource_xref (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    resource_id INTEGER NOT NULL REFERENCES resource_conf(id) ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES project_conf(id) ON DELETE CASCADE,
    UNIQUE(resource_id, project_id)
);

CREATE TABLE IF NOT EXISTS responsibility_conf (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS responsibility_xref (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES project_conf(id) ON DELETE CASCADE,
    resource_id INTEGER NOT NULL REFERENCES resource_conf(id) ON DELETE CASCADE,
    responsibility_id INTEGER NOT NULL REFERENCES responsibility_conf(id) ON DELETE CASCADE,
    UNIQUE(project_id, resource_id, responsibility_id)
);
"""


# Authentic 23 consulting projects parsed directly from legacy `omdi/SQLTest/projectdump.htm`
SEED_PROJECTS: List[dict] = [
    {
        "id": 1,
        "name": "Hyprop",
        "sub_project_of": None,
        "client": "Hyprotech Ltd.",
        "start_date": "1991-05-01",
        "stop_date": "1993-08-01",
        "scope": "large",
        "technologies": ["68k", "C/C++", "Fortran", "HighC", "MPW", "MacOS", "PVCS", "Windows 3.1", "x86"],
        "resources": {
            "BSW": ["debugging", "maintenance", "porting", "testing"],
            "JAK": ["debugging", "testing"],
        },
        "description": "Hyprop is a thermo-dynamic modeling application. BSW ported it from DOS to MacOS, tested, debugged, and maintained over several releases.",
    },
    {
        "id": 2,
        "name": "Hysim",
        "sub_project_of": None,
        "client": "Hyprotech Ltd.",
        "start_date": "1991-05-01",
        "stop_date": "1993-08-01",
        "scope": "large",
        "technologies": ["68k", "C/C++", "DOS", "Fortran", "HighC", "Java", "MPW", "MacOS", "PVCS", "Pascal", "Windows 3.1", "Zortech", "x86"],
        "resources": {
            "BSW": ["debugging", "documentation", "implementation", "maintenance", "porting"],
        },
        "description": "Hysim is a chemical process simulation application. BSW ported it from DOS to MacOS, implemented enhancements, tested, optimized, and debugged.",
    },
    {
        "id": 3,
        "name": "Vendor System",
        "sub_project_of": None,
        "client": "The AND Group Inc.",
        "start_date": "1993-08-01",
        "stop_date": "1995-02-15",
        "scope": "large",
        "technologies": ["4D", "68k", "AppleScript", "C/C++", "CodeCheck", "CodeWarrior", "HyperCard", "MPW", "MacOS", "OSA", "Pascal", "XCMD/XFCN"],
        "resources": {
            "BSW": ["analysis", "debugging", "design", "documentation", "implementation", "maintenance", "project lead", "support", "testing"],
        },
        "description": "The VendorSystem was a front-to-back solution for software distribution from CD-ROM. BSW assumed responsibility for MacOS product, implemented enhancements, and maintained it over several releases. Clients included Apple, Adobe, Agfa, KidSoft, Rainbow, etc.",
    },
    {
        "id": 4,
        "name": "Portfolio Artist",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1995-01-01",
        "stop_date": "1995-04-01",
        "scope": "small",
        "technologies": ["68k", "C/C++", "CodeWarrior", "PPC", "QuickTime", "Windows 3.1", "x86"],
        "resources": {"BSW": ["design", "implementation"]},
        "description": "Portfolio Artist was a cross platform tool for using new multi-media technologies for presenting portfolios (artists, architects, etc.). It relied heavily on QuickTime.",
    },
    {
        "id": 5,
        "name": "Picasso",
        "sub_project_of": None,
        "client": "Hyprotech Ltd.",
        "start_date": "1995-02-15",
        "stop_date": "1996-10-01",
        "scope": "large",
        "technologies": ["C/C++", "CORBA", "CodeCheck", "CodeWarrior", "DLL", "MSVC", "OLE", "PPC", "SOM", "SourceSafe", "Windows NT", "x86"],
        "resources": {
            "BSW": ["analysis", "debugging", "design", "documentation", "implementation", "project architect", "project lead", "project management", "research", "testing"],
        },
        "description": "PICASSO was a new simulation environment to automatically select, size, and cost equipment given theoretical process models. It took Hysys cases and did design and capital cost for a plant.",
    },
    {
        "id": 6,
        "name": "Health Care Interactive",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1995-04-01",
        "stop_date": "1995-08-01",
        "scope": "small",
        "technologies": ["C/C++", "CodeWarrior", "MacOS", "QuickTime"],
        "resources": {"BSW": ["design", "implementation"]},
        "description": "Health Care Interactive was a multi-media package and authoring tools for Health Care information kiosks. JV with B. Scriven.",
    },
    {
        "id": 7,
        "name": "OMDI Web Pages",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1996-01-01",
        "stop_date": None,
        "scope": "medium",
        "technologies": ["ADO", "ASP", "AWT", "C/C++", "CGI", "HTML", "IIS", "Java", "MS Access", "Oracle", "SQL"],
        "resources": {"BSW": ["design", "implementation"]},
        "description": "The Octavian Micro Development Inc. web site and online portfolio.",
    },
    {
        "id": 8,
        "name": "Content Initiative",
        "sub_project_of": None,
        "client": "Hyprotech Ltd.",
        "start_date": "1996-10-01",
        "stop_date": "1996-11-15",
        "scope": "small",
        "technologies": ["C/C++", "CORBA", "DOS", "OLE", "SOM", "Windows NT"],
        "resources": {"BSW": ["consultation", "documentation", "implementation", "research"]},
        "description": "Content initiative was evaluation of open data models and technologies for future Hyprotech projects.",
    },
    {
        "id": 9,
        "name": "PDXI/HTFS",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1996-11-01",
        "stop_date": "1996-12-30",
        "scope": "small",
        "technologies": ["C/C++", "CORBA", "DLL", "MSVC", "SOM", "VisualAge", "Windows NT 3.51"],
        "resources": {
            "BSW": ["analysis", "design", "implementation", "project lead", "testing"],
            "JAK": ["documentation", "research", "support"],
        },
        "description": "Technology demonstration for chemical processing using modern, enabling technologies.",
    },
    {
        "id": 10,
        "name": "OMDI Unit",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1997-01-01",
        "stop_date": "1997-04-01",
        "scope": "medium",
        "technologies": ["C/C++", "CFM", "CodeWarrior", "DLL", "SOM", "VB", "VBA", "XLL"],
        "resources": {
            "BSW": ["analysis", "design", "implementation", "maintenance", "project architect", "project lead", "testing"],
            "PLB": ["implementation", "testing"],
        },
        "description": "OMDI Unit libraries are robust tools for parsing and converting multi-dimensional units of measure. Exists as cross platform shared libraries, static libraries, XLL, SOM, Visual Basic wrappers, etc.",
    },
    {
        "id": 11,
        "name": "AEA OMDI Unit Integration",
        "sub_project_of": 5,
        "client": "AEA Engineering Technology Ltd.",
        "start_date": "1997-03-01",
        "stop_date": "1998-10-01",
        "scope": "small",
        "technologies": ["C/C++", "DLL", "MSVC", "Windows NT"],
        "resources": {"BSW": ["maintenance", "optimization"]},
        "description": "Integration and enhancement of OMDI Unit Library into PICASSO.",
    },
    {
        "id": 12,
        "name": "DroGIF",
        "sub_project_of": None,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1997-06-01",
        "stop_date": "1997-09-01",
        "scope": "small",
        "technologies": ["C/C++", "CGI", "CodeWarrior", "HTML", "MacOS", "QuickTime", "Windows 95/98", "Windows NT"],
        "resources": {"BSW": ["debugging", "documentation", "implementation"]},
        "description": "Bi-platform drag and drop animated GIF constructor. Also existed as CGI for Windows NT and CMM plug-in for MacOS. Implemented own BMP and GIF encoders/decoders.",
    },
    {
        "id": 13,
        "name": "QA Initiative",
        "sub_project_of": None,
        "client": "AEA Engineering Technology Ltd.",
        "start_date": "1997-06-01",
        "stop_date": "1997-06-30",
        "scope": "small",
        "technologies": [],
        "resources": {"BSW": ["consultation", "documentation"]},
        "description": "Evaluation of current processes and recommendation for QA policy.",
    },
    {
        "id": 14,
        "name": "Microbartender On-line",
        "sub_project_of": 7,
        "client": "Octavian Micro Development Inc.",
        "start_date": "1997-07-01",
        "stop_date": "1997-10-15",
        "scope": "medium",
        "technologies": ["C/C++", "CGI", "CodeWarrior", "HTML"],
        "resources": {"BSW": ["analysis", "design", "implementation", "research"]},
        "description": "MicroBartender on-line was an on-line drink recipe search engine and informational/educational web site.",
    },
    {
        "id": 15,
        "name": "GLOCO",
        "sub_project_of": None,
        "client": "Tetra Tech Ltd.",
        "start_date": "1997-08-01",
        "stop_date": "1999-02-01",
        "scope": "medium",
        "technologies": ["68k", "C/C++", "CFM", "CodeWarrior", "DLL", "Extend!", "MSVC", "MacOS", "Windows NT", "XCMD/XFCN", "x86"],
        "resources": {"BSW": ["debugging", "implementation", "maintenance", "porting"]},
        "description": "GLOCO is an environment simulation forecasting carbon and nitrogen levels around the world. Lead Bob Hudson.",
    },
    {
        "id": 16,
        "name": "Find File",
        "sub_project_of": None,
        "client": "OZ New Media Inc.",
        "start_date": "1997-09-01",
        "stop_date": "1997-10-15",
        "scope": "small",
        "technologies": ["AWT", "CodeWarrior", "DLL", "Java", "MSVC", "MacOS", "Windows 95/98"],
        "resources": {"BSW": ["design", "documentation", "implementation"]},
        "description": "FindFile was a JNI/RNI signed applet and library for browsing local MPEG content off CD-ROM from a remote HTML page.",
    },
    {
        "id": 17,
        "name": "Kineteql",
        "sub_project_of": None,
        "client": "University of Illinois at Urbana/Champagne",
        "start_date": "1997-09-01",
        "stop_date": "1997-11-01",
        "scope": "small",
        "technologies": ["C/C++", "CodeWarrior", "MacOS", "Windows 95/98", "Windows NT", "XLL"],
        "resources": {"BSW": ["debugging", "implementation"]},
        "description": "Kineteql was an Excel add-in to do tableau based equilibrium calculations.",
    },
    {
        "id": 18,
        "name": "Thermo Explorer",
        "sub_project_of": None,
        "client": "Sea++ Inc.",
        "start_date": "1998-01-01",
        "stop_date": "1998-05-01",
        "scope": "medium",
        "technologies": ["AWT", "C/C++", "CodeWarrior", "Java", "MSVC", "MacOS", "Windows 95/98", "Windows NT", "XLL"],
        "resources": {"BSW": ["analysis", "debugging", "design", "implementation", "translation"]},
        "description": "Thermo Explorer was an Excel add-in and Java applet for thermo-dynamic calculations and graphing.",
    },
    {
        "id": 19,
        "name": "Javequil",
        "sub_project_of": 17,
        "client": "University of Illinois at Urbana/Champagne",
        "start_date": "1998-04-01",
        "stop_date": "1998-05-15",
        "scope": "small",
        "technologies": ["AWT", "CodeWarrior", "Java"],
        "resources": {"BSW": ["debugging", "implementation", "translation"]},
        "description": "Javequil was a Java applet to do tableau based equilibrium calculations and graphing.",
    },
    {
        "id": 20,
        "name": "Casino",
        "sub_project_of": None,
        "client": "Donelon, King, and Associates",
        "start_date": "1998-06-01",
        "stop_date": "1998-07-15",
        "scope": "small",
        "technologies": ["CodeWarrior", "Java"],
        "resources": {
            "BSW": ["analysis", "consultation", "design", "implementation"],
            "JAK": ["analysis", "design", "implementation", "project lead"],
        },
        "description": "Transmission security and validation for on-line casino (ICrystal).",
    },
    {
        "id": 21,
        "name": "MOM Evaluation",
        "sub_project_of": None,
        "client": "Valmet Automation Inc.",
        "start_date": "1998-10-01",
        "stop_date": "1998-12-15",
        "scope": "small",
        "technologies": [],
        "resources": {
            "BSW": ["consultation", "documentation", "project lead", "research"],
            "JAK": ["documentation", "research"],
        },
        "description": "Message Oriented Middleware (MOM) evaluation and recommendation covering TIBCO, ActiveSoftware, M3, Vitria, SmartSockets, CORBA, and EJB.",
    },
    {
        "id": 22,
        "name": "On-line Store",
        "sub_project_of": None,
        "client": "Donelon, King, and Associates",
        "start_date": "1999-01-01",
        "stop_date": "1999-04-01",
        "scope": "small",
        "technologies": ["ADO", "ASP", "C/C++", "CGI", "CodeWarrior", "DOS", "HTML", "IIS", "Windows NT"],
        "resources": {
            "BSW": ["debugging", "implementation", "research"],
            "JAK": ["analysis", "design"],
        },
        "description": "Upload management for on-line store (CSM), including an upload CGI, ASP pages, and MS IIS configuration.",
    },
    {
        "id": 23,
        "name": "Polaris",
        "sub_project_of": None,
        "client": "Valmet Automation Inc.",
        "start_date": "1999-02-01",
        "stop_date": None,
        "scope": "large",
        "technologies": ["C/C++", "CodeWarrior", "JFC/SWING", "Java", "Oracle", "Rational Rose", "SQL", "SourceSafe", "UML", "UNIX", "Windows 95/98", "Windows NT"],
        "resources": {
            "BSW": ["analysis", "debugging", "design", "documentation", "maintenance", "support", "testing"],
        },
        "description": "Polaris is a 2-tier application for volumetric accounting (Marathon Ashland Pipelines). BSW responsible for core UI and utilities architecture, external library interfaces, and team support.",
    },
]


def create_sample_db(db_path: Union[str, Path] = ":memory:") -> sqlite3.Connection:
    """Create and populate the authentic OMDI Consulting Portfolio SQLite database."""
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA_SQL)

    cur = conn.cursor()
    # Check if already seeded
    existing = cur.execute("SELECT COUNT(*) FROM project_conf").fetchone()[0]
    if existing > 0:
        return conn

    clients = sorted({p["client"] for p in SEED_PROJECTS})
    client_map = {name: idx + 1 for idx, name in enumerate(clients)}
    cur.executemany(
        "INSERT INTO client_conf (id, name) VALUES (?, ?)",
        [(cid, name) for name, cid in client_map.items()],
    )

    scopes = ["small", "medium", "large"]
    scope_map = {name: idx + 1 for idx, name in enumerate(scopes)}
    cur.executemany(
        "INSERT INTO scope_conf (id, scope) VALUES (?, ?)",
        [(sid, name) for name, sid in scope_map.items()],
    )

    techs = sorted({t for p in SEED_PROJECTS for t in p["technologies"]})
    tech_map = {kw: idx + 1 for idx, kw in enumerate(techs)}
    cur.executemany(
        "INSERT INTO technology_conf (id, keyword) VALUES (?, ?)",
        [(tid, kw) for kw, tid in tech_map.items()],
    )

    resources = sorted({r for p in SEED_PROJECTS for r in p["resources"].keys()})
    res_map = {uid: idx + 1 for idx, uid in enumerate(resources)}
    cur.executemany(
        "INSERT INTO resource_conf (id, user_id) VALUES (?, ?)",
        [(rid, uid) for uid, rid in res_map.items()],
    )

    resps = sorted(
        {resp for p in SEED_PROJECTS for rlist in p["resources"].values() for resp in rlist}
    )
    resp_map = {name: idx + 1 for idx, name in enumerate(resps)}
    cur.executemany(
        "INSERT INTO responsibility_conf (id, name) VALUES (?, ?)",
        [(rid, name) for name, rid in resp_map.items()],
    )

    # Insert projects in two passes (parent projects first, then sub_project_of links)
    for p in SEED_PROJECTS:
        cur.execute(
            """INSERT INTO project_conf
               (id, name, start_date, stop_date, description, sub_project_of, scope_id, client_id)
               VALUES (?, ?, ?, ?, ?, NULL, ?, ?)""",
            (
                p["id"],
                p["name"],
                p["start_date"],
                p["stop_date"],
                p["description"],
                scope_map[p["scope"]],
                client_map[p["client"]],
            ),
        )
    for p in SEED_PROJECTS:
        if p["sub_project_of"] is not None:
            cur.execute(
                "UPDATE project_conf SET sub_project_of = ? WHERE id = ?",
                (p["sub_project_of"], p["id"]),
            )
        for kw in p["technologies"]:
            cur.execute(
                "INSERT INTO technology_xref (project_id, technology_id) VALUES (?, ?)",
                (p["id"], tech_map[kw]),
            )
        for uid, resp_list in p["resources"].items():
            rid = res_map[uid]
            cur.execute(
                "INSERT INTO resource_xref (resource_id, project_id) VALUES (?, ?)",
                (rid, p["id"]),
            )
            for rname in resp_list:
                cur.execute(
                    """INSERT INTO responsibility_xref (project_id, resource_id, responsibility_id)
                       VALUES (?, ?, ?)""",
                    (p["id"], rid, resp_map[rname]),
                )

    conn.commit()
    return conn


def inspect_schema(conn: sqlite3.Connection) -> List[dict]:
    """Inspect all tables, columns, primary keys, foreign keys, and row counts."""
    cur = conn.cursor()
    tables = [
        row[0]
        for row in cur.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ).fetchall()
    ]
    result: List[dict] = []
    for tbl in tables:
        cols = [
            {
                "cid": r[0],
                "name": r[1],
                "type": r[2],
                "notnull": bool(r[3]),
                "default": r[4],
                "pk": bool(r[5]),
            }
            for r in cur.execute(f'PRAGMA table_info("{tbl}")').fetchall()
        ]
        fks = [
            {
                "from": r[3],
                "table": r[2],
                "to": r[4],
                "on_delete": r[6],
            }
            for r in cur.execute(f'PRAGMA foreign_key_list("{tbl}")').fetchall()
        ]
        count = cur.execute(f'SELECT COUNT(*) FROM "{tbl}"').fetchone()[0]
        result.append(
            {
                "table": tbl,
                "row_count": count,
                "columns": cols,
                "foreign_keys": fks,
            }
        )
    return result


_SAFE_PREFIX = re.compile(r"^\s*(SELECT|WITH|PRAGMA|EXPLAIN)\b", re.IGNORECASE)
_FORBIDDEN_KW = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX)\b",
    re.IGNORECASE,
)


def run_query(
    conn: sqlite3.Connection,
    sql: str,
    params: Sequence[Any] = (),
    read_only: bool = True,
    max_rows: int = 1000,
) -> dict:
    """Execute a SQL query safely and return structured rows + HTML export."""
    stripped = sql.strip().rstrip(";").strip()
    if not stripped:
        raise ValueError("Empty SQL query")
    if read_only:
        if ";" in stripped:
            raise PermissionError("Multiple SQL statements are not allowed in read-only mode")
        if not _SAFE_PREFIX.match(stripped) or _FORBIDDEN_KW.search(stripped):
            raise PermissionError("Only read-only SELECT/WITH/PRAGMA/EXPLAIN queries are permitted")

    cur = conn.cursor()
    cur.execute(stripped, params)
    columns = [d[0] for d in (cur.description or [])]
    fetched = cur.fetchmany(max_rows)
    rows = [list(r) for r in fetched]
    return {
        "sql": stripped,
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
        "html": query_to_html(stripped, columns, rows),
    }


def query_to_html(sql: str, columns: Sequence[str], rows: Sequence[Sequence[Any]]) -> str:
    """HTML table renderer modeled on `SQLQuery.toHTML()`."""
    parts = [
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>SQLTest Query Results</title></head><body>",
        f"<h2>Query:</h2><blockquote><code>{html.escape(sql)}</code></blockquote>",
        '<table border="1" cellspacing="0" cellpadding="6" width="100%"><thead><tr>',
    ]
    for col in columns:
        parts.append(f"<th>{html.escape(str(col))}</th>")
    parts.append("</tr></thead><tbody>")
    for row in rows:
        parts.append("<tr>")
        for val in row:
            if val is None:
                parts.append("<td><em>NULL</em></td>")
            else:
                align = "right" if isinstance(val, (int, float)) else "left"
                parts.append(f'<td align="{align}">{html.escape(str(val))}</td>')
        parts.append("</tr>")
    parts.append("</tbody></table></body></html>")
    return "\n".join(parts)


def _fetch_portfolio_records(conn: sqlite3.Connection) -> List[dict]:
    cur = conn.cursor()
    projects = cur.execute(
        """SELECT p.id, p.name, p.start_date, p.stop_date, p.description,
                  p.sub_project_of, parent.name AS parent_name,
                  c.name AS client_name, s.scope AS scope_name
           FROM project_conf p
           JOIN client_conf c ON c.id = p.client_id
           LEFT JOIN scope_conf s ON s.id = p.scope_id
           LEFT JOIN project_conf parent ON parent.id = p.sub_project_of
           ORDER BY p.start_date, p.id"""
    ).fetchall()

    records: List[dict] = []
    for p in projects:
        pid = p["id"]
        techs = [
            r[0]
            for r in cur.execute(
                """SELECT t.keyword
                   FROM technology_conf t
                   JOIN technology_xref x ON x.technology_id = t.id
                   WHERE x.project_id = ?
                   ORDER BY t.keyword""",
                (pid,),
            ).fetchall()
        ]
        res_rows = cur.execute(
            """SELECT r.id, r.user_id
               FROM resource_conf r
               JOIN resource_xref x ON x.resource_id = r.id
               WHERE x.project_id = ?
               ORDER BY r.user_id""",
            (pid,),
        ).fetchall()
        resources = []
        for rr in res_rows:
            resps = [
                x[0]
                for x in cur.execute(
                    """SELECT rc.name
                       FROM responsibility_conf rc
                       JOIN responsibility_xref rx ON rx.responsibility_id = rc.id
                       WHERE rx.project_id = ? AND rx.resource_id = ?
                       ORDER BY rc.name""",
                    (pid, rr["id"]),
                ).fetchall()
            ]
            resources.append({"user_id": rr["user_id"], "responsibilities": resps})

        records.append(
            {
                "id": pid,
                "name": p["name"],
                "sub_project_of": p["parent_name"],
                "client": p["client_name"],
                "start_date": p["start_date"],
                "stop_date": p["stop_date"],
                "scope": p["scope_name"],
                "technologies": techs,
                "resources": resources,
                "description": p["description"],
            }
        )
    return records


def dump_portfolio_legacy_html(conn: sqlite3.Connection) -> str:
    """Faithful port of `ProjectDump.java` -> classic `projectdump.htm` markup."""
    records = _fetch_portfolio_records(conn)
    lines = ["<HTML><BODY>"]
    for rec in records:
        lines.append(f"<B>Project: </B>{html.escape(rec['name'])}")
        if rec["sub_project_of"]:
            lines.append(f"<B>Sub-project of:</B> {html.escape(rec['sub_project_of'])}")
        lines.append("<BR>")
        lines.append(f"<B>Client:</B> {html.escape(rec['client'])}<BR>")
        lines.append(f"<B>Start Date:</B> {html.escape(rec['start_date'])}<BR>")
        stop_html = "<I>open</I>" if not rec["stop_date"] else html.escape(rec["stop_date"])
        lines.append(f"<B>Stop Date:</B> {stop_html}<BR>")
        if rec["scope"]:
            lines.append(f"<B>Scope:</B> {html.escape(rec['scope'])}<BR>")
        if rec["technologies"]:
            lines.append("<B>Technology:</B><BLOCKQUOTE>")
            lines.append(", ".join(html.escape(t) for t in rec["technologies"]) + "</BLOCKQUOTE>")
        for r in rec["resources"]:
            lines.append(f"<B>Resource:</B> {html.escape(r['user_id'])}<BLOCKQUOTE>")
            lines.append(", ".join(html.escape(x) for x in r["responsibilities"]) + "</BLOCKQUOTE>")
        lines.append("<B>Description:</B><BLOCKQUOTE>")
        lines.append(html.escape(rec["description"]))
        lines.append("</BLOCKQUOTE><HR><BR>")
    lines.append("</BODY></HTML>")
    return "\n".join(lines)


def dump_portfolio_html(conn: sqlite3.Connection, title: str = "OMDI Consulting Portfolio") -> str:
    """Modern responsive HTML portfolio export generated from the SQLite database."""
    records = _fetch_portfolio_records(conn)
    cards: List[str] = []
    for rec in records:
        sub_badge = (
            f' <span class="sub">Sub-project of {html.escape(rec["sub_project_of"])}</span>'
            if rec["sub_project_of"]
            else ""
        )
        stop_label = html.escape(rec["stop_date"]) if rec["stop_date"] else "<em>open</em>"
        tech_badges = "".join(
            f'<span class="tag">{html.escape(t)}</span>' for t in rec["technologies"]
        )
        res_items = "".join(
            f"<li><strong>{html.escape(r['user_id'])}</strong>: {html.escape(', '.join(r['responsibilities']))}</li>"
            for r in rec["resources"]
        )
        cards.append(
            f"""<article class="card">
  <div class="card-head">
    <h2>{html.escape(rec['name'])}{sub_badge}</h2>
    <span class="scope scope-{html.escape(rec['scope'] or 'small')}">{html.escape(rec['scope'] or '')}</span>
  </div>
  <div class="meta">
    <span><strong>Client:</strong> {html.escape(rec['client'])}</span>
    <span><strong>Dates:</strong> {html.escape(rec['start_date'])} &rarr; {stop_label}</span>
  </div>
  <p class="desc">{html.escape(rec['description'])}</p>
  {'<div class="tags">' + tech_badges + '</div>' if tech_badges else ''}
  {'<ul class="res">' + res_items + '</ul>' if res_items else ''}
</article>"""
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1.25rem; color: #1e293b; background: #f8fafc; }}
  h1 {{ font-size: 1.85rem; margin-bottom: 0.25rem; }}
  .subtitle {{ color: #64748b; margin-bottom: 2rem; }}
  .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 1.25rem 1.5rem; margin-bottom: 1.1rem; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }}
  .card-head {{ display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; }}
  .card-head h2 {{ margin: 0; font-size: 1.2rem; color: #0f172a; }}
  .sub {{ font-size: 0.8rem; font-weight: 500; color: #475569; background: #f1f5f9; padding: 2px 8px; border-radius: 999px; margin-left: 0.5rem; }}
  .scope {{ font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; padding: 3px 9px; border-radius: 999px; font-weight: 600; }}
  .scope-large {{ background: #dbeafe; color: #1d4ed8; }}
  .scope-medium {{ background: #fef3c7; color: #b45309; }}
  .scope-small {{ background: #dcfce7; color: #15803d; }}
  .meta {{ display: flex; flex-wrap: wrap; gap: 1.25rem; font-size: 0.88rem; color: #475569; margin: 0.5rem 0 0.75rem; }}
  .desc {{ margin: 0 0 0.75rem; line-height: 1.55; }}
  .tags {{ display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.75rem; }}
  .tag {{ font-size: 0.75rem; background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; padding: 2px 7px; border-radius: 4px; font-family: ui-monospace, monospace; }}
  .res {{ margin: 0; padding-left: 1.2rem; font-size: 0.86rem; color: #334155; }}
</style>
</head>
<body>
  <h1>{html.escape(title)}</h1>
  <p class="subtitle">{len(records)} consulting engagements &middot; Generated by OMDI SQLInspector / ProjectDump</p>
  {''.join(cards)}
</body>
</html>"""


class SQLInspector:
    """High-level facade wrapping a SQLite connection for schema inspection, queries, and portfolio dump."""

    def __init__(self, db_path: Union[str, Path] = ":memory:", seed_sample: bool = True) -> None:
        if seed_sample:
            self.conn = create_sample_db(db_path)
        else:
            self.conn = sqlite3.connect(str(db_path))
            self.conn.row_factory = sqlite3.Row

    def schema(self) -> List[dict]:
        return inspect_schema(self.conn)

    def query(self, sql: str, read_only: bool = True) -> dict:
        return run_query(self.conn, sql, read_only=read_only)

    def portfolio_records(self) -> List[dict]:
        return _fetch_portfolio_records(self.conn)

    def dump_html(self, legacy: bool = False) -> str:
        return dump_portfolio_legacy_html(self.conn) if legacy else dump_portfolio_html(self.conn)

    def close(self) -> None:
        self.conn.close()
