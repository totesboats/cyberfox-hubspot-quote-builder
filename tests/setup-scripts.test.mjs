import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../scripts/tag-products.mjs';
import { normalizeTemplates, suggestTemplate } from '../shared/pricing.mjs';

const P = (name, sku, folder, freq = 'monthly') => ({ name, hs_sku: sku, hs_folder: `${folder} (auto_generated_x)`, recurringbillingfrequency: freq });

test('classify: AutoElevate commit, additional, enterprise annual, month-to-month', () => {
  assert.deepEqual(classify(P('AutoElevate 1000 Agent Plan 2026', 'Standard-AE-1000-Agent-Commit-2026', 'AutoElevate - Standard 2026')).tags, {
    qb_family: 'autoelevate', qb_edition: 'standard', qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '1000',
  });
  const add = classify(P('AutoElevate 100 Agent Plan Additional Agents Enterprise Annual Advanced 2026', 'Advanced-AE-100-Agent-Commit-Annual-Additional-Agents-E+2026', 'AutoElevate - Advanced 2026', 'annually')).tags;
  assert.equal(add.qb_component, 'additional');
  assert.equal(add.qb_segment, 'ENT');
  assert.equal(add.qb_billing, 'annual');
  assert.equal(add.qb_edition, 'advanced');
  assert.equal(classify(P('AutoElevate 100 Agent Plan Month-to-Month 2026', 'M2M-Standard-AE-100-Agent-Commit-2026', 'AutoElevate - Standard 2026')).tags.qb_billing, 'm2m');
});

test('classify: skips one-offs, legacy packs in PB6, and products outside builder folders', () => {
  assert.equal(classify(P('AutoElevate 250 Agent Plan Annual Advanced 2026', 'Advanced-AE-250-Agent-Annual-Commit-2026-1off', 'AutoElevate - Advanced 2026')).status, 'skip');
  assert.equal(classify(P('Password Boss 500 User Pack', 'PB-500-User-Pack', 'Password Boss 6')).status, 'skip');
  assert.equal(classify(P('MSP Gold - 400 Users', 'MSP-012-400', 'PasswordBoss')), null);
});

test('classify: permanent no-year AutoElevate folders (2027 catalogue) tag catalogue SKUs and skip legacy plans', () => {
  assert.deepEqual(classify(P('AutoElevate 25 Agent Plan Enterprise Month-to-Month Advanced', 'M2M-Advanced-AE-25-Agent-Commit-Monthly-E', 'AutoElevate - Advanced')).tags, {
    qb_family: 'autoelevate', qb_edition: 'advanced', qb_component: 'base', qb_segment: 'ENT', qb_billing: 'm2m', qb_tier: '25',
  });
  assert.equal(classify(P('AutoElevate 10000 Agent Plan', 'Standard-AE-10000-Agent-Commit', 'AutoElevate - Standard')).tags.qb_tier, '10000');
  // Custom plans (Lyra etc.) live in One-Off SKUs, which the tagger never touches.
  assert.equal(classify(P('AutoElevate 1000 Agent Plan Monthly Lyra', 'Advanced-AE-1000-Agent-Commit-Monthly-Lyra', 'One-Off SKUs')), null);
});

test('classify: Timus folder (2027) tags SASE Endpoint Plans by segment and billing, and ENC', () => {
  assert.deepEqual(classify(P('Timus SASE 250 Endpoint Plan', 'Timus-SASE-250-Endpoint-Commit', 'Timus')).tags, {
    qb_family: 'timus', qb_edition: 'advanced', qb_component: 'base', qb_tier: '250', qb_segment: 'MSP', qb_billing: 'monthly',
  });
  const ann = classify(P('Timus SASE 50 Endpoint Plan Additional Endpoints Enterprise Annual', 'Timus-SASE-50-Endpoint-Commit-Annual-Additional-Devices-E+', 'Timus', 'annually')).tags;
  assert.deepEqual([ann.qb_component, ann.qb_segment, ann.qb_billing, ann.qb_tier], ['additional', 'ENT', 'annual', '50']);
  assert.equal(classify(P('Timus SASE 100 Endpoint Plan Enterprise Monthly', 'Timus-SASE-100-Endpoint-Commit-Monthly-E', 'Timus')).tags.qb_billing, 'monthly');
  assert.equal(classify(P('Timus ENC 250 Endpoint Plan', 'Timus-ENC-250-Endpoint-Commit', 'Timus')).tags.qb_tier, '250');
});

test('classify: Timus minimum and SATGAT', () => {
  const min = classify(P('Timus SASE - Monthly Minimum', 'Timus SASE - Monthly Minimum', 'Timus - Advanced 2026'));
  assert.equal(min.tags.qb_component, 'minimum');
  const sat = classify(P('Timus SASE - SATGAT II', 'Timus SASE - SATGAT II', 'Timus - Advanced 2026'));
  assert.equal(sat.tags.qb_component, 'satgat');
  assert.equal(sat.tags.qb_tier, '500');
});

test('classify: Timus Endpoint Network Control plans and additional endpoints (MSP and Enterprise SKUs)', () => {
  assert.deepEqual(classify(P('Timus ENC 250 Endpoint Plan', 'Timus-ENC-250-Endpoint-Commit', 'Timus - Advanced 2026')).tags, {
    qb_family: 'timus', qb_edition: 'advanced', qb_component: 'base', qb_tier: '250', qb_segment: 'MSP', qb_billing: 'monthly',
  });
  const add = classify(P('Timus ENC 5000 Endpoint Plan Additional Endpoints', 'Timus-ENC-5000-Endpoint-Commit-Additional-Endpoints+', 'Timus - Advanced 2026'));
  assert.deepEqual([add.status, add.tags.qb_component, add.tags.qb_tier, add.tags.qb_segment], ['ok', 'additional', '5000', 'MSP']);
  const ent = classify(P('Timus ENC 100 Endpoint Plan Additional Endpoints Enterprise Monthly', 'Timus-ENC-100-Endpoint-Commit-Monthly-Additional-Devices-E+', 'Timus - Advanced 2026')).tags;
  assert.deepEqual([ent.qb_component, ent.qb_segment, ent.qb_tier], ['additional', 'ENT', '100']);
  assert.equal(classify(P('Timus ENC 100 Endpoint Plan Enterprise Monthly', 'Timus-ENC-100-Endpoint-Commit-Monthly-E', 'Timus - Advanced 2026')).tags.qb_segment, 'ENT');
});

test('templates: CPQ first, hidden one-offs, suggestion by product', () => {
  const t = normalizeTemplates([
    { id: '1', properties: { hs_name: 'AutoElevate', hs_type: 'customizable_quote_template' } },
    { id: '2', properties: { hs_name: 'AutoElevate', hs_type: 'cpq_template' } },
    { id: '3', properties: { hs_name: 'Password Manager / DNS', hs_type: 'cpq_template' } },
    { id: '4', properties: { hs_name: 'Timus SASE - Example Partner ONE OFF', hs_type: 'customizable_quote_template' } },
    { id: '5', properties: { hs_name: 'Clone of Timus SASE', hs_type: 'cpq_template' } },
    { id: '6', properties: { hs_name: 'Timus SASE', hs_type: 'cpq_template' } },
  ]);
  assert.deepEqual(t.map((x) => x.id), ['2', '3', '6', '1']);
  assert.equal(suggestTemplate(t, ['autoelevate']).id, '2');
  assert.equal(suggestTemplate(t, ['password', 'dns']).id, '3');
  assert.equal(suggestTemplate(t, ['dns']).id, '3');
  assert.equal(suggestTemplate(t, []), null);
});

test('price book change: new folders tagged, last year untagged, untouched products ignored', async () => {
  const { planTagging, PRICE_BOOK } = await import('../scripts/tag-products.mjs');
  const next = String(Number(PRICE_BOOK) + 1);
  const prod = (id, name, sku, folder, qb_family) => ({ id, properties: { name, hs_sku: sku, hs_folder: folder, qb_family } });
  const rows = planTagging([
    prod('1', `AutoElevate 250 Agent Plan ${PRICE_BOOK}`, 'Standard-AE-250', `AutoElevate - Standard ${PRICE_BOOK}`, 'autoelevate'),
    prod('2', `AutoElevate 250 Agent Plan ${next}`, 'Standard-AE-250-next', `AutoElevate - Standard ${next}`, 'autoelevate'),
    prod('3', 'Old SKU', 'OLD', 'AutoElevate - Standard 2025', ''),
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [['1', 'ok'], ['2', 'untag']]);
  assert.equal(rows[1].qb_family, '');
});

test('classify: MSP Optimize365 per-tenant plans, Optimize TDR, retired Oct 2026 tenant/TDR SKUs', () => {
  const t = (name, sku = name, freq = 'monthly') => classify(P(name, sku, 'Optimize365', freq));
  assert.deepEqual(t('Optimize365 25 Tenant Plan', 'Optimize365-25-Tenant-Commit-Monthly').tags, { qb_family: 'optimize365', qb_edition: 'tenant', qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '25' });
  assert.deepEqual(t('Optimize365 500 Tenant Plan Additional Tenants', 'Optimize365-500-Tenant-Commit-Monthly-Additional-Tenant').tags, { qb_family: 'optimize365', qb_edition: 'tenant', qb_component: 'additional', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '500' });
  // The 250 Additional Tenants product has no billing frequency in HubSpot: still monthly.
  assert.equal(t('Optimize365 250 Tenant Plan Additional Tenants', 'Optimize365-250-Tenant-Commit-Monthly-Additional-Tenant', undefined).tags.qb_billing, 'monthly');
  assert.deepEqual(t('Optimize TDR').tags, { qb_family: 'optimize365', qb_edition: 'tdr', qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '1' });
  for (const old of ['Optimize365 – Tenant Base', 'Optimize365 – Additional Tenant', 'TDR – User Base', 'TDR – Additional User']) {
    const c = t(old);
    assert.equal(c.status, 'untag', old);
    assert.equal(c.tags.qb_family, '', old);
  }
  // The reactivated MSP per-user SKUs and Enterprise are unchanged: per-user tiers.
  const msp = t('Optimize365 250 User Plan', 'Optimize365-250-User-Commit').tags;
  assert.deepEqual([msp.qb_segment, msp.qb_tier, msp.qb_edition], ['MSP', '250', 'standard']);
  const ent = t('Optimize365 100 User Plan Enterprise Monthly', 'Optimize365-100-User-Commit-Monthly-E').tags;
  assert.deepEqual([ent.qb_segment, ent.qb_tier, ent.qb_edition], ['ENT', '100', 'standard']);
});

test('classify: partner products (Dec 2026)', () => {
  const D = (name, folder, description = '') => Object.assign(P(name, name, folder), { description });
  assert.deepEqual(classify(D('Verification Plus MSP', 'MSP Process', '5 Technicians')).tags, {
    qb_family: 'mspprocess', qb_edition: 'standard', qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '5',
  });
  const add = classify(D('Verification Plus Additional Technicians ENT Month-to-Month', 'MSP Process')).tags;
  assert.deepEqual([add.qb_component, add.qb_segment, add.qb_billing, add.qb_tier], ['additional', 'ENT', 'm2m', '5']);
  assert.equal(classify(D('Verification Plus Additional Technicians', 'MSP Process')).status, 'skip');
  const bp = classify(D('Response Bundle Non-Pooled 250 Endpoints', 'BlackPoint')).tags;
  assert.deepEqual([bp.qb_family, bp.qb_edition, bp.qb_tier, bp.qb_billing], ['blackpoint', 'response', '250', 'monthly']);
  assert.equal(classify(D('MDR Essentials 250 Endpoints', 'BlackPoint')).tags.qb_edition, 'mdr');
  assert.equal(classify(D('CR Essentials 250 Endpoints', 'BlackPoint')).tags.qb_edition, 'cr');
  assert.equal(classify(D('MDR Essentials No Commit Endpoints', 'BlackPoint')).status, 'skip');
  const armor = classify(D('Armor', 'ThreatMate'));
  assert.equal(armor.status, 'ok');
  assert.deepEqual([armor.tags.qb_family, armor.tags.qb_tier, armor.tags.qb_component], ['threatmate', '1', 'base']);
});
