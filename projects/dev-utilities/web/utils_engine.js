/**
 * OMDI Developer Utilities & Codec Engine (ES Module)
 *
 * Pure zero-dependency JavaScript port of all 5 legacy subsystems:
 *   1. Solium Stock-Option Vesting Calculator (`VestCalc`, `Adjust`, `SOLIUM_FIXTURES`)
 *   2. Balanced n-ary Partner Genealogy Tree (`TreeNode`, `GenealogyTree`)
 *   3. Crypto & Legacy Codecs (`DESCipher`, `KeyUtil`, `UUCoder`, `SunAudioCodec`)
 *   4. Core Parsers & Utilities (`DateParser`, `XMLReader`, `XMLWriter`, `XMLUtil`, `GUID`, `NumberScanner`, `StringUtil`)
 *   5. SQLTest Consulting Portfolio Explorer & HTML Dumper (`PortfolioDB`)
 */

// =============================================================================
// 1. Solium Stock-Option Vesting Calculator (`VestCalc.java` & `Adjust.java`)
// =============================================================================

export const SOLIUM_FIXTURES = {
  "input1.test": {
    label: "Test 1 — Multi-grant vesting (2014-01-01)",
    text: `5\nVEST,001B,20120101,1000,0.45\nVEST,002B,20120101,1500,0.45\nVEST,002B,20130101,1000,0.50\nVEST,001B,20130101,1500,0.50\nVEST,003B,20130101,1000,0.50\n20140101,1.00`,
    expected: "001B,1300.00,0.00\n002B,1325.00,0.00\n003B,500.00,0.00",
  },
  "input1b.test": {
    label: "Test 1b — Mid-year cutoff (2012-06-15)",
    text: `5\nVEST,001B,20120101,1000,0.45\nVEST,002B,20120101,1500,0.45\nVEST,002B,20130101,1000,0.50\nVEST,001B,20130101,1500,0.50\nVEST,003B,20130101,1000,0.50\n20120615,1.00`,
    expected: "001B,550.00,0.00\n002B,825.00,0.00\n003B,0.00,0.00",
  },
  "input2.test": {
    label: "Test 2 — Performance multiplier 1.5x (2014-01-01)",
    text: `5\nVEST,001B,20120102,1000,0.45\nVEST,002B,20120102,1000,0.45\nVEST,003B,20120102,1000,0.45\nPERF,001B,20130102,1.5\nPERF,002B,20130102,1.5\n20140101,1.00`,
    expected: "001B,825.00,0.00\n002B,825.00,0.00\n003B,550.00,0.00",
  },
  "input2b.test": {
    label: "Test 2b — Prior to PERF date (2013-01-01)",
    text: `5\nVEST,001B,20120102,1000,0.45\nVEST,002B,20120102,1000,0.45\nVEST,003B,20120102,1000,0.45\nPERF,001B,20130102,1.5\nPERF,002B,20130102,1.5\n20130101,1.00`,
    expected: "001B,550.00,0.00\n002B,550.00,0.00\n003B,550.00,0.00",
  },
  "input3.test": {
    label: "Test 3 — VEST + SALE + PERF (2014-01-01)",
    text: `5\nVEST,001B,20120102,1000,0.45\nSALE,001B,20120402,500,1.00\nVEST,002B,20120102,1000,0.45\nPERF,001B,20130102,1.5\nPERF,002B,20130102,1.5\n20140101,1.00`,
    expected: "001B,412.50,275.00\n002B,825.00,0.00",
  },
  "input3b.test": {
    label: "Test 3b — VEST + SALE before PERF (2013-01-01)",
    text: `5\nVEST,001B,20120102,1000,0.45\nSALE,001B,20120402,500,1.00\nVEST,002B,20120102,1000,0.45\nPERF,001B,20130102,1.5\nPERF,002B,20130102,1.5\n20130101,1.00`,
    expected: "001B,275.00,275.00\n002B,550.00,0.00",
  },
};

function roundHalfUp2(value) {
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.floor(Math.abs(value) * 100 + 0.5 + 1e-12);
  return (sign * scaled) / 100;
}

function formatMoney(value) {
  return roundHalfUp2(value).toFixed(2);
}

export class Adjust {
  constructor(data, cursor, marketPrice) {
    if (!(cursor > 0 && Array.isArray(data) && cursor < data.length && data[cursor].type === "SALE")) {
      throw new Error("Adjust cursor must point to a SALE event with prior events");
    }
    this.data = data;
    this.marketPrice = Number(marketPrice);
    this.salePrice = Number(data[cursor].salePrice);
    this.soldShares = Number(data[cursor].shares);
    this.cursor = cursor - 1;
    this.saleGain = 0;
  }

  calculate() {
    let adjustment = 0;
    let remaining = this.soldShares;
    for (let c = this.cursor; c >= 0; c--) {
      const row = this.data[c];
      if (row.type === "VEST") {
        let gain = this.salePrice - Number(row.strikePrice);
        let backout = this.marketPrice - Number(row.strikePrice);
        if (gain < 0) gain = 0;
        if (backout < 0) backout = 0;

        if (row.shares >= remaining) {
          this.saleGain += gain * remaining;
          adjustment += backout * remaining;
          remaining = 0;
          break;
        } else {
          this.saleGain += gain * row.shares;
          adjustment += backout * row.shares;
          remaining -= row.shares;
        }
      } else {
        throw new Error("unsure of settlement rules");
      }
      if (remaining < 0) {
        throw new Error("can't sell more than you own");
      }
    }
    if (remaining > 0) {
      throw new Error("can't sell more than you own");
    }
    return adjustment;
  }
}

export class VestCalc {
  constructor(asOfDate = 0, marketPrice = 0) {
    this.map = new Map();
    this.asOfDate = Number(asOfDate);
    this.marketPrice = Number(marketPrice);
  }

  addEvent(ev) {
    const uid = String(ev.uid);
    if (!this.map.has(uid)) this.map.set(uid, []);
    this.map.get(uid).push(ev);
  }

  calculate() {
    const users = Array.from(this.map.keys()).sort();
    const results = [];
    for (const uid of users) {
      const data = this.map.get(uid);
      let tvest = 0;
      let tsale = 0;
      for (let i = 0; i < data.length; i++) {
        const item = data[i];
        if (Number(item.date) <= this.asOfDate) {
          if (item.type === "VEST") {
            let gain = this.marketPrice - Number(item.strikePrice);
            if (gain < 0) gain = 0;
            tvest += gain * Number(item.shares);
          } else if (item.type === "SALE") {
            const adj = new Adjust(data, i, this.marketPrice);
            tvest -= adj.calculate();
            tsale += adj.saleGain;
          } else if (item.type === "PERF") {
            tvest *= Number(item.multiplier);
          }
        }
      }
      const vestedFormatted = formatMoney(tvest);
      const saleFormatted = formatMoney(tsale);
      results.push({
        uid,
        vestedGain: Number(vestedFormatted),
        saleGain: Number(saleFormatted),
        vestedFormatted,
        saleFormatted,
        csv: `${uid},${vestedFormatted},${saleFormatted}`,
      });
    }
    return results;
  }

  calculateCsv() {
    return this.calculate()
      .map((r) => r.csv)
      .join("\n");
  }

  static parse(text) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) throw new Error("Empty VestCalc input");
    const nRows = Number.parseInt(lines[0], 10);
    if (!Number.isInteger(nRows) || lines.length < nRows + 2) {
      throw new Error(`Short input: expected ${nRows} rows + footer`);
    }
    const vc = new VestCalc();
    for (let i = 0; i < nRows; i++) {
      const parts = lines[1 + i].split(",").map((p) => p.trim());
      const tok = parts[0].toUpperCase();
      if (tok === "VEST") {
        if (parts.length !== 5) throw new Error(`VEST expected 5 fields, got ${parts.length}`);
        vc.addEvent({
          type: "VEST",
          uid: parts[1],
          date: Number.parseInt(parts[2], 10),
          shares: Number.parseInt(parts[3], 10),
          strikePrice: Number.parseFloat(parts[4]),
        });
      } else if (tok === "PERF") {
        if (parts.length !== 4) throw new Error(`PERF expected 4 fields, got ${parts.length}`);
        vc.addEvent({
          type: "PERF",
          uid: parts[1],
          date: Number.parseInt(parts[2], 10),
          multiplier: Number.parseFloat(parts[3]),
        });
      } else if (tok === "SALE") {
        if (parts.length !== 5) throw new Error(`SALE expected 5 fields, got ${parts.length}`);
        vc.addEvent({
          type: "SALE",
          uid: parts[1],
          date: Number.parseInt(parts[2], 10),
          shares: Number.parseInt(parts[3], 10),
          salePrice: Number.parseFloat(parts[4]),
        });
      } else {
        throw new Error(`Unknown token ${tok}`);
      }
    }
    const footer = lines[1 + nRows].split(",").map((p) => p.trim());
    if (footer.length !== 2) throw new Error(`Footer expected 2 fields, got ${footer.length}`);
    vc.asOfDate = Number.parseInt(footer[0], 10);
    vc.marketPrice = Number.parseFloat(footer[1]);
    return vc;
  }
}

// =============================================================================
// 2. Balanced n-ary Partner Genealogy Tree (`omdi/genedit`)
// =============================================================================

export class TreeNode {
  constructor(data) {
    this.data = {
      userId: String(data.userId),
      name: String(data.name || data.userId),
      isDiamond: Boolean(data.isDiamond),
      locked: Boolean(data.locked),
      active: data.active !== false,
      referredBy: data.referredBy ?? null,
      bonusPaid: Boolean(data.bonusPaid),
      sales: Array.isArray(data.sales) ? data.sales.map((s) => ({ ...s })) : [],
    };
    this.parent = null;
    this.children = [];
    this.branchLimit = this.data.isDiamond ? 6 : 3;
  }

  get userId() {
    return this.data.userId;
  }

  get personalSales() {
    return Number(this.data.sales.reduce((acc, s) => acc + Number(s.amount || 0), 0).toFixed(2));
  }

  hasFreeSlot() {
    return this.branchLimit === 0 || this.children.length < this.branchLimit;
  }

  addChild(child) {
    if (child === this) throw new Error("Cannot add node as its own child");
    if (this.hasFreeSlot()) {
      if (child.parent) child.parent.removeChild(child);
      this.children.push(child);
      child.parent = this;
      return true;
    }
    return false;
  }

  calculateFree() {
    let bestNode = null;
    let bestDepth = Infinity;
    let bestKids = Infinity;
    const queue = [{ node: this, depth: 0 }];
    while (queue.length > 0) {
      const { node, depth } = queue.shift();
      if (node.hasFreeSlot()) {
        if (depth < bestDepth || (depth === bestDepth && node.children.length < bestKids)) {
          bestDepth = depth;
          bestKids = node.children.length;
          bestNode = node;
        }
      }
      if (depth + 1 <= bestDepth) {
        for (const c of node.children) {
          queue.push({ node: c, depth: depth + 1 });
        }
      }
    }
    return bestNode;
  }

  addChildAuto(child) {
    if (this.addChild(child)) return this;
    const target = this.calculateFree();
    if (!target || !target.addChild(child)) {
      throw new Error("No free slot available");
    }
    return target;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0 && !child.data.locked) {
      this.children.splice(idx, 1);
      child.parent = null;
      return true;
    }
    return false;
  }

  iterBfs() {
    const out = [];
    const queue = [{ node: this, depth: 0 }];
    while (queue.length > 0) {
      const item = queue.shift();
      out.push(item);
      for (const c of item.node.children) {
        queue.push({ node: c, depth: item.depth + 1 });
      }
    }
    return out;
  }

  calculateDepth() {
    let maxD = 0;
    for (const { depth } of this.iterBfs()) {
      if (depth > maxD) maxD = depth;
    }
    return maxD + 1;
  }

  find(userId) {
    for (const { node } of this.iterBfs()) {
      if (node.userId === String(userId)) return node;
    }
    return null;
  }
}

export class GenealogyTree {
  constructor(rootNode) {
    this.root = rootNode;
    this.unplaced = [];
  }

  find(userId) {
    return this.root.find(userId);
  }

  addPartner(partnerData, parentId = null, autoBalance = true) {
    if (this.find(partnerData.userId)) {
      throw new Error(`Duplicate partner ID: ${partnerData.userId}`);
    }
    const anchor = parentId ? this.find(parentId) : this.root;
    if (!anchor) throw new Error(`Parent partner not found: ${parentId}`);
    const node = new TreeNode(partnerData);
    let actualParent;
    if (autoBalance) {
      actualParent = anchor.addChildAuto(node);
    } else {
      if (!anchor.addChild(node)) {
        throw new Error(`Parent ${anchor.userId} is at capacity (${anchor.branchLimit})`);
      }
      actualParent = anchor;
    }
    return { node, parent: actualParent };
  }

  swap(idA, idB) {
    if (String(idA) === String(idB)) return;
    const nodeA = this.find(idA);
    const nodeB = this.find(idB);
    if (!nodeA || !nodeB) throw new Error(`Partner not found for swap: ${idA}, ${idB}`);
    if (nodeA.data.locked || nodeB.data.locked) {
      throw new Error("Cannot swap locked partner node");
    }
    const limitA = nodeA.data.isDiamond ? 6 : 3;
    const limitB = nodeB.data.isDiamond ? 6 : 3;
    if (nodeA.children.length > limitB || nodeB.children.length > limitA) {
      throw new Error("Swap violates branch limit for non-Diamond partner");
    }
    const tmp = nodeA.data;
    nodeA.data = nodeB.data;
    nodeB.data = tmp;
    nodeA.branchLimit = nodeA.data.isDiamond ? 6 : 3;
    nodeB.branchLimit = nodeB.data.isDiamond ? 6 : 3;
  }

  aggregateSalesReport(partnerId = null) {
    const start = partnerId ? this.find(partnerId) : this.root;
    if (!start) throw new Error(`Partner not found: ${partnerId}`);
    const byPeriod = new Map();
    const members = [];
    let grandTotal = 0;
    for (const { node, depth } of start.iterBfs()) {
      let nodeSum = 0;
      for (const s of node.data.sales) {
        const amt = Number(s.amount || 0);
        byPeriod.set(s.period, Number(((byPeriod.get(s.period) || 0) + amt).toFixed(2)));
        nodeSum += amt;
      }
      nodeSum = Number(nodeSum.toFixed(2));
      grandTotal = Number((grandTotal + nodeSum).toFixed(2));
      members.push({
        userId: node.userId,
        name: node.data.name,
        depth,
        isDiamond: node.data.isDiamond,
        salesTotal: nodeSum,
      });
    }
    const monthly = Array.from(byPeriod.keys())
      .sort()
      .map((period) => ({ period, total: byPeriod.get(period) }));
    return {
      partnerId: start.userId,
      partnerName: start.data.name,
      downlineCount: members.length - 1,
      totalSales: grandTotal,
      monthly,
      members,
    };
  }

  referralsReport(sponsorId) {
    const sid = String(sponsorId);
    const placed = [];
    for (const { node, depth } of this.root.iterBfs()) {
      if (node.data.referredBy === sid) {
        placed.push({
          userId: node.userId,
          name: node.data.name,
          placed: true,
          parentId: node.parent ? node.parent.userId : null,
          depth,
          isDiamond: node.data.isDiamond,
          bonusPaid: node.data.bonusPaid,
          personalSales: node.personalSales,
        });
      }
    }
    const unplaced = this.unplaced
      .filter((u) => u.referredBy === sid)
      .map((u) => ({
        userId: u.userId,
        name: u.name,
        placed: false,
        parentId: null,
        depth: null,
        isDiamond: Boolean(u.isDiamond),
        bonusPaid: Boolean(u.bonusPaid),
        personalSales: Number((u.sales || []).reduce((a, s) => a + s.amount, 0).toFixed(2)),
      }));
    return {
      sponsorId: sid,
      referralCount: placed.length + unplaced.length,
      placedCount: placed.length,
      unplacedCount: unplaced.length,
      referrals: [...placed, ...unplaced],
    };
  }

  static sampleTree() {
    const root = new TreeNode({
      userId: "100",
      name: "Bill",
      isDiamond: true,
      sales: [
        { period: "2025-01", amount: 4200 },
        { period: "2025-02", amount: 5100 },
      ],
    });
    const tree = new GenealogyTree(root);
    tree.addPartner(
      {
        userId: "101",
        name: "Ted",
        isDiamond: false,
        referredBy: "100",
        bonusPaid: true,
        sales: [
          { period: "2025-01", amount: 1850 },
          { period: "2025-02", amount: 2100 },
        ],
      },
      "100",
      false
    );
    tree.addPartner(
      {
        userId: "102",
        name: "Fred",
        isDiamond: false,
        referredBy: "100",
        bonusPaid: true,
        sales: [
          { period: "2025-01", amount: 2400 },
          { period: "2025-02", amount: 1950 },
        ],
      },
      "100",
      false
    );
    tree.addPartner(
      {
        userId: "104",
        name: "Alice",
        isDiamond: true,
        referredBy: "100",
        bonusPaid: true,
        sales: [
          { period: "2025-01", amount: 3100 },
          { period: "2025-02", amount: 3450 },
        ],
      },
      "100",
      false
    );
    tree.addPartner(
      {
        userId: "103",
        name: "Larry",
        isDiamond: false,
        referredBy: "102",
        bonusPaid: false,
        sales: [{ period: "2025-02", amount: 1200 }],
      },
      "102",
      false
    );
    tree.addPartner(
      {
        userId: "105",
        name: "Carol",
        isDiamond: false,
        referredBy: "101",
        bonusPaid: false,
        sales: [{ period: "2025-02", amount: 950 }],
      },
      "101",
      false
    );
    tree.unplaced.push(
      {
        userId: "1",
        name: "Mary",
        isDiamond: false,
        referredBy: "100",
        bonusPaid: false,
        sales: [{ period: "2025-02", amount: 400 }],
      },
      {
        userId: "2",
        name: "Jane",
        isDiamond: false,
        referredBy: "104",
        bonusPaid: false,
        sales: [{ period: "2025-02", amount: 650 }],
      }
    );
    return tree;
  }
}

// =============================================================================
// 3. Crypto & Legacy Codecs (`DES.java`, `KeyUtil.java`, `uucode.java`, `sound2sun.c`)
// =============================================================================

export function hexToBytes(hex) {
  const clean = hex.replace(/[\s:-]/g, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

const DES_INITIAL_TR = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];

const DES_FINAL_TR = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];

const DES_ETR = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17,
  16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];

const DES_PTR = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];

const DES_S = [
  [
    14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
    0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
    4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
    15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
  ],
  [
    15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
    3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
    0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
    13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
  ],
  [
    10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
    13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
    13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
    1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
  ],
  [
    7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
    13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
    10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
    3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
  ],
  [
    2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
    14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
    4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
    11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
  ],
  [
    12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
    10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
    9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
    4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
  ],
  [
    4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
    13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
    1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
    6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
  ],
  [
    13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
    1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
    7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
    2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
  ],
];

const DES_KEY_TR1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
  10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
  14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];

const DES_KEY_TR2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
  26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
  51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];

const DES_ROTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];

function bytesToBits(bytes) {
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i++) {
    for (let j = 0; j < 8; j++) {
      bits[i * 8 + j] = (bytes[i] >> (7 - j)) & 1;
    }
  }
  return bits;
}

function bitsToBytes(bits) {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i * 8 + j];
    out[i] = v;
  }
  return out;
}

function permuteBits(bits, table) {
  const out = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i++) out[i] = bits[table[i] - 1];
  return out;
}

function rotLeft28(arr, shift) {
  const out = new Uint8Array(28);
  for (let i = 0; i < 28; i++) out[i] = arr[(i + shift) % 28];
  return out;
}

export class DESCipher {
  constructor(keyBytes) {
    if (keyBytes.length !== 8) throw new Error("DES key must be exactly 8 bytes");
    this.key = new Uint8Array(keyBytes);
    const k56 = permuteBits(bytesToBits(this.key), DES_KEY_TR1);
    let left = k56.slice(0, 28);
    let right = k56.slice(28, 56);
    this.subkeys = [];
    for (let r = 0; r < 16; r++) {
      left = rotLeft28(left, DES_ROTS[r]);
      right = rotLeft28(right, DES_ROTS[r]);
      const combined = new Uint8Array(56);
      combined.set(left, 0);
      combined.set(right, 28);
      this.subkeys.push(permuteBits(combined, DES_KEY_TR2));
    }
  }

  _feistel(r32, subkey48) {
    const exp = permuteBits(r32, DES_ETR);
    const xored = new Uint8Array(48);
    for (let i = 0; i < 48; i++) xored[i] = exp[i] ^ subkey48[i];
    const sOut = new Uint8Array(32);
    for (let k = 0; k < 8; k++) {
      const j = 6 * k;
      const idx =
        (xored[j] << 5) |
        (xored[j + 5] << 4) |
        (xored[j + 1] << 3) |
        (xored[j + 2] << 2) |
        (xored[j + 3] << 1) |
        xored[j + 4];
      const val = DES_S[k][idx];
      sOut[k * 4] = (val >> 3) & 1;
      sOut[k * 4 + 1] = (val >> 2) & 1;
      sOut[k * 4 + 2] = (val >> 1) & 1;
      sOut[k * 4 + 3] = val & 1;
    }
    return permuteBits(sOut, DES_PTR);
  }

  _cryptBlock(block, decrypt) {
    if (block.length !== 8) throw new Error("DES block must be exactly 8 bytes");
    const bits = permuteBits(bytesToBits(block), DES_INITIAL_TR);
    let left = bits.slice(0, 32);
    let right = bits.slice(32, 64);
    for (let r = 0; r < 16; r++) {
      const subkey = decrypt ? this.subkeys[15 - r] : this.subkeys[r];
      const fVal = this._feistel(right, subkey);
      const nextRight = new Uint8Array(32);
      for (let i = 0; i < 32; i++) nextRight[i] = left[i] ^ fVal[i];
      left = right;
      right = nextRight;
    }
    const merged = new Uint8Array(64);
    merged.set(right, 0);
    merged.set(left, 32);
    return bitsToBytes(permuteBits(merged, DES_FINAL_TR));
  }

  encryptBlock(block) {
    return this._cryptBlock(block, false);
  }

  decryptBlock(block) {
    return this._cryptBlock(block, true);
  }

  encrypt(plaintext, { mode = "ECB", iv = null, pad = true } = {}) {
    let data = new Uint8Array(plaintext);
    if (pad) {
      const padLen = 8 - (data.length % 8);
      const padded = new Uint8Array(data.length + padLen);
      padded.set(data, 0);
      padded.fill(padLen, data.length);
      data = padded;
    }
    if (data.length % 8 !== 0) throw new Error("Unpadded DES plaintext must be a multiple of 8 bytes");
    const out = new Uint8Array(data.length);
    const m = mode.toUpperCase();
    if (m === "ECB") {
      for (let i = 0; i < data.length; i += 8) {
        out.set(this.encryptBlock(data.subarray(i, i + 8)), i);
      }
    } else if (m === "CBC") {
      if (!iv || iv.length !== 8) throw new Error("CBC requires an 8-byte IV");
      let prev = new Uint8Array(iv);
      for (let i = 0; i < data.length; i += 8) {
        const blk = new Uint8Array(8);
        for (let j = 0; j < 8; j++) blk[j] = data[i + j] ^ prev[j];
        const ct = this.encryptBlock(blk);
        out.set(ct, i);
        prev = ct;
      }
    } else {
      throw new Error(`Unsupported DES mode: ${mode}`);
    }
    return out;
  }

  decrypt(ciphertext, { mode = "ECB", iv = null, unpad = true } = {}) {
    const data = new Uint8Array(ciphertext);
    if (data.length % 8 !== 0) throw new Error("DES ciphertext must be a multiple of 8 bytes");
    const out = new Uint8Array(data.length);
    const m = mode.toUpperCase();
    if (m === "ECB") {
      for (let i = 0; i < data.length; i += 8) {
        out.set(this.decryptBlock(data.subarray(i, i + 8)), i);
      }
    } else if (m === "CBC") {
      if (!iv || iv.length !== 8) throw new Error("CBC requires an 8-byte IV");
      let prev = new Uint8Array(iv);
      for (let i = 0; i < data.length; i += 8) {
        const blk = data.subarray(i, i + 8);
        const pt = this.decryptBlock(blk);
        for (let j = 0; j < 8; j++) out[i + j] = pt[j] ^ prev[j];
        prev = blk;
      }
    } else {
      throw new Error(`Unsupported DES mode: ${mode}`);
    }
    if (!unpad) return out;
    if (out.length === 0) throw new Error("Empty padded plaintext");
    const padLen = out[out.length - 1];
    if (padLen < 1 || padLen > 8) throw new Error("Invalid PKCS#7 padding");
    for (let i = out.length - padLen; i < out.length; i++) {
      if (out[i] !== padLen) throw new Error("Corrupted PKCS#7 padding");
    }
    return out.slice(0, out.length - padLen);
  }
}

export class KeyUtil {
  static ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./";

  static alphaToIndex(ch) {
    return KeyUtil.ALPHA.indexOf(ch);
  }

  static validAlphaString(str) {
    if (!str) return false;
    for (const ch of str) {
      if (KeyUtil.ALPHA.indexOf(ch) === -1) return false;
    }
    return true;
  }

  static makeSalt() {
    const a = KeyUtil.ALPHA[Math.floor(Math.random() * 64)];
    const b = KeyUtil.ALPHA[Math.floor(Math.random() * 64)];
    return a + b;
  }

  static makeKey(salt, text) {
    if (salt.length !== 2) throw new Error("Salt must be 2 characters from [a-zA-Z0-9./]");
    if (text.length !== 8) throw new Error("Text must be 8 characters from [a-zA-Z0-9./]");
    const vals = [];
    for (const ch of salt + text) {
      const idx = KeyUtil.alphaToIndex(ch);
      if (idx === -1) throw new Error(`Invalid alphabet character: ${ch}`);
      vals.push(idx);
    }
    const cc = vals.reduce((a, b) => a + b, 0) & 0xf;
    const [s0, s1, t0, t1, t2, t3, t4, t5, t6, t7] = vals;
    return new Uint8Array([
      ((s0 << 2) | (s1 >> 4)) & 0xff,
      ((s1 << 4) | (t0 >> 2)) & 0xff,
      ((t0 << 6) | t1) & 0xff,
      ((t2 << 2) | (t3 >> 4)) & 0xff,
      ((t3 << 4) | (t4 >> 2)) & 0xff,
      ((t4 << 6) | t5) & 0xff,
      ((t6 << 2) | (t7 >> 4)) & 0xff,
      ((t7 << 4) | cc) & 0xff,
    ]);
  }

  static breakKey(key) {
    if (key.length !== 8) throw new Error("Key must be exactly 8 bytes");
    const k = key;
    const indices = [
      (k[0] >> 2) & 0x3f,
      (((k[0] & 3) << 4) | ((k[1] >> 4) & 0xf)) & 0x3f,
      (((k[1] & 0xf) << 2) | ((k[2] >> 6) & 3)) & 0x3f,
      k[2] & 0x3f,
      (k[3] >> 2) & 0x3f,
      (((k[3] & 3) << 4) | ((k[4] >> 4) & 0xf)) & 0x3f,
      (((k[4] & 0xf) << 2) | ((k[5] >> 6) & 3)) & 0x3f,
      k[5] & 0x3f,
      (k[6] >> 2) & 0x3f,
      (((k[6] & 3) << 4) | ((k[7] >> 4) & 0xf)) & 0x3f,
    ];
    const expectedCc = indices.reduce((a, b) => a + b, 0) & 0xf;
    if (expectedCc !== (k[7] & 0xf)) {
      throw new Error("KeyUtil checksum mismatch");
    }
    const str = indices.map((i) => KeyUtil.ALPHA[i]).join("");
    return { salt: str.slice(0, 2), text: str.slice(2) };
  }

  static keyToAlpha(key) {
    if (key.length !== 8) throw new Error("Key must be exactly 8 bytes");
    const k = key;
    const r0 = (k[0] >> 2) & 0x3f;
    const r1 = (((k[0] & 3) << 4) | ((k[1] >> 4) & 0xf)) & 0x3f;
    const r2 = (((k[1] & 0xf) << 2) | ((k[2] >> 6) & 3)) & 0x3f;
    const r3 = k[2] & 0x3f;
    const r4 = (k[3] >> 2) & 0x3f;
    const r5 = (((k[3] & 3) << 4) | ((k[4] >> 4) & 0xf)) & 0x3f;
    const r6 = (((k[4] & 0xf) << 2) | ((k[5] >> 6) & 3)) & 0x3f;
    const r7 = k[5] & 0x3f;
    const r8 = (k[6] >> 2) & 0x3f;
    const r9 = (((k[6] & 3) << 4) | ((k[7] >> 4) & 0xf)) & 0x3f;
    const r10 = (((k[7] & 0xf) << 2) | (r9 & 3)) & 0x3f;
    return [r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10].map((i) => KeyUtil.ALPHA[i]).join("");
  }

  static alphaToKey(alpha) {
    if (alpha.length !== 11) throw new Error("Alpha string must be exactly 11 characters");
    const r = [];
    for (const ch of alpha) {
      const idx = KeyUtil.alphaToIndex(ch);
      if (idx === -1) throw new Error(`Invalid alphabet character: ${ch}`);
      r.push(idx);
    }
    return new Uint8Array([
      ((r[0] << 2) | (r[1] >> 4)) & 0xff,
      ((r[1] << 4) | (r[2] >> 2)) & 0xff,
      ((r[2] << 6) | r[3]) & 0xff,
      ((r[4] << 2) | (r[5] >> 4)) & 0xff,
      ((r[5] << 4) | (r[6] >> 2)) & 0xff,
      ((r[6] << 6) | r[7]) & 0xff,
      ((r[8] << 2) | (r[9] >> 4)) & 0xff,
      ((r[9] << 4) | (r[10] >> 2)) & 0xff,
    ]);
  }
}

export class UUCoder {
  static TABLE = [
    0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6e, 0x6f,
    0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f,
    0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f,
    0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f,
  ].map((c) => String.fromCharCode(c));

  static encode(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
    const t = UUCoder.TABLE;
    const lines = [];
    for (let offset = 0; offset < data.length; offset += 45) {
      const chunk = data.subarray(offset, Math.min(offset + 45, data.length));
      let line = t[chunk.length];
      let i = 0;
      let rem = chunk.length;
      while (rem > 0) {
        if (rem === 1) {
          const b0 = chunk[i];
          line += t[(b0 >> 2) & 0x3f] + t[(b0 << 4) & 0x3f];
          i += 1;
          rem -= 1;
        } else if (rem === 2) {
          const b0 = chunk[i];
          const b1 = chunk[i + 1];
          line += t[(b0 >> 2) & 0x3f] + t[((b0 << 4) | (b1 >> 4)) & 0x3f] + t[(b1 << 2) & 0x3f];
          i += 2;
          rem -= 2;
        } else {
          const b0 = chunk[i];
          const b1 = chunk[i + 1];
          const b2 = chunk[i + 2];
          line +=
            t[(b0 >> 2) & 0x3f] +
            t[((b0 << 4) | (b1 >> 4)) & 0x3f] +
            t[((b1 << 2) | (b2 >> 6)) & 0x3f] +
            t[b2 & 0x3f];
          i += 3;
          rem -= 3;
        }
      }
      lines.push(line);
    }
    lines.push(t[0]);
    return lines.join("\n") + "\n";
  }

  static _dec1(ch) {
    return ((ch.charCodeAt(0) | 0x80) - 0x20) & 0x3f;
  }

  static decode(text) {
    const out = [];
    for (const rawLine of text.split(/\r?\n/)) {
      if (!rawLine) continue;
      const count = UUCoder._dec1(rawLine[0]);
      if (count === 0) break;
      let pos = 1;
      let rem = count;
      while (rem > 0) {
        if (rem === 1) {
          if (pos + 2 > rawLine.length) throw new Error("short uuencoded line");
          const r0 = UUCoder._dec1(rawLine[pos]);
          const r1 = UUCoder._dec1(rawLine[pos + 1]);
          out.push(((r0 << 2) | (r1 >> 4)) & 0xff);
          pos += 2;
          rem -= 1;
        } else if (rem === 2) {
          if (pos + 3 > rawLine.length) throw new Error("short uuencoded line");
          const r0 = UUCoder._dec1(rawLine[pos]);
          const r1 = UUCoder._dec1(rawLine[pos + 1]);
          const r2 = UUCoder._dec1(rawLine[pos + 2]);
          out.push(((r0 << 2) | (r1 >> 4)) & 0xff);
          out.push(((r1 << 4) | (r2 >> 2)) & 0xff);
          pos += 3;
          rem -= 2;
        } else {
          if (pos + 4 > rawLine.length) throw new Error("short uuencoded line");
          const r0 = UUCoder._dec1(rawLine[pos]);
          const r1 = UUCoder._dec1(rawLine[pos + 1]);
          const r2 = UUCoder._dec1(rawLine[pos + 2]);
          const r3 = UUCoder._dec1(rawLine[pos + 3]);
          out.push(((r0 << 2) | (r1 >> 4)) & 0xff);
          out.push(((r1 << 4) | (r2 >> 2)) & 0xff);
          out.push(((r2 << 6) | r3) & 0xff);
          pos += 4;
          rem -= 3;
        }
      }
    }
    return new Uint8Array(out);
  }
}

export const UTAB_LINEAR8_TO_MULAW = new Uint8Array([
  0x9f, 0x9f, 0x9f, 0xa0, 0xa0, 0xa0, 0xa0, 0xa1, 0xa1, 0xa1, 0xa1, 0xa2, 0xa2, 0xa2, 0xa2, 0xa3,
  0xa3, 0xa3, 0xa3, 0xa4, 0xa4, 0xa4, 0xa4, 0xa5, 0xa5, 0xa5, 0xa5, 0xa6, 0xa6, 0xa6, 0xa6, 0xa7,
  0xa7, 0xa7, 0xa7, 0xa8, 0xa8, 0xa8, 0xa8, 0xa9, 0xa9, 0xa9, 0xa9, 0xaa, 0xaa, 0xaa, 0xaa, 0xab,
  0xab, 0xab, 0xab, 0xac, 0xac, 0xac, 0xac, 0xad, 0xad, 0xad, 0xad, 0xae, 0xae, 0xae, 0xae, 0xaf,
  0xaf, 0xaf, 0xaf, 0xb0, 0xb0, 0xb1, 0xb1, 0xb2, 0xb2, 0xb3, 0xb3, 0xb4, 0xb4, 0xb5, 0xb5, 0xb6,
  0xb6, 0xb7, 0xb7, 0xb8, 0xb8, 0xb9, 0xb9, 0xba, 0xba, 0xbb, 0xbb, 0xbc, 0xbc, 0xbd, 0xbd, 0xbe,
  0xbe, 0xbf, 0xbf, 0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xcb, 0xcc,
  0xcd, 0xce, 0xcf, 0xd1, 0xd3, 0xd5, 0xd7, 0xd9, 0xdb, 0xdd, 0xdf, 0xe3, 0xe7, 0xeb, 0xef, 0xf7,
  0xff, 0x77, 0x6f, 0x6b, 0x67, 0x63, 0x5f, 0x5d, 0x5b, 0x59, 0x57, 0x55, 0x53, 0x51, 0x4f, 0x4e,
  0x4d, 0x4c, 0x4b, 0x4a, 0x49, 0x48, 0x47, 0x46, 0x45, 0x44, 0x43, 0x42, 0x41, 0x40, 0x3f, 0x3f,
  0x3e, 0x3e, 0x3d, 0x3d, 0x3c, 0x3c, 0x3b, 0x3b, 0x3a, 0x3a, 0x39, 0x39, 0x38, 0x38, 0x37, 0x37,
  0x36, 0x36, 0x35, 0x35, 0x34, 0x34, 0x33, 0x33, 0x32, 0x32, 0x31, 0x31, 0x30, 0x30, 0x2f, 0x2f,
  0x2f, 0x2f, 0x2e, 0x2e, 0x2e, 0x2e, 0x2d, 0x2d, 0x2d, 0x2d, 0x2c, 0x2c, 0x2c, 0x2c, 0x2b, 0x2b,
  0x2b, 0x2b, 0x2a, 0x2a, 0x2a, 0x2a, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x27, 0x27,
  0x27, 0x27, 0x26, 0x26, 0x26, 0x26, 0x25, 0x25, 0x25, 0x25, 0x24, 0x24, 0x24, 0x24, 0x23, 0x23,
  0x23, 0x23, 0x22, 0x22, 0x22, 0x22, 0x21, 0x21, 0x21, 0x21, 0x20, 0x20, 0x20, 0x20, 0x1f, 0x1f,
]);

export class SunAudioCodec {
  static linear8ToMulaw(pcm8, srcRate = 8000, dstRate = 8000) {
    if (srcRate === dstRate) {
      const out = new Uint8Array(pcm8.length);
      for (let i = 0; i < pcm8.length; i++) out[i] = UTAB_LINEAR8_TO_MULAW[pcm8[i]];
      return out;
    }
    const step = srcRate / dstRate;
    const outLen = Math.floor(pcm8.length / step);
    const out = new Uint8Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(pcm8.length - 1, Math.floor(i * step));
      out[i] = UTAB_LINEAR8_TO_MULAW[pcm8[idx]];
    }
    return out;
  }

  static mulawByteToPcm16(uByte) {
    const u = ~uByte & 0xff;
    const sign = u & 0x80;
    const exp = (u >> 4) & 0x07;
    const mant = u & 0x0f;
    let sample = (((mant << 3) + 0x84) << exp) - 0x84;
    return sign ? -sample : sample;
  }

  static mulawToFloat(mulawBytes) {
    const out = new Float32Array(mulawBytes.length);
    for (let i = 0; i < mulawBytes.length; i++) {
      const v = SunAudioCodec.mulawByteToPcm16(mulawBytes[i]) / 8316.0;
      out[i] = Math.max(-1, Math.min(1, v));
    }
    return out;
  }

  static encodeAu(pcm8, { sampleRate = 8000, srcRate = null, channels = 1 } = {}) {
    const mulaw = SunAudioCodec.linear8ToMulaw(pcm8, srcRate ?? sampleRate, sampleRate);
    const out = new Uint8Array(28 + mulaw.length);
    const view = new DataView(out.buffer);
    // '.snd'
    out[0] = 0x2e;
    out[1] = 0x73;
    out[2] = 0x6e;
    out[3] = 0x64;
    view.setUint32(4, 28, false);
    view.setUint32(8, mulaw.length, false);
    view.setUint32(12, 1, false); // SND_FORMAT_MULAW_8
    view.setUint32(16, sampleRate, false);
    view.setUint32(20, channels, false);
    out[24] = 0xa9;
    out[25] = 0x42; // 'B'
    out[26] = 0x57; // 'W'
    out[27] = 0x00;
    out.set(mulaw, 28);
    return out;
  }

  static decodeAu(auBytes) {
    if (auBytes.length < 24) throw new Error("Sun .au shorter than 24-byte header");
    const view = new DataView(auBytes.buffer, auBytes.byteOffset, auBytes.byteLength);
    const magic = String.fromCharCode(auBytes[0], auBytes[1], auBytes[2], auBytes[3]);
    if (magic !== ".snd") throw new Error(`Invalid .au magic: ${magic}`);
    const dataOffset = view.getUint32(4, false);
    const dataSize = view.getUint32(8, false);
    const dataFormat = view.getUint32(12, false);
    const sampleRate = view.getUint32(16, false);
    const channels = view.getUint32(20, false);
    const payload = auBytes.subarray(dataOffset, dataSize === 0xffffffff ? auBytes.length : dataOffset + dataSize);
    return {
      magic,
      dataOffset,
      dataSize: payload.length,
      dataFormat,
      sampleRate,
      channels,
      durationS: sampleRate ? payload.length / (sampleRate * Math.max(1, channels)) : 0,
      mulawBytes: payload,
      floatSamples: dataFormat === 1 ? SunAudioCodec.mulawToFloat(payload) : new Float32Array(0),
    };
  }

  static synthesizeToneAu({ freqHz = 440, durationS = 0.5, waveform = "sine", sampleRate = 8000, amplitude = 0.85 } = {}) {
    const n = Math.max(1, Math.round(durationS * sampleRate));
    const pcm8 = new Uint8Array(n);
    const wf = waveform.toLowerCase();
    const fade = Math.max(1, Math.floor(0.005 * sampleRate));
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const phase = (freqHz * t) % 1;
      let s = 0;
      if (wf === "sine") s = Math.sin(2 * Math.PI * freqHz * t);
      else if (wf === "square") s = phase < 0.5 ? 1 : -1;
      else if (wf === "triangle") s = 4 * Math.abs(phase - 0.5) - 1;
      else if (wf === "sawtooth") s = 2 * phase - 1;
      else if (wf === "chirp") {
        const fInst = freqHz * (1 + t / Math.max(durationS, 1e-6));
        s = Math.sin(2 * Math.PI * fInst * t);
      } else {
        throw new Error(`Unsupported waveform: ${waveform}`);
      }
      let env = 1;
      if (i < fade) env = i / fade;
      else if (i > n - fade) env = (n - i) / fade;
      pcm8[i] = Math.max(0, Math.min(255, Math.round(128 + s * amplitude * env * 127)));
    }
    return SunAudioCodec.encodeAu(pcm8, { sampleRate });
  }
}

// =============================================================================
// 4. Core Parsers & Utilities (`DateParser`, `XMLReader`, `GUID`, `NumberScanner`, `StringUtil`)
// =============================================================================

export class DateParser {
  static MOTAB = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  static DYTAB = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  static _to24(hour, isPm) {
    if (hour === 12) return isPm ? 12 : 0;
    return isPm ? 12 + hour : hour;
  }

  static parse(dateStr, minYear = 1968) {
    const tokens = String(dateStr)
      .trim()
      .split(/[\/\-. :]+/)
      .filter(Boolean);
    if (tokens.length === 0) throw new Error("Empty date string");
    let state = 0;
    let hasYear = false, hasMonth = false, hasDay = false;
    let hasHour = false, hasMinute = false, hasSecond = false, hasAmPm = false;
    let year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0, isPm = false;

    const checkAmPm = (tok) => {
      let rv = 0;
      for (let i = 0; i < tok.length; i++) {
        const c = tok[i];
        if (c >= "0" && c <= "9") {
          rv = rv * 10 + (c.charCodeAt(0) - 48);
        } else {
          const suf = tok.slice(i).toUpperCase();
          if (suf === "AM") {
            hasAmPm = true;
            isPm = false;
          } else if (suf === "PM") {
            hasAmPm = true;
            isPm = true;
          } else {
            throw new Error(`AM/PM bad '${suf}'`);
          }
          break;
        }
      }
      return rv;
    };

    for (const tok of tokens) {
      const len = tok.length;
      if (state === 0) {
        if (len === 4 && /^\d+$/.test(tok)) {
          hasYear = true;
          year = Number.parseInt(tok, 10);
        } else if ((len === 1 || len === 2) && /^\d+$/.test(tok)) {
          hasMonth = true;
          month = Number.parseInt(tok, 10);
        } else {
          throw new Error(`No year or month: '${tok}'`);
        }
      } else if (state === 1) {
        if (len === 3) {
          if (hasMonth) {
            hasMonth = false;
            hasDay = true;
            day = month;
          }
          const idx = DateParser.MOTAB.indexOf(tok.toUpperCase());
          if (idx === -1) throw new Error(`Bad month '${tok}'`);
          hasMonth = true;
          month = idx + 1;
        } else if ((len === 1 || len === 2) && /^\d+$/.test(tok)) {
          const dm = Number.parseInt(tok, 10);
          if (hasYear) {
            hasMonth = true;
            month = dm;
          } else {
            hasDay = true;
            day = dm;
          }
        } else {
          throw new Error(`No month or day: '${tok}'`);
        }
      } else if (state === 2) {
        if (len === 4 && /^\d+$/.test(tok)) {
          hasYear = true;
          year = Number.parseInt(tok, 10);
        } else if ((len === 1 || len === 2) && /^\d+$/.test(tok)) {
          hasDay = true;
          day = Number.parseInt(tok, 10);
        } else {
          throw new Error(`No year or day: '${tok}'`);
        }
      } else if (state === 3) {
        hasHour = true;
        hour = checkAmPm(tok);
      } else if (state === 4) {
        if (hasAmPm) throw new Error("has AM/PM");
        hasMinute = true;
        minute = checkAmPm(tok);
      } else if (state === 5) {
        if (hasAmPm) throw new Error("has AM/PM");
        hasSecond = true;
        second = checkAmPm(tok);
      } else if (state === 6) {
        if (hasAmPm) throw new Error("has AM/PM");
        const x = checkAmPm(tok);
        if (x !== 0) throw new Error(`too much: ${x}`);
      } else {
        throw new Error("input overrun");
      }
      state += 1;
    }

    if (hasYear && year < minYear) throw new Error(`bad year: ${year}`);
    if (hasMonth && (month < 1 || month > 12)) throw new Error(`bad month: ${month}`);
    if (hasDay && (day < 1 || day > DateParser.DYTAB[month - 1])) throw new Error(`bad day: ${day}`);
    if (hasHour && (hour < 0 || hour > 23)) throw new Error(`bad hour: ${hour}`);
    if (hasMinute && (minute < 0 || minute > 59)) throw new Error(`bad minute: ${minute}`);
    if (hasSecond && (second < 0 || second > 59)) throw new Error(`bad second: ${second}`);
    if (hasAmPm && hour > 12) throw new Error(`bad AM/PM hour: ${hour}`);

    const h24 = hasAmPm ? DateParser._to24(hour, isPm) : hour;
    return (
      year * 10000000000 +
      month * 100000000 +
      day * 1000000 +
      h24 * 10000 +
      minute * 100 +
      second
    );
  }

  static toIso(longDate) {
    const s = String(longDate).padStart(14, "0");
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`;
  }
}

export class XMLElement {
  constructor(tag = null, data = null, parent = null) {
    this.tag = tag;
    this.data = data;
    this.attributes = new Map();
    this.elements = [];
    this.parent = parent;
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, { name, value });
  }
}

export class XMLReader {
  constructor(text) {
    this._text = String(text);
    this._pos = 0;
    this._last = "";
    this._state = 1;
    this._stack = [];
    this._attribute = null;
    this._quoteChar = '"';
    this.comments = [];
  }

  _read() {
    if (this._pos >= this._text.length) {
      this._last = "";
      return false;
    }
    this._last = this._text[this._pos++];
    return true;
  }

  _peek() {
    return this._stack[this._stack.length - 1];
  }

  parse() {
    this._stack = [new XMLElement()];
    this._state = 1;
    while (this._state > 0) {
      switch (this._state) {
        case 1: this._state = this._getData(); break;
        case 2: this._state = this._getOpenTag(); break;
        case 3: this._state = this._getCloseTag(); break;
        case 4: this._state = this._getAttribute(); break;
        case 5: this._state = this._isQuote(); break;
        case 6: this._state = this._getQuotedValue(); break;
        case 7: this._state = this._getValue(); break;
        case 8: this._state = this._getComment(); break;
        case 9: this._state = this._endTag(); break;
        case 10: this._state = this._getPi(); break;
        default: this._state = 0; break;
      }
    }
    return this._stack[0];
  }

  _getData() {
    let sb = "";
    while (this._read()) {
      if (this._last === "<") {
        const trimmed = sb.trim();
        if (trimmed) this._peek().data = trimmed;
        return 2;
      }
      sb += this._last;
    }
    return -1;
  }

  _getOpenTag() {
    let sb = "";
    while (this._read()) {
      const c = this._last;
      if (c === "/") {
        if (sb.length === 0) return 3;
        this._stack.push(new XMLElement(sb, null, this._peek()));
        return 9;
      } else if (c === ">") {
        this._stack.push(new XMLElement(sb, null, this._peek()));
        return 1;
      } else if (/\s/.test(c)) {
        this._stack.push(new XMLElement(sb, null, this._peek()));
        return 4;
      } else if (c === "!" && sb.length === 0) {
        return 8;
      } else if (c === "?" && sb.length === 0) {
        return 10;
      } else {
        sb += c;
      }
    }
    return -1;
  }

  _getCloseTag() {
    while (this._read()) {
      if (this._last === ">") {
        if (this._stack.length > 1) {
          const elem = this._stack.pop();
          this._peek().elements.push(elem);
        }
        return 1;
      }
    }
    return -1;
  }

  _getAttribute() {
    let sb = "";
    while (this._read()) {
      const c = this._last;
      if (/\s/.test(c)) {
        if (sb.length > 0) {
          this._attribute = { name: sb, value: null };
          this._peek().attributes.set(sb, this._attribute);
          sb = "";
        }
      } else if (c === "=") {
        this._attribute = { name: sb, value: null };
        this._peek().attributes.set(sb, this._attribute);
        return 5;
      } else if (c === "/") {
        if (sb.length > 0) {
          this._attribute = { name: sb, value: null };
          this._peek().attributes.set(sb, this._attribute);
        }
        return 9;
      } else if (c === ">") {
        if (sb.length > 0) {
          this._attribute = { name: sb, value: null };
          this._peek().attributes.set(sb, this._attribute);
        }
        return 1;
      } else {
        sb += c;
      }
    }
    return -1;
  }

  _isQuote() {
    while (this._read()) {
      if (/\s/.test(this._last)) continue;
      if (this._last === '"' || this._last === "'") {
        this._quoteChar = this._last;
        return 6;
      }
      return 7;
    }
    return -1;
  }

  _getQuotedValue() {
    let sb = "";
    while (this._read()) {
      if (this._last === this._quoteChar) {
        if (this._attribute) this._attribute.value = sb;
        return 4;
      }
      sb += this._last;
    }
    return -1;
  }

  _getValue() {
    let sb = this._last;
    while (this._read()) {
      const c = this._last;
      if (/\s/.test(c)) {
        if (this._attribute) this._attribute.value = sb;
        return 4;
      } else if (c === "/") {
        if (this._attribute) this._attribute.value = sb;
        return 9;
      } else if (c === ">") {
        if (this._attribute) this._attribute.value = sb;
        return 1;
      } else {
        sb += c;
      }
    }
    return -1;
  }

  _endTag() {
    if (this._read() && this._last === ">") {
      if (this._stack.length > 1) {
        const elem = this._stack.pop();
        this._peek().elements.push(elem);
      }
      return 1;
    }
    return -1;
  }

  _getComment() {
    let sb = "";
    while (this._read()) {
      sb += this._last;
      if (sb.endsWith("-->")) {
        const body = sb.startsWith("--") ? sb.slice(2, -3).trim() : sb.slice(0, -3).trim();
        this.comments.push(body);
        return 1;
      }
    }
    return -1;
  }

  _getPi() {
    let prev = "";
    while (this._read()) {
      if (prev === "?" && this._last === ">") return 1;
      prev = this._last;
    }
    return -1;
  }
}

export class XMLWriter {
  static writeAll(elem) {
    if (elem.tag === null) return elem.elements.map((c) => XMLWriter.writeAll(c)).join("");
    let attrs = "";
    for (const a of elem.attributes.values()) attrs += ` ${a.name}="${a.value ?? ""}"`;
    const hasData = Boolean(elem.data && elem.data.trim());
    if (!hasData && elem.elements.length === 0) return `<${elem.tag}${attrs}/>`;
    const inner = elem.elements.map((c) => XMLWriter.writeAll(c)).join("") + (hasData ? elem.data : "");
    return `<${elem.tag}${attrs}>${inner}</${elem.tag}>`;
  }

  static writePretty(elem, indent = 2, level = 0) {
    if (elem.tag === null) return elem.elements.map((c) => XMLWriter.writePretty(c, indent, level)).join("\n");
    const pad = " ".repeat(indent * level);
    let attrs = "";
    for (const a of elem.attributes.values()) attrs += ` ${a.name}="${a.value ?? ""}"`;
    const hasData = Boolean(elem.data && elem.data.trim());
    if (!hasData && elem.elements.length === 0) return `${pad}<${elem.tag}${attrs}/>`;
    if (elem.elements.length === 0) return `${pad}<${elem.tag}${attrs}>${elem.data}</${elem.tag}>`;
    const lines = [`${pad}<${elem.tag}${attrs}>`];
    for (const c of elem.elements) lines.push(XMLWriter.writePretty(c, indent, level + 1));
    if (hasData) lines.push(`${" ".repeat(indent * (level + 1))}${elem.data}`);
    lines.push(`${pad}</${elem.tag}>`);
    return lines.join("\n");
  }
}

export class XMLUtil {
  static getElement(elem, spec) {
    let index = 0;
    let tag = spec;
    const start = spec.indexOf("[");
    if (start !== -1) {
      const end = spec.indexOf("]", start);
      if (end === -1) return null;
      index = Number.parseInt(spec.slice(start + 1, end), 10);
      tag = spec.slice(0, start);
    }
    let seen = 0;
    for (const child of elem.elements) {
      if ((child.tag || "").trim() === tag.trim()) {
        if (seen === index) return child;
        seen += 1;
      }
    }
    return null;
  }

  static resolve(elem, path) {
    let getAttr = false;
    let cur = elem;
    for (const tok of path.split(/([.#])/)) {
      if (!tok || !cur) continue;
      if (tok === ".") getAttr = false;
      else if (tok === "#") getAttr = true;
      else if (getAttr) return cur.getAttribute(tok);
      else cur = XMLUtil.getElement(cur, tok);
    }
    return cur;
  }

  static findByAttribute(elem, attrName, value = null) {
    const results = [];
    const stack = [elem];
    while (stack.length > 0) {
      const node = stack.pop();
      const attr = node.getAttribute(attrName);
      if (attr && (value === null || (attr.value || "").trim() === value.trim())) {
        results.push(node);
      }
      for (const c of node.elements) stack.push(c);
    }
    return results;
  }
}

export class GUID {
  static _counter = 0;

  constructor(guts) {
    if (!(guts instanceof Uint8Array) || guts.length !== 16) {
      throw new Error("GUID requires 16 bytes");
    }
    this.guts = new Uint8Array(guts);
  }

  static generate({ ip = "127.0.0.1", timestampMs = Date.now(), counter = null } = {}) {
    const octets = ip.split(".").map((x) => Number.parseInt(x, 10));
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      throw new Error(`Invalid IPv4 address: ${ip}`);
    }
    const cnt = counter === null ? ++GUID._counter : counter;
    const buf = new Uint8Array(16);
    const view = new DataView(buf.buffer);
    buf.set(octets, 0);
    view.setBigUint64(4, BigInt(timestampMs), false);
    view.setUint32(12, cnt >>> 0, false);
    return new GUID(buf);
  }

  toString() {
    return bytesToHex(this.guts);
  }

  static fromString(hexStr) {
    const clean = hexStr.trim().replace(/-/g, "");
    if (clean.length !== 32) throw new Error("GUID hex must be 32 characters");
    return new GUID(hexToBytes(clean));
  }

  decode() {
    const view = new DataView(this.guts.buffer);
    const ip = `${this.guts[0]}.${this.guts[1]}.${this.guts[2]}.${this.guts[3]}`;
    const timestampMs = Number(view.getBigUint64(4, false));
    const counter = view.getUint32(12, false);
    let isoUtc = null;
    try {
      isoUtc = new Date(timestampMs).toISOString();
    } catch {
      isoUtc = null;
    }
    return { hex: this.toString(), ip, timestampMs, isoUtc, counter };
  }
}

export class NumberScanner {
  static NOT_A_NUMBER = -1;
  static INT = 3;
  static DOUBLE = 6;
  static ST_TAB = [
    [1, -1, 2, 7, -1],
    [1, 4, -1, 3, 8],
    [1, -1, -1, 7, -1],
    [3, 4, -1, -1, 9],
    [6, -1, 5, -1, -1],
    [6, -1, -1, -1, -1],
    [6, -1, -1, -1, 9],
    [3, -1, -1, -1, -1],
  ];

  constructor(text, idx = 0) {
    this.text = String(text ?? "");
    this.idx = idx;
    this.lastToken = "";
  }

  scan() {
    const n = this.text.length;
    while (this.idx < n && /\s/.test(this.text[this.idx])) this.idx++;
    if (this.idx >= n) {
      this.lastToken = "";
      return NumberScanner.NOT_A_NUMBER;
    }
    const start = this.idx;
    let state = 0;
    while (state >= 0 && state < 8) {
      let trans;
      if (this.idx < n) {
        const c = this.text[this.idx++];
        if (/\s/.test(c) || c === "\0") trans = 4;
        else if (c === "E" || c === "e") trans = 1;
        else if (c === "+" || c === "-") trans = 2;
        else if (c === ".") trans = 3;
        else if (c >= "0" && c <= "9") trans = 0;
        else {
          while (this.idx < n && !/\s/.test(this.text[this.idx])) this.idx++;
          this.lastToken = this.text.slice(start, this.idx).trim();
          return NumberScanner.NOT_A_NUMBER;
        }
      } else {
        trans = 4;
      }
      state = NumberScanner.ST_TAB[state][trans];
    }
    this.lastToken = this.text.slice(start, this.idx).trim();
    if (state === 8) return NumberScanner.INT;
    if (state === 9) return NumberScanner.DOUBLE;
    while (this.idx < n && !/\s/.test(this.text[this.idx])) this.idx++;
    this.lastToken = this.text.slice(start, this.idx).trim();
    return NumberScanner.NOT_A_NUMBER;
  }

  scanAll() {
    const out = [];
    while (this.idx < this.text.length) {
      while (this.idx < this.text.length && /\s/.test(this.text[this.idx])) this.idx++;
      if (this.idx >= this.text.length) break;
      const kind = this.scan();
      if (kind === NumberScanner.INT) {
        out.push({ token: this.lastToken, kind: "INT", value: Number.parseInt(this.lastToken, 10) });
      } else if (kind === NumberScanner.DOUBLE) {
        out.push({ token: this.lastToken, kind: "DOUBLE", value: Number.parseFloat(this.lastToken) });
      } else {
        out.push({ token: this.lastToken, kind: "NOT_A_NUMBER", value: null });
      }
    }
    return out;
  }
}

export class StringUtil {
  static PAD_LEFT = -1;
  static PAD_CENTER = 0;
  static PAD_RIGHT = 1;

  static pad(padChar, padLen, padDir, padStr) {
    if (padLen < 1 || String(padChar).length !== 1) return null;
    const str = String(padStr);
    const diff = padLen - str.length;
    if (diff <= 0) return str;
    if (padDir === StringUtil.PAD_LEFT) return padChar.repeat(diff) + str;
    if (padDir === StringUtil.PAD_RIGHT) return str + padChar.repeat(diff);
    if (padDir === StringUtil.PAD_CENTER) {
      const left = diff >> 1;
      return padChar.repeat(left) + str + padChar.repeat(diff - left);
    }
    return null;
  }
}

// =============================================================================
// 5. SQLTest Consulting Portfolio DB & HTML Exporter (`omdi/SQLTest`)
// =============================================================================

const SEED_PORTFOLIO_PROJECTS = [
  { id: 1, name: "Hyprop", sub_project_of: null, client: "Hyprotech Ltd.", start_date: "1991-05-01", stop_date: "1993-08-01", scope: "large", technologies: ["68k", "C/C++", "Fortran", "HighC", "MPW", "MacOS", "PVCS", "Windows 3.1", "x86"], resources: { BSW: ["debugging", "maintenance", "porting", "testing"], JAK: ["debugging", "testing"] }, description: "Hyprop is a thermo-dynamic modeling application. BSW ported it from DOS to MacOS, tested, debugged, and maintained over several releases." },
  { id: 2, name: "Hysim", sub_project_of: null, client: "Hyprotech Ltd.", start_date: "1991-05-01", stop_date: "1993-08-01", scope: "large", technologies: ["68k", "C/C++", "DOS", "Fortran", "HighC", "Java", "MPW", "MacOS", "PVCS", "Pascal", "Windows 3.1", "Zortech", "x86"], resources: { BSW: ["debugging", "documentation", "implementation", "maintenance", "porting"] }, description: "Hysim is a chemical process simulation application. BSW ported it from DOS to MacOS, implemented enhancements, tested, optimized, and debugged." },
  { id: 3, name: "Vendor System", sub_project_of: null, client: "The AND Group Inc.", start_date: "1993-08-01", stop_date: "1995-02-15", scope: "large", technologies: ["4D", "68k", "AppleScript", "C/C++", "CodeCheck", "CodeWarrior", "HyperCard", "MPW", "MacOS", "OSA", "Pascal", "XCMD/XFCN"], resources: { BSW: ["analysis", "debugging", "design", "documentation", "implementation", "maintenance", "project lead", "support", "testing"] }, description: "The VendorSystem was a front-to-back solution for software distribution from CD-ROM. Clients included Apple, Adobe, Agfa, KidSoft, Rainbow." },
  { id: 4, name: "Portfolio Artist", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1995-01-01", stop_date: "1995-04-01", scope: "small", technologies: ["68k", "C/C++", "CodeWarrior", "PPC", "QuickTime", "Windows 3.1", "x86"], resources: { BSW: ["design", "implementation"] }, description: "Cross-platform multimedia tool for presenting artist and architect portfolios using QuickTime." },
  { id: 5, name: "Picasso", sub_project_of: null, client: "Hyprotech Ltd.", start_date: "1995-02-15", stop_date: "1996-10-01", scope: "large", technologies: ["C/C++", "CORBA", "CodeCheck", "CodeWarrior", "DLL", "MSVC", "OLE", "PPC", "SOM", "SourceSafe", "Windows NT", "x86"], resources: { BSW: ["analysis", "debugging", "design", "documentation", "implementation", "project architect", "project lead", "project management", "research", "testing"] }, description: "Simulation environment to automatically select, size, and cost equipment given theoretical Hysys process models." },
  { id: 6, name: "Health Care Interactive", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1995-04-01", stop_date: "1995-08-01", scope: "small", technologies: ["C/C++", "CodeWarrior", "MacOS", "QuickTime"], resources: { BSW: ["design", "implementation"] }, description: "Multimedia package and authoring tools for Health Care information kiosks (JV with B. Scriven)." },
  { id: 7, name: "OMDI Web Pages", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1996-01-01", stop_date: null, scope: "medium", technologies: ["ADO", "ASP", "AWT", "C/C++", "CGI", "HTML", "IIS", "Java", "MS Access", "Oracle", "SQL"], resources: { BSW: ["design", "implementation"] }, description: "The Octavian Micro Development Inc. web site and consulting portfolio." },
  { id: 8, name: "Content Initiative", sub_project_of: null, client: "Hyprotech Ltd.", start_date: "1996-10-01", stop_date: "1996-11-15", scope: "small", technologies: ["C/C++", "CORBA", "DOS", "OLE", "SOM", "Windows NT"], resources: { BSW: ["consultation", "documentation", "implementation", "research"] }, description: "Evaluation of open data models and technologies for future Hyprotech projects." },
  { id: 9, name: "PDXI/HTFS", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1996-11-01", stop_date: "1996-12-30", scope: "small", technologies: ["C/C++", "CORBA", "DLL", "MSVC", "SOM", "VisualAge", "Windows NT 3.51"], resources: { BSW: ["analysis", "design", "implementation", "project lead", "testing"], JAK: ["documentation", "research", "support"] }, description: "Technology demonstration for chemical processing using modern enabling technologies." },
  { id: 10, name: "OMDI Unit", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1997-01-01", stop_date: "1997-04-01", scope: "medium", technologies: ["C/C++", "CFM", "CodeWarrior", "DLL", "SOM", "VB", "VBA", "XLL"], resources: { BSW: ["analysis", "design", "implementation", "maintenance", "project architect", "project lead", "testing"], PLB: ["implementation", "testing"] }, description: "Robust tools for parsing and converting multi-dimensional units of measure across shared libs, XLL, SOM, and VB." },
  { id: 11, name: "AEA OMDI Unit Integration", sub_project_of: 5, client: "AEA Engineering Technology Ltd.", start_date: "1997-03-01", stop_date: "1998-10-01", scope: "small", technologies: ["C/C++", "DLL", "MSVC", "Windows NT"], resources: { BSW: ["maintenance", "optimization"] }, description: "Integration and enhancement of OMDI Unit Library into PICASSO." },
  { id: 12, name: "DroGIF", sub_project_of: null, client: "Octavian Micro Development Inc.", start_date: "1997-06-01", stop_date: "1997-09-01", scope: "small", technologies: ["C/C++", "CGI", "CodeWarrior", "HTML", "MacOS", "QuickTime", "Windows 95/98", "Windows NT"], resources: { BSW: ["debugging", "documentation", "implementation"] }, description: "Bi-platform drag-and-drop animated GIF constructor with custom BMP and GIF LZW encoders/decoders." },
  { id: 13, name: "QA Initiative", sub_project_of: null, client: "AEA Engineering Technology Ltd.", start_date: "1997-06-01", stop_date: "1997-06-30", scope: "small", technologies: [], resources: { BSW: ["consultation", "documentation"] }, description: "Evaluation of current processes and recommendation for QA policy." },
  { id: 14, name: "Microbartender On-line", sub_project_of: 7, client: "Octavian Micro Development Inc.", start_date: "1997-07-01", stop_date: "1997-10-15", scope: "medium", technologies: ["C/C++", "CGI", "CodeWarrior", "HTML"], resources: { BSW: ["analysis", "design", "implementation", "research"] }, description: "Online drink recipe search engine and educational web site." },
  { id: 15, name: "GLOCO", sub_project_of: null, client: "Tetra Tech Ltd.", start_date: "1997-08-01", stop_date: "1999-02-01", scope: "medium", technologies: ["68k", "C/C++", "CFM", "CodeWarrior", "DLL", "Extend!", "MSVC", "MacOS", "Windows NT", "XCMD/XFCN", "x86"], resources: { BSW: ["debugging", "implementation", "maintenance", "porting"] }, description: "Environmental simulation forecasting global carbon and nitrogen levels." },
  { id: 16, name: "Find File", sub_project_of: null, client: "OZ New Media Inc.", start_date: "1997-09-01", stop_date: "1997-10-15", scope: "small", technologies: ["AWT", "CodeWarrior", "DLL", "Java", "MSVC", "MacOS", "Windows 95/98"], resources: { BSW: ["design", "documentation", "implementation"] }, description: "Signed JNI/RNI applet and native library for browsing local CD-ROM MPEG content from remote HTML." },
  { id: 17, name: "Kineteql", sub_project_of: null, client: "University of Illinois at Urbana/Champagne", start_date: "1997-09-01", stop_date: "1997-11-01", scope: "small", technologies: ["C/C++", "CodeWarrior", "MacOS", "Windows 95/98", "Windows NT", "XLL"], resources: { BSW: ["debugging", "implementation"] }, description: "Excel XLL add-in for tableau-based chemical equilibrium calculations." },
  { id: 18, name: "Thermo Explorer", sub_project_of: null, client: "Sea++ Inc.", start_date: "1998-01-01", stop_date: "1998-05-01", scope: "medium", technologies: ["AWT", "C/C++", "CodeWarrior", "Java", "MSVC", "MacOS", "Windows 95/98", "Windows NT", "XLL"], resources: { BSW: ["analysis", "debugging", "design", "implementation", "translation"] }, description: "Excel add-in and Java applet for thermodynamic calculations and graphing." },
  { id: 19, name: "Javequil", sub_project_of: 17, client: "University of Illinois at Urbana/Champagne", start_date: "1998-04-01", stop_date: "1998-05-15", scope: "small", technologies: ["AWT", "CodeWarrior", "Java"], resources: { BSW: ["debugging", "implementation", "translation"] }, description: "Java applet for tableau-based aqueous chemical equilibrium calculations and graphing." },
  { id: 20, name: "Casino", sub_project_of: null, client: "Donelon, King, and Associates", start_date: "1998-06-01", stop_date: "1998-07-15", scope: "small", technologies: ["CodeWarrior", "Java"], resources: { BSW: ["analysis", "consultation", "design", "implementation"], JAK: ["analysis", "design", "implementation", "project lead"] }, description: "Transmission security and validation for online casino (ICrystal)." },
  { id: 21, name: "MOM Evaluation", sub_project_of: null, client: "Valmet Automation Inc.", start_date: "1998-10-01", stop_date: "1998-12-15", scope: "small", technologies: [], resources: { BSW: ["consultation", "documentation", "project lead", "research"], JAK: ["documentation", "research"] }, description: "Message Oriented Middleware evaluation covering TIBCO, ActiveSoftware, Vitria, SmartSockets, CORBA, and EJB." },
  { id: 22, name: "On-line Store", sub_project_of: null, client: "Donelon, King, and Associates", start_date: "1999-01-01", stop_date: "1999-04-01", scope: "small", technologies: ["ADO", "ASP", "C/C++", "CGI", "CodeWarrior", "DOS", "HTML", "IIS", "Windows NT"], resources: { BSW: ["debugging", "implementation", "research"], JAK: ["analysis", "design"] }, description: "Upload management for online store (CSM), including upload CGI, ASP pages, and MS IIS config." },
  { id: 23, name: "Polaris", sub_project_of: null, client: "Valmet Automation Inc.", start_date: "1999-02-01", stop_date: null, scope: "large", technologies: ["C/C++", "CodeWarrior", "JFC/SWING", "Java", "Oracle", "Rational Rose", "SQL", "SourceSafe", "UML", "UNIX", "Windows 95/98", "Windows NT"], resources: { BSW: ["analysis", "debugging", "design", "documentation", "maintenance", "support", "testing"] }, description: "2-tier application for volumetric pipeline accounting (Marathon Ashland Pipelines). Core UI/utilities architecture and team support." },
];

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class PortfolioDB {
  constructor() {
    this.projects = SEED_PORTFOLIO_PROJECTS.map((p) => ({
      ...p,
      technologies: [...p.technologies],
      resources: Object.fromEntries(Object.entries(p.resources).map(([k, v]) => [k, [...v]])),
    }));
  }

  getNormalizedTables() {
    const clients = Array.from(new Set(this.projects.map((p) => p.client))).sort();
    const clientId = new Map(clients.map((c, i) => [c, i + 1]));
    const scopes = ["small", "medium", "large"];
    const scopeId = new Map(scopes.map((s, i) => [s, i + 1]));
    const techs = Array.from(new Set(this.projects.flatMap((p) => p.technologies))).sort();
    const techId = new Map(techs.map((t, i) => [t, i + 1]));
    const resources = Array.from(new Set(this.projects.flatMap((p) => Object.keys(p.resources)))).sort();
    const resId = new Map(resources.map((r, i) => [r, i + 1]));
    const resps = Array.from(
      new Set(this.projects.flatMap((p) => Object.values(p.resources).flat()))
    ).sort();
    const respId = new Map(resps.map((r, i) => [r, i + 1]));

    const technology_xref = [];
    const resource_xref = [];
    const responsibility_xref = [];
    for (const p of this.projects) {
      for (const kw of p.technologies) {
        technology_xref.push({ id: technology_xref.length + 1, project_id: p.id, technology_id: techId.get(kw), keyword: kw });
      }
      for (const [uid, rlist] of Object.entries(p.resources)) {
        resource_xref.push({ id: resource_xref.length + 1, resource_id: resId.get(uid), project_id: p.id, user_id: uid });
        for (const rname of rlist) {
          responsibility_xref.push({
            id: responsibility_xref.length + 1,
            project_id: p.id,
            resource_id: resId.get(uid),
            responsibility_id: respId.get(rname),
          });
        }
      }
    }

    return {
      project_conf: this.projects.map((p) => ({
        id: p.id,
        name: p.name,
        start_date: p.start_date,
        stop_date: p.stop_date ?? "OPEN",
        scope: p.scope,
        client: p.client,
        sub_project_of: p.sub_project_of,
        tech_count: p.technologies.length,
      })),
      client_conf: clients.map((name, i) => ({
        id: i + 1,
        name,
        projects: this.projects.filter((p) => p.client === name).length,
      })),
      scope_conf: scopes.map((scope, i) => ({
        id: i + 1,
        scope,
        projects: this.projects.filter((p) => p.scope === scope).length,
      })),
      technology_conf: techs.map((keyword, i) => ({
        id: i + 1,
        keyword,
        projects: this.projects.filter((p) => p.technologies.includes(keyword)).length,
      })),
      resource_conf: resources.map((user_id, i) => ({
        id: i + 1,
        user_id,
        projects: this.projects.filter((p) => user_id in p.resources).length,
      })),
      responsibility_conf: resps.map((name, i) => ({
        id: i + 1,
        name,
        assignments: responsibility_xref.filter((x) => x.responsibility_id === i + 1).length,
      })),
      technology_xref,
      resource_xref,
      responsibility_xref,
    };
  }

  queryTable(sql) {
    // Lightweight client-side SELECT evaluator for single-table SQL queries
    const clean = sql.trim().replace(/;+$/, "");
    const m = clean.match(
      /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i
    );
    if (!m) {
      throw new Error("Supported syntax: SELECT cols FROM table [WHERE col op val] [ORDER BY col [ASC|DESC]] [LIMIT n]");
    }
    const [, colsRaw, tableName, whereRaw, orderCol, orderDir, limitRaw] = m;
    const tables = this.getNormalizedTables();
    const tblKey = tableName.toLowerCase();
    if (!(tblKey in tables)) throw new Error(`Unknown table: ${tableName}`);
    let rows = [...tables[tblKey]];

    if (whereRaw) {
      const wm = whereRaw.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=|!=|>=|<=|>|<|LIKE)\s*(?:'([^']*)'|"([^"]*)"|(\S+))$/i);
      if (!wm) throw new Error(`Unsupported WHERE clause: ${whereRaw}`);
      const [, col, opRaw, sq, dq, num] = wm;
      const op = opRaw.toUpperCase();
      const target = sq ?? dq ?? (Number.isNaN(Number(num)) ? num : Number(num));
      rows = rows.filter((r) => {
        const v = r[col];
        if (op === "=") return String(v).toLowerCase() === String(target).toLowerCase();
        if (op === "!=") return String(v).toLowerCase() !== String(target).toLowerCase();
        if (op === ">") return Number(v) > Number(target);
        if (op === ">=") return Number(v) >= Number(target);
        if (op === "<") return Number(v) < Number(target);
        if (op === "<=") return Number(v) <= Number(target);
        if (op === "LIKE") {
          const rx = new RegExp("^" + String(target).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i");
          return rx.test(String(v ?? ""));
        }
        return false;
      });
    }

    if (orderCol) {
      const dir = (orderDir || "ASC").toUpperCase() === "DESC" ? -1 : 1;
      rows.sort((a, b) => {
        const av = a[orderCol];
        const bv = b[orderCol];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
      });
    }

    if (limitRaw) rows = rows.slice(0, Number.parseInt(limitRaw, 10));

    const allCols = rows.length > 0 ? Object.keys(rows[0]) : Object.keys(tables[tblKey][0] || {});
    const columns =
      colsRaw.trim() === "*"
        ? allCols
        : colsRaw.split(",").map((c) => c.trim());

    return {
      sql: clean,
      columns,
      rows: rows.map((r) => columns.map((c) => r[c] ?? null)),
      rowCount: rows.length,
    };
  }

  addProject(proj) {
    const nextId = this.projects.reduce((m, p) => Math.max(m, p.id), 0) + 1;
    const record = {
      id: nextId,
      name: String(proj.name || "Untitled Project"),
      sub_project_of: proj.sub_project_of ? Number(proj.sub_project_of) : null,
      client: String(proj.client || "Octavian Micro Development Inc."),
      start_date: String(proj.start_date || "2025-01-01"),
      stop_date: proj.stop_date ? String(proj.stop_date) : null,
      scope: String(proj.scope || "medium"),
      technologies: Array.isArray(proj.technologies) ? proj.technologies : [],
      resources: proj.resources || { BSW: ["design", "implementation"] },
      description: String(proj.description || ""),
    };
    this.projects.push(record);
    return record;
  }

  dumpPortfolioHtml({ legacy = false } = {}) {
    const byId = new Map(this.projects.map((p) => [p.id, p.name]));
    const sorted = [...this.projects].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
    if (legacy) {
      const lines = ["<HTML><BODY>"];
      for (const p of sorted) {
        lines.push(`<B>Project: </B>${escapeHtml(p.name)}`);
        if (p.sub_project_of && byId.has(p.sub_project_of)) {
          lines.push(`<B>Sub-project of:</B> ${escapeHtml(byId.get(p.sub_project_of))}`);
        }
        lines.push("<BR>");
        lines.push(`<B>Client:</B> ${escapeHtml(p.client)}<BR>`);
        lines.push(`<B>Start Date:</B> ${escapeHtml(p.start_date)}<BR>`);
        lines.push(`<B>Stop Date:</B> ${p.stop_date ? escapeHtml(p.stop_date) : "<I>open</I>"}<BR>`);
        lines.push(`<B>Scope:</B> ${escapeHtml(p.scope)}<BR>`);
        if (p.technologies.length) {
          lines.push(`<B>Technology:</B><BLOCKQUOTE>${p.technologies.map(escapeHtml).join(", ")}</BLOCKQUOTE>`);
        }
        for (const [uid, resps] of Object.entries(p.resources)) {
          lines.push(`<B>Resource:</B> ${escapeHtml(uid)}<BLOCKQUOTE>${resps.map(escapeHtml).join(", ")}</BLOCKQUOTE>`);
        }
        lines.push(`<B>Description:</B><BLOCKQUOTE>${escapeHtml(p.description)}</BLOCKQUOTE><HR><BR>`);
      }
      lines.push("</BODY></HTML>");
      return lines.join("\n");
    }

    const cards = sorted
      .map((p) => {
        const sub = p.sub_project_of && byId.has(p.sub_project_of)
          ? ` <span style="font-size:12px;background:#f1f5f9;padding:2px 8px;border-radius:999px;color:#475569">Sub-project of ${escapeHtml(byId.get(p.sub_project_of))}</span>`
          : "";
        const tags = p.technologies
          .map((t) => `<span style="font-size:12px;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;padding:2px 7px;border-radius:4px;font-family:monospace">${escapeHtml(t)}</span>`)
          .join(" ");
        const resList = Object.entries(p.resources)
          .map(([uid, rs]) => `<li><strong>${escapeHtml(uid)}</strong>: ${escapeHtml(rs.join(", "))}</li>`)
          .join("");
        return `<article style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px 20px;margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <h2 style="margin:0;font-size:18px;color:#0f172a">${escapeHtml(p.name)}${sub}</h2>
            <span style="font-size:11px;text-transform:uppercase;font-weight:700;padding:3px 9px;border-radius:999px;background:#e0f2fe;color:#0369a1">${escapeHtml(p.scope)}</span>
          </div>
          <div style="font-size:13px;color:#475569;margin:6px 0 10px"><strong>Client:</strong> ${escapeHtml(p.client)} &nbsp;&middot;&nbsp; <strong>Dates:</strong> ${escapeHtml(p.start_date)} &rarr; ${p.stop_date ? escapeHtml(p.stop_date) : "<em>open</em>"}</div>
          <p style="margin:0 0 10px;line-height:1.5;color:#1e293b">${escapeHtml(p.description)}</p>
          ${tags ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">${tags}</div>` : ""}
          ${resList ? `<ul style="margin:0;padding-left:18px;font-size:13px;color:#334155">${resList}</ul>` : ""}
        </article>`;
      })
      .join("\n");

    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>OMDI Consulting Portfolio</title></head>
<body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:920px;margin:28px auto;padding:0 16px;background:#f8fafc;color:#0f172a">
<h1 style="margin:0 0 4px">OMDI Consulting Portfolio</h1>
<p style="margin:0 0 22px;color:#64748b">${sorted.length} engagements &middot; Generated by SQLTest ProjectDump</p>
${cards}
</body></html>`;
  }
}
