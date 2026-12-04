import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  Adjust,
  DESCipher,
  DateParser,
  GUID,
  GenealogyTree,
  KeyUtil,
  NumberScanner,
  PortfolioDB,
  SOLIUM_FIXTURES,
  StringUtil,
  SunAudioCodec,
  TreeNode,
  UUCoder,
  UTAB_LINEAR8_TO_MULAW,
  VestCalc,
  XMLReader,
  XMLUtil,
  XMLWriter,
  bytesToHex,
  hexToBytes,
} from "../web/utils_engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, "../data/solium_fixtures");

test("Solium VestCalc matches all 6 original .test fixtures verbatim", () => {
  for (const [fname, meta] of Object.entries(SOLIUM_FIXTURES)) {
    const diskText = fs.readFileSync(path.join(FIXTURES_DIR, fname), "utf-8");
    const vc = VestCalc.parse(diskText);
    assert.equal(vc.calculateCsv(), meta.expected, `Mismatch for ${fname}`);
  }
});

test("Solium Adjust matches TestAdjustAtBound and TestAdjustOverBound", () => {
  const base = [
    { type: "VEST", uid: "a", date: 20120101, shares: 500, strikePrice: 0.25 },
    { type: "VEST", uid: "b", date: 20120201, shares: 500, strikePrice: 0.5 },
    { type: "SALE", uid: "c", date: 20120301, shares: 500, salePrice: 0.75 },
  ];
  const adj1 = new Adjust(base, 2, 1.0);
  assert.equal(adj1.calculate(), 250);
  assert.equal(adj1.saleGain, 125);

  const over = [
    base[0],
    base[1],
    { type: "SALE", uid: "c", date: 20120301, shares: 750, salePrice: 0.75 },
  ];
  const adj2 = new Adjust(over, 2, 1.0);
  assert.equal(adj2.calculate(), 437.5);
  assert.equal(adj2.saleGain, 250);
});

test("GenealogyTree enforces 3/6 branch limits, balanced placement, swap, and reports", () => {
  const tree = new GenealogyTree(new TreeNode({ userId: "R", name: "Root", isDiamond: false }));
  for (let i = 1; i <= 3; i++) {
    const { parent } = tree.addPartner({ userId: `C${i}`, name: `Child ${i}` });
    assert.equal(parent.userId, "R");
  }
  const grandParents = [];
  for (let i = 4; i <= 6; i++) {
    const { parent } = tree.addPartner({ userId: `G${i}`, name: `Grand ${i}` });
    grandParents.push(parent.userId);
  }
  assert.deepEqual(grandParents, ["C1", "C2", "C3"]);

  const sample = GenealogyTree.sampleTree();
  assert.equal(sample.root.branchLimit, 6);
  const sales = sample.aggregateSalesReport("100");
  assert.equal(sales.downlineCount, 5);
  assert.equal(sales.totalSales, 26300);

  sample.swap("101", "102");
  assert.equal(sample.root.children[0].userId, "102");
  assert.equal(sample.root.children[1].userId, "101");
});

test("DESCipher matches NIST/FIPS 81 test vectors and ECB/CBC round-trip", () => {
  const vectors = [
    ["133457799BBCDFF1", "0123456789ABCDEF", "85E813540F0AB405"],
    ["0E329232EA6D0D73", "8787878787878787", "0000000000000000"],
    ["0123456789ABCDEF", "4E6F772069732074", "3FA40E8A984D4815"],
    ["0123456789ABCDEF", "0123456789ABCDEF", "56CC09E7CFDC4CEF"],
  ];
  for (const [keyHex, ptHex, ctHex] of vectors) {
    const des = new DESCipher(hexToBytes(keyHex));
    const ct = des.encryptBlock(hexToBytes(ptHex));
    assert.equal(bytesToHex(ct), ctHex);
    const pt = des.decryptBlock(ct);
    assert.equal(bytesToHex(pt), ptHex);
  }

  const des = new DESCipher(new TextEncoder().encode("OMDI1998"));
  const iv = new TextEncoder().encode("12345678");
  const msg = new TextEncoder().encode("Hello Octavian DES CBC!");
  const ct = des.encrypt(msg, { mode: "CBC", iv });
  const dec = des.decrypt(ct, { mode: "CBC", iv });
  assert.equal(new TextDecoder().decode(dec), "Hello Octavian DES CBC!");
});

test("KeyUtil packs/unpacks 2-char salt + 8-char text <-> 8-byte key <-> 11-char alpha", () => {
  const key = KeyUtil.makeKey("z9", "OmDi1998");
  assert.equal(key.length, 8);
  const alpha11 = KeyUtil.keyToAlpha(key);
  assert.equal(alpha11.length, 11);
  assert.equal(KeyUtil.validAlphaString(alpha11), true);
  const restored = KeyUtil.alphaToKey(alpha11);
  assert.deepEqual(restored, key);
  const broken = KeyUtil.breakKey(restored);
  assert.deepEqual(broken, { salt: "z9", text: "OmDi1998" });

  const bad = new Uint8Array(key);
  bad[7] ^= 1;
  assert.throws(() => KeyUtil.breakKey(bad), /checksum/i);
});

test("UUCoder round-trips legacy mango string and full 0..255 binary payload", () => {
  const mango = "this is a test of many mangoes all sitting pretty in a row the boat gently down the stream of characters.";
  const enc = UUCoder.encode(mango);
  assert.equal(new TextDecoder().decode(UUCoder.decode(enc)), mango);

  const bin = new Uint8Array(256);
  for (let i = 0; i < 256; i++) bin[i] = i;
  assert.deepEqual(UUCoder.decode(UUCoder.encode(bin)), bin);
});

test("SunAudioCodec synthesizes and decodes .au 8-bit mu-law audio", () => {
  assert.equal(UTAB_LINEAR8_TO_MULAW.length, 256);
  assert.equal(UTAB_LINEAR8_TO_MULAW[0x80], 0xff);
  const au = SunAudioCodec.synthesizeToneAu({ freqHz: 440, durationS: 0.1, sampleRate: 8000 });
  const decoded = SunAudioCodec.decodeAu(au);
  assert.equal(decoded.magic, ".snd");
  assert.equal(decoded.dataFormat, 1);
  assert.equal(decoded.sampleRate, 8000);
  assert.equal(decoded.dataSize, 800);
  assert.equal(decoded.floatSamples.length, 800);
});

test("DateParser matches all 12 legacy DateParserTest.java assertions", () => {
  const cases = [
    ["5-MAR-1968", 19680305000000],
    ["3/5/1968", 19680305000000],
    ["1968/03/05", 19680305000000],
    ["2004-12-08 1am", 20041208010000],
    ["2004-12-08 1pm", 20041208130000],
    ["2004-12-08 12:01am", 20041208000100],
    ["2004-12-08 12:01pm", 20041208120100],
    ["2004-12-08 6:00 am", 20041208060000],
    ["2004-12-08 6:00 pm", 20041208180000],
    ["2004-12-08 6:01:02 pm", 20041208180102],
    ["2004-12-08 13:30", 20041208133000],
    ["2004-12-08 13:30:15", 20041208133015],
  ];
  for (const [input, expected] of cases) {
    assert.equal(DateParser.parse(input), expected, `Failed on ${input}`);
  }
  assert.equal(DateParser.toIso(20041208180102), "2004-12-08T18:01:02");
});

test("XMLReader, XMLWriter, XMLUtil, GUID, NumberScanner, StringUtil, and PortfolioDB", () => {
  const reader = new XMLReader('<!-- cmt --><abc><a>x</a><a>y</a><b c="z"/></abc>');
  const root = reader.parse();
  assert.deepEqual(reader.comments, ["cmt"]);
  assert.equal(XMLUtil.resolve(root, "abc.a[1]").data, "y");
  assert.equal(XMLUtil.resolve(root, "abc.b#c").value, "z");
  assert.equal(XMLWriter.writeAll(root), '<abc><a>x</a><a>y</a><b c="z"/></abc>');

  const g = GUID.generate({ ip: "192.168.0.14", timestampMs: 1700000000000, counter: 7 });
  const dec = GUID.fromString(g.toString()).decode();
  assert.equal(dec.ip, "192.168.0.14");
  assert.equal(dec.timestampMs, 1700000000000);
  assert.equal(dec.counter, 7);

  const tokens = new NumberScanner("123.456 789 -42 1.5e-2 oops").scanAll();
  assert.deepEqual(
    tokens.map((t) => [t.kind, t.value]),
    [
      ["DOUBLE", 123.456],
      ["INT", 789],
      ["INT", -42],
      ["DOUBLE", 0.015],
      ["NOT_A_NUMBER", null],
    ]
  );
  assert.equal(StringUtil.pad("0", 5, StringUtil.PAD_LEFT, "42"), "00042");

  const db = new PortfolioDB();
  const q = db.queryTable("SELECT id, name FROM project_conf WHERE scope = 'large' ORDER BY id ASC");
  assert.equal(q.rowCount, 5);
  assert.ok(db.dumpPortfolioHtml({ legacy: true }).includes("<B>Project: </B>Hyprop"));
  assert.ok(db.dumpPortfolioHtml({ legacy: false }).includes("Polaris"));
});
