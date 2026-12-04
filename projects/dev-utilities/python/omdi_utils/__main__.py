"""Unified JSON CLI for OMDI Developer Utilities (`py -m omdi_utils ...`).

Subcommands:
  vestcalc   Solium stock-option vesting calculator
  genealogy  Balanced n-ary partner tree, placement, swap, and sales/referral reports
  des        64-bit DES block cipher (ECB/CBC, hex or UTF-8)
  keyutil    OMDI salted key packer/unpacker & 11-char alphabet encoder
  uu         OMDI UUCoder uuencode/uudecode
  ulaw       Sun .au 8-bit mu-law audio synthesizer & decoder
  date       Multi-format DateParser -> YYYYMMDDHHMMSS & ISO-8601
  xml        Hand-rolled state-machine XML parser, path resolver & pretty-printer
  guid       16-byte network-order GUID generator & decoder
  scanner    DFA NumberScanner & StringUtil pad helper
  sql        SQLite schema browser, safe query runner & HTML portfolio dumper
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path
from typing import Any, List, Optional

from .codecs import DESCipher, KeyUtil, SunAudioCodec, UUCoder
from .genealogy import GenealogyTree, PartnerData, SaleRecord
from .parsers import DateParser, GUID, NumberScanner, StringUtil, XMLReader, XMLUtil, XMLWriter
from .sql_inspector import SQLInspector
from .vestcalc import VestCalc


def _emit(payload: Any) -> int:
    print(json.dumps(payload, indent=2, default=str))
    return 0


def _cmd_vestcalc(args: argparse.Namespace) -> int:
    if args.file:
        vc = VestCalc.from_file(args.file)
    elif args.events:
        events = json.loads(args.events)
        vc = VestCalc.from_events(events, as_of_date=args.as_of, market_price=args.market_price)
    else:
        vc = VestCalc.from_text(sys.stdin.read())
    return _emit(vc.to_dict())


def _cmd_genealogy(args: argparse.Namespace) -> int:
    tree = GenealogyTree.sample_tree()
    if args.add:
        for spec in args.add:
            # Format: uid:name[:diamond[:parent_id]]
            parts = spec.split(":")
            uid = parts[0]
            name = parts[1] if len(parts) > 1 else uid
            is_diamond = (parts[2].lower() in ("1", "true", "diamond", "yes")) if len(parts) > 2 else False
            parent_id = parts[3] if len(parts) > 3 and parts[3] else None
            tree.add_partner(PartnerData(user_id=uid, name=name, is_diamond=is_diamond), parent_id=parent_id)
    if args.swap:
        a, b = args.swap
        tree.swap(a, b)

    if args.report == "sales":
        return _emit(tree.aggregate_sales_report(partner_id=args.partner))
    if args.report == "referrals":
        return _emit(tree.referrals_report(sponsor_id=args.partner or tree.root.user_id))
    return _emit(tree.to_dict())


def _cmd_des(args: argparse.Namespace) -> int:
    key = bytes.fromhex(args.key_hex) if args.key_hex else args.key.encode("utf-8")
    iv = bytes.fromhex(args.iv_hex) if args.iv_hex else (args.iv.encode("utf-8") if args.iv else None)
    cipher = DESCipher(key)
    if args.op == "encrypt":
        pt = bytes.fromhex(args.hex_input) if args.hex_input else args.text.encode("utf-8")
        ct = cipher.encrypt(pt, mode=args.mode, iv=iv, pad=not args.no_pad)
        return _emit(
            {
                "op": "encrypt",
                "mode": args.mode.upper(),
                "ciphertext_hex": ct.hex().upper(),
                "ciphertext_base64": base64.b64encode(ct).decode("ascii"),
                "length": len(ct),
            }
        )
    else:
        ct = bytes.fromhex(args.hex_input) if args.hex_input else base64.b64decode(args.text)
        pt = cipher.decrypt(ct, mode=args.mode, iv=iv, unpad=not args.no_pad)
        return _emit(
            {
                "op": "decrypt",
                "mode": args.mode.upper(),
                "plaintext_hex": pt.hex().upper(),
                "plaintext_utf8": pt.decode("utf-8", errors="replace"),
                "length": len(pt),
            }
        )


def _cmd_keyutil(args: argparse.Namespace) -> int:
    if args.op == "make":
        salt = args.salt or KeyUtil.make_salt()
        key = KeyUtil.make_key(salt, args.text)
        alpha = KeyUtil.key_to_alpha(key)
        return _emit(
            {
                "salt": salt,
                "text": args.text,
                "key_hex": key.hex().upper(),
                "alpha11": alpha,
            }
        )
    elif args.op == "break":
        if args.alpha:
            key = KeyUtil.alpha_to_key(args.alpha)
        else:
            key = bytes.fromhex(args.key_hex)
        salt, text = KeyUtil.break_key(key)
        return _emit(
            {
                "key_hex": key.hex().upper(),
                "alpha11": KeyUtil.key_to_alpha(key),
                "salt": salt,
                "text": text,
                "checksum_valid": True,
            }
        )
    elif args.op == "salt":
        return _emit({"salt": KeyUtil.make_salt()})
    raise ValueError(f"Unknown keyutil op: {args.op}")


def _cmd_uu(args: argparse.Namespace) -> int:
    if args.op == "encode":
        raw = bytes.fromhex(args.hex_input) if args.hex_input else args.text.encode("utf-8")
        encoded = UUCoder.encode(raw)
        return _emit({"op": "encode", "encoded": encoded, "byte_length": len(raw)})
    else:
        raw_text = Path(args.file).read_text(encoding="utf-8") if args.file else args.text
        decoded = UUCoder.decode(raw_text)
        return _emit(
            {
                "op": "decode",
                "decoded_utf8": decoded.decode("utf-8", errors="replace"),
                "decoded_hex": decoded.hex().upper(),
                "byte_length": len(decoded),
            }
        )


def _cmd_ulaw(args: argparse.Namespace) -> int:
    if args.decode:
        au_bytes = Path(args.decode).read_bytes()
        info = SunAudioCodec.decode_au(au_bytes)
        return _emit(
            {
                "magic": info["magic"],
                "data_offset": info["data_offset"],
                "data_size": info["data_size"],
                "data_format": info["data_format"],
                "sample_rate": info["sample_rate"],
                "channels": info["channels"],
                "info": info["info"],
                "duration_s": info["duration_s"],
                "preview_mulaw_hex": info["mulaw_bytes"][:16].hex().upper(),
            }
        )
    au_bytes = SunAudioCodec.synthesize_tone_au(
        freq_hz=args.freq,
        duration_s=args.duration,
        waveform=args.waveform,
        sample_rate=args.sample_rate,
    )
    if args.output:
        Path(args.output).write_bytes(au_bytes)
    info = SunAudioCodec.decode_au(au_bytes)
    return _emit(
        {
            "output": args.output,
            "bytes": len(au_bytes),
            "freq_hz": args.freq,
            "duration_s": info["duration_s"],
            "waveform": args.waveform,
            "sample_rate": info["sample_rate"],
            "magic": info["magic"],
            "header_hex": au_bytes[:28].hex().upper(),
        }
    )


def _cmd_date(args: argparse.Namespace) -> int:
    if args.mode == "time":
        val = DateParser.parse_time(args.input)
        return _emit({"input": args.input, "mode": "time", "long_time": val})
    if args.mode == "date":
        val = DateParser.parse_date(args.input, min_year=args.min_year)
        return _emit({"input": args.input, "mode": "date", "long_date": val, "iso8601": DateParser.to_iso(val)})
    return _emit(DateParser.parse_with_details(args.input, min_year=args.min_year))


def _cmd_xml(args: argparse.Namespace) -> int:
    src = Path(args.file).read_text(encoding="utf-8") if args.file else args.text
    reader = XMLReader(src)
    root = reader.parse()
    payload: dict = {
        "tree": root.to_dict(),
        "comments": reader.comments,
        "pretty": XMLWriter.write_pretty(root),
        "compact": XMLWriter.write_all(root),
    }
    if args.resolve:
        resolved = XMLUtil.resolve(root, args.resolve)
        if resolved is None:
            payload["resolved"] = None
        elif hasattr(resolved, "to_dict"):
            payload["resolved"] = resolved.to_dict()  # type: ignore[union-attr]
        else:
            payload["resolved"] = {"attribute": resolved.name, "value": resolved.value}  # type: ignore[union-attr]
    return _emit(payload)


def _cmd_guid(args: argparse.Namespace) -> int:
    if args.decode:
        g = GUID.from_string(args.decode)
        return _emit(g.decode())
    generated = [GUID.generate(ip=args.ip).decode() for _ in range(args.count)]
    return _emit(generated[0] if args.count == 1 else {"guids": generated})


def _cmd_scanner(args: argparse.Namespace) -> int:
    if args.pad is not None:
        dir_map = {"left": StringUtil.PAD_LEFT, "center": StringUtil.PAD_CENTER, "right": StringUtil.PAD_RIGHT}
        padded = StringUtil.pad(args.pad_char, args.pad, dir_map[args.pad_dir], args.text)
        return _emit({"input": args.text, "padded": padded, "length": len(padded) if padded else 0})
    tokens = NumberScanner(args.text).scan_all()
    return _emit({"input": args.text, "tokens": tokens})


def _cmd_sql(args: argparse.Namespace) -> int:
    inspector = SQLInspector(db_path=args.db or ":memory:", seed_sample=(args.db is None))
    try:
        if args.action == "schema":
            return _emit({"tables": inspector.schema()})
        if args.action == "query":
            res = inspector.query(args.query, read_only=True)
            return _emit(res)
        if args.action == "dump":
            html_out = inspector.dump_html(legacy=args.legacy)
            if args.output:
                Path(args.output).write_text(html_out, encoding="utf-8")
            return _emit(
                {
                    "project_count": len(inspector.portfolio_records()),
                    "legacy_format": args.legacy,
                    "output": args.output,
                    "html_length": len(html_out),
                    "html": None if args.output else html_out,
                }
            )
        raise ValueError(f"Unknown sql action: {args.action}")
    finally:
        inspector.close()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="omdi_utils", description="OMDI Developer Utilities & Codec CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    # vestcalc
    p_vc = sub.add_parser("vestcalc", help="Solium stock-option vesting calculator")
    p_vc.add_argument("--file", help="Path to Solium .test input file")
    p_vc.add_argument("--events", help="JSON array of {type,uid,date,shares,strike_price|sale_price|multiplier}")
    p_vc.add_argument("--as-of", type=int, default=20140101, help="As-of date YYYYMMDD")
    p_vc.add_argument("--market-price", type=float, default=1.0, help="Market price on as-of date")
    p_vc.set_defaults(func=_cmd_vestcalc)

    # genealogy
    p_gen = sub.add_parser("genealogy", help="Balanced n-ary partner tree & reports")
    p_gen.add_argument("--add", action="append", help="Add partner uid:name[:diamond[:parent_id]]")
    p_gen.add_argument("--swap", nargs=2, metavar=("ID_A", "ID_B"), help="Swap two partners")
    p_gen.add_argument("--report", choices=["tree", "sales", "referrals"], default="tree")
    p_gen.add_argument("--partner", help="Partner ID for sales/referrals report")
    p_gen.set_defaults(func=_cmd_genealogy)

    # des
    p_des = sub.add_parser("des", help="64-bit DES block cipher (educational)")
    p_des.add_argument("op", choices=["encrypt", "decrypt"])
    p_des.add_argument("--key", help="8-byte UTF-8 key")
    p_des.add_argument("--key-hex", help="16-hex-char 64-bit key")
    p_des.add_argument("--text", help="UTF-8 plaintext (encrypt) or base64 ciphertext (decrypt)")
    p_des.add_argument("--hex-input", help="Raw hex input bytes")
    p_des.add_argument("--mode", choices=["ECB", "CBC", "ecb", "cbc"], default="ECB")
    p_des.add_argument("--iv", help="8-byte UTF-8 IV for CBC")
    p_des.add_argument("--iv-hex", help="16-hex-char IV for CBC")
    p_des.add_argument("--no-pad", action="store_true", help="Disable PKCS#7 padding")
    p_des.set_defaults(func=_cmd_des)

    # keyutil
    p_ku = sub.add_parser("keyutil", help="OMDI salted key & 11-char alphabet codec")
    p_ku.add_argument("op", choices=["make", "break", "salt"])
    p_ku.add_argument("--salt", help="2-char salt from [a-zA-Z0-9./]")
    p_ku.add_argument("--text", help="8-char text from [a-zA-Z0-9./]")
    p_ku.add_argument("--alpha", help="11-char encoded key string")
    p_ku.add_argument("--key-hex", help="16-hex-char 8-byte key")
    p_ku.set_defaults(func=_cmd_keyutil)

    # uu
    p_uu = sub.add_parser("uu", help="OMDI UUCoder uuencode/uudecode")
    p_uu.add_argument("op", choices=["encode", "decode"])
    p_uu.add_argument("--text", default="", help="Text to encode or decode")
    p_uu.add_argument("--hex-input", help="Hex bytes to encode")
    p_uu.add_argument("--file", help="Input file to decode")
    p_uu.set_defaults(func=_cmd_uu)

    # ulaw
    p_ul = sub.add_parser("ulaw", help="Sun .au 8-bit mu-law audio codec")
    p_ul.add_argument("--freq", type=float, default=440.0)
    p_ul.add_argument("--duration", type=float, default=0.5)
    p_ul.add_argument("--waveform", choices=["sine", "square", "triangle", "sawtooth", "chirp"], default="sine")
    p_ul.add_argument("--sample-rate", type=int, default=8000)
    p_ul.add_argument("--output", help="Write .au file to path")
    p_ul.add_argument("--decode", help="Inspect/decode an existing .au file")
    p_ul.set_defaults(func=_cmd_ulaw)

    # date
    p_dt = sub.add_parser("date", help="Multi-format DateParser")
    p_dt.add_argument("input", help="Date or time string")
    p_dt.add_argument("--mode", choices=["datetime", "date", "time"], default="datetime")
    p_dt.add_argument("--min-year", type=int, default=1968)
    p_dt.set_defaults(func=_cmd_date)

    # xml
    p_xml = sub.add_parser("xml", help="State-machine XMLReader/Writer & path resolver")
    p_xml.add_argument("--text", help="XML input string")
    p_xml.add_argument("--file", help="XML input file")
    p_xml.add_argument("--resolve", help="Path expression, e.g. abc.a[1] or abc.b#c")
    p_xml.set_defaults(func=_cmd_xml)

    # guid
    p_guid = sub.add_parser("guid", help="16-byte OMDI GUID generator/decoder")
    p_guid.add_argument("--ip", default="127.0.0.1")
    p_guid.add_argument("--count", type=int, default=1)
    p_guid.add_argument("--decode", help="32-char hex GUID to decode")
    p_guid.set_defaults(func=_cmd_guid)

    # scanner
    p_sc = sub.add_parser("scanner", help="DFA NumberScanner & StringUtil pad")
    p_sc.add_argument("text", help="Input text")
    p_sc.add_argument("--pad", type=int, help="Target padded length (enables StringUtil.pad)")
    p_sc.add_argument("--pad-char", default="0")
    p_sc.add_argument("--pad-dir", choices=["left", "center", "right"], default="left")
    p_sc.set_defaults(func=_cmd_scanner)

    # sql
    p_sql = sub.add_parser("sql", help="SQLite schema inspector, query runner & portfolio dumper")
    p_sql.add_argument("action", choices=["schema", "query", "dump"])
    p_sql.add_argument("--db", help="Optional path to SQLite DB (defaults to seeded in-memory OMDI portfolio)")
    p_sql.add_argument("--query", help="SQL SELECT query for action=query")
    p_sql.add_argument("--legacy", action="store_true", help="Emit classic projectdump.htm markup")
    p_sql.add_argument("--output", help="Write HTML portfolio dump to file")
    p_sql.set_defaults(func=_cmd_sql)

    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
