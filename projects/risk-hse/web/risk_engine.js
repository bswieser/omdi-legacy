/**
 * WRSSI Risk Matrix & EnCana ITS7 HSE Core Engine
 * Zero-dependency ES module compatible with Node.js (v22+) and modern browsers.
 *
 * Implements:
 * - WRSSI Risk Matrix UC1-UC10 domain model, validation, cloning, CRUD & scoring
 * - Stateless XML & JSON interchange (UC10) and shareable URI hash encoding (UC9)
 * - EnCana ITS7 15-classification incident validation, root-cause & action tracking
 * - Alberta OHS Recordable vs Reportable decision advisor (OHSReportables.rtf)
 * - Oilfield coordinate parsing/validation/conversion: LSD (DLS/UWI), NTS, PLS, LATLON (DMS <-> DD)
 */

// ============================================================================
// 1. WRSSI RISK MATRIX MODEL & UC1-UC10 OPERATIONS
// ============================================================================

export const SUBSCRIPTION_LIMITS = {
  free: { maxCalculators: 3, maxSharedUsers: 3, canPublish: false, annualFeeUSD: 0 },
  individual: { maxCalculators: Infinity, maxSharedUsers: Infinity, canPublish: true, annualFeeUSD: 50 },
  corporate: { maxCalculators: Infinity, maxSharedUsers: Infinity, canPublish: true, annualFeeUSD: 300 }
};

export function generateUid(prefix = 'rm') {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`;
}

export function validateAccessUsername(username) {
  if (typeof username !== 'string') {
    return { valid: false, error: 'Username must be a string.' };
  }
  const trimmed = username.trim();
  if (!trimmed) {
    return { valid: false, error: 'Username cannot be empty.' };
  }
  const byteLen = new TextEncoder().encode(trimmed).length;
  if (trimmed.length > 100 || byteLen > 100) {
    return { valid: false, error: 'Username must be at most 100 UTF-8 characters/bytes (UC2).' };
  }
  return { valid: true, normalized: trimmed };
}

export function createEmptyMatrix({
  name = 'Untitled Risk Matrix',
  industry = 'Oil & Gas / Industrial Operations',
  description = '',
  visibility = 'private',
  author = 'user'
} = {}) {
  const now = new Date().toISOString();
  return {
    uid: generateUid('wrssi'),
    name,
    industry,
    source: '',
    description,
    visibility,
    author,
    sourceId: null,
    createdAt: now,
    updatedAt: now,
    impactCriteria: [
      { id: 'safety', name: 'Safety / Personnel', category: 'HSE' },
      { id: 'environment', name: 'Environment', category: 'HSE' },
      { id: 'financial', name: 'Financial / Asset', category: 'Operations' }
    ],
    impactLevels: [
      { code: '1', label: 'Negligible', rank: 1, descriptions: { safety: 'No injury', environment: 'No release', financial: '< $10k' } },
      { code: '2', label: 'Minor', rank: 2, descriptions: { safety: 'First aid', environment: 'Contained minor spill', financial: '$10k - $100k' } },
      { code: '3', label: 'Moderate', rank: 3, descriptions: { safety: 'Medical aid / LTI', environment: 'Small uncontained release', financial: '$100k - $1M' } },
      { code: '4', label: 'Major', rank: 4, descriptions: { safety: 'Severe injury / disability', environment: 'Major off-site impact', financial: '$1M - $10M' } },
      { code: '5', label: 'Catastrophic', rank: 5, descriptions: { safety: 'Fatality', environment: 'Irreversible ecological harm', financial: '> $10M' } }
    ],
    likelihoodLevels: [
      { code: '5', label: 'Almost Certain', rank: 5, probability: 'Expected to occur frequently', frequency: '> 1 / year' },
      { code: '4', label: 'Likely', rank: 4, probability: 'Will probably occur', frequency: '1 per 1-3 years' },
      { code: '3', label: 'Possible', rank: 3, probability: 'Could occur at some time', frequency: '1 per 3-10 years' },
      { code: '2', label: 'Unlikely', rank: 2, probability: 'Not expected to occur', frequency: '1 per 10-30 years' },
      { code: '1', label: 'Rare', rank: 1, probability: 'Exceptional circumstances only', frequency: '< 1 per 30 years' }
    ],
    exposureLevels: [
      { code: '(L)', name: 'Low', rank: 1, color: '#22c55e', action: 'Manage by routine operational procedures.' },
      { code: '(M)', name: 'Moderate', rank: 2, color: '#eab308', action: 'Specify management responsibility and mitigation plan.' },
      { code: '(H)', name: 'High', rank: 3, color: '#f97316', action: 'Senior management attention and active controls required.' },
      { code: '(E)', name: 'Extreme', rank: 4, color: '#ef4444', action: 'Immediate action plan and executive authorization required.' }
    ],
    heatMap: {
      '5': { '1': '(M)', '2': '(H)', '3': '(H)', '4': '(E)', '5': '(E)' },
      '4': { '1': '(M)', '2': '(M)', '3': '(H)', '4': '(H)', '5': '(E)' },
      '3': { '1': '(L)', '2': '(M)', '3': '(M)', '4': '(H)', '5': '(E)' },
      '2': { '1': '(L)', '2': '(M)', '3': '(M)', '4': '(M)', '5': '(H)' },
      '1': { '1': '(L)', '2': '(L)', '3': '(M)', '4': '(M)', '5': '(H)' }
    }
  };
}

export function cloneMatrix(sourceMatrix, overrides = {}) {
  const copy = JSON.parse(JSON.stringify(sourceMatrix));
  const now = new Date().toISOString();
  return {
    ...copy,
    uid: overrides.uid || generateUid('wrssi'),
    name: overrides.name || `${sourceMatrix.name} (Copy)`,
    visibility: overrides.visibility || 'private',
    author: overrides.author || sourceMatrix.author || 'user',
    sourceId: sourceMatrix.uid,
    createdAt: now,
    updatedAt: now,
    ...overrides,
    // Ensure lineage is always tracked when cloning unless explicitly overridden
    sourceId: overrides.sourceId !== undefined ? overrides.sourceId : sourceMatrix.uid
  };
}

export function validateMatrix(matrix) {
  const errors = [];
  const warnings = [];
  if (!matrix || typeof matrix !== 'object') {
    return { valid: false, errors: ['Matrix must be an object.'], warnings };
  }
  if (!matrix.uid || !String(matrix.uid).trim()) errors.push('Matrix UID is required.');
  if (!matrix.name || !String(matrix.name).trim()) errors.push('Matrix name is required.');
  if (!matrix.industry || !String(matrix.industry).trim()) warnings.push('Industry is not specified.');

  if (!Array.isArray(matrix.impactCriteria) || matrix.impactCriteria.length === 0) {
    errors.push('At least one impact criterion is required.');
  }
  if (!Array.isArray(matrix.impactLevels) || matrix.impactLevels.length < 2) {
    errors.push('At least two impact levels are required.');
  }
  if (!Array.isArray(matrix.likelihoodLevels) || matrix.likelihoodLevels.length < 2) {
    errors.push('At least two likelihood levels are required.');
  }
  if (!Array.isArray(matrix.exposureLevels) || matrix.exposureLevels.length < 2) {
    errors.push('At least two exposure levels are required.');
  }

  if (errors.length === 0) {
    const validExpCodes = new Set(matrix.exposureLevels.map((e) => e.code));
    if (!matrix.heatMap || typeof matrix.heatMap !== 'object') {
      errors.push('Heat map table is missing.');
    } else {
      for (const l of matrix.likelihoodLevels) {
        const row = matrix.heatMap[l.code];
        if (!row) {
          errors.push(`Heat map missing likelihood row "${l.code}".`);
          continue;
        }
        for (const imp of matrix.impactLevels) {
          const cellCode = row[imp.code];
          if (!cellCode) {
            errors.push(`Heat map cell (${l.code}, ${imp.code}) is empty.`);
          } else if (!validExpCodes.has(cellCode)) {
            errors.push(`Heat map cell (${l.code}, ${imp.code}) references unknown exposure code "${cellCode}".`);
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function canAddCalculator(existingPrivateCount, subscriptionTier = 'free') {
  const limits = SUBSCRIPTION_LIMITS[subscriptionTier] || SUBSCRIPTION_LIMITS.free;
  const allowed = existingPrivateCount < limits.maxCalculators;
  return {
    allowed,
    limit: limits.maxCalculators,
    reason: allowed ? null : `Subscription tier "${subscriptionTier}" allows up to ${limits.maxCalculators} private calculators (UC1).`
  };
}

export function canDeleteMatrix(matrix, { isSuperuser = false } = {}) {
  if (!matrix) return { allowed: false, action: 'none', reason: 'Matrix not found.' };
  if (matrix.visibility === 'public' && !isSuperuser) {
    return {
      allowed: true,
      action: 'remove_from_list',
      reason: 'Public calculators can only be removed from your personal list; only a superuser may delete them from the system (UC5).'
    };
  }
  return {
    allowed: true,
    action: 'delete_system',
    reason: 'Calculator will be deleted from your list and the system.'
  };
}

export function canEditMatrix(matrix, { isSuperuser = false, existingAssessmentsCount = 0 } = {}) {
  if (!matrix) return { allowed: false, integrityWarning: false, reason: 'Matrix not found.' };
  if (matrix.visibility === 'public' && !isSuperuser) {
    return {
      allowed: false,
      integrityWarning: false,
      reason: 'Published public calculators can only be edited by a superuser. Clone a private copy to customize (UC6).'
    };
  }
  return {
    allowed: true,
    integrityWarning: existingAssessmentsCount > 0,
    reason: existingAssessmentsCount > 0
      ? `Warning: ${existingAssessmentsCount} logged assessment(s) reference this calculator. Editing scales or codes may affect historical data integrity (UC6).`
      : null
  };
}

export function browseMatrices(matrices, { mode = 'name', query = '', industry = '' } = {}) {
  const q = query.trim().toLowerCase();
  const filtered = matrices.filter((m) => {
    if (industry && m.industry !== industry) return false;
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      (m.industry || '').toLowerCase().includes(q) ||
      (m.description || '').toLowerCase().includes(q) ||
      m.uid.toLowerCase().includes(q)
    );
  });

  const groups = {};
  if (mode === 'industry') {
    for (const m of filtered) {
      const key = m.industry || 'Uncategorized';
      if (!groups[key]) groups[key] = [];
      groups[key].push(m);
    }
    for (const k of Object.keys(groups)) {
      groups[k].sort((a, b) => a.name.localeCompare(b.name));
    }
  } else {
    filtered.sort((a, b) => a.name.localeCompare(b.name));
    for (const m of filtered) {
      const ch = (m.name.trim()[0] || '#').toUpperCase();
      const key = /[A-Z]/.test(ch) ? ch : '#';
      if (!groups[key]) groups[key] = [];
      groups[key].push(m);
    }
  }

  return Object.keys(groups)
    .sort((a, b) => a.localeCompare(b))
    .map((group) => ({ group, items: groups[group] }));
}

export function lookupHeatMap(matrix, likelihoodCode, impactCode) {
  if (!matrix || !matrix.heatMap) return null;
  const row = matrix.heatMap[String(likelihoodCode)];
  if (!row) return null;
  const exposureCode = row[String(impactCode)];
  if (!exposureCode) return null;
  const exposure = (matrix.exposureLevels || []).find((e) => e.code === exposureCode) || null;
  return { exposureCode, exposure };
}

export function evaluateAssessment(matrix, { likelihoodCode, impactCode = null, criteriaSelections = null } = {}) {
  const likelihoodLevel = (matrix.likelihoodLevels || []).find((l) => String(l.code) === String(likelihoodCode));
  if (!likelihoodLevel) {
    throw new Error(`Invalid likelihood code "${likelihoodCode}" for matrix "${matrix.uid}".`);
  }

  const criteriaById = new Map((matrix.impactCriteria || []).map((c) => [c.id, c]));
  const impactByCode = new Map((matrix.impactLevels || []).map((lvl) => [String(lvl.code), lvl]));

  const entries = [];
  if (criteriaSelections && Object.keys(criteriaSelections).length > 0) {
    for (const [criterionId, selCode] of Object.entries(criteriaSelections)) {
      if (selCode === null || selCode === undefined || selCode === '') continue;
      const lvl = impactByCode.get(String(selCode));
      if (!lvl) {
        throw new Error(`Invalid impact code "${selCode}" for criterion "${criterionId}".`);
      }
      const hm = lookupHeatMap(matrix, likelihoodLevel.code, lvl.code);
      if (!hm || !hm.exposure) {
        throw new Error(`No heat map cell for likelihood "${likelihoodLevel.code}" and impact "${lvl.code}".`);
      }
      const crit = criteriaById.get(criterionId);
      entries.push({
        criterionId,
        criterionName: crit ? crit.name : criterionId,
        category: crit ? crit.category || '' : '',
        impactCode: lvl.code,
        impactLabel: lvl.label,
        impactRank: lvl.rank,
        description: (lvl.descriptions && lvl.descriptions[criterionId]) || '',
        exposureCode: hm.exposureCode,
        exposureName: hm.exposure.name,
        exposureRank: hm.exposure.rank,
        color: hm.exposure.color,
        action: hm.exposure.action
      });
    }
  } else if (impactCode !== null && impactCode !== undefined && impactCode !== '') {
    const lvl = impactByCode.get(String(impactCode));
    if (!lvl) {
      throw new Error(`Invalid impact code "${impactCode}" for matrix "${matrix.uid}".`);
    }
    const hm = lookupHeatMap(matrix, likelihoodLevel.code, lvl.code);
    if (!hm || !hm.exposure) {
      throw new Error(`No heat map cell for likelihood "${likelihoodLevel.code}" and impact "${lvl.code}".`);
    }
    const firstCrit = matrix.impactCriteria && matrix.impactCriteria[0];
    entries.push({
      criterionId: firstCrit ? firstCrit.id : 'impact',
      criterionName: firstCrit ? firstCrit.name : 'Overall Impact',
      category: firstCrit ? firstCrit.category || '' : '',
      impactCode: lvl.code,
      impactLabel: lvl.label,
      impactRank: lvl.rank,
      description: firstCrit && lvl.descriptions ? lvl.descriptions[firstCrit.id] || '' : '',
      exposureCode: hm.exposureCode,
      exposureName: hm.exposure.name,
      exposureRank: hm.exposure.rank,
      color: hm.exposure.color,
      action: hm.exposure.action
    });
  } else {
    throw new Error('Either criteriaSelections or impactCode must be provided.');
  }

  if (entries.length === 0) {
    throw new Error('At least one impact criterion selection is required.');
  }

  // Overall exposure is the worst-case (highest exposureRank, tie-breaking on impactRank)
  let worst = entries[0];
  for (const e of entries.slice(1)) {
    if (e.exposureRank > worst.exposureRank || (e.exposureRank === worst.exposureRank && e.impactRank > worst.impactRank)) {
      worst = e;
    }
  }

  // Recommend specific boiler external treatments when evaluating the boiler feed-water template
  const recommendedTreatments = [];
  if (Array.isArray(matrix.externalTreatments)) {
    const highCriteria = new Set(entries.filter((e) => e.impactRank >= 3).map((e) => e.criterionId));
    if (highCriteria.has('turbidity_tds')) recommendedTreatments.push('Clarification', 'Filtration');
    if (highCriteria.has('hardness')) recommendedTreatments.push('Softening', 'Demineralization');
    if (highCriteria.has('alkalinity') || highCriteria.has('ph')) recommendedTreatments.push('Dealkalization', 'Demineralization');
    if (highCriteria.has('oxygen_aeration')) recommendedTreatments.push('Deaeration', 'Heating');
  }

  return {
    matrixUid: matrix.uid,
    matrixName: matrix.name,
    likelihoodLevel,
    perCriterion: entries,
    overallImpactCode: worst.impactCode,
    overallImpactLabel: worst.impactLabel,
    overallImpactRank: worst.impactRank,
    overallExposureCode: worst.exposureCode,
    overallExposure: (matrix.exposureLevels || []).find((x) => x.code === worst.exposureCode) || null,
    numericScore: worst.impactRank * likelihoodLevel.rank,
    maxPossibleScore:
      Math.max(...matrix.impactLevels.map((i) => i.rank)) *
      Math.max(...matrix.likelihoodLevels.map((l) => l.rank)),
    drivingCriteria: entries.filter((e) => e.exposureRank === worst.exposureRank).map((e) => e.criterionName),
    recommendedTreatments: [...new Set(recommendedTreatments)]
  };
}

export function closeAssessment(assessment, closedAt = new Date().toISOString()) {
  return {
    ...assessment,
    status: 'closed',
    closedAt
  };
}

// ============================================================================
// 2. STATELESS XML & JSON INTERCHANGE (UC9 / UC10)
// ============================================================================

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function unescapeXml(str) {
  return String(str ?? '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * Pure-JS lightweight XML parser (no DOMParser needed — works identically in Node & browsers).
 */
function parseXmlNodes(xmlStr) {
  const cleaned = String(xmlStr)
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  let pos = 0;

  function parseAttrs(attrStr) {
    const attrs = {};
    const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(attrStr)) !== null) {
      attrs[m[1]] = unescapeXml(m[2] !== undefined ? m[2] : m[3]);
    }
    return attrs;
  }

  function parseElement() {
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos++;
    if (cleaned[pos] !== '<' || cleaned[pos + 1] === '/') return null;

    const gt = cleaned.indexOf('>', pos);
    if (gt === -1) throw new Error('Malformed XML: unclosed tag.');

    const rawTag = cleaned.slice(pos + 1, gt);
    const selfClosing = rawTag.endsWith('/');
    const inner = selfClosing ? rawTag.slice(0, -1).trim() : rawTag.trim();
    const spaceIdx = inner.search(/\s/);
    const tag = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
    const attrStr = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
    const attrs = parseAttrs(attrStr);

    pos = gt + 1;
    const node = { tag, attrs, children: [], text: '' };
    if (selfClosing) return node;

    let textParts = [];
    while (pos < cleaned.length) {
      if (cleaned[pos] === '<') {
        if (cleaned[pos + 1] === '/') {
          const closeGt = cleaned.indexOf('>', pos);
          if (closeGt === -1) throw new Error(`Malformed XML: unclosed </${tag}>.`);
          const closeTag = cleaned.slice(pos + 2, closeGt).trim();
          if (closeTag !== tag) {
            throw new Error(`Malformed XML: expected </${tag}> but found </${closeTag}>.`);
          }
          pos = closeGt + 1;
          node.text = unescapeXml(textParts.join('').trim());
          return node;
        }
        const child = parseElement();
        if (child) node.children.push(child);
      } else {
        const nextLt = cleaned.indexOf('<', pos);
        if (nextLt === -1) throw new Error(`Malformed XML: unexpected EOF inside <${tag}>.`);
        textParts.push(cleaned.slice(pos, nextLt));
        pos = nextLt;
      }
    }
    throw new Error(`Malformed XML: unclosed element <${tag}>.`);
  }

  return parseElement();
}

export function matrixToXML(matrix, { username = '', responseUri = '' } = {}) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const rootAttrs = [
    `uid="${escapeXml(matrix.uid)}"`,
    `name="${escapeXml(matrix.name)}"`,
    `industry="${escapeXml(matrix.industry || '')}"`,
    `visibility="${escapeXml(matrix.visibility || 'private')}"`,
    `author="${escapeXml(matrix.author || '')}"`,
    matrix.sourceId ? `sourceId="${escapeXml(matrix.sourceId)}"` : '',
    matrix.source ? `source="${escapeXml(matrix.source)}"` : ''
  ]
    .filter(Boolean)
    .join(' ');

  lines.push(`<riskCalculator ${rootAttrs}>`);
  lines.push(`  <description>${escapeXml(matrix.description || '')}</description>`);
  if (username || responseUri) {
    lines.push(`  <service username="${escapeXml(username)}" responseUri="${escapeXml(responseUri)}" />`);
  }

  lines.push('  <impactTable>');
  lines.push('    <criteria>');
  for (const c of matrix.impactCriteria || []) {
    lines.push(`      <criterion id="${escapeXml(c.id)}" name="${escapeXml(c.name)}" category="${escapeXml(c.category || '')}" />`);
  }
  lines.push('    </criteria>');
  lines.push('    <levels>');
  for (const lvl of matrix.impactLevels || []) {
    lines.push(`      <level code="${escapeXml(lvl.code)}" label="${escapeXml(lvl.label)}" rank="${escapeXml(lvl.rank)}">`);
    for (const c of matrix.impactCriteria || []) {
      const desc = (lvl.descriptions && lvl.descriptions[c.id]) || '';
      lines.push(`        <cell criterionId="${escapeXml(c.id)}">${escapeXml(desc)}</cell>`);
    }
    lines.push('      </level>');
  }
  lines.push('    </levels>');
  lines.push('  </impactTable>');

  lines.push('  <likelihoodTable>');
  for (const lvl of matrix.likelihoodLevels || []) {
    lines.push(`    <level code="${escapeXml(lvl.code)}" label="${escapeXml(lvl.label)}" rank="${escapeXml(lvl.rank)}">`);
    lines.push(`      <probability>${escapeXml(lvl.probability || '')}</probability>`);
    lines.push(`      <frequency>${escapeXml(lvl.frequency || '')}</frequency>`);
    lines.push('    </level>');
  }
  lines.push('  </likelihoodTable>');

  lines.push('  <exposureTable>');
  for (const exp of matrix.exposureLevels || []) {
    lines.push(`    <exposure code="${escapeXml(exp.code)}" name="${escapeXml(exp.name)}" rank="${escapeXml(exp.rank)}" color="${escapeXml(exp.color || '')}">`);
    lines.push(`      <action>${escapeXml(exp.action || '')}</action>`);
    lines.push('    </exposure>');
  }
  lines.push('  </exposureTable>');

  lines.push('  <heatMap>');
  for (const l of matrix.likelihoodLevels || []) {
    const row = (matrix.heatMap && matrix.heatMap[l.code]) || {};
    lines.push(`    <row likelihoodCode="${escapeXml(l.code)}">`);
    for (const imp of matrix.impactLevels || []) {
      const expCode = row[imp.code] || '';
      lines.push(`      <cell impactCode="${escapeXml(imp.code)}" exposureCode="${escapeXml(expCode)}" />`);
    }
    lines.push('    </row>');
  }
  lines.push('  </heatMap>');

  if (Array.isArray(matrix.externalTreatments) && matrix.externalTreatments.length > 0) {
    lines.push('  <externalTreatments>');
    for (const t of matrix.externalTreatments) {
      lines.push(`    <treatment>${escapeXml(t)}</treatment>`);
    }
    lines.push('  </externalTreatments>');
  }

  lines.push('</riskCalculator>');
  return lines.join('\n');
}

export function xmlToMatrix(xmlStr) {
  const root = parseXmlNodes(xmlStr);
  if (!root || root.tag !== 'riskCalculator') {
    throw new Error('Invalid XML: root element must be <riskCalculator>.');
  }

  const findChild = (node, tag) => (node.children || []).find((c) => c.tag === tag);
  const descNode = findChild(root, 'description');
  const serviceNode = findChild(root, 'service');
  const impactNode = findChild(root, 'impactTable');
  const likelihoodNode = findChild(root, 'likelihoodTable');
  const exposureNode = findChild(root, 'exposureTable');
  const heatMapNode = findChild(root, 'heatMap');
  const treatmentsNode = findChild(root, 'externalTreatments');

  const criteriaNode = impactNode ? findChild(impactNode, 'criteria') : null;
  const levelsNode = impactNode ? findChild(impactNode, 'levels') : null;

  const impactCriteria = criteriaNode
    ? criteriaNode.children
        .filter((c) => c.tag === 'criterion')
        .map((c) => ({
          id: c.attrs.id || '',
          name: c.attrs.name || '',
          category: c.attrs.category || ''
        }))
    : [];

  const impactLevels = levelsNode
    ? levelsNode.children
        .filter((l) => l.tag === 'level')
        .map((l) => {
          const descriptions = {};
          for (const cell of l.children.filter((c) => c.tag === 'cell')) {
            descriptions[cell.attrs.criterionId] = cell.text;
          }
          return {
            code: l.attrs.code || '',
            label: l.attrs.label || '',
            rank: Number(l.attrs.rank || 0),
            descriptions
          };
        })
    : [];

  const likelihoodLevels = likelihoodNode
    ? likelihoodNode.children
        .filter((l) => l.tag === 'level')
        .map((l) => ({
          code: l.attrs.code || '',
          label: l.attrs.label || '',
          rank: Number(l.attrs.rank || 0),
          probability: (findChild(l, 'probability') || {}).text || '',
          frequency: (findChild(l, 'frequency') || {}).text || ''
        }))
    : [];

  const exposureLevels = exposureNode
    ? exposureNode.children
        .filter((e) => e.tag === 'exposure')
        .map((e) => ({
          code: e.attrs.code || '',
          name: e.attrs.name || '',
          rank: Number(e.attrs.rank || 0),
          color: e.attrs.color || '#64748b',
          action: (findChild(e, 'action') || {}).text || ''
        }))
    : [];

  const heatMap = {};
  if (heatMapNode) {
    for (const row of heatMapNode.children.filter((r) => r.tag === 'row')) {
      const lCode = row.attrs.likelihoodCode;
      heatMap[lCode] = {};
      for (const cell of row.children.filter((c) => c.tag === 'cell')) {
        heatMap[lCode][cell.attrs.impactCode] = cell.attrs.exposureCode;
      }
    }
  }

  const matrix = {
    uid: root.attrs.uid || generateUid('wrssi'),
    name: root.attrs.name || 'Imported Matrix',
    industry: root.attrs.industry || '',
    source: root.attrs.source || '',
    description: descNode ? descNode.text : '',
    visibility: root.attrs.visibility || 'private',
    author: root.attrs.author || 'imported',
    sourceId: root.attrs.sourceId || null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    impactCriteria,
    impactLevels,
    likelihoodLevels,
    exposureLevels,
    heatMap
  };

  if (treatmentsNode) {
    matrix.externalTreatments = treatmentsNode.children
      .filter((t) => t.tag === 'treatment')
      .map((t) => t.text);
  }
  if (serviceNode) {
    matrix.serviceMeta = {
      username: serviceNode.attrs.username || '',
      responseUri: serviceNode.attrs.responseUri || ''
    };
  }
  return matrix;
}

export function assessmentToXML(assessment) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push(
    `<riskAssessment id="${escapeXml(assessment.id)}" matrixUid="${escapeXml(assessment.matrixUid)}" assessor="${escapeXml(assessment.assessor)}" status="${escapeXml(assessment.status || 'open')}" createdAt="${escapeXml(assessment.createdAt || '')}"${assessment.closedAt ? ` closedAt="${escapeXml(assessment.closedAt)}"` : ''}>`
  );
  lines.push(`  <name>${escapeXml(assessment.name || '')}</name>`);
  lines.push(`  <notes>${escapeXml(assessment.notes || '')}</notes>`);
  lines.push(`  <responseStrategy>${escapeXml(assessment.responseStrategy || 'MITIGATE')}</responseStrategy>`);
  lines.push(`  <mitigation>${escapeXml(assessment.mitigation || '')}</mitigation>`);
  lines.push(`  <result likelihoodCode="${escapeXml(assessment.likelihoodCode)}" overallImpactCode="${escapeXml(assessment.overallImpactCode)}" overallExposureCode="${escapeXml(assessment.overallExposureCode)}" />`);
  lines.push('  <selections>');
  for (const [critId, impCode] of Object.entries(assessment.criteriaSelections || {})) {
    lines.push(`    <selection criterionId="${escapeXml(critId)}" impactCode="${escapeXml(impCode)}" />`);
  }
  lines.push('  </selections>');
  lines.push('</riskAssessment>');
  return lines.join('\n');
}

export function xmlToAssessment(xmlStr) {
  const root = parseXmlNodes(xmlStr);
  if (!root || root.tag !== 'riskAssessment') {
    throw new Error('Invalid XML: root element must be <riskAssessment>.');
  }
  const findChild = (node, tag) => (node.children || []).find((c) => c.tag === tag);
  const res = findChild(root, 'result');
  const selNode = findChild(root, 'selections');
  const criteriaSelections = {};
  if (selNode) {
    for (const s of selNode.children.filter((c) => c.tag === 'selection')) {
      criteriaSelections[s.attrs.criterionId] = s.attrs.impactCode;
    }
  }
  return {
    id: root.attrs.id || generateUid('ASM'),
    matrixUid: root.attrs.matrixUid || '',
    assessor: root.attrs.assessor || '',
    status: root.attrs.status || 'open',
    createdAt: root.attrs.createdAt || '',
    closedAt: root.attrs.closedAt || null,
    name: (findChild(root, 'name') || {}).text || '',
    notes: (findChild(root, 'notes') || {}).text || '',
    responseStrategy: (findChild(root, 'responseStrategy') || {}).text || 'MITIGATE',
    mitigation: (findChild(root, 'mitigation') || {}).text || '',
    likelihoodCode: res ? res.attrs.likelihoodCode : '',
    overallImpactCode: res ? res.attrs.overallImpactCode : '',
    overallExposureCode: res ? res.attrs.overallExposureCode : '',
    criteriaSelections
  };
}

export function matrixToJSON(matrix) {
  return JSON.stringify(matrix, null, 2);
}

export function jsonToMatrix(jsonStr) {
  const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
  const check = validateMatrix(parsed);
  if (!check.valid) {
    throw new Error(`Invalid matrix JSON: ${check.errors.join('; ')}`);
  }
  return parsed;
}

export function encodeShareHash(matrix) {
  const json = JSON.stringify(matrix);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareHash(hash) {
  const clean = String(hash || '').replace(/^#?(share=)?/, '').trim();
  if (!clean) throw new Error('Empty share hash.');
  let b64 = clean.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  let bytes;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const json = new TextDecoder().decode(bytes);
  return jsonToMatrix(json);
}

export function assessmentsToCSV(assessments) {
  const headers = [
    'ID',
    'Created',
    'Closed',
    'Status',
    'Matrix',
    'Assessment Name',
    'Assessor',
    'Likelihood',
    'Overall Impact',
    'Exposure',
    'Response',
    'Mitigation',
    'Notes'
  ];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [headers.join(',')];
  for (const a of assessments || []) {
    rows.push(
      [
        a.id,
        a.createdAt,
        a.closedAt || '',
        a.status,
        a.matrixName || a.matrixUid,
        a.name,
        a.assessor,
        a.likelihoodCode,
        a.overallImpactCode,
        a.overallExposureCode,
        a.responseStrategy || '',
        a.mitigation || '',
        a.notes || ''
      ]
        .map(esc)
        .join(',')
    );
  }
  return rows.join('\n');
}

// ============================================================================
// 3. ENCANA ITS7 INCIDENT, ROOT-CAUSE & ALBERTA OHS ENGINE
// ============================================================================

export function generateIncidentId(year = new Date().getFullYear(), sequence = 1) {
  const y = Number(year);
  const seq = Number(sequence);
  if (!Number.isInteger(y) || y < 1990 || y > 2100) throw new Error('Invalid year for ITS7 incident ID.');
  if (!Number.isInteger(seq) || seq < 1 || seq > 99999) throw new Error('Sequence must be 1..99999.');
  return String(y * 100000 + seq);
}

export function validateIncident(incident, its7Classifications) {
  const errors = [];
  if (!incident || typeof incident !== 'object') {
    return { valid: false, errors: ['Incident payload must be an object.'] };
  }
  if (!incident.title || !String(incident.title).trim()) errors.push('Incident title is required.');
  if (!incident.description || !String(incident.description).trim()) errors.push('Incident description is required.');
  if (!incident.occurredAt) errors.push('Incident date/time is required.');
  if (!Array.isArray(incident.classifications) || incident.classifications.length === 0) {
    errors.push('At least one ITS7 classification must be selected.');
  } else if (Array.isArray(its7Classifications)) {
    const validClassIds = new Set(its7Classifications.map((c) => String(c.id)));
    const subtypeToParent = new Map();
    for (const c of its7Classifications) {
      for (const st of c.subtypes || []) {
        subtypeToParent.set(String(st.id), String(c.id));
      }
    }
    for (const cid of incident.classifications) {
      if (!validClassIds.has(String(cid))) {
        errors.push(`Unknown ITS7 classification ID "${cid}".`);
      }
    }
    for (const stid of incident.subtypes || []) {
      const parent = subtypeToParent.get(String(stid));
      if (!parent) {
        errors.push(`Unknown ITS7 subtype ID "${stid}".`);
      } else if (!incident.classifications.map(String).includes(parent)) {
        errors.push(`Subtype "${stid}" requires parent classification "${parent}" to be selected.`);
      }
    }
  }

  for (const rc of incident.rootCauses || []) {
    if (![1, 2, 3].includes(Number(rc.typeId))) {
      errors.push(`Invalid root cause typeId "${rc.typeId}" (must be 1=Direct, 2=Indirect, or 3=Systemic).`);
    }
    if (!rc.cause || !String(rc.cause).trim()) {
      errors.push('Root cause entry must specify a cause.');
    }
  }

  for (const ai of incident.actionItems || []) {
    if (!ai.description || !String(ai.description).trim()) {
      errors.push('Action item requires a description.');
    }
    if (ai.priorityId !== undefined && ![1, 2, 3].includes(Number(ai.priorityId))) {
      errors.push(`Invalid action item priorityId "${ai.priorityId}".`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Alberta OHS Recordable vs Reportable Advisory Engine (based on OHSReportables.rtf & ITS7 schema).
 */
export function evaluateAlbertaOHS(incident) {
  const classes = new Set((incident.classifications || []).map(String));
  const subtypes = new Set((incident.subtypes || []).map(String));
  const details = incident.details || {};

  const agencies = new Set();
  const triggers = [];

  // Recordable: any logged HSE incident is internally recordable per company IMS policy
  const recordable = classes.size > 0;

  // Injury/Illness (14)
  if (subtypes.has('19')) {
    agencies.add('AB_OHS');
    agencies.add('AB_WCB');
    agencies.add('LOCAL_POLICE');
    triggers.push('Workplace fatality requires immediate notification to Alberta OHS, Alberta WCB, and Local Police.');
  }
  if (subtypes.has('21') || Number(details.daysLost) > 0) {
    agencies.add('AB_WCB');
    triggers.push('Lost Time injury requires Alberta WCB employer report within 72 hours.');
    if (details.hospitalized || Number(details.daysLost) >= 2) {
      agencies.add('AB_OHS');
      triggers.push('Hospital admission / serious injury requires mandatory notification under Alberta OHS Act.');
    }
  }
  if (subtypes.has('16') || subtypes.has('17') || subtypes.has('18')) {
    agencies.add('AB_WCB');
    triggers.push('Medical Aid, Restricted Duty, or Aggravation Injury triggers Alberta WCB reporting.');
  }

  // Fire/Explosion (11) & Mechanical Pressure Vessel (27) & Ground Disturbance (13)
  if (classes.has('11')) {
    agencies.add('AB_OHS');
    triggers.push('Unplanned fire or explosion is reportable to Alberta OHS (and fire/emergency authorities).');
  }
  if (subtypes.has('27')) {
    agencies.add('AB_OHS');
    triggers.push('Pressure vessel failure is reportable under Alberta OHS Regulation & ABSA.');
  }
  if (classes.has('13') && details.lineContact) {
    agencies.add('AB_OHS');
    agencies.add('AB_AER');
    triggers.push('Ground disturbance with underground line contact is reportable to Alberta OHS and AER.');
  }

  // Spills / Environmental (70) & Regulatory Violation (43)
  if (classes.has('70')) {
    if (details.sourGas || details.uncontained || Number(details.spilledVolumeM3) >= 2) {
      agencies.add('AB_AER');
      triggers.push('Uncontained spill, sour gas (H2S) release, or release >= 2 m3 requires AER / Alberta Environment reporting.');
    }
  }
  if (classes.has('43')) {
    agencies.add('AB_AER');
    triggers.push('Regulatory violation requires external notification to the relevant provincial regulator.');
  }

  // Security (44) & Emergency Response Bomb Threat (3) / Motor Vehicle (29)
  const policeSecuritySubtypes = ['46', '51', '53', '54', '57', '62', '63', '64', '65', '66', '68'];
  if (subtypes.has('3') || policeSecuritySubtypes.some((id) => subtypes.has(id))) {
    agencies.add('LOCAL_POLICE');
    triggers.push('Criminal, violent, weapon, or bomb-threat security incident requires Local Police Enforcement notification.');
  }
  if (classes.has('29') && details.policeReportRequired) {
    agencies.add('LOCAL_POLICE');
    triggers.push('Motor vehicle collision meeting provincial damage/injury threshold requires police report.');
  }

  const reportable = agencies.size > 0;
  let guidance;
  if (reportable) {
    guidance =
      'EXTERNAL REPORTING REQUIRED: Log internally (recordable) AND submit mandatory external notification to the listed provincial/local agency(ies). Remember: OHS reporting in Canada is provincial (federal statistics compile provincial WCB data).';
  } else if (subtypes.has('15')) {
    guidance =
      'INTERNAL RECORDABLE ONLY (First Aid): Record in internal IMS and first-aid register. Not externally reportable unless the worker seeks Medical Aid, misses work (Lost Time), or enters Restricted Duty.';
  } else if (classes.has('31')) {
    guidance =
      'INTERNAL RECORDABLE ONLY (Near Miss): Record for proactive hazard elimination. Escalate to Alberta OHS only if classified as a Potentially Serious Incident (PSI) under AB OHS Act.';
  } else if (recordable) {
    guidance =
      'INTERNAL RECORDABLE: Maintain internal company record for HSE trending and voluntary external statistical reporting. Re-evaluate if regulatory thresholds are exceeded.';
  } else {
    guidance = 'Select one or more ITS7 classifications to evaluate Alberta OHS recordability and reportability.';
  }

  return {
    recordable,
    reportable,
    classification: reportable ? 'Reportable (External + Internal)' : recordable ? 'Recordable (Internal Only)' : 'Unclassified',
    agencies: [...agencies],
    triggers,
    guidance
  };
}

// ============================================================================
// 4. OILFIELD LOCATION COORDINATE ENGINE (LSD, NTS, PLS, LATLON)
// ============================================================================

function padNum(val, width) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  return /^\d+$/.test(s) ? s.padStart(width, '0') : s.toUpperCase();
}

// --- 4A. Western Canadian LSD (Dominion Land Survey / Canadian UWI) ---

const MERIDIAN_LONGITUDES = {
  1: -97.45789, // Principal Meridian (Manitoba)
  2: -102.0,    // 2nd Meridian (SK)
  3: -106.0,    // 3rd Meridian (SK)
  4: -110.0,    // 4th Meridian (AB/SK border)
  5: -114.0,    // 5th Meridian (Calgary)
  6: -118.0     // 6th Meridian (Peace / Foothills / BC border)
};

export function parseLSD(input) {
  if (input && typeof input === 'object') {
    const obj = {
      loc: String(input.loc ?? input.LOC ?? '100').trim().toUpperCase(),
      lsd: padNum(input.lsd ?? input.LSD ?? '', 2),
      sec: padNum(input.sec ?? input.SEC ?? '', 2),
      twp: padNum(input.twp ?? input.TWP ?? '', 3),
      rng: padNum(input.rng ?? input.RNG ?? '', 2),
      mer: String(input.mer ?? input.MER ?? '').replace(/^W\/?/i, '').trim(),
      es: padNum(input.es ?? input.ES ?? '00', 2)
    };
    return obj;
  }

  const raw = String(input || '').trim().toUpperCase();
  if (!raw) throw new Error('LSD coordinate string is empty.');

  // Matches:
  // 100/04-12-052-24W4/00
  // 100/04-12-052-24-W/4/00
  // 04-12-052-24W4
  // 4-12-52-24-W4
  // 00/16-36-024-01W5/0
  const re = /^(?:([A-Z0-9]{1,3})\s*\/\s*)?(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,3})\s*-\s*(\d{1,2})\s*-?\s*W\/?\s*([1-6])(?:\s*\/\s*([A-Z0-9]{1,2}))?$/;
  const m = raw.match(re);
  if (!m) {
    throw new Error(`Invalid LSD/UWI format: "${input}". Expected e.g. "100/04-12-052-24W4/00" or "04-12-052-24W4".`);
  }
  return {
    loc: m[1] ? m[1] : '100',
    lsd: padNum(m[2], 2),
    sec: padNum(m[3], 2),
    twp: padNum(m[4], 3),
    rng: padNum(m[5], 2),
    mer: m[6],
    es: m[7] ? padNum(m[7], 2) : '00'
  };
}

export function validateLSD(lsdInput) {
  const errors = [];
  let lsd;
  try {
    lsd = typeof lsdInput === 'string' ? parseLSD(lsdInput) : parseLSD(lsdInput);
  } catch (err) {
    return { valid: false, errors: [err.message], normalized: null };
  }

  const lsdNum = Number(lsd.lsd);
  const secNum = Number(lsd.sec);
  const twpNum = Number(lsd.twp);
  const rngNum = Number(lsd.rng);
  const merNum = Number(lsd.mer);

  if (lsd.loc && !/^[A-Z0-9]{1,3}$/.test(lsd.loc)) errors.push('LOC must be 1-3 alphanumeric characters.');
  if (!Number.isInteger(lsdNum) || lsdNum < 1 || lsdNum > 16) errors.push('LSD must be between 01 and 16.');
  if (!Number.isInteger(secNum) || secNum < 1 || secNum > 36) errors.push('Section (SEC) must be between 01 and 36.');
  if (!Number.isInteger(twpNum) || twpNum < 1 || twpNum > 126) errors.push('Township (TWP) must be between 001 and 126.');
  if (!Number.isInteger(rngNum) || rngNum < 1 || rngNum > 34) errors.push('Range (RNG) must be between 01 and 34.');
  if (!Number.isInteger(merNum) || merNum < 1 || merNum > 6) errors.push('Meridian (MER) must be 1..6 (W1-W6).');
  if (lsd.es && !/^[A-Z0-9]{1,2}$/.test(lsd.es)) errors.push('Event Sequence (ES) must be 1-2 alphanumeric characters.');

  return {
    valid: errors.length === 0,
    errors,
    normalized: errors.length === 0 ? lsd : null,
    formatted: errors.length === 0 ? formatLSD(lsd) : null
  };
}

export function formatLSD(lsdObj, style = 'uwi') {
  const l = parseLSD(lsdObj);
  if (style === 'short') {
    return `${l.lsd}-${l.sec}-${l.twp}-${l.rng}W${l.mer}`;
  }
  if (style === 'its7') {
    return `${l.loc}/${l.lsd}-${l.sec}-${l.twp}-${l.rng}-W/${l.mer}/${l.es}`;
  }
  return `${l.loc}/${l.lsd}-${l.sec}-${l.twp}-${l.rng}W${l.mer}/${l.es}`;
}

/**
 * Serpentine (boustrophedon) 6x6 DLS section position within a township.
 * Returns { rowFromSouth: 0..5, colFromWest: 0..5 }.
 */
export function sectionToGridPos(sec) {
  const s = Number(sec);
  if (!Number.isInteger(s) || s < 1 || s > 36) throw new Error('Section must be 1..36.');
  const rowFromSouth = Math.floor((s - 1) / 6);
  const idxInRow = (s - 1) % 6;
  // Even rows (0: 1..6, 2: 13..18, 4: 25..30) run East -> West (col 5 down to 0)
  // Odd rows (1: 7..12, 3: 19..24, 5: 31..36) run West -> East (col 0 up to 5)
  const colFromWest = rowFromSouth % 2 === 0 ? 5 - idxInRow : idxInRow;
  return { rowFromSouth, colFromWest };
}

/**
 * Serpentine 4x4 DLS Legal Subdivision (LSD) position within a section.
 * Returns { rowFromSouth: 0..3, colFromWest: 0..3 }.
 */
export function lsdToGridPos(lsdNum) {
  const n = Number(lsdNum);
  if (!Number.isInteger(n) || n < 1 || n > 16) throw new Error('LSD must be 1..16.');
  const rowFromSouth = Math.floor((n - 1) / 4);
  const idxInRow = (n - 1) % 4;
  const colFromWest = rowFromSouth % 2 === 0 ? 3 - idxInRow : idxInRow;
  return { rowFromSouth, colFromWest };
}

/**
 * Approximate Dominion Land Survey (DLS) centroid converter to WGS84 Lat/Lon.
 * Accurate to within ~1-3 km across Alberta/Saskatchewan/Manitoba (suitable for HSE mapping & dispatch triage).
 */
export function lsdToApproxLatLon(lsdInput) {
  const check = validateLSD(lsdInput);
  if (!check.valid) throw new Error(check.errors.join(' '));
  const l = check.normalized;

  const twp = Number(l.twp);
  const rng = Number(l.rng);
  const mer = Number(l.mer);
  const secPos = sectionToGridPos(Number(l.sec));
  const lsdPos = lsdToGridPos(Number(l.lsd));

  // Standard 3rd-system DLS township height = 6 miles + 3 road allowances (3 * 66ft = 0.0375 mi) ≈ 6.0375 mi ≈ 0.08735 deg lat
  const DEG_PER_TWP = 0.08735;
  const secFracN = (secPos.rowFromSouth + (lsdPos.rowFromSouth + 0.5) / 4) / 6;
  const lat = 49.0 + (twp - 1 + secFracN) * DEG_PER_TWP;

  // Range width = 6 miles + 6 road allowances (6 * 66ft = 0.075 mi) ≈ 6.075 mi
  const MILES_PER_DEG_LON = 69.172 * Math.cos((lat * Math.PI) / 180);
  const DEG_PER_RNG = 6.075 / MILES_PER_DEG_LON;

  // Ranges count westward from the meridian; within a township, east edge = colFromWest=5, west edge = colFromWest=0
  const secFracW = (5 - secPos.colFromWest + (3 - lsdPos.colFromWest + 0.5) / 4) / 6;
  const baseLon = MERIDIAN_LONGITUDES[mer];
  const lon = baseLon - (rng - 1 + secFracW) * DEG_PER_RNG;

  return {
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    approxNote: 'Approximate DLS survey centroid (~1-3 km accuracy; not a legal survey monument).'
  };
}

export function approxLatLonToLSD(lat, lon) {
  const latN = Number(lat);
  const lonN = Number(lon);
  if (Number.isNaN(latN) || Number.isNaN(lonN)) throw new Error('Latitude and longitude must be numbers.');
  if (latN < 49.0 || latN > 60.05 || lonN > -95.0 || lonN < -121.0) {
    throw new Error('Coordinates are outside the Western Canadian DLS grid bounds (49-60N, 95-121W).');
  }

  // Pick nearest meridian to the east of lonN
  let mer = 4;
  for (const m of [6, 5, 4, 3, 2, 1]) {
    if (lonN <= MERIDIAN_LONGITUDES[m]) {
      mer = m;
      break;
    }
  }

  const DEG_PER_TWP = 0.08735;
  const twpFloat = (latN - 49.0) / DEG_PER_TWP;
  const twp = Math.min(126, Math.max(1, Math.floor(twpFloat) + 1));
  const twpRemN = twpFloat - Math.floor(twpFloat);

  const MILES_PER_DEG_LON = 69.172 * Math.cos((latN * Math.PI) / 180);
  const DEG_PER_RNG = 6.075 / MILES_PER_DEG_LON;
  const rngFloat = (MERIDIAN_LONGITUDES[mer] - lonN) / DEG_PER_RNG;
  const rng = Math.min(34, Math.max(1, Math.floor(rngFloat) + 1));
  const rngRemW = rngFloat - Math.floor(rngFloat);

  const secRow = Math.min(5, Math.max(0, Math.floor(twpRemN * 6)));
  const secColFromEast = Math.min(5, Math.max(0, Math.floor(rngRemW * 6)));
  const secColFromWest = 5 - secColFromEast;
  const sec = secRow % 2 === 0 ? secRow * 6 + (5 - secColFromWest) + 1 : secRow * 6 + secColFromWest + 1;

  const lsdRow = Math.min(3, Math.max(0, Math.floor((twpRemN * 6 - secRow) * 4)));
  const lsdColFromEast = Math.min(3, Math.max(0, Math.floor((rngRemW * 6 - secColFromEast) * 4)));
  const lsdColFromWest = 3 - lsdColFromEast;
  const lsd = lsdRow % 2 === 0 ? lsdRow * 4 + (3 - lsdColFromWest) + 1 : lsdRow * 4 + lsdColFromWest + 1;

  return {
    loc: '100',
    lsd: padNum(lsd, 2),
    sec: padNum(sec, 2),
    twp: padNum(twp, 3),
    rng: padNum(rng, 2),
    mer: String(mer),
    es: '00'
  };
}

// --- 4B. Canadian NTS (National Topographic System — ITS7 NTS1..NTS6) ---

export function parseNTS(input) {
  if (input && typeof input === 'object') {
    return {
      nts1: String(input.nts1 ?? input.NTS1 ?? '').trim().toLowerCase(),
      nts2: padNum(input.nts2 ?? input.NTS2 ?? '', 3),
      nts3: String(input.nts3 ?? input.NTS3 ?? '').trim().toUpperCase(),
      nts4: padNum(input.nts4 ?? input.NTS4 ?? '', 3),
      nts5: String(input.nts5 ?? input.NTS5 ?? '').trim().toUpperCase(),
      nts6: padNum(input.nts6 ?? input.NTS6 ?? '', 2)
    };
  }

  const raw = String(input || '').trim();
  if (!raw) throw new Error('NTS coordinate string is empty.');

  // Supports d-094-G/094-A-01 or d-094-G-094-A-01
  const re = /^([a-dA-D])\s*-\s*(\d{1,3})\s*-\s*([A-La-l])\s*[-\/]\s*(\d{1,3})\s*-\s*([A-Pa-p])\s*-\s*(\d{1,2})$/;
  const m = raw.match(re);
  if (!m) {
    throw new Error(`Invalid NTS format: "${input}". Expected e.g. "d-094-G/094-A-01" or "d-094-G-094-A-01".`);
  }
  return {
    nts1: m[1].toLowerCase(),
    nts2: padNum(m[2], 3),
    nts3: m[3].toUpperCase(),
    nts4: padNum(m[4], 3),
    nts5: m[5].toUpperCase(),
    nts6: padNum(m[6], 2)
  };
}

export function validateNTS(ntsInput) {
  const errors = [];
  let nts;
  try {
    nts = parseNTS(ntsInput);
  } catch (err) {
    return { valid: false, errors: [err.message], normalized: null };
  }

  if (!/^[a-d]$/.test(nts.nts1)) errors.push('NTS1 (Quarter Unit) must be a-d.');
  const u = Number(nts.nts2);
  if (!Number.isInteger(u) || u < 1 || u > 100) errors.push('NTS2 (Unit) must be 001-100.');
  if (!/^[A-L]$/.test(nts.nts3)) errors.push('NTS3 (Block) must be A-L.');
  const series = Number(nts.nts4);
  if (!Number.isInteger(series) || series < 1 || series > 117) errors.push('NTS4 (Series/Map Sheet) must be 001-117.');
  if (!/^[A-P]$/.test(nts.nts5)) errors.push('NTS5 (Map Area) must be A-P.');
  const sheet = Number(nts.nts6);
  if (!Number.isInteger(sheet) || sheet < 1 || sheet > 16) errors.push('NTS6 (1:50k Sheet) must be 01-16.');

  return {
    valid: errors.length === 0,
    errors,
    normalized: errors.length === 0 ? nts : null,
    formatted: errors.length === 0 ? formatNTS(nts) : null
  };
}

export function formatNTS(ntsObj, style = 'slash') {
  const n = parseNTS(ntsObj);
  if (style === 'its7') {
    return `${n.nts1}-${n.nts2}-${n.nts3}-${n.nts4}-${n.nts5}-${n.nts6}`;
  }
  return `${n.nts1}-${n.nts2}-${n.nts3}/${n.nts4}-${n.nts5}-${n.nts6}`;
}

// --- 4C. US PLS (Public Land Survey System — ITS7 PLS1..PLS8) ---

const VALID_QUARTERS = new Set(['NE', 'NW', 'SE', 'SW', 'N2', 'S2', 'E2', 'W2', 'NENE', 'NENW', 'NESE', 'NESW', 'NWNE', 'NWNW', 'NWSE', 'NWSW', 'SENE', 'SENW', 'SESE', 'SESW', 'SWNE', 'SWNW', 'SWSE', 'SWSW']);

export function parsePLS(input) {
  if (input && typeof input === 'object') {
    return {
      pls1: String(input.pls1 ?? input.PLS1 ?? '').trim().toUpperCase(), // Quarter-Quarter (e.g. NW)
      pls2: String(input.pls2 ?? input.PLS2 ?? '').trim().toUpperCase(), // Quarter (e.g. NE)
      pls3: String(input.pls3 ?? input.PLS3 ?? '').trim(),               // Section (1-36)
      pls4: String(input.pls4 ?? input.PLS4 ?? '').trim().toUpperCase(), // Township (e.g. T4N)
      pls5: String(input.pls5 ?? input.PLS5 ?? '').trim().toUpperCase(), // Range (e.g. R67W)
      pls6: String(input.pls6 ?? input.PLS6 ?? '').trim().toUpperCase(), // Principal Meridian (e.g. 6PM)
      pls7: String(input.pls7 ?? input.PLS7 ?? '').trim(),               // County (e.g. Weld)
      pls8: String(input.pls8 ?? input.PLS8 ?? '').trim().toUpperCase()  // State (e.g. CO)
    };
  }

  const raw = String(input || '').trim();
  if (!raw) throw new Error('PLS coordinate string is empty.');

  // Accepts: "NW NE Sec 14 T4N R67W 6PM Weld CO" or "SESE-12-T5S-R95W-6PM-Garfield-CO" or "NE SW 14 T4N R67W"
  const tokens = raw
    .replace(/,/g, ' ')
    .replace(/\b(?:SEC|SECTION)\.?\s*/gi, '')
    .split(/[\s\-\/]+/)
    .filter(Boolean);

  let idx = 0;
  let pls1 = '';
  let pls2 = '';

  if (tokens[idx] && VALID_QUARTERS.has(tokens[idx].toUpperCase())) {
    const q = tokens[idx].toUpperCase();
    if (q.length === 4) {
      pls1 = q.slice(0, 2);
      pls2 = q.slice(2, 4);
      idx++;
    } else {
      pls1 = q;
      idx++;
      if (tokens[idx] && VALID_QUARTERS.has(tokens[idx].toUpperCase()) && tokens[idx].length === 2) {
        pls2 = tokens[idx].toUpperCase();
        idx++;
      }
    }
  }

  const secTok = tokens[idx++] || '';
  const twpTok = (tokens[idx++] || '').toUpperCase();
  const rngTok = (tokens[idx++] || '').toUpperCase();
  const merTok = (tokens[idx++] || '').toUpperCase();
  const countyTok = tokens[idx++] || '';
  const stateTok = (tokens[idx++] || '').toUpperCase();

  return {
    pls1,
    pls2,
    pls3: secTok,
    pls4: twpTok.startsWith('T') ? twpTok : twpTok ? `T${twpTok}` : '',
    pls5: rngTok.startsWith('R') ? rngTok : rngTok ? `R${rngTok}` : '',
    pls6: merTok,
    pls7: countyTok,
    pls8: stateTok
  };
}

export function validatePLS(plsInput) {
  const errors = [];
  let p;
  try {
    p = parsePLS(plsInput);
  } catch (err) {
    return { valid: false, errors: [err.message], normalized: null };
  }

  if (p.pls1 && !VALID_QUARTERS.has(p.pls1)) errors.push(`PLS1 (Quarter-Quarter) "${p.pls1}" is not a valid aliquot part (NE/NW/SE/SW).`);
  if (p.pls2 && !VALID_QUARTERS.has(p.pls2)) errors.push(`PLS2 (Quarter) "${p.pls2}" is not a valid aliquot part.`);
  const sec = Number(p.pls3);
  if (!Number.isInteger(sec) || sec < 1 || sec > 36) errors.push('PLS3 (Section) must be between 1 and 36.');
  if (!/^T\d{1,3}[NS]$/.test(p.pls4)) errors.push('PLS4 (Township) must match T<num><N|S> (e.g. T4N).');
  if (!/^R\d{1,3}[EW]$/.test(p.pls5)) errors.push('PLS5 (Range) must match R<num><E|W> (e.g. R67W).');
  if (p.pls8 && !/^[A-Z]{2}$/.test(p.pls8)) errors.push('PLS8 (State) must be a 2-letter US postal code (e.g. CO, WY, TX).');

  return {
    valid: errors.length === 0,
    errors,
    normalized: errors.length === 0 ? p : null,
    formatted: errors.length === 0 ? formatPLS(p) : null
  };
}

export function formatPLS(plsObj) {
  const p = parsePLS(plsObj);
  const parts = [];
  if (p.pls1) parts.push(p.pls1);
  if (p.pls2) parts.push(p.pls2);
  if (p.pls3) parts.push(`Sec ${p.pls3}`);
  if (p.pls4) parts.push(p.pls4);
  if (p.pls5) parts.push(p.pls5);
  if (p.pls6) parts.push(p.pls6);
  if (p.pls7) parts.push(p.pls7);
  if (p.pls8) parts.push(p.pls8);
  return parts.join(' ');
}

// --- 4D. LATLON (DMS <-> Decimal Degrees — ITS7 LATLON.java) ---

export function dmsToDecimal({ degrees, minutes = 0, seconds = 0, hemisphere }) {
  const d = Math.abs(Number(degrees));
  const m = Number(minutes);
  const s = Number(seconds);
  const h = String(hemisphere || '').trim().toUpperCase();
  if (!['N', 'S', 'E', 'W'].includes(h)) {
    throw new Error(`Invalid hemisphere "${hemisphere}". Must be N, S, E, or W.`);
  }
  const maxDeg = h === 'N' || h === 'S' ? 90 : 180;
  if (Number.isNaN(d) || d < 0 || d > maxDeg) throw new Error(`Degrees out of range (0..${maxDeg}).`);
  if (Number.isNaN(m) || m < 0 || m >= 60) throw new Error('Minutes must be 0..59.');
  if (Number.isNaN(s) || s < 0 || s >= 60) throw new Error('Seconds must be 0..<60.');

  const dec = d + m / 60 + s / 3600;
  if (dec > maxDeg) throw new Error(`Coordinate magnitude exceeds ${maxDeg} degrees.`);
  const sign = h === 'S' || h === 'W' ? -1 : 1;
  return Number((sign * dec).toFixed(6));
}

export function decimalToDMS(decimal, isLat = true) {
  const val = Number(decimal);
  const maxDeg = isLat ? 90 : 180;
  if (Number.isNaN(val) || Math.abs(val) > maxDeg) {
    throw new Error(`${isLat ? 'Latitude' : 'Longitude'} out of range (-${maxDeg}..${maxDeg}).`);
  }
  const hemisphere = isLat ? (val < 0 ? 'S' : 'N') : val < 0 ? 'W' : 'E';
  const abs = Math.abs(val);
  let degrees = Math.floor(abs);
  const minFloat = (abs - degrees) * 60;
  let minutes = Math.floor(minFloat);
  let seconds = Number(((minFloat - minutes) * 60).toFixed(2));
  if (seconds >= 60) {
    seconds = 0;
    minutes += 1;
  }
  if (minutes >= 60) {
    minutes = 0;
    degrees += 1;
  }
  return { degrees, minutes, seconds, hemisphere };
}

export function parseLatLon(input) {
  if (input && typeof input === 'object') {
    if (typeof input.lat === 'number' && typeof input.lon === 'number') {
      return {
        latDecimal: Number(input.lat.toFixed(6)),
        lonDecimal: Number(input.lon.toFixed(6)),
        latitude: decimalToDMS(input.lat, true),
        longitude: decimalToDMS(input.lon, false)
      };
    }
    if (input.latitude && input.longitude) {
      const latDecimal = dmsToDecimal({
        degrees: input.latitude.degrees,
        minutes: input.latitude.minutes,
        seconds: input.latitude.seconds,
        hemisphere: input.latitude.NS || input.latitude.hemisphere
      });
      const lonDecimal = dmsToDecimal({
        degrees: input.longitude.degrees,
        minutes: input.longitude.minutes,
        seconds: input.longitude.seconds,
        hemisphere: input.longitude.EW || input.longitude.hemisphere
      });
      return {
        latDecimal,
        lonDecimal,
        latitude: decimalToDMS(latDecimal, true),
        longitude: decimalToDMS(lonDecimal, false)
      };
    }
  }

  const raw = String(input || '').trim();
  if (!raw) throw new Error('Lat/Lon input is empty.');

  // Try decimal pair: "51.0451, -114.0717" or "51.0451N 114.0717W"
  const decRe = /^([+-]?\d{1,2}(?:\.\d+)?)\s*([NS])?\s*[,;\/\s]+\s*([+-]?\d{1,3}(?:\.\d+)?)\s*([EW])?$/i;
  const dm = raw.match(decRe);
  if (dm) {
    let lat = Number(dm[1]);
    let lon = Number(dm[3]);
    if (dm[2] && dm[2].toUpperCase() === 'S') lat = -Math.abs(lat);
    if (dm[4] && dm[4].toUpperCase() === 'W') lon = -Math.abs(lon);
    return {
      latDecimal: Number(lat.toFixed(6)),
      lonDecimal: Number(lon.toFixed(6)),
      latitude: decimalToDMS(lat, true),
      longitude: decimalToDMS(lon, false)
    };
  }

  // Try DMS pair: 51° 02' 42.5" N, 114° 04' 18.2" W
  const dmsRe = /(\d{1,2})\s*[°dD:\s]\s*(\d{1,2})\s*['mM:\s]\s*(\d{1,2}(?:\.\d+)?)\s*["sS]?\s*([NS])\s*[,;\/\s]+\s*(\d{1,3})\s*[°dD:\s]\s*(\d{1,2})\s*['mM:\s]\s*(\d{1,2}(?:\.\d+)?)\s*["sS]?\s*([EW])/i;
  const m = raw.match(dmsRe);
  if (!m) {
    throw new Error(`Unable to parse Lat/Lon: "${input}". Expected decimal ("51.0451, -114.0717") or DMS ("51° 02' 42.5\\" N, 114° 04' 18.2\\" W").`);
  }
  const latitude = { degrees: Number(m[1]), minutes: Number(m[2]), seconds: Number(m[3]), hemisphere: m[4].toUpperCase() };
  const longitude = { degrees: Number(m[5]), minutes: Number(m[6]), seconds: Number(m[7]), hemisphere: m[8].toUpperCase() };
  return {
    latDecimal: dmsToDecimal(latitude),
    lonDecimal: dmsToDecimal(longitude),
    latitude,
    longitude
  };
}

export function validateLatLon(input) {
  try {
    const parsed = parseLatLon(input);
    return {
      valid: true,
      errors: [],
      normalized: parsed,
      formattedDMS: formatLatLon(parsed, 'dms'),
      formattedDecimal: formatLatLon(parsed, 'decimal')
    };
  } catch (err) {
    return { valid: false, errors: [err.message], normalized: null };
  }
}

export function formatLatLon(parsed, style = 'dms') {
  if (style === 'decimal') {
    return `${parsed.latDecimal.toFixed(6)}, ${parsed.lonDecimal.toFixed(6)}`;
  }
  const lat = parsed.latitude;
  const lon = parsed.longitude;
  return `${lat.degrees}° ${String(lat.minutes).padStart(2, '0')}' ${lat.seconds.toFixed(2)}" ${lat.hemisphere}, ${lon.degrees}° ${String(lon.minutes).padStart(2, '0')}' ${lon.seconds.toFixed(2)}" ${lon.hemisphere}`;
}
