#!/usr/bin/env python3
"""Automated test suite for the dual-mode MCP server (stdio + Streamable HTTP)."""

import json
import subprocess
import sys
import threading
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "mcp"))
import legacy_mcp_server as srv


class TestMCPServer(unittest.TestCase):
    def test_stdio_initialize_list_and_calls(self):
        requests = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "chem_molar_mass", "arguments": {"formula": "CuSO4.5H2O"}}},
            {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "kinetql_equil", "arguments": {"preset": "carbonate_ph", "pH": 7.0}}},
            {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "chem_tbs_eos", "arguments": {"compound": "Water", "T": 450, "P_mpa": 0.5}}},
            {"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "math_simplex", "arguments": {"c": [3, 5], "A": [[1, 0], [0, 2], [3, 2]], "b": [4, 12, 18]}}},
            {"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "util_vestcalc", "arguments": {"fixture": "input1"}}},
            {"jsonrpc": "2.0", "id": 8, "method": "resources/list", "params": {}},
            {"jsonrpc": "2.0", "id": 9, "method": "resources/read", "params": {"uri": "legacy://skills/kinetql/SKILL.md"}},
            {"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": "kinetql_presets", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 11, "method": "tools/call", "params": {"name": "kinetql_sweep", "arguments": {"preset": "carbonate_ph", "component": "H+", "start": -4, "stop": -10, "points": 7}}},
            {"jsonrpc": "2.0", "id": 12, "method": "tools/call", "params": {"name": "kinetql_kinetics", "arguments": {"preset": "metal_ligand_kinetics", "t_end": 5.0, "n_out": 10}}},
            {"jsonrpc": "2.0", "id": 13, "method": "tools/call", "params": {"name": "chem_element", "arguments": {"query": "Hg"}}},
            {"jsonrpc": "2.0", "id": 14, "method": "tools/call", "params": {"name": "chem_compound", "arguments": {"query": "Ethanol", "T": 350}}},
            {"jsonrpc": "2.0", "id": 15, "method": "tools/call", "params": {"name": "math_matrix", "arguments": {"op": "det", "A": [[4, 7], [2, 6]]}}},
            {"jsonrpc": "2.0", "id": 16, "method": "tools/call", "params": {"name": "math_calculus", "arguments": {"op": "brent", "expr": "x**3 - x - 2", "a": 1, "b": 2}}},
            {"jsonrpc": "2.0", "id": 17, "method": "tools/call", "params": {"name": "util_codecs_parse", "arguments": {"tool": "parse_date", "input": "2026-12-03 17:30:00"}}},
        ]
        stdin_payload = "\n".join(json.dumps(r) for r in requests) + "\n"
        proc = subprocess.run(
            [sys.executable, str(ROOT / "mcp" / "legacy_mcp_server.py")],
            input=stdin_payload,
            capture_output=True,
            text=True,
            timeout=25,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        lines = [json.loads(line) for line in proc.stdout.strip().splitlines() if line.strip()]
        self.assertEqual(len(lines), len(requests))

        by_id = {m["id"]: m["result"] for m in lines}
        self.assertEqual(by_id[1]["protocolVersion"], srv.PROTOCOL_VERSION)
        self.assertEqual(len(by_id[2]["tools"]), 14)

        mass_res = json.loads(by_id[3]["content"][0]["text"])
        self.assertFalse(by_id[3]["isError"])
        self.assertAlmostEqual(mass_res["molar_mass"], 249.68, delta=0.2)

        eq_res = json.loads(by_id[4]["content"][0]["text"])
        self.assertFalse(by_id[4]["isError"])
        self.assertTrue(eq_res["converged"])

        eos_res = json.loads(by_id[5]["content"][0]["text"])
        self.assertFalse(by_id[5]["isError"])
        self.assertIn("Z_vapor", eos_res)

        lp_res = json.loads(by_id[6]["content"][0]["text"])
        self.assertFalse(by_id[6]["isError"])
        self.assertAlmostEqual(lp_res["objective"], 36.0, places=5)

        vc_res = json.loads(by_id[7]["content"][0]["text"])
        self.assertFalse(by_id[7]["isError"])

        self.assertGreaterEqual(len(by_id[8]["resources"]), 5)
        self.assertIn("kinetql", by_id[9]["contents"][0]["text"].lower())

        for tid in range(10, 18):
            self.assertFalse(by_id[tid]["isError"], "Tool call id {} failed: {}".format(tid, by_id[tid]))

    def test_streamable_http_transport(self):
        handler = type("TestMCPHandler", (srv.MCPHTTPHandler,), {"api_key": None})
        httpd = srv.ThreadingMCPServer(("127.0.0.1", 0), handler)
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            with urllib.request.urlopen("http://127.0.0.1:{}/mcp/health".format(port), timeout=5) as r:
                health = json.loads(r.read().decode("utf-8"))
                self.assertEqual(health["status"], "ok")
                self.assertEqual(health["toolsCount"], 14)

            req = urllib.request.Request(
                "http://127.0.0.1:{}/mcp".format(port),
                data=json.dumps({
                    "jsonrpc": "2.0",
                    "id": 10,
                    "method": "tools/call",
                    "params": {"name": "chem_units_eval", "arguments": {"value": 100, "from_unit": "degC", "to_unit": "K"}},
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as r:
                resp = json.loads(r.read().decode("utf-8"))
                self.assertFalse(resp["result"]["isError"])
                payload = json.loads(resp["result"]["content"][0]["text"])
                self.assertAlmostEqual(payload["result"]["value"] if isinstance(payload["result"], dict) else payload["result"], 373.15, places=2)
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main()
