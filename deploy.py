#!/usr/bin/env python3
"""Deployment tool for the D:\\legacy Modernization Portal & MCP Server.

Deploys:
  1. Static portal, 9 interactive HTML5/JS demos, extracted JSON data, sprite/map assets,
     specs/READMEs, and SKILL.md docs -> /var/www/html/legacy/  (excluding turf/)
  2. Python scientific/utility packages + dual-mode MCP server -> /opt/legacy-mcp/

Reads SFTP/SSH credentials from local gitignored .deploy.env or environment variables (SFTP_HOST, SFTP_PORT, SFTP_USER, SFTP_PASSWORD).

Usage:
    py deploy.py --dry-run
    py deploy.py --web-only
    py deploy.py --all
"""

import argparse
import io
import os
import posixpath
import stat
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULT_ENV_FILES = [
    ROOT / ".deploy.env",
]

WEB_ROOT_FILES = ["index.html", "portal.css", "portal.js", "projects.json", "README.md"]
EXCLUDED_DIR_NAMES = {"__pycache__", ".git", ".idea", "node_modules", "turf", "tests", ".venv"}


def load_env_file(path: Path) -> dict:
    values = {}
    if not path.is_file():
        return values
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
            v = v[1:-1]
        values[k.strip()] = v
    return values


def resolve_config(args) -> dict:
    env_data = {}
    env_candidates = [Path(args.env_file)] if args.env_file else DEFAULT_ENV_FILES
    for candidate in env_candidates:
        if candidate.is_file():
            env_data = load_env_file(candidate)
            break

    def get(cli, key, default=None):
        if cli is not None:
            return cli
        if os.environ.get(key):
            return os.environ[key]
        return env_data.get(key, default)

    return {
        "host": get(args.host, "SFTP_HOST", ""),
        "port": int(get(args.port, "SFTP_PORT", "22")),
        "user": get(args.user, "SFTP_USER", ""),
        "password": get(None, "SFTP_PASSWORD", None),
        "web_dir": (args.web_dir or "/var/www/html/legacy").rstrip("/"),
        "mcp_dir": (args.mcp_dir or "/opt/legacy-mcp").rstrip("/"),
    }


def collect_web_files() -> list:
    files = []
    for name in WEB_ROOT_FILES:
        p = ROOT / name
        if p.is_file():
            files.append((p, name))

    # mcp/README.md (public MCP API docs for portal modal)
    mcp_readme = ROOT / "mcp" / "README.md"
    if mcp_readme.is_file():
        files.append((mcp_readme, "mcp/README.md"))

    # skills/*/SKILL.md
    for smd in sorted((ROOT / "skills").glob("*/SKILL.md")):
        files.append((smd, smd.relative_to(ROOT).as_posix()))

    # projects/<slug>/{README.md, SPEC.md, web/**, data/**}
    for proj in sorted((ROOT / "projects").iterdir()):
        if not proj.is_dir():
            continue
        for doc_name in ("README.md", "SPEC.md"):
            dp = proj / doc_name
            if dp.is_file():
                files.append((dp, dp.relative_to(ROOT).as_posix()))
        for sub_name in ("web", "data"):
            sub = proj / sub_name
            if not sub.is_dir():
                continue
            for p in sorted(sub.rglob("*")):
                if p.is_file() and not any(part in EXCLUDED_DIR_NAMES for part in p.parts):
                    files.append((p, p.relative_to(ROOT).as_posix()))
    return files


def collect_mcp_files() -> list:
    files = []
    for rel in ("projects.json", "mcp/legacy_mcp_server.py", "mcp/README.md", "mcp/test_mcp_server.py"):
        p = ROOT / rel
        if p.is_file():
            files.append((p, rel))

    for smd in sorted((ROOT / "skills").glob("*/SKILL.md")):
        files.append((smd, smd.relative_to(ROOT).as_posix()))

    for pkg in ("kinetql", "chem-thermo", "numerical-imaging", "dev-utilities"):
        for sub_name in ("python", "data"):
            sub = ROOT / "projects" / pkg / sub_name
            if not sub.is_dir():
                continue
            for p in sorted(sub.rglob("*")):
                if p.is_file() and "__pycache__" not in p.parts and not p.name.endswith(".pyc"):
                    files.append((p, p.relative_to(ROOT).as_posix()))
    return files


def ensure_remote_dir(sftp, remote_dir: str, cache: set):
    if remote_dir in cache or remote_dir in ("", "/"):
        return
    parent = posixpath.dirname(remote_dir)
    if parent and parent != remote_dir:
        ensure_remote_dir(sftp, parent, cache)
    try:
        st = sftp.stat(remote_dir)
        if not stat.S_ISDIR(st.st_mode):
            raise RuntimeError(f"Not a directory on remote: {remote_dir}")
    except FileNotFoundError:
        sftp.mkdir(remote_dir)
    cache.add(remote_dir)


def upload_tarball(client, sftp, items: list, remote_root: str, label: str) -> int:
    """Pack items into an in-memory tar.gz, transfer once, and extract remotely (fast!)."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        for local_path, rel_posix in items:
            tf.add(str(local_path), arcname=rel_posix)
    data = buf.getvalue()
    tmp_remote = f"/tmp/legacy_deploy_{label}.tar.gz"
    with sftp.open(tmp_remote, "wb") as rf:
        rf.write(data)
    cmd = f"mkdir -p {remote_root} && tar -xzf {tmp_remote} -C {remote_root} && rm -f {tmp_remote}"
    _, out, err = client.exec_command(cmd)
    rc = out.channel.recv_exit_status()
    if rc != 0:
        raise RuntimeError(f"Remote extract failed ({label}): " + err.read().decode("utf-8", errors="replace"))
    print(f"Deployed {label} -> {remote_root}: {len(items)} files ({len(data)/1024:.1f} KB tar.gz)")
    return len(items)


def main() -> int:
    parser = argparse.ArgumentParser(description="Deploy Legacy Modernization Portal & MCP Server.")
    parser.add_argument("--all", action="store_true", help="Deploy both web portal and MCP backend")
    parser.add_argument("--web-only", action="store_true", help="Deploy static web portal & demos only")
    parser.add_argument("--mcp-only", action="store_true", help="Deploy MCP server & Python packages only")
    parser.add_argument("--dry-run", action="store_true", help="List counts without uploading")
    parser.add_argument("--force", action="store_true", help="Upload all files even if unchanged")
    parser.add_argument("--host", help="SSH host")
    parser.add_argument("--port", type=int, help="SSH port")
    parser.add_argument("--user", help="SSH user")
    parser.add_argument("--web-dir", default="/var/www/html/legacy", help="Remote Apache docroot subpath")
    parser.add_argument("--mcp-dir", default="/opt/legacy-mcp", help="Remote MCP backend dir")
    parser.add_argument("--env-file", help="Path to .deploy.env")
    args = parser.parse_args()

    do_web = args.all or args.web_only or (not args.mcp_only)
    do_mcp = args.all or args.mcp_only or (not args.web_only)

    web_files = collect_web_files() if do_web else []
    mcp_files = collect_mcp_files() if do_mcp else []

    print(f"Prepared {len(web_files)} web files (-> {args.web_dir}) and {len(mcp_files)} MCP files (-> {args.mcp_dir})")
    if args.dry_run:
        return 0

    import paramiko

    cfg = resolve_config(args)
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(
        hostname=cfg["host"],
        port=cfg["port"],
        username=cfg["user"],
        password=cfg["password"],
        timeout=20,
        look_for_keys=False,
        allow_agent=False,
    )

    try:
        # Ensure target directories exist & are owned by deploy user
        cmds = []
        if do_web:
            cmds.append(f"sudo mkdir -p {cfg['web_dir']} && sudo chown -R {cfg['user']}:{cfg['user']} {cfg['web_dir']}")
        if do_mcp:
            cmds.append(f"sudo mkdir -p {cfg['mcp_dir']} && sudo chown -R {cfg['user']}:{cfg['user']} {cfg['mcp_dir']}")
        if cmds:
            _, out, err = client.exec_command(" && ".join(cmds))
            rc = out.channel.recv_exit_status()
            if rc != 0:
                raise RuntimeError(err.read().decode("utf-8", errors="replace"))

        sftp = client.open_sftp()
        if do_web:
            upload_tarball(client, sftp, web_files, cfg["web_dir"], "web")
        if do_mcp:
            upload_tarball(client, sftp, mcp_files, cfg["mcp_dir"], "mcp")
        sftp.close()
    finally:
        client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
