"""Comprehensive unit tests for `omdi_utils` across all 5 modernized subsystems."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PYTHON_ROOT = PROJECT_ROOT / "python"
FIXTURES_DIR = PROJECT_ROOT / "data" / "solium_fixtures"

if str(PYTHON_ROOT) not in sys.path:
    sys.path.insert(0, str(PYTHON_ROOT))

from omdi_utils import (
    Adjust,
    DESCipher,
    DateParseError,
    DateParser,
    GUID,
    GenealogyTree,
    KeyUtil,
    Memory,
    NumberScanner,
    PartnerData,
    PerfEvent,
    SQLInspector,
    SaleEvent,
    SaleRecord,
    StringUtil,
    SunAudioCodec,
    TreeNode,
    UUCoder,
    UTAB_LINEAR8_TO_MULAW,
    VestCalc,
    VestEvent,
    XMLReader,
    XMLUtil,
    XMLWriter,
)


class TestSoliumVestCalc(unittest.TestCase):
    """Exact verification against all 6 original Solium `.test` fixtures & `TestIt.java`."""

    EXPECTED = {
        "input1.test": "001B,1300.00,0.00\n002B,1325.00,0.00\n003B,500.00,0.00",
        "input1b.test": "001B,550.00,0.00\n002B,825.00,0.00\n003B,0.00,0.00",
        "input2.test": "001B,825.00,0.00\n002B,825.00,0.00\n003B,550.00,0.00",
        "input2b.test": "001B,550.00,0.00\n002B,550.00,0.00\n003B,550.00,0.00",
        "input3.test": "001B,412.50,275.00\n002B,825.00,0.00",
        "input3b.test": "001B,275.00,275.00\n002B,550.00,0.00",
    }

    def test_all_six_solium_fixtures(self) -> None:
        for fname, expected_csv in self.EXPECTED.items():
            with self.subTest(fixture=fname):
                vc = VestCalc.from_file(FIXTURES_DIR / fname)
                self.assertEqual(vc.calculate_csv(), expected_csv)

    def test_adjust_at_bound(self) -> None:
        """Exact port of `TestIt.TestAdjustAtBound`."""
        events = [
            VestEvent(uid="a", date=20120101, shares=500, strike_price=Decimal("0.25")),
            VestEvent(uid="b", date=20120201, shares=500, strike_price=Decimal("0.50")),
            SaleEvent(uid="c", date=20120301, shares=500, sale_price=Decimal("0.75")),
        ]
        adj = Adjust(events, 2, Decimal("1.0"))
        self.assertEqual(adj.calculate(), Decimal("250.00"))
        self.assertEqual(adj.sale_gain, Decimal("125.00"))

    def test_adjust_over_bound(self) -> None:
        """Exact port of `TestIt.TestAdjustOverBound`."""
        events = [
            VestEvent(uid="a", date=20120101, shares=500, strike_price=Decimal("0.25")),
            VestEvent(uid="b", date=20120201, shares=500, strike_price=Decimal("0.50")),
            SaleEvent(uid="c", date=20120301, shares=750, sale_price=Decimal("0.75")),
        ]
        adj = Adjust(events, 2, Decimal("1.0"))
        self.assertEqual(adj.calculate(), Decimal("437.50"))
        self.assertEqual(adj.sale_gain, Decimal("250.00"))

    def test_underwater_options_floor_at_zero(self) -> None:
        vc = VestCalc.from_events(
            [{"type": "VEST", "uid": "U1", "date": 20200101, "shares": 100, "strike_price": 5.0}],
            as_of_date=20210101,
            market_price=3.0,
        )
        self.assertEqual(vc.calculate_csv(), "U1,0.00,0.00")


class TestGenealogyTree(unittest.TestCase):
    def test_balanced_nary_placement_standard_vs_diamond(self) -> None:
        root = TreeNode(PartnerData("R", "Root", is_diamond=False))
        tree = GenealogyTree(root)
        # First 3 go directly under Root
        for i in range(1, 4):
            _, parent = tree.add_partner(PartnerData(f"C{i}", f"Child {i}"))
            self.assertEqual(parent.user_id, "R")
        self.assertEqual(len(root.children), 3)

        # Next 3 distribute evenly across C1, C2, C3 (one each!)
        parents_lvl2 = []
        for i in range(4, 7):
            _, parent = tree.add_partner(PartnerData(f"G{i}", f"Grand {i}"))
            parents_lvl2.append(parent.user_id)
        self.assertEqual(parents_lvl2, ["C1", "C2", "C3"])

        # Diamond partner accepts 6 direct children
        d_root = TreeNode(PartnerData("D", "Diamond", is_diamond=True))
        d_tree = GenealogyTree(d_root)
        for i in range(1, 7):
            _, parent = d_tree.add_partner(PartnerData(f"K{i}", f"Kid {i}"))
            self.assertEqual(parent.user_id, "D")
        self.assertEqual(len(d_root.children), 6)
        _, spill_parent = d_tree.add_partner(PartnerData("K7", "Spill"))
        self.assertEqual(spill_parent.user_id, "K1")

    def test_swap_and_locked_guard(self) -> None:
        tree = GenealogyTree.sample_tree()
        tree.swap("101", "102")
        self.assertEqual(tree.root.children[0].user_id, "102")
        self.assertEqual(tree.root.children[1].user_id, "101")

        # Lock node and ensure swap is blocked
        node = tree.find("102")
        assert node is not None
        node.data.locked = True
        with self.assertRaises(PermissionError):
            tree.swap("102", "101")

    def test_sales_and_referrals_reports(self) -> None:
        tree = GenealogyTree.sample_tree()
        sales = tree.aggregate_sales_report("100")
        self.assertEqual(sales["downline_count"], 5)
        self.assertAlmostEqual(sales["total_sales"], 26300.0, places=2)
        self.assertEqual(len(sales["monthly"]), 2)

        refs = tree.referrals_report("100")
        self.assertEqual(refs["placed_count"], 3)
        self.assertEqual(refs["unplaced_count"], 1)
        self.assertEqual(refs["referral_count"], 4)


class TestCryptoAndCodecs(unittest.TestCase):
    def test_des_nist_fips_vectors(self) -> None:
        # Classic NIST/FIPS 81 test vectors
        vectors = [
            ("133457799BBCDFF1", "0123456789ABCDEF", "85E813540F0AB405"),
            ("0E329232EA6D0D73", "8787878787878787", "0000000000000000"),
            ("0123456789ABCDEF", "4E6F772069732074", "3FA40E8A984D4815"),
            ("0123456789ABCDEF", "0123456789ABCDEF", "56CC09E7CFDC4CEF"),
        ]
        for key_hex, pt_hex, expected_ct_hex in vectors:
            with self.subTest(key=key_hex, pt=pt_hex):
                c = DESCipher(bytes.fromhex(key_hex))
                ct = c.encrypt_block(bytes.fromhex(pt_hex))
                self.assertEqual(ct.hex().upper(), expected_ct_hex)
                pt = c.decrypt_block(ct)
                self.assertEqual(pt.hex().upper(), pt_hex)

    def test_des_ecb_and_cbc_roundtrip(self) -> None:
        key = b"OMDI1998"
        iv = b"12345678"
        msg = b"Octavian Micro Development Inc. DES CBC test!"
        c = DESCipher(key)
        ct_ecb = c.encrypt(msg, mode="ECB")
        self.assertEqual(c.decrypt(ct_ecb, mode="ECB"), msg)
        ct_cbc = c.encrypt(msg, mode="CBC", iv=iv)
        self.assertEqual(c.decrypt(ct_cbc, mode="CBC", iv=iv), msg)
        self.assertNotEqual(ct_ecb, ct_cbc)

    def test_keyutil_roundtrip_and_checksum(self) -> None:
        salt = "z9"
        text = "OmDi1998"
        key = KeyUtil.make_key(salt, text)
        self.assertEqual(len(key), 8)
        alpha11 = KeyUtil.key_to_alpha(key)
        self.assertEqual(len(alpha11), 11)
        self.assertTrue(KeyUtil.valid_alpha_string(alpha11))
        restored_key = KeyUtil.alpha_to_key(alpha11)
        self.assertEqual(restored_key, key)
        out_salt, out_text = KeyUtil.break_key(restored_key)
        self.assertEqual((out_salt, out_text), (salt, text))

        # Corrupt checksum nibble
        bad_key = bytearray(key)
        bad_key[7] ^= 0x01
        with self.assertRaises(ValueError):
            KeyUtil.break_key(bytes(bad_key))

    def test_uucoder_legacy_mango_and_binary(self) -> None:
        original = (
            b"this is a test of many mangoes all sitting pretty in a row "
            b"the boat gently down the stream of characters."
        )
        encoded = UUCoder.encode(original)
        self.assertTrue(encoded.endswith("`\n"))
        self.assertEqual(UUCoder.decode(encoded), original)

        # Full binary 0..255 roundtrip
        all_bytes = bytes(range(256))
        self.assertEqual(UUCoder.decode(UUCoder.encode(all_bytes)), all_bytes)

    def test_sun_audio_ulaw_codec(self) -> None:
        self.assertEqual(len(UTAB_LINEAR8_TO_MULAW), 256)
        self.assertEqual(UTAB_LINEAR8_TO_MULAW[0x80], 0xFF)  # silence
        au = SunAudioCodec.synthesize_tone_au(freq_hz=440.0, duration_s=0.1, waveform="sine", sample_rate=8000)
        self.assertTrue(au.startswith(b".snd"))
        info = SunAudioCodec.decode_au(au)
        self.assertEqual(info["magic"], ".snd")
        self.assertEqual(info["data_format"], 1)
        self.assertEqual(info["sample_rate"], 8000)
        self.assertEqual(info["data_size"], 800)
        self.assertEqual(len(info["pcm8_bytes"]), 800)

        # Resampling 22050 -> 8000 (legacy Mac snd -> Sun au ratio)
        mac_pcm = bytes([128] * 2205)
        resampled = SunAudioCodec.linear8_to_mulaw(mac_pcm, src_rate=22050, dst_rate=8000)
        self.assertEqual(len(resampled), 800)
        self.assertTrue(all(b == 0xFF for b in resampled))


class TestCoreParsersAndUtils(unittest.TestCase):
    def test_dateparser_all_legacy_test_vectors(self) -> None:
        """Exact verification of all 12 assertions in `DateParserTest.java`."""
        cases = [
            ("5-MAR-1968", 19680305000000),
            ("3/5/1968", 19680305000000),
            ("1968/03/05", 19680305000000),
            ("2004-12-08 1am", 20041208010000),
            ("2004-12-08 1pm", 20041208130000),
            ("2004-12-08 12:01am", 20041208000100),
            ("2004-12-08 12:01pm", 20041208120100),
            ("2004-12-08 6:00 am", 20041208060000),
            ("2004-12-08 6:00 pm", 20041208180000),
            ("2004-12-08 6:01:02 pm", 20041208180102),
            ("2004-12-08 13:30", 20041208133000),
            ("2004-12-08 13:30:15", 20041208133015),
        ]
        for text, expected in cases:
            with self.subTest(date=text):
                self.assertEqual(DateParser.parse(text), expected)
        self.assertEqual(DateParser.to_iso(20041208180102), "2004-12-08T18:01:02")
        self.assertEqual(DateParser.parse_time("6:01:02 pm"), 180102)
        with self.assertRaises(DateParseError):
            DateParser.parse("1960/01/01")

    def test_xml_reader_writer_and_util(self) -> None:
        """Exact verification of `XMLTest.java` plus comments and pretty-printing."""
        sample = '<!-- header --><abc><a>x</a><a>y</a><b c="z"/></abc>'
        reader = XMLReader(sample)
        root = reader.parse()
        self.assertEqual(reader.comments, ["header"])

        node = XMLUtil.resolve(root, "abc.a[1]")
        self.assertIsNotNone(node)
        self.assertEqual(node.data, "y")  # type: ignore[union-attr]

        attr = XMLUtil.resolve(root, "abc.b#c")
        self.assertIsNotNone(attr)
        self.assertEqual(attr.value, "z")  # type: ignore[union-attr]

        found = XMLUtil.find_by_attribute(root, "c")
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0].get_attribute("c").value, "z")  # type: ignore[union-attr]

        compact = XMLWriter.write_all(root)
        self.assertEqual(compact, '<abc><a>x</a><a>y</a><b c="z"/></abc>')
        self.assertIn("\n", XMLWriter.write_pretty(root))

    def test_guid_memory_scanner_and_stringutil(self) -> None:
        g1 = GUID.generate(ip="192.168.0.14", timestamp_ms=1700000000000, counter=42)
        hex32 = g1.to_string()
        self.assertEqual(len(hex32), 32)
        g2 = GUID.from_string(hex32)
        self.assertEqual(g1, g2)
        info = g2.decode()
        self.assertEqual(info["ip"], "192.168.0.14")
        self.assertEqual(info["timestamp_ms"], 1700000000000)
        self.assertEqual(info["counter"], 42)

        # Memory packing
        self.assertEqual(Memory.bytes_to_long(Memory.long_to_bytes(0x0123456789ABCDEF)), 0x0123456789ABCDEF)
        self.assertAlmostEqual(Memory.bytes_to_double(Memory.double_to_bytes(3.14159265)), 3.14159265)

        # NumberScanner DFA
        tokens = NumberScanner("123.456 789 -42 +3.5e-2 .5 abc 12.3.4").scan_all()
        self.assertEqual(
            [(t["kind"], t["value"]) for t in tokens],
            [
                ("DOUBLE", 123.456),
                ("INT", 789),
                ("INT", -42),
                ("DOUBLE", 0.035),
                ("DOUBLE", 0.5),
                ("NOT_A_NUMBER", None),
                ("NOT_A_NUMBER", None),
            ],
        )

        # StringUtil padding
        self.assertEqual(StringUtil.pad("0", 6, StringUtil.PAD_LEFT, "42"), "000042")
        self.assertEqual(StringUtil.pad(".", 6, StringUtil.PAD_RIGHT, "42"), "42....")
        self.assertEqual(StringUtil.pad("-", 7, StringUtil.PAD_CENTER, "OMDI"), "-OMDI--")


class TestSQLInspectorAndCLI(unittest.TestCase):
    def test_sql_inspector_schema_query_and_dump(self) -> None:
        insp = SQLInspector()
        try:
            schema = insp.schema()
            table_names = {t["table"] for t in schema}
            self.assertIn("project_conf", table_names)
            self.assertIn("client_conf", table_names)
            self.assertIn("technology_xref", table_names)

            res = insp.query("SELECT id, name FROM project_conf WHERE name = 'Polaris'")
            self.assertEqual(res["row_count"], 1)
            self.assertEqual(res["rows"][0][1], "Polaris")
            self.assertIn("<table", res["html"])

            # Guard against destructive queries
            with self.assertRaises(PermissionError):
                insp.query("DELETE FROM project_conf")

            modern_html = insp.dump_html(legacy=False)
            legacy_html = insp.dump_html(legacy=True)
            self.assertIn("Hyprop", modern_html)
            self.assertIn("Polaris", modern_html)
            self.assertIn("<B>Project: </B>Hyprop", legacy_html)
            self.assertIn("<I>open</I>", legacy_html)
        finally:
            insp.close()

    def test_cli_subcommands(self) -> None:
        env = {"PYTHONPATH": str(PYTHON_ROOT)}
        import os

        full_env = {**os.environ, **env}

        def run_cli(*args: str) -> dict:
            proc = subprocess.run(
                [sys.executable, "-m", "omdi_utils", *args],
                capture_output=True,
                text=True,
                env=full_env,
                check=True,
            )
            return json.loads(proc.stdout)

        vc = run_cli("vestcalc", "--file", str(FIXTURES_DIR / "input3.test"))
        self.assertEqual(vc["csv"], "001B,412.50,275.00\n002B,825.00,0.00")

        des_enc = run_cli(
            "des", "encrypt",
            "--key-hex", "133457799BBCDFF1",
            "--hex-input", "0123456789ABCDEF",
            "--no-pad",
        )
        self.assertEqual(des_enc["ciphertext_hex"], "85E813540F0AB405")

        ku = run_cli("keyutil", "make", "--salt", "aB", "--text", "Test1234")
        ku_b = run_cli("keyutil", "break", "--alpha", ku["alpha11"])
        self.assertEqual(ku_b["text"], "Test1234")

        dt = run_cli("date", "2004-12-08 6:01:02 pm")
        self.assertEqual(dt["long_date"], 20041208180102)

        xml = run_cli("xml", "--text", '<abc><a>x</a><a>y</a><b c="z"/></abc>', "--resolve", "abc.a[1]")
        self.assertEqual(xml["resolved"]["data"], "y")

        sql = run_cli("sql", "query", "--query", "SELECT COUNT(*) AS n FROM project_conf")
        self.assertEqual(sql["rows"][0][0], 23)


if __name__ == "__main__":
    unittest.main()
