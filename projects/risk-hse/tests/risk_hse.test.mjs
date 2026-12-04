import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_TEMPLATES } from '../web/default_data.js';
import {
  SUBSCRIPTION_LIMITS,
  validateAccessUsername,
  createEmptyMatrix,
  cloneMatrix,
  validateMatrix,
  canAddCalculator,
  canDeleteMatrix,
  canEditMatrix,
  browseMatrices,
  lookupHeatMap,
  evaluateAssessment,
  closeAssessment,
  matrixToXML,
  xmlToMatrix,
  assessmentToXML,
  xmlToAssessment,
  matrixToJSON,
  jsonToMatrix,
  encodeShareHash,
  decodeShareHash,
  assessmentsToCSV,
  generateIncidentId,
  validateIncident,
  evaluateAlbertaOHS,
  parseLSD,
  validateLSD,
  formatLSD,
  sectionToGridPos,
  lsdToGridPos,
  lsdToApproxLatLon,
  approxLatLonToLSD,
  parseNTS,
  validateNTS,
  formatNTS,
  parsePLS,
  validatePLS,
  formatPLS,
  dmsToDecimal,
  decimalToDMS,
  parseLatLon,
  validateLatLon,
  formatLatLon
} from '../web/risk_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const templatesJsonPath = path.resolve(__dirname, '../data/templates.json');
const templatesData = JSON.parse(fs.readFileSync(templatesJsonPath, 'utf8'));

// ============================================================================
// 1. EXTRACTED TEMPLATE DATA INTEGRITY
// ============================================================================

test('data/templates.json and web/default_data.js are identical and contain all 4 real WRSSI matrices', () => {
  assert.deepEqual(DEFAULT_TEMPLATES, templatesData);
  assert.equal(templatesData.matrices.length, 4);

  const uids = templatesData.matrices.map((m) => m.uid);
  assert.deepEqual(uids, [
    'wrssi-general-aviation-5x5',
    'wrssi-policy-implementation-5x5',
    'wrssi-boiler-feed-water-quality',
    'wrssi-iso-26000-sr'
  ]);

  for (const m of templatesData.matrices) {
    const res = validateMatrix(m);
    assert.equal(res.valid, true, `Matrix ${m.uid} failed validation: ${res.errors.join(', ')}`);
  }
});

test('General Aviation 5x5 (Matrix 2) matches Transport Canada SMS legacy cells', () => {
  const m = templatesData.matrices.find((x) => x.uid === 'wrssi-general-aviation-5x5');
  assert.equal(m.impactCriteria.length, 4);
  assert.deepEqual(m.impactCriteria.map((c) => c.name), ['Personnel', 'Public', 'Environment', 'Equipment']);
  assert.equal(lookupHeatMap(m, '5', '1').exposureCode, '(L)');
  assert.equal(lookupHeatMap(m, '5', '2').exposureCode, '(H)');
  assert.equal(lookupHeatMap(m, '4', '2').exposureCode, '(M)');
  assert.equal(lookupHeatMap(m, '3', '4').exposureCode, '(H)');
  assert.equal(lookupHeatMap(m, '1', '5').exposureCode, '(L)');
});

test('New Policy Implementation Planning 5x5 (Matrix 1) matches dpmc.gov.au legacy cells', () => {
  const m = templatesData.matrices.find((x) => x.uid === 'wrssi-policy-implementation-5x5');
  assert.equal(m.source, 'www.dpmc.gov.au');
  assert.equal(lookupHeatMap(m, 'A', '1').exposureCode, '(M)');
  assert.equal(lookupHeatMap(m, 'A', '4').exposureCode, '(E)');
  assert.equal(lookupHeatMap(m, 'C', '1').exposureCode, '(L)');
  assert.equal(lookupHeatMap(m, 'C', '5').exposureCode, '(E)');
  assert.equal(lookupHeatMap(m, 'E', '5').exposureCode, '(H)');
});

test('Boiler Feed-Water Quality scenario has all 8 criteria (A-E) and 5 likelihoods + 7 external treatments', () => {
  const m = templatesData.matrices.find((x) => x.uid === 'wrssi-boiler-feed-water-quality');
  assert.equal(m.impactCriteria.length, 8);
  assert.equal(m.impactLevels.length, 5);
  assert.equal(m.likelihoodLevels.length, 5);
  assert.equal(m.externalTreatments.length, 7);

  const lvlA = m.impactLevels.find((l) => l.code === 'A');
  const lvlE = m.impactLevels.find((l) => l.code === 'E');
  assert.equal(lvlA.descriptions.feed_water_license, 'Over Limit');
  assert.equal(lvlA.descriptions.turbidity_tds, 'Over 1500 ppm (very dirty)');
  assert.equal(lvlA.descriptions.oxygen_aeration, 'Over 0.1 mg/L');
  assert.equal(lvlE.descriptions.ph, '7');
  assert.equal(lvlE.descriptions.hardness, 'Under 1 ppm');
});

test('ISO 26000 template has all 7 core subjects from more risk.xlsx', () => {
  const m = templatesData.matrices.find((x) => x.uid === 'wrssi-iso-26000-sr');
  assert.deepEqual(
    m.impactCriteria.map((c) => c.name),
    [
      'Human Rights',
      'Labour Practices',
      'The Environment',
      'Fair Operating Practices',
      'Consumer Issues',
      'Community Involvement and Development',
      'Organization Governance'
    ]
  );
});

// ============================================================================
// 2. MATRIX CRUD, UC1-UC10 GOVERNANCE & ASSESSMENT SCORING
// ============================================================================

test('UC1/UC2 subscription limits & 100-UTF8-char access username validation', () => {
  assert.equal(SUBSCRIPTION_LIMITS.free.maxCalculators, 3);
  assert.equal(canAddCalculator(2, 'free').allowed, true);
  assert.equal(canAddCalculator(3, 'free').allowed, false);
  assert.equal(canAddCalculator(100, 'individual').allowed, true);

  assert.equal(validateAccessUsername('bwieser@wrssi.ca').valid, true);
  assert.equal(validateAccessUsername('').valid, false);
  assert.equal(validateAccessUsername('a'.repeat(101)).valid, false);
  assert.equal(validateAccessUsername('é'.repeat(51)).valid, false); // 102 UTF-8 bytes > 100
});

test('UC3-UC6 create, clone with sourceId lineage, browse A-Z/Industry, edit & delete guards', () => {
  const fresh = createEmptyMatrix({ name: 'Pipeline Integrity Matrix', author: 'alice' });
  assert.equal(validateMatrix(fresh).valid, true);

  const pub = templatesData.matrices[0];
  const copy = cloneMatrix(pub, { author: 'alice' });
  assert.notEqual(copy.uid, pub.uid);
  assert.equal(copy.sourceId, pub.uid);
  assert.equal(copy.visibility, 'private');

  // UC5 delete rules
  assert.equal(canDeleteMatrix(pub, { isSuperuser: false }).action, 'remove_from_list');
  assert.equal(canDeleteMatrix(pub, { isSuperuser: true }).action, 'delete_system');
  assert.equal(canDeleteMatrix(copy, { isSuperuser: false }).action, 'delete_system');

  // UC6 edit rules + integrity warning
  assert.equal(canEditMatrix(pub, { isSuperuser: false }).allowed, false);
  assert.equal(canEditMatrix(pub, { isSuperuser: true }).allowed, true);
  const editPrivateWithHistory = canEditMatrix(copy, { isSuperuser: false, existingAssessmentsCount: 2 });
  assert.equal(editPrivateWithHistory.allowed, true);
  assert.equal(editPrivateWithHistory.integrityWarning, true);

  // UC3B browsing
  const byName = browseMatrices(templatesData.matrices, { mode: 'name' });
  assert.equal(byName.length, 4);
  const byInd = browseMatrices(templatesData.matrices, { mode: 'industry', industry: 'Government & Public Policy' });
  assert.equal(byInd.length, 1);
  assert.equal(byInd[0].items[0].uid, 'wrssi-policy-implementation-5x5');
});

test('UC7-UC8 multi-criterion Boiler Feed-Water assessment scoring, treatment guidance & closure', () => {
  const m = templatesData.matrices.find((x) => x.uid === 'wrssi-boiler-feed-water-quality');
  const result = evaluateAssessment(m, {
    likelihoodCode: '2', // Monthly (rank 4)
    criteriaSelections: {
      feed_water_license: 'D', // rank 2 -> (M)
      well_tank_level: 'E',    // rank 1 -> (L)
      recycled: 'D',           // rank 2 -> (M)
      turbidity_tds: 'B',      // rank 4 -> (H)
      ph: 'E',                 // rank 1 -> (L)
      alkalinity: 'C',         // rank 3 -> (H)
      oxygen_aeration: 'A',    // rank 5 -> (E)
      hardness: 'C'            // rank 3 -> (H)
    }
  });

  assert.equal(result.perCriterion.length, 8);
  assert.equal(result.overallImpactCode, 'A');
  assert.equal(result.overallExposureCode, '(E)');
  assert.equal(result.numericScore, 20); // rank 5 * rank 4
  assert.deepEqual(result.drivingCriteria, ['Oxygen/Aeration']);
  assert.ok(result.recommendedTreatments.includes('Deaeration'));
  assert.ok(result.recommendedTreatments.includes('Clarification'));
  assert.ok(result.recommendedTreatments.includes('Softening'));

  const closed = closeAssessment({ id: 'ASM-1', status: 'open', closedAt: null }, '2025-05-01T12:00:00Z');
  assert.equal(closed.status, 'closed');
  assert.equal(closed.closedAt, '2025-05-01T12:00:00Z');
});

// ============================================================================
// 3. STATELESS XML & JSON ROUND-TRIP + SHARE HASH + CSV (UC9 / UC10)
// ============================================================================

test('XML & JSON round-trip serialization for all 4 matrices and assessments', () => {
  for (const orig of templatesData.matrices) {
    const xml = matrixToXML(orig, {
      username: 'bwieser',
      responseUri: `https://wrssi.local/api/assessments/${orig.uid}`
    });
    assert.ok(xml.includes('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(xml.includes('<riskCalculator '));

    const parsed = xmlToMatrix(xml);
    assert.equal(parsed.uid, orig.uid);
    assert.equal(parsed.name, orig.name);
    assert.equal(parsed.industry, orig.industry);
    assert.equal(parsed.impactCriteria.length, orig.impactCriteria.length);
    assert.equal(parsed.impactLevels.length, orig.impactLevels.length);
    assert.equal(parsed.likelihoodLevels.length, orig.likelihoodLevels.length);
    assert.equal(parsed.exposureLevels.length, orig.exposureLevels.length);
    assert.deepEqual(parsed.heatMap, orig.heatMap);
    assert.equal(parsed.serviceMeta.username, 'bwieser');
    assert.equal(validateMatrix(parsed).valid, true);

    const json = matrixToJSON(orig);
    const fromJson = jsonToMatrix(json);
    assert.deepEqual(fromJson.heatMap, orig.heatMap);
  }

  // Assessment XML round-trip
  const sampleAsm = templatesData.sampleAssessments[0];
  const asmXml = assessmentToXML(sampleAsm);
  const parsedAsm = xmlToAssessment(asmXml);
  assert.equal(parsedAsm.id, sampleAsm.id);
  assert.equal(parsedAsm.matrixUid, sampleAsm.matrixUid);
  assert.equal(parsedAsm.overallExposureCode, sampleAsm.overallExposureCode);
  assert.deepEqual(parsedAsm.criteriaSelections, sampleAsm.criteriaSelections);

  // Shareable URL hash round-trip (UC9)
  const hash = encodeShareHash(templatesData.matrices[2]);
  const decoded = decodeShareHash(`#share=${hash}`);
  assert.equal(decoded.uid, templatesData.matrices[2].uid);
  assert.deepEqual(decoded.heatMap, templatesData.matrices[2].heatMap);

  // CSV export
  const csv = assessmentsToCSV(templatesData.sampleAssessments);
  assert.ok(csv.startsWith('ID,Created,Closed,Status,Matrix'));
  assert.ok(csv.includes('ASM-2025-001'));
});

test('XML handles special characters (&, <, >, quotes) safely', () => {
  const m = createEmptyMatrix({
    name: 'Oil & Gas <High-Risk> "Steam" Matrix',
    description: 'Checks pH < 5 & > 9 for O\'Connor plant'
  });
  const parsed = xmlToMatrix(matrixToXML(m));
  assert.equal(parsed.name, m.name);
  assert.equal(parsed.description, m.description);
});

// ============================================================================
// 4. ENCANA ITS7 15 CLASSIFICATIONS & ALBERTA OHS REPORTABILITY
// ============================================================================

test('All 15 ITS7 classifications and exact subtype counts match classifications.xml', () => {
  const cls = templatesData.its7Classifications;
  assert.equal(cls.length, 15);

  const expectedIds = ['1', '2', '11', '13', '14', '22', '23', '29', '31', '32', '33', '34', '43', '44', '70'];
  assert.deepEqual(cls.map((c) => c.id), expectedIds);

  const byId = Object.fromEntries(cls.map((c) => [c.id, c]));
  assert.equal(byId['2'].subtypes.length, 7);   // Emergency Response
  assert.equal(byId['14'].subtypes.length, 6);  // Injury/Illness
  assert.equal(byId['23'].subtypes.length, 5);  // Mechanical Failure
  assert.equal(byId['34'].subtypes.length, 7);  // Public Complaint
  assert.equal(byId['44'].subtypes.length, 23); // Security
  assert.equal(byId['70'].subtypes.length, 3);  // Spills/Environmental

  // Validate every single classification individually
  for (const c of cls) {
    const inc = {
      id: generateIncidentId(2025, 1),
      title: `Test ${c.label}`,
      description: 'Test incident description',
      occurredAt: '2025-04-01T10:00',
      classifications: [c.id],
      subtypes: c.subtypes.length > 0 ? [c.subtypes[0].id] : []
    };
    const v = validateIncident(inc, cls);
    assert.equal(v.valid, true, `Classification ${c.id} (${c.label}) failed: ${v.errors.join(', ')}`);
  }

  // Reject mismatched subtype without parent classification
  const bad = validateIncident(
    {
      title: 'Bad subtype',
      description: 'Missing parent',
      occurredAt: '2025-04-01T10:00',
      classifications: ['31'],
      subtypes: ['19'] // Fatality belongs to 14, not 31
    },
    cls
  );
  assert.equal(bad.valid, false);
  assert.equal(generateIncidentId(2025, 42), '202500042');
});

test('Alberta OHS Recordable vs Reportable decision logic covers all major triggers', () => {
  // First Aid only -> Recordable, NOT Reportable
  const fa = evaluateAlbertaOHS({ classifications: ['14'], subtypes: ['15'] });
  assert.equal(fa.recordable, true);
  assert.equal(fa.reportable, false);
  assert.equal(fa.agencies.length, 0);

  // Near Miss -> Recordable, NOT Reportable
  const nm = evaluateAlbertaOHS({ classifications: ['31'], subtypes: [] });
  assert.equal(nm.recordable, true);
  assert.equal(nm.reportable, false);

  // Lost Time injury -> Reportable to AB_WCB
  const lti = evaluateAlbertaOHS({ classifications: ['14'], subtypes: ['21'], details: { daysLost: 3 } });
  assert.equal(lti.reportable, true);
  assert.ok(lti.agencies.includes('AB_WCB'));
  assert.ok(lti.agencies.includes('AB_OHS'));

  // Fatality -> AB_OHS, AB_WCB, LOCAL_POLICE
  const fat = evaluateAlbertaOHS({ classifications: ['14'], subtypes: ['19'] });
  assert.equal(fat.reportable, true);
  assert.ok(fat.agencies.includes('AB_OHS'));
  assert.ok(fat.agencies.includes('AB_WCB'));
  assert.ok(fat.agencies.includes('LOCAL_POLICE'));

  // Sour gas release -> AB_AER
  const sour = evaluateAlbertaOHS({ classifications: ['70'], subtypes: ['60'], details: { sourGas: true } });
  assert.equal(sour.reportable, true);
  assert.ok(sour.agencies.includes('AB_AER'));

  // Workplace Violence -> LOCAL_POLICE
  const sec = evaluateAlbertaOHS({ classifications: ['44'], subtypes: ['68'] });
  assert.equal(sec.reportable, true);
  assert.ok(sec.agencies.includes('LOCAL_POLICE'));
});

// ============================================================================
// 5. OILFIELD COORDINATE PARSER, VALIDATOR & CONVERTER (LSD / NTS / PLS / LATLON)
// ============================================================================

test('LSD parsing, formatting, serpentine grid math, and Alberta centroid conversion', () => {
  const full = validateLSD('100/04-12-052-24W4/00');
  assert.equal(full.valid, true);
  assert.equal(full.formatted, '100/04-12-052-24W4/00');
  assert.equal(formatLSD(full.normalized, 'short'), '04-12-052-24W4');
  assert.equal(formatLSD(full.normalized, 'its7'), '100/04-12-052-24-W/4/00');

  const short = validateLSD('4-12-52-24-W4');
  assert.equal(short.valid, true);
  assert.equal(short.normalized.twp, '052');
  assert.equal(short.normalized.lsd, '04');

  // Edge case invalid LSDs
  assert.equal(validateLSD('17-12-052-24W4').valid, false); // LSD > 16
  assert.equal(validateLSD('04-37-052-24W4').valid, false); // SEC > 36
  assert.equal(validateLSD('04-12-127-24W4').valid, false); // TWP > 126
  assert.equal(validateLSD('04-12-052-24W7').valid, false); // MER > 6

  // Verify DLS serpentine section grid (Sec 1 = SE corner, Sec 6 = SW corner, Sec 7 = row 1 W, Sec 31 = NW, Sec 36 = NE)
  assert.deepEqual(sectionToGridPos(1), { rowFromSouth: 0, colFromWest: 5 });
  assert.deepEqual(sectionToGridPos(6), { rowFromSouth: 0, colFromWest: 0 });
  assert.deepEqual(sectionToGridPos(7), { rowFromSouth: 1, colFromWest: 0 });
  assert.deepEqual(sectionToGridPos(31), { rowFromSouth: 5, colFromWest: 0 });
  assert.deepEqual(sectionToGridPos(36), { rowFromSouth: 5, colFromWest: 5 });

  // Verify DLS serpentine LSD grid (LSD 1 = SE, LSD 4 = SW, LSD 13 = NW, LSD 16 = NE)
  assert.deepEqual(lsdToGridPos(1), { rowFromSouth: 0, colFromWest: 3 });
  assert.deepEqual(lsdToGridPos(4), { rowFromSouth: 0, colFromWest: 0 });
  assert.deepEqual(lsdToGridPos(13), { rowFromSouth: 3, colFromWest: 0 });
  assert.deepEqual(lsdToGridPos(16), { rowFromSouth: 3, colFromWest: 3 });

  // Verify Calgary approx centroid: 01-15-024-01W5 should be near 51.04N, -114.07W
  const calgary = lsdToApproxLatLon('01-15-024-01W5');
  assert.ok(calgary.lat > 50.95 && calgary.lat < 51.15, `Calgary lat unexpected: ${calgary.lat}`);
  assert.ok(calgary.lon < -113.95 && calgary.lon > -114.20, `Calgary lon unexpected: ${calgary.lon}`);

  // Verify Edmonton approx centroid: 10-05-053-24W4 should be near 53.54N, -113.48W
  const edmonton = lsdToApproxLatLon('10-05-053-24W4');
  assert.ok(edmonton.lat > 53.45 && edmonton.lat < 53.65, `Edmonton lat unexpected: ${edmonton.lat}`);
  assert.ok(edmonton.lon < -113.30 && edmonton.lon > -113.70, `Edmonton lon unexpected: ${edmonton.lon}`);

  // Round-trip Lat/Lon -> LSD -> Lat/Lon
  const rev = approxLatLonToLSD(calgary.lat, calgary.lon);
  assert.equal(rev.twp, '024');
  assert.equal(rev.rng, '01');
  assert.equal(rev.mer, '5');
  assert.equal(rev.sec, '15');
  assert.equal(rev.lsd, '01');
});

test('NTS parsing, normalization, and validation (ITS7 NTS1..NTS6)', () => {
  const ok1 = validateNTS('d-094-G/094-A-01');
  assert.equal(ok1.valid, true);
  assert.equal(ok1.formatted, 'd-094-G/094-A-01');
  assert.equal(formatNTS(ok1.normalized, 'its7'), 'd-094-G-094-A-01');

  const ok2 = validateNTS('A-5-b-94-h-2');
  assert.equal(ok2.valid, true);
  assert.equal(ok2.formatted, 'a-005-B/094-H-02');

  assert.equal(validateNTS('e-094-G/094-A-01').valid, false); // quarter must be a-d
  assert.equal(validateNTS('a-101-G/094-A-01').valid, false); // unit > 100
  assert.equal(validateNTS('a-094-M/094-A-01').valid, false); // block > L
  assert.equal(validateNTS('a-094-G/094-A-17').valid, false); // sheet > 16
});

test('US PLS parsing, normalization, and validation (ITS7 PLS1..PLS8)', () => {
  const ok1 = validatePLS('NW NE Sec 14 T4N R67W 6PM Weld CO');
  assert.equal(ok1.valid, true);
  assert.equal(ok1.normalized.pls1, 'NW');
  assert.equal(ok1.normalized.pls2, 'NE');
  assert.equal(ok1.normalized.pls3, '14');
  assert.equal(ok1.normalized.pls4, 'T4N');
  assert.equal(ok1.normalized.pls5, 'R67W');
  assert.equal(ok1.normalized.pls8, 'CO');
  assert.equal(formatPLS(ok1.normalized), 'NW NE Sec 14 T4N R67W 6PM Weld CO');

  const ok2 = validatePLS('SESE-12-T5S-R95W');
  assert.equal(ok2.valid, true);
  assert.equal(ok2.normalized.pls1, 'SE');
  assert.equal(ok2.normalized.pls2, 'SE');

  assert.equal(validatePLS('NW NE Sec 40 T4N R67W').valid, false); // section > 36
  assert.equal(validatePLS('NW NE Sec 14 T4E R67W').valid, false); // township must be N/S
});

test('LATLON DMS <-> Decimal conversion and edge cases', () => {
  const decLat = dmsToDecimal({ degrees: 51, minutes: 2, seconds: 42.5, hemisphere: 'N' });
  const decLon = dmsToDecimal({ degrees: 114, minutes: 4, seconds: 18.2, hemisphere: 'W' });
  assert.ok(Math.abs(decLat - 51.045139) < 0.0001);
  assert.ok(Math.abs(decLon - -114.071722) < 0.0001);

  const backLat = decimalToDMS(decLat, true);
  assert.equal(backLat.degrees, 51);
  assert.equal(backLat.minutes, 2);
  assert.equal(backLat.hemisphere, 'N');
  assert.ok(Math.abs(backLat.seconds - 42.5) < 0.05);

  const parsedDms = validateLatLon(`51° 02' 42.5" N, 114° 04' 18.2" W`);
  assert.equal(parsedDms.valid, true);
  assert.ok(parsedDms.formattedDMS.includes('51°'));

  const parsedDec = validateLatLon('53.5461, -113.4938');
  assert.equal(parsedDec.valid, true);
  assert.equal(parsedDec.normalized.latitude.hemisphere, 'N');
  assert.equal(parsedDec.normalized.longitude.hemisphere, 'W');

  assert.equal(validateLatLon('95.0, -114.0').valid, false); // lat > 90
  assert.equal(validateLatLon('51.0, -185.0').valid, false); // lon < -180
});
