import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as P from '../shared/pricing.mjs';

const require = createRequire(import.meta.url);

// Fixture: a slice of the 2026 product library, tagged the way scripts/tag-products.mjs tags it.
let nextId = 1000;
const prod = (sku, price, family, edition, segment, billing, tier, component = 'base') => ({
  id: String(nextId++),
  properties: { name: sku.replace(/-/g, ' '), hs_sku: sku, hs_price_usd: String(price), qb_family: family, qb_edition: edition, qb_segment: segment, qb_billing: billing, qb_tier: tier == null ? '' : String(tier), qb_component: component },
});
const RECORDS = [
  prod('Standard-AE-250-Agent-Commit-2026', 337.5, 'autoelevate', 'standard', 'MSP', 'monthly', 250),
  prod('Standard-AE-250-Agent-Commit-Additional-Agents+2026', 1.35, 'autoelevate', 'standard', 'MSP', 'monthly', 250, 'additional'),
  prod('Standard-AE-1000-Agent-Commit-2026', 1050, 'autoelevate', 'standard', 'MSP', 'monthly', 1000),
  prod('Standard-AE-1000-Agent-Commit-Additional-Agents+2026', 1.05, 'autoelevate', 'standard', 'MSP', 'monthly', 1000, 'additional'),
  prod('Standard-AE-1500-Agent-Commit-2026', 1470, 'autoelevate', 'standard', 'MSP', 'monthly', 1500),
  prod('Standard-AE-1500-Agent-Commit-Additional-Agents+2026', 0.98, 'autoelevate', 'standard', 'MSP', 'monthly', 1500, 'additional'),
  prod('Standard-AE-500-Agent-Annual-Commit-E-2026', 10320, 'autoelevate', 'standard', 'ENT', 'annual', 500),
  prod('Standard-AE-500-Agent-Annual-Commit-Additional-Agents-E+2026', 20.64, 'autoelevate', 'standard', 'ENT', 'annual', 500, 'additional'),
  prod('PB-25-User-Pack-2026', 99, 'password', 'pack', 'MSP', 'monthly', 25),
  prod('PB-100-User-Pack-2026', 150, 'password', 'pack', 'MSP', 'monthly', 100),
  prod('PB-500-User-Pack-2026', 379, 'password', 'pack', 'MSP', 'monthly', 500),
  prod('PB-100-User-Commit', 180, 'password', 'commit', 'MSP', 'monthly', 100),
  prod('PB-100-User-Commit-Additional', 1.8, 'password', 'commit', 'MSP', 'monthly', 100, 'additional'),
  prod('DNS-500-Device-Commit-2026', 300, 'dns', 'standard', 'MSP', 'monthly', 500),
  prod('DNS-500-Device-Commit-Additional-Devices+2026', 0.6, 'dns', 'standard', 'MSP', 'monthly', 500, 'additional'),
  prod('Timus SASE - Monthly Minimum', 250, 'timus', 'advanced', 'MSP', 'monthly', null, 'minimum'),
  prod('Timus SASE - SATGAT', 250, 'timus', 'advanced', 'MSP', 'monthly', 250, 'satgat'),
  prod('Timus SASE - SATGAT III', 1000, 'timus', 'advanced', 'MSP', 'monthly', 1000, 'satgat'),
  // Timus Endpoint Network Control (MSP only): plans + Additional Endpoints.
  prod('Timus-ENC-100-Endpoint-Commit', 250, 'timus', 'advanced', 'MSP', 'monthly', 100),
  prod('Timus-ENC-100-Endpoint-Commit-Additional-Endpoints+', 5, 'timus', 'advanced', 'MSP', 'monthly', 100, 'additional'),
  prod('Timus-ENC-250-Endpoint-Commit', 400, 'timus', 'advanced', 'MSP', 'monthly', 250),
  prod('Timus-ENC-250-Endpoint-Commit-Additional-Endpoints+', 4, 'timus', 'advanced', 'MSP', 'monthly', 250, 'additional'),
  prod('Timus-ENC-500-Endpoint-Commit', 875, 'timus', 'advanced', 'MSP', 'monthly', 500),
  prod('Timus-ENC-500-Endpoint-Commit-Additional-Endpoints+', 3.5, 'timus', 'advanced', 'MSP', 'monthly', 500, 'additional'),
];
const CATALOG = P.indexCatalog(RECORDS);
const MSP = { segment: 'MSP', billing: 'monthly', agreementLength: '15 Months', salesTeam: 'MSP', templateType: 'CPQ_QUOTE' };
const ae = (over = {}) => Object.assign({ uid: 1, family: 'autoelevate', edition: 'standard', quantity: 1250, discountPct: 10, ramp: true }, over);

test('catalog indexes tiers and Timus SKUs with no issues', () => {
  assert.deepEqual(CATALOG.issues, []);
  assert.ok(CATALOG.tiers['autoelevate|standard|MSP|monthly'][1000].additional);
  assert.equal(CATALOG.timus.minimum.sku, 'Timus SASE - Monthly Minimum');
  assert.equal(CATALOG.timus.satgat[1000].sku, 'Timus SASE - SATGAT III');
  assert.equal(CATALOG.timus.enc.MSP.monthly[250].base.sku, 'Timus-ENC-250-Endpoint-Commit');
  assert.equal(CATALOG.timus.enc.MSP.monthly[250].additional.sku, 'Timus-ENC-250-Endpoint-Commit-Additional-Endpoints+');
  assert.equal(CATALOG.timus.enc.ENT, undefined);
});

test('catalog reports duplicate SKUs for the same slot', () => {
  const dup = P.indexCatalog(RECORDS.concat([prod('PB-500-User-Pack', 239, 'password', 'pack', 'MSP', 'monthly', 500)]));
  assert.equal(dup.issues.length, 1);
  assert.match(dup.issues[0], /Two base SKUs/);
});

test('default tier: 1,250 agents = 1,000 commit + 250 additional', () => {
  const r = P.priceProduct(ae(), MSP, CATALOG);
  assert.equal(r.error, '');
  assert.equal(r.chosenTier, 1000);
  assert.equal(r.lines.length, 2);
  assert.equal(r.lines[1].quantity, 250);
  assert.equal(r.lines[0].gross + r.lines[1].gross, 1312.5);
  assert.equal(r.lines[0].net + r.lines[1].net, 1181.25);
});

test('warns when the rep forces a pricier tier', () => {
  const r = P.priceProduct(ae({ tier: 1500 }), MSP, CATALOG);
  assert.equal(r.chosenTier, 1500);
  assert.equal(r.lines.length, 1);
  assert.equal(r.hintLevel, 'warning');
  assert.match(r.hint, /\$157\.50\/mo less/);
});

test('default is the highest tier at or below the count, even when the next tier lists less (900 agents)', () => {
  // Live 2026 MSP prices: 750 tier $877.50 + $1.17/agent; 1,000 tier $1,050.
  const cat = P.indexCatalog([
    prod('Standard-AE-750-Agent-Commit-2026', 877.5, 'autoelevate', 'standard', 'MSP', 'monthly', 750),
    prod('Standard-AE-750-Agent-Commit-Additional-Agents+2026', 1.17, 'autoelevate', 'standard', 'MSP', 'monthly', 750, 'additional'),
    prod('Standard-AE-1000-Agent-Commit-2026', 1050, 'autoelevate', 'standard', 'MSP', 'monthly', 1000),
    prod('Standard-AE-1000-Agent-Commit-Additional-Agents+2026', 1.05, 'autoelevate', 'standard', 'MSP', 'monthly', 1000, 'additional'),
  ]);
  const r = P.priceProduct(ae({ quantity: 900, discountPct: 0 }), MSP, cat);
  assert.equal(r.chosenTier, 750);
  assert.equal(r.cheapestTier, 1000);
  assert.deepEqual(r.lines.map((l) => [l.sku, l.quantity]), [['Standard-AE-750-Agent-Commit-2026', 1], ['Standard-AE-750-Agent-Commit-Additional-Agents+2026', 150]]);
  assert.equal(r.hintLevel, 'info');
  assert.match(r.hint, /1,000 tier lists \$3\.00\/mo less/);
  assert.match(r.tierOptions.find((o) => o.value === '1000').label, /lowest price/);
  // The rep can still round up to 1,000; that's cheaper, so it's an info note, not a warning.
  const up = P.priceProduct(ae({ quantity: 900, discountPct: 0, tier: 1000 }), MSP, cat);
  assert.equal(up.chosenTier, 1000);
  assert.equal(up.lines.length, 1);
  assert.equal(up.hintLevel, 'info');
  assert.match(up.hint, /rounded up from the default 750 tier/);
  // Below the smallest tier: the smallest tier, no overage.
  const small = P.priceProduct(ae({ quantity: 600, discountPct: 0 }), MSP, cat);
  assert.equal(small.chosenTier, 750);
  assert.equal(small.lines.length, 1);
  // Exactly on a tier: that tier.
  assert.equal(P.priceProduct(ae({ quantity: 1000, discountPct: 0 }), MSP, cat).chosenTier, 1000);
});

test('pack SKUs buy enough packs: 300 users = one 500-user pack', () => {
  const r = P.priceProduct({ uid: 2, family: 'password', edition: 'pack', quantity: 300, discountPct: 0 }, MSP, CATALOG);
  assert.equal(r.chosenTier, 500);
  assert.equal(r.lines[0].quantity, 1);
  assert.equal(r.lines[0].net, 379);
});

test('missing segment/billing combination is a blocking error', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { billing: 'annual' }), [ae()], {}, CATALOG);
  assert.equal(q.lines.length, 0);
  assert.equal(q.blocking.length, 1);
  assert.match(q.blocking[0].error, /No MSP annual/);
});

test('enterprise annual SKUs are valued per month', () => {
  const r = P.priceProduct(ae({ quantity: 500, discountPct: 0 }), Object.assign({}, MSP, { segment: 'ENT', billing: 'annual' }), CATALOG);
  assert.equal(r.annual, true);
  assert.equal(r.lines[0].mrr, 860);
});

test('3-month free ramp: RAMP lines, totals and approval', () => {
  const q = P.buildQuote(MSP, [ae()], { enabled: true, months: 3, mode: 'free' }, CATALOG);
  assert.equal(q.lines.length, 4);
  const rampLines = q.lines.filter((l) => l.ramp);
  assert.equal(rampLines.length, 2);
  assert.ok(rampLines.every((l) => l.discountPct === 100 && l.net === 0 && l.termMonths === 3 && l.name.startsWith('RAMP ')));
  assert.ok(q.lines.filter((l) => !l.ramp).every((l) => l.startMonth === 4 && l.termMonths === 12));
  assert.deepEqual(q.lines.map((l) => l.position), [1, 2, 3, 4]);
  assert.equal(q.totals.mrr, 1181.25);
  assert.equal(q.totals.firstYear, 10631.25);
  assert.equal(q.totals.tcv, 14175);
  assert.equal(q.totals.contractMonths, 15);
  // Dec 22 2026, AutoElevate: up to 2 months / 10% pre-approved, 3–5 months / 11–30% sales manager, above that Ops only.
  assert.equal(q.approval.level, 'manager');
  assert.match(q.approval.approver, /Tina Harvey/);
  assert.deepEqual(q.approval.reasons, ['3-month ramp on AutoElevate (sales manager)']); // the 10% discount is pre-approved
  const q4 = P.buildQuote(Object.assign({}, MSP, { agreementLength: '16 Months' }), [ae({ discountPct: 0 })], { enabled: true, months: 4, mode: 'free' }, CATALOG);
  assert.deepEqual(q4.approval.reasons, ['4-month ramp on AutoElevate (sales manager)']);
  assert.equal(q4.approval.level, 'manager');
  const q5 = P.buildQuote(Object.assign({}, MSP, { agreementLength: '17 Months' }), [ae({ discountPct: 0 })], { enabled: true, months: 5, mode: 'free' }, CATALOG);
  assert.deepEqual(q5.approval.reasons, ['5-month ramp on AutoElevate (sales manager)']);
  assert.equal(q5.approval.level, 'manager');
  const q6 = P.buildQuote(Object.assign({}, MSP, { agreementLength: '18 Months' }), [ae({ discountPct: 0 })], { enabled: true, months: 6, mode: 'free' }, CATALOG);
  assert.deepEqual(q6.approval.reasons, ['6-month ramp on AutoElevate (Ops only)']);
  assert.equal(q6.approval.level, 'ops');
  assert.equal(q6.approval.approver, 'Operations (Ops only)');
});

test('percent ramp uses the ramp discount, not the plan discount', () => {
  const q = P.buildQuote(MSP, [ae()], { enabled: true, months: 2, mode: 'percent', percent: 50 }, CATALOG);
  const r = q.lines.find((l) => l.ramp && l.kind === 'base');
  assert.equal(r.discountPct, 50);
  assert.equal(r.net, 525);
  assert.equal(q.approval.level, 'none'); // AutoElevate: a 2-month ramp and a 10% discount are both pre-approved
});

test('approval tiers per product (Dec 22 2026): pre-approved, sales manager, Ops only; the highest wins', () => {
  const lvl = (family, discountPct, rampMonths = 0) => P.evaluateApproval({ items: [{ family, discountPct, rampMonths }], salesTeam: 'MSP' }).level;
  // DNS Filtering: any discount or ramp is Ops only.
  assert.deepEqual([lvl('dns', 0), lvl('dns', 1), lvl('dns', 0, 1)], ['none', 'ops', 'ops']);
  // Password Manager: a 1–2 month ramp is the sales manager, longer is Ops; any discount is Ops, ramp or not.
  assert.deepEqual([lvl('password', 0), lvl('password', 0, 1), lvl('password', 0, 2), lvl('password', 0, 3), lvl('password', 5), lvl('password', 5, 1)], ['none', 'manager', 'manager', 'ops', 'ops', 'ops']);
  // Optimize365: a 1-month ramp is pre-approved, 2–5 months the sales manager; 1–30% the sales manager, over 30% Ops.
  assert.deepEqual([lvl('optimize365', 0, 1), lvl('optimize365', 0, 2), lvl('optimize365', 0, 5), lvl('optimize365', 1), lvl('optimize365', 30), lvl('optimize365', 31)], ['none', 'manager', 'manager', 'manager', 'manager', 'ops']);
  // AutoElevate: up to 2 months and up to 10% pre-approved; 3–5 months or 11–30% the sales manager; above that Ops.
  assert.deepEqual([lvl('autoelevate', 10, 2), lvl('autoelevate', 11), lvl('autoelevate', 30, 5), lvl('autoelevate', 31), lvl('autoelevate', 0, 3), lvl('autoelevate', 0, 6)], ['none', 'manager', 'manager', 'ops', 'manager', 'ops']);
  // Everything else (Timus, MSP Process, Blackpoint, ThreatMate, one-offs): any discount or ramp, Ops over 50% / 5 months.
  for (const f of ['timus', 'mspprocess', 'blackpoint', 'threatmate', 'oneoff', null]) {
    assert.deepEqual([lvl(f, 0), lvl(f, 1), lvl(f, 50, 5), lvl(f, 51), lvl(f, 0, 6)], ['none', 'manager', 'manager', 'ops', 'ops'], String(f));
  }
  // Whole percents, rounded like HubSpot's Approval Discount %: 10.4% on AutoElevate is pre-approved, 10.5% isn't.
  assert.deepEqual([lvl('autoelevate', 10.4), lvl('autoelevate', 10.5)], ['none', 'manager']);
  // Per product on the quote, and the highest wins: a pre-approved AutoElevate discount next to a DNS ramp is Ops only.
  const mixed = P.evaluateApproval({ items: [{ family: 'autoelevate', label: 'AutoElevate', discountPct: 10 }, { family: 'dns', label: 'DNS Filtering', rampMonths: 2 }], salesTeam: 'MSP' });
  assert.deepEqual([mixed.level, mixed.reasons, mixed.approver], ['ops', ['2-month ramp on DNS Filtering (Ops only)'], 'Operations (Ops only)']);
  const mgr = P.evaluateApproval({ items: [{ family: 'optimize365', label: 'Optimize365', discountPct: 20 }], salesTeam: 'ENT' });
  assert.deepEqual([mgr.level, mgr.approver, mgr.reasons], ['manager', 'Adam Friedman (ENT Sales Manager)', ['20% discount on Optimize365 (sales manager)']]);
  // Through buildQuote: AutoElevate 35% is Ops only, 25% is the sales manager.
  const q = (o) => P.buildQuote(MSP, [ae(Object.assign({ ramp: false }, o))], {}, CATALOG).approval;
  assert.deepEqual([q({ discountPct: 0 }).required, q({ discountPct: 0 }).level], [false, 'none']);
  assert.equal(q({ discountPct: 25 }).level, 'manager');
  assert.equal(q({ discountPct: 35 }).level, 'ops');
  // The older single-item form still works (defaults to the general limits).
  assert.equal(P.evaluateApproval({ maxDiscountPct: 10, rampMonths: 6, salesTeam: 'MSP' }).level, 'ops');
});

test('legacy templates flag approvals as manual', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { templateType: 'CUSTOMIZABLE_QUOTE_TEMPLATE' }), [ae({ discountPct: 40 })], {}, CATALOG);
  assert.equal(q.approval.manual, true);
});

test('approver falls back to Operations for unknown teams', () => {
  assert.equal(P.evaluateApproval({ maxDiscountPct: 20, rampMonths: 0, salesTeam: 'Events' }).approver, 'Operations team');
});

const timus = (o = {}) => Object.assign({ uid: 3, family: 'timus', quantity: 150, gateways: 2, discountPct: 0, agreement: 'standard', minimum: 1000, userRate: 4.55, gatewayRate: 50 }, o);

test('Timus: Monthly Minimum line at the minimum the rep sets; no users/gateways usage estimate', () => {
  const r = P.priceProduct(timus(), MSP, CATALOG);
  assert.equal(r.error, '');
  assert.equal(r.lines[0].unitPrice, 1000);
  assert.equal(r.lines[0].sku, 'Timus SASE - Monthly Minimum');
  assert.equal(r.lines[0].name, `${CATALOG.timus.minimum.name} - $1,000`);
  assert.equal(r.timus.usage, undefined);
  assert.equal(r.hint, '');
  const dflt = P.priceProduct(timus({ minimum: '' }), MSP, CATALOG);
  assert.equal(dflt.lines[0].unitPrice, 250); // SKU price when left blank
  assert.equal(dflt.lines[0].name, CATALOG.timus.minimum.name);
  assert.equal(dflt.hint, ''); // no usage estimate any more
  const yearly = P.priceProduct(timus(), Object.assign({}, MSP, { billing: 'annual' }), CATALOG);
  assert.deepEqual([yearly.hintLevel, /bills monthly/.test(yearly.hint)], ['warning', true]);
});

test('Timus: SATGAT tiers come from the tagged SATGAT SKUs', () => {
  const sat = P.priceProduct(timus({ agreement: 'satgat', satgatTier: 1000 }), MSP, CATALOG);
  assert.equal(sat.lines[0].sku, 'Timus SASE - SATGAT III');
  assert.equal(sat.timus.minimum, 1000);
  assert.deepEqual(sat.timus.satgatTiers, [250, 1000]);
  assert.equal(P.priceProduct(timus({ agreement: 'satgat', satgatTier: '' }), MSP, CATALOG).lines[0].sku, 'Timus SASE - SATGAT');
  assert.match(P.priceProduct(timus({ agreement: 'satgat', satgatTier: 500 }), MSP, CATALOG).error, /Pick a SATGAT tier/);
  // Any SATGAT price, like the monthly minimum: the tier's SKU at the rep's price, named with the amount.
  const custom = P.priceProduct(timus({ agreement: 'satgat', satgatTier: 250, satgatPrice: 375, minimum: '' }), MSP, CATALOG);
  assert.deepEqual([custom.error, custom.lines[0].sku, custom.lines[0].unitPrice, custom.lines[0].name], ['', 'Timus SASE - SATGAT', 375, `${CATALOG.timus.satgat[250].name} - $375`]);
  assert.equal(custom.timus.minimum, 375);
  const disc = P.priceProduct(timus({ agreement: 'satgat', satgatTier: 1000, satgatPrice: 1200, discountPct: 10 }), MSP, CATALOG);
  assert.equal(disc.lines[0].net, 1080);
  // Blank price = the SKU price, and the SKU name stays as it is.
  const blank = P.priceProduct(timus({ agreement: 'satgat', satgatTier: 1000, satgatPrice: '' }), MSP, CATALOG);
  assert.deepEqual([blank.lines[0].unitPrice, blank.lines[0].name], [1000, CATALOG.timus.satgat[1000].name]);
});

test('Timus: rep must enter the per-user and per-gateway prices', () => {
  assert.match(P.priceProduct(timus({ userRate: '' }), MSP, CATALOG).error, /Timus Price Per User/);
  assert.match(P.priceProduct(timus({ gatewayRate: '' }), MSP, CATALOG).error, /Timus Price Per Gateway/);
  assert.match(P.priceProduct(timus({ userRate: 0, gatewayRate: undefined }), MSP, CATALOG).error, /Per User and Timus Price Per Gateway/);
  assert.equal(P.priceProduct(timus({ gatewayRate: 0 }), MSP, CATALOG).error, ''); // free gateways are allowed
});

test('line item properties for ramp, plan and month-to-month lines', () => {
  const q = P.buildQuote(MSP, [ae()], { enabled: true, months: 3 }, CATALOG);
  const ramp = P.lineItemProperties(q.lines[0], { billing: 'monthly', rampMonths: 3, sessionId: 's1' });
  assert.equal(ramp.ramp, 'true');
  assert.equal(ramp.hs_recurring_billing_period, 'P3M');
  assert.equal(ramp.approval_discount, '0');
  assert.equal(ramp.approval_ramp_months, '3');
  assert.equal(ramp.qb_source, 'quote_builder');
  const plan = P.lineItemProperties(q.lines[2], { billing: 'monthly', rampMonths: 3, sessionId: 's1' });
  assert.equal(plan.approval_discount, '10');
  assert.equal(plan.hs_recurring_billing_period, 'P12M');
  assert.equal(plan.hs_billing_start_delay_months, undefined);
  const m2m = P.lineItemProperties(Object.assign({}, q.lines[2]), { billing: 'm2m', rampMonths: 0, sessionId: 's1' });
  assert.equal(m2m.hs_recurring_billing_terms, 'AUTOMATICALLY_RENEW');
  assert.equal(m2m.hs_recurring_billing_period, undefined);
});

test('auto quote name', () => {
  assert.equal(P.autoQuoteName('Northwind', [{ family: 'autoelevate' }, { family: 'dns' }, { family: 'autoelevate' }], 3), 'Northwind - AutoElevate + DNS Filtering + 3 Month Ramp');
});

test('server-side validation rejects bad payloads', () => {
  const errs = P.validateSubmission({ setup: { segment: 'X', billing: 'weekly', templateId: '', expirationDate: '10/1/2026' }, products: [{ family: 'nope', discountPct: 120, quantity: -1 }], ramp: { enabled: true, months: 9 } });
  assert.ok(errs.length >= 7, errs.join('; '));
  assert.deepEqual(P.validateSubmission({ setup: { segment: 'MSP', billing: 'monthly', agreementLength: '15 Months', templateId: '1', expirationDate: '2026-11-05' }, products: [ae()], ramp: { enabled: true, months: 3 } }), []);
  assert.match(P.validateSubmission({ setup: { segment: 'MSP', billing: 'monthly', agreementLength: 'soon', templateId: '1', expirationDate: '2026-11-05' }, products: [ae()] }).join(), /agreementLength/);
});

// ---------------------------------------------------------------------------
// Partner products (Dec 2026): MSP Process, Blackpoint, ThreatMate.
const PARTNERS = P.indexCatalog([
  prod('Verification Plus MSP', 150, 'mspprocess', 'standard', 'MSP', 'monthly', 5),
  prod('Verification Plus Additional Technicians MSP', 15, 'mspprocess', 'standard', 'MSP', 'monthly', 5, 'additional'),
  prod('Verification Plus MSP Month-to-Month', 180, 'mspprocess', 'standard', 'MSP', 'm2m', 5),
  prod('Verification Plus Additional Technicians MSP Month-to-Month', 18, 'mspprocess', 'standard', 'MSP', 'm2m', 5, 'additional'),
  prod('Verification Plus ENT', 300, 'mspprocess', 'standard', 'ENT', 'monthly', 5),
  prod('Response Bundle Non-Pooled 100 Endpoints', 800, 'blackpoint', 'response', 'MSP', 'monthly', 100),
  prod('Response Bundle Non-Pooled 250 Endpoints', 1750, 'blackpoint', 'response', 'MSP', 'monthly', 250),
  prod('MDR Essentials 250 Endpoints', 575, 'blackpoint', 'mdr', 'MSP', 'monthly', 250),
  prod('Armor', 0, 'threatmate', 'standard', 'MSP', 'monthly', 1),
].map((r) => Object.assign(r, { properties: Object.assign(r.properties, { name: r.properties.hs_sku, hs_price_usd: r.properties.hs_sku === 'Armor' ? '' : r.properties.hs_price_usd, price: r.properties.hs_sku === 'Armor' ? '0' : undefined }) })));
const ENT = Object.assign({}, MSP, { segment: 'ENT', salesTeam: 'ENT' });

test('partners: MSP Process = 5-technician plan + additional technicians', () => {
  const r = P.priceProduct({ uid: 1, family: 'mspprocess', edition: 'standard', quantity: 8, discountPct: 0 }, MSP, PARTNERS);
  assert.equal(r.error, '');
  assert.deepEqual(r.lines.map((l) => [l.sku, l.quantity, l.gross]), [['Verification Plus MSP', 1, 150], ['Verification Plus Additional Technicians MSP', 3, 45]]);
  const m2m = P.priceProduct({ uid: 1, family: 'mspprocess', edition: 'standard', quantity: 5, discountPct: 0 }, Object.assign({}, MSP, { billing: 'm2m' }), PARTNERS);
  assert.deepEqual(m2m.lines.map((l) => [l.sku, l.gross]), [['Verification Plus MSP Month-to-Month', 180]]);
});

test('partners: MSP Process never stacks plans; no additional SKU = capped at the plan', () => {
  assert.equal(P.priceProduct({ uid: 1, family: 'mspprocess', edition: 'standard', quantity: 5, discountPct: 0 }, ENT, PARTNERS).error, '');
  const r = P.priceProduct({ uid: 1, family: 'mspprocess', edition: 'standard', quantity: 7, discountPct: 0 }, ENT, PARTNERS);
  assert.match(r.error, /no additional-technician SKU for ENT annual \(billed monthly\), so it can't go above 5 technicians/);
});

test('partners: Month-to-Month quotes allow AutoElevate and MSP Process only', () => {
  const setup = Object.assign({}, MSP, { billing: 'm2m', agreementLength: '12 Months - Month-to-Month' });
  const q = P.buildQuote(setup, [
    { uid: 1, family: 'mspprocess', edition: 'standard', quantity: 5, discountPct: 0 },
    { uid: 2, family: 'blackpoint', edition: 'response', quantity: 100, discountPct: 0 },
  ], null, PARTNERS);
  assert.equal(q.rows[0].usable, true);
  assert.match(q.rows[1].priced.error, /only AutoElevate and MSP Process have Month-to-Month SKUs/);
});

test('partners: Blackpoint packages serve MSP and Enterprise; more endpoints = more packages', () => {
  const msp = P.priceProduct({ uid: 1, family: 'blackpoint', edition: 'response', quantity: 250, discountPct: 0 }, MSP, PARTNERS);
  assert.deepEqual(msp.lines.map((l) => [l.sku, l.quantity, l.gross]), [['Response Bundle Non-Pooled 250 Endpoints', 1, 1750]]);
  const ent = P.priceProduct({ uid: 1, family: 'blackpoint', edition: 'mdr', quantity: 300, discountPct: 0 }, ENT, PARTNERS);
  assert.deepEqual(ent.lines.map((l) => [l.sku, l.quantity, l.gross]), [['MDR Essentials 250 Endpoints', 2, 1150]]);
  assert.match(P.priceProduct({ uid: 1, family: 'blackpoint', edition: 'cr', quantity: 250, discountPct: 0 }, MSP, PARTNERS).error, /No MSP annual \(billed monthly\) SKUs exist for Blackpoint cr essentials/);
});

test('partners: ThreatMate Armor is one flat line at the band price, named with the count', () => {
  const r = P.priceProduct({ uid: 1, family: 'threatmate', edition: 'standard', quantity: 2000, discountPct: 10 }, ENT, PARTNERS);
  assert.equal(r.error, '');
  assert.equal(r.lines.length, 1);
  const l = r.lines[0];
  assert.deepEqual([l.name, l.quantity, l.unitPrice, l.gross, l.net, l.flatPrice], ['Armor (2,000 assets)', 1, 899, 899, 809.1, true]);
  assert.match(r.hint, /1,501–2,500 assets band, \$899\.00\/mo flat/);
  // Band edges and the open top band.
  assert.equal(P.bandFor('threatmate', 1500).price, 799);
  assert.equal(P.bandFor('threatmate', 1501).price, 899);
  assert.equal(P.bandFor('threatmate', 50000).price, 3599);
  assert.equal(P.bandFor('threatmate', 0), null);
  // Round up to a bigger band; a smaller band than the count isn't offered.
  const up = P.priceProduct({ uid: 1, family: 'threatmate', edition: 'standard', quantity: 2000, tier: 2501, discountPct: 0 }, MSP, PARTNERS);
  assert.equal(up.lines[0].unitPrice, 1199);
  assert.equal(up.tierOptions[0].value, '1501');
  const down = P.priceProduct({ uid: 1, family: 'threatmate', edition: 'standard', quantity: 2000, tier: 1, discountPct: 0 }, MSP, PARTNERS);
  assert.equal(down.lines[0].unitPrice, 899);
  // Written as a flat-priced line so HubSpot doesn't re-price it from the product's tiers.
  const props = P.lineItemProperties(Object.assign({}, l, { position: 1, termMonths: 12 }), { billing: 'monthly', rampMonths: 0, sessionId: 's', currency: 'USD' });
  assert.deepEqual([props.hs_pricing_model, props.quantity, props.price, props.qb_family], ['flat', '1', '899', undefined]);
  // Non-USD deals can't quote it until bands in that currency exist.
  assert.match(P.priceProduct({ uid: 1, family: 'threatmate', edition: 'standard', quantity: 10, discountPct: 0 }, MSP, Object.assign({}, PARTNERS, { currency: 'CAD' })).error, /only set in USD/);
  assert.equal(P.priceProduct({ uid: 1, family: 'threatmate', edition: 'standard', quantity: 10, discountPct: 0 }, Object.assign({}, MSP, { billing: 'm2m' }), PARTNERS).error.includes('No MSP month-to-month SKU'), true);
});

test('partners: quote name and approval label', () => {
  assert.equal(P.autoQuoteName('Acme', [{ family: 'threatmate' }, { family: 'mspprocess' }], 0), 'Acme - ThreatMate + MSP Process');
  const q = P.buildQuote(MSP, [{ uid: 1, family: 'blackpoint', edition: 'response', quantity: 100, discountPct: 35 }], null, PARTNERS);
  assert.match(q.approval.reasons.join(' '), /Blackpoint/);
});

test('generated CommonJS copy behaves identically to the ESM source', async () => {
  const { toCjs } = await import('../scripts/sync-shared.mjs');
  const { readFileSync, mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'qb-'));
  for (const f of ['config', 'pricing']) writeFileSync(join(dir, `${f}.js`), toCjs(readFileSync(new URL(`../shared/${f}.mjs`, import.meta.url), 'utf8')));
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  const C = require(join(dir, 'pricing.js'));
  const args = [MSP, [ae(), { uid: 2, family: 'password', edition: 'pack', quantity: 300, discountPct: 35 }], { enabled: true, months: 3 }];
  const a = P.buildQuote(...args, P.indexCatalog(RECORDS));
  const b = C.buildQuote(...args, C.indexCatalog(RECORDS));
  assert.deepEqual(JSON.parse(JSON.stringify(b.totals)), JSON.parse(JSON.stringify(a.totals)));
  assert.deepEqual(b.approval, a.approval);
  assert.equal(b.lines.length, a.lines.length);
});

// ---------------------------------------------------------------------------
// Quote-token deal properties
// ---------------------------------------------------------------------------
const OPTIONS = {
  agreement_length: ['12 Months - Month-to-Month', '12 Months', '13 Months', '15 Months', '24 Months'].map((v) => ({ value: v, label: v === '12 Months - Month-to-Month' ? 'Month-to-Month' : v })),
  payment_terms: [{ value: 'Month-to-Month', label: 'Monthly' }, { value: 'Quarterly', label: 'Quarterly' }, { value: 'Annual Payments', label: 'Annual Payments' }],
  payment_method: [{ value: 'Credit Card', label: 'Credit Card' }, { value: 'ACH', label: 'ACH' }],
  invoice_terms: [{ value: 'Net-30', label: 'Net-30' }],
  promo: [{ value: 'ENT 13 for 12', label: 'ENT 13 for 12' }],
  sku_type: ['Advanced', 'Standard', 'Advanced (GrandFathered)'].map((v) => ({ value: v, label: v })),
};
const W = (setup, products, ramp) => {
  const s = Object.assign({}, MSP, { paymentMethod: 'ACH', invoiceTerms: 'Net-30' }, setup);
  const q = P.buildQuote(s, products, ramp, CATALOG);
  return { q, w: P.dealWrites(q, { setup: s }, OPTIONS) };
};

test('agreement length is the rep choice; contract term is not written; payment frequency follows billing', () => {
  const { w } = W({}, [ae()], { enabled: true, months: 3 });
  assert.deepEqual(w.errors, []);
  assert.equal(w.properties.agreement_length, '15 Months');
  assert.equal('contract_term' in w.properties, false);
  assert.equal(w.properties.payment_terms, 'Month-to-Month');
  assert.equal(w.properties.payment_method, 'ACH');
  assert.equal(w.properties.invoice_terms, 'Net-30');
  assert.equal('promo' in w.properties, false); // the deal's Promo is left as it is
});

test('month-to-month uses the Month-to-Month agreement length option', () => {
  const s = { agreementLength: '12 Months - Month-to-Month' };
  const q = P.buildQuote(Object.assign({}, MSP, s), [ae({ ramp: false })], {}, CATALOG);
  const w = P.dealWrites(q, { setup: Object.assign({}, MSP, s) }, OPTIONS);
  assert.equal(w.properties.agreement_length, '12 Months - Month-to-Month');
  assert.equal(q.billing, 'm2m');
  assert.match(q.blocking[0].error, /month-to-month SKUs/); // fixture has no M2M SKUs
});

test('the commit line under a product shows only when it adds something (overage or packs)', () => {
  // Exactly a tier: no line, the Plan field already says it.
  assert.equal(P.priceProduct(ae({ quantity: 1000, ramp: false }), MSP, CATALOG).hint, '');
  // Overage: the line explains the additional units.
  assert.match(P.priceProduct(ae({ quantity: 1250, ramp: false }), MSP, CATALOG).hint, /1,000-agent commit \+ 250 additional agents for 1,250 agents/);
  // One pack that exactly covers the count: no line; several packs: shown.
  assert.equal(P.priceProduct({ uid: 2, family: 'password', edition: 'pack', quantity: 25, discountPct: 0 }, MSP, CATALOG).hint, '');
  assert.match(P.priceProduct({ uid: 2, family: 'password', edition: 'pack', quantity: 300, discountPct: 0 }, MSP, CATALOG).hint, /covers 300 users/);
});

test('SKU pricing: Month-to-Month, Annual (billed monthly), Annual (billed yearly), in that order', async () => {
  const C = await import('../shared/config.mjs');
  assert.deepEqual(C.BILLING_ORDER.map((k) => C.BILLING[k].label), ['Month-to-Month', 'Annual (billed monthly)', 'Annual (billed yearly)']);
});

test('Month-to-Month SKU pricing prices the M2M SKUs', () => {
  const m2mCatalog = P.indexCatalog(RECORDS.concat([
    prod('M2M-Standard-AE-1000-Agent-Commit-2026', 1260, 'autoelevate', 'standard', 'MSP', 'm2m', 1000),
    prod('M2M-Standard-AE-1000-Agent-Commit-Additional-Agents+2026', 1.26, 'autoelevate', 'standard', 'MSP', 'm2m', 1000, 'additional'),
  ]));
  const setup = Object.assign({}, MSP, P.syncBillingPatch(MSP, { billing: 'm2m' }));
  const q = P.buildQuote(setup, [ae({ ramp: false, quantity: 1250 })], {}, m2mCatalog);
  assert.equal(q.billing, 'm2m');
  assert.deepEqual(q.blocking, []);
  assert.deepEqual(q.lines.map((l) => [l.sku, l.quantity]), [['M2M-Standard-AE-1000-Agent-Commit-2026', 1], ['M2M-Standard-AE-1000-Agent-Commit-Additional-Agents+2026', 250]]);
  // Back to Annual (billed monthly): the annual-commit monthly SKUs again.
  const back = Object.assign({}, setup, P.syncBillingPatch(setup, { billing: 'monthly' }));
  const q2 = P.buildQuote(back, [ae({ ramp: false, quantity: 1250 })], {}, m2mCatalog);
  assert.equal(q2.lines[0].sku, 'Standard-AE-1000-Agent-Commit-2026');
});

test('Month-to-Month quotes are AutoElevate and MSP Process only: other products and co-term rows are errors', () => {
  const m2mCatalog = P.indexCatalog(RECORDS.concat([
    prod('M2M-Standard-AE-1000-Agent-Commit-2026', 1260, 'autoelevate', 'standard', 'MSP', 'm2m', 1000),
    prod('M2M-Standard-AE-1000-Agent-Commit-Additional-Agents+2026', 1.26, 'autoelevate', 'standard', 'MSP', 'm2m', 1000, 'additional'),
  ]));
  const setup = Object.assign({}, MSP, { billing: 'm2m', agreementLength: '12 Months - Month-to-Month' });
  const dns = { uid: 2, family: 'dns', edition: 'standard', quantity: 600, discountPct: 0 };
  const q = P.buildQuote(setup, [ae({ ramp: false }), dns], {}, m2mCatalog);
  assert.equal(q.blocking.length, 1);
  assert.equal(q.blocking[0].uid, 2);
  assert.match(q.blocking[0].error, /DNS Filtering can't be on a Month-to-Month quote: only AutoElevate and MSP Process have Month-to-Month SKUs/);
  assert.ok(q.lines.every((l) => l.qbFamily === 'autoelevate'));
  // A co-term row (even AutoElevate) isn't allowed on Month-to-Month.
  const qc = P.buildQuote(setup, [ae({ ramp: false, coterm: true })], {}, m2mCatalog);
  assert.match(qc.blocking[0].error, /co-term isn't available on a Month-to-Month quote/);
  // The same DNS row prices normally on Annual (billed monthly).
  const annual = P.buildQuote(MSP, [ae({ ramp: false }), dns], {}, m2mCatalog);
  assert.ok(!annual.blocking.some((b) => b.uid === 2));
});

test('SKU pricing and Agreement Length stay in step', () => {
  const M2M_LEN = '12 Months - Month-to-Month';
  // Month-to-Month pricing sets the Month-to-Month agreement.
  assert.deepEqual(P.syncBillingPatch({ billing: 'monthly', agreementLength: '15 Months' }, { billing: 'm2m' }), { billing: 'm2m', agreementLength: M2M_LEN });
  // Leaving Month-to-Month pricing puts the agreement back to 12 Months.
  assert.deepEqual(P.syncBillingPatch({ billing: 'm2m', agreementLength: M2M_LEN }, { billing: 'annual' }), { billing: 'annual', agreementLength: '12 Months' });
  // Annual ↔ monthly on a fixed length leaves the length alone.
  assert.deepEqual(P.syncBillingPatch({ billing: 'monthly', agreementLength: '15 Months' }, { billing: 'annual' }), { billing: 'annual' });
  // The Month-to-Month agreement sets Month-to-Month pricing; a fixed length leaves it for Annual (billed monthly).
  assert.deepEqual(P.syncBillingPatch({ billing: 'annual', agreementLength: '12 Months' }, { agreementLength: M2M_LEN }), { agreementLength: M2M_LEN, billing: 'm2m' });
  assert.deepEqual(P.syncBillingPatch({ billing: 'm2m', agreementLength: M2M_LEN }, { agreementLength: '24 Months' }), { agreementLength: '24 Months', billing: 'monthly' });
  assert.deepEqual(P.syncBillingPatch({ billing: 'annual', agreementLength: '12 Months' }, { agreementLength: '24 Months' }), { agreementLength: '24 Months' });
  // Other fields pass through.
  assert.deepEqual(P.syncBillingPatch({ billing: 'monthly' }, { segment: 'ENT' }), { segment: 'ENT' });
  assert.equal(P.effectiveBilling({ billing: 'm2m', agreementLength: M2M_LEN }), 'm2m');
});

test('a value the property does not offer is an error, not a write', () => {
  const { w } = W({ agreementLength: '41 Months' }, [ae()], { enabled: true, months: 5 });
  assert.equal(w.properties.agreement_length, undefined);
  assert.match(w.errors[0], /Agreement Length has no "41 Months" option/);
});

test('rep override of payment frequency, and a warning when annual SKUs are paid monthly', () => {
  assert.equal(W({ paymentFrequency: 'Quarterly' }, [ae()], {}).w.properties.payment_terms, 'Quarterly');
  const ent = W({ segment: 'ENT', billing: 'annual', paymentFrequency: 'Month-to-Month' }, [ae({ quantity: 500 })], {});
  assert.equal(ent.w.warnings.length, 1);
  assert.match(ent.w.warnings[0], /annual but Payment Frequency is Monthly/);
  assert.equal(W({ segment: 'ENT', billing: 'annual' }, [ae({ quantity: 500 })], {}).w.properties.payment_terms, 'Annual Payments');
});

test('AE feature type sets AE Feature Type and its details text', () => {
  const std = W({}, [ae({ featureType: 'Standard' })], {}).w.properties;
  assert.equal(std.sku_type, 'Standard');
  assert.match(std.ae_feature_type_details, /^Elevation\. Additional agents .* Usage of Advanced features Blocker/);
  // Advanced (GrandFathered) is retired: not offered, and the server rejects it.
  const { AE_FEATURE_TYPES } = require('../functions-src/lib/config.js');
  assert.deepEqual(AE_FEATURE_TYPES.map((f) => f.value), ['Standard', 'Advanced']);
  const base = { setup: { segment: 'MSP', billing: 'monthly', agreementLength: '12 Months', templateId: '1', expirationDate: '2026-11-30' } };
  assert.match(P.validateSubmission(Object.assign({}, base, { products: [ae({ featureType: 'Advanced (GrandFathered)' })] })).join(' '), /unknown AE feature type/);
});

test('Advanced feature type prices on advanced SKUs (none in this fixture → blocking error)', () => {
  const { q } = W({}, [ae({ featureType: 'Advanced' })], {});
  assert.match(q.blocking[0].error, /AutoElevate advanced/);
});

test('different AE feature types on one quote are a conflict; non-AE quotes leave AE fields alone', () => {
  const { q, w } = W({}, [ae({ featureType: 'Standard' }), ae({ uid: 2, featureType: 'Advanced' })], {});
  assert.equal(q.conflicts.length, 1);
  assert.equal(w.properties.sku_type, undefined);
  const dns = W({}, [{ uid: 3, family: 'dns', edition: 'standard', quantity: 600, discountPct: 0 }], {}).w.properties;
  assert.ok(!('sku_type' in dns) && !('ae_feature_type_details' in dns));
});

test('Timus Endpoint Network Control: plan at or below the count + additional endpoints, MSP only, no rates', () => {
  const enc = (o = {}) => timus(Object.assign({ agreement: 'enc', endpoints: 300, userRate: '', gatewayRate: '' }, o));
  const r = P.priceProduct(enc(), MSP, CATALOG);
  assert.equal(r.error, '');
  assert.deepEqual(r.lines.map((l) => [l.sku, l.quantity, l.unitPrice]), [
    ['Timus-ENC-250-Endpoint-Commit', 1, 400],
    ['Timus-ENC-250-Endpoint-Commit-Additional-Endpoints+', 50, 4],
  ]);
  assert.equal(r.quantity, 300);
  assert.match(r.hint, /250-endpoint plan \+ 50 additional endpoints for 300 endpoints/);
  assert.deepEqual(r.timus.encTiers.map((t) => t.value), ['100', '250', '500']);
  // Exactly on a plan: no additional line. Below the smallest plan: the smallest plan.
  assert.deepEqual(P.priceProduct(enc({ endpoints: 500 }), MSP, CATALOG).lines.map((l) => l.sku), ['Timus-ENC-500-Endpoint-Commit']);
  assert.deepEqual(P.priceProduct(enc({ endpoints: 40 }), MSP, CATALOG).lines.map((l) => [l.sku, l.quantity]), [['Timus-ENC-100-Endpoint-Commit', 1]]);
  // The rep can round up to a bigger plan; discount applies to every line.
  const up = P.priceProduct(enc({ encTier: 500, discountPct: 10 }), MSP, CATALOG);
  assert.deepEqual(up.lines.map((l) => [l.sku, l.net]), [['Timus-ENC-500-Endpoint-Commit', 787.5]]);
  assert.match(up.hint, /Rounded up from the default 250 plan/);
  assert.match(P.priceProduct(enc({ endpoints: 0 }), MSP, CATALOG).error, /how many endpoints/);
  // Enterprise has no ENC SKUs yet: not offered, and an ENC row there explains why.
  const ENT = Object.assign({}, MSP, { segment: 'ENT', salesTeam: 'ENT' });
  assert.match(P.priceProduct(enc(), ENT, CATALOG).error, /isn't available for ENT yet/);
  assert.deepEqual(P.timusAgreements(CATALOG, 'MSP').map((a) => a.value), ['standard', 'satgat', 'enc']);
  assert.deepEqual(P.timusAgreements(CATALOG, 'ENT').map((a) => a.value), ['standard', 'satgat']);
  assert.deepEqual(P.priceProduct(timus(), MSP, CATALOG).timus.agreements.map((a) => a.value), ['standard', 'satgat', 'enc']);
  // Once Enterprise ENC SKUs exist, Enterprise prices from its own plans.
  const withEnt = P.indexCatalog(RECORDS.concat([
    prod('Timus-ENC-250-Endpoint-Commit-Monthly-E', 1400, 'timus', 'advanced', 'ENT', 'monthly', 250),
    prod('Timus-ENC-250-Endpoint-Commit-Monthly-Additional-Devices-E+', 5.6, 'timus', 'advanced', 'ENT', 'monthly', 250, 'additional'),
  ]));
  assert.deepEqual(withEnt.issues, []);
  assert.deepEqual(P.timusAgreements(withEnt, 'ENT').map((a) => a.value), ['standard', 'satgat', 'enc']);
  assert.deepEqual(P.priceProduct(enc(), ENT, withEnt).lines.map((l) => [l.sku, l.quantity, l.unitPrice]), [
    ['Timus-ENC-250-Endpoint-Commit-Monthly-E', 1, 1400],
    ['Timus-ENC-250-Endpoint-Commit-Monthly-Additional-Devices-E+', 50, 5.6],
  ]);
  // Enterprise annual ENC SKUs (Dec 2026): a quote billed yearly uses them, monthly quotes keep the monthly plans.
  const withAnnual = P.indexCatalog(RECORDS.concat([
    prod('Timus-ENC-250-Endpoint-Commit-Monthly-E', 1400, 'timus', 'advanced', 'ENT', 'monthly', 250),
    prod('Timus-ENC-250-Endpoint-Commit-Monthly-Additional-Devices-E+', 5.6, 'timus', 'advanced', 'ENT', 'monthly', 250, 'additional'),
    prod('Timus-ENC-250-Endpoint-Commit-Annual-E', 16800, 'timus', 'advanced', 'ENT', 'annual', 250),
    prod('Timus-ENC-250-Endpoint-Commit-Annual-Additional-Devices-E+', 67.2, 'timus', 'advanced', 'ENT', 'annual', 250, 'additional'),
  ]));
  assert.deepEqual(withAnnual.issues, []);
  const entYearly = Object.assign({}, ENT, { billing: 'annual' });
  const yr = P.priceProduct(enc(), entYearly, withAnnual);
  assert.equal(yr.error, '');
  assert.equal(yr.timus.annual, true);
  assert.deepEqual(yr.lines.map((l) => [l.sku, l.quantity, l.unitPrice, l.annual]), [
    ['Timus-ENC-250-Endpoint-Commit-Annual-E', 1, 16800, true],
    ['Timus-ENC-250-Endpoint-Commit-Annual-Additional-Devices-E+', 50, 67.2, true],
  ]);
  assert.match(yr.timus.encTiers[0].label, /\/yr/);
  assert.notEqual(yr.hintLevel, 'warning');
  assert.deepEqual(P.priceProduct(enc(), ENT, withAnnual).lines.map((l) => [l.sku, l.annual]), [
    ['Timus-ENC-250-Endpoint-Commit-Monthly-E', false],
    ['Timus-ENC-250-Endpoint-Commit-Monthly-Additional-Devices-E+', false],
  ]);
  // MSP has no annual ENC SKUs: billed yearly it stays monthly, with a warning.
  const mspYr = P.priceProduct(enc(), Object.assign({}, MSP, { billing: 'annual' }), withAnnual);
  assert.ok(mspYr.lines.every((l) => !l.annual));
  assert.match(mspYr.hint, /MSP Endpoint Network Control bills monthly/);
  assert.equal(mspYr.hintLevel, 'warning');
  // ENC leaves the Timus rate and minimum deal fields alone.
  const { w } = W({}, [enc({ uid: 4 })], {});
  for (const f of ['timus_price_per_user', 'timus_price_per_gateway', 'new_minimum_commitment_amount']) assert.ok(!(f in w.properties), f);
});

test('Timus 2027: active SASE Endpoint Plan SKUs replace Monthly Minimum + SATGAT; ENC becomes an optional add-on', () => {
  const SASE = P.indexCatalog(RECORDS.concat([
    prod('Timus-SASE-50-Endpoint-Commit', 500, 'timus', 'advanced', 'MSP', 'monthly', 50),
    prod('Timus-SASE-50-Endpoint-Commit-Additional-Endpoints+', 10, 'timus', 'advanced', 'MSP', 'monthly', 50, 'additional'),
    prod('Timus-SASE-100-Endpoint-Commit', 975, 'timus', 'advanced', 'MSP', 'monthly', 100),
    prod('Timus-SASE-100-Endpoint-Commit-Additional-Endpoints+', 9.75, 'timus', 'advanced', 'MSP', 'monthly', 100, 'additional'),
    prod('Timus-SASE-100-Endpoint-Commit-Monthly-E', 1365, 'timus', 'advanced', 'ENT', 'monthly', 100),
    prod('Timus-SASE-100-Endpoint-Commit-Monthly-Additional-Devices-E+', 13.65, 'timus', 'advanced', 'ENT', 'monthly', 100, 'additional'),
    prod('Timus-SASE-100-Endpoint-Commit-Annual-E', 16380, 'timus', 'advanced', 'ENT', 'annual', 100),
    prod('Timus-SASE-100-Endpoint-Commit-Annual-Additional-Devices-E+', 163.8, 'timus', 'advanced', 'ENT', 'annual', 100, 'additional'),
  ]));
  assert.deepEqual(SASE.issues, []);
  // SASE SKUs don't leak into the ENC plans.
  assert.deepEqual(Object.keys(SASE.timus.enc.MSP.monthly), ['100', '250', '500']);
  assert.deepEqual(P.timusAgreements(SASE, 'MSP').map((a) => a.value), ['sase']);
  // Without SASE SKUs (today) nothing changes.
  assert.deepEqual(P.timusAgreements(CATALOG, 'MSP').map((a) => a.value), ['standard', 'satgat', 'enc']);

  // Any non-co-term Timus row prices as a SASE plan, whatever agreement it carried.
  const row = (o = {}) => timus(Object.assign({ agreement: 'standard', endpoints: 120, userRate: '', gatewayRate: '' }, o));
  const r = P.priceProduct(row(), MSP, SASE);
  assert.equal(r.error, '');
  assert.equal(r.timus.agreement, 'sase');
  assert.deepEqual(r.lines.map((l) => [l.sku, l.quantity, l.unitPrice]), [
    ['Timus-SASE-100-Endpoint-Commit', 1, 975],
    ['Timus-SASE-100-Endpoint-Commit-Additional-Endpoints+', 20, 9.75],
  ]);
  assert.deepEqual(r.timus.saseTiers.map((t) => t.value), ['50', '100']);
  assert.equal(r.timus.encAvailable, true);
  assert.match(P.priceProduct(row({ endpoints: 0 }), MSP, SASE).error, /how many endpoints/);

  // ENC add-on: same endpoint count by default, or its own; priced from the ENC plans, discount on every line.
  const add = P.priceProduct(row({ encAddon: true, discountPct: 10 }), MSP, SASE);
  assert.equal(add.error, '');
  assert.deepEqual(add.lines.map((l) => l.sku), [
    'Timus-SASE-100-Endpoint-Commit', 'Timus-SASE-100-Endpoint-Commit-Additional-Endpoints+',
    'Timus-ENC-100-Endpoint-Commit', 'Timus-ENC-100-Endpoint-Commit-Additional-Endpoints+',
  ]);
  assert.ok(add.lines.every((l) => l.discountPct === 10));
  assert.match(add.hint, /ENC add-on: 100-endpoint plan \+ 20 additional endpoints/);
  const own = P.priceProduct(row({ encAddon: true, encEndpoints: 300 }), MSP, SASE);
  assert.deepEqual(own.lines.slice(2).map((l) => [l.sku, l.quantity]), [['Timus-ENC-250-Endpoint-Commit', 1], ['Timus-ENC-250-Endpoint-Commit-Additional-Endpoints+', 50]]);
  assert.match(own.hint, /ENC covers more endpoints \(300\) than the SASE plan \(120\)/);
  assert.equal(own.hintLevel, 'warning');

  // Enterprise billed yearly uses the annual SASE SKUs; MSP billed yearly stays monthly with a warning.
  const ENT = Object.assign({}, MSP, { segment: 'ENT', salesTeam: 'ENT' });
  const yearly = P.priceProduct(row(), Object.assign({}, ENT, { billing: 'annual' }), SASE);
  assert.deepEqual(yearly.lines.map((l) => [l.sku, l.annual]), [['Timus-SASE-100-Endpoint-Commit-Annual-E', true], ['Timus-SASE-100-Endpoint-Commit-Annual-Additional-Devices-E+', true]]);
  assert.equal(yearly.timus.encAvailable, false); // no ENT ENC SKUs in this fixture
  // With Enterprise annual ENC SKUs, the add-on on a yearly SASE plan bills yearly too.
  const SASE_ENC = P.indexCatalog(RECORDS.concat([
    prod('Timus-SASE-100-Endpoint-Commit-Annual-E', 16380, 'timus', 'advanced', 'ENT', 'annual', 100),
    prod('Timus-SASE-100-Endpoint-Commit-Annual-Additional-Devices-E+', 163.8, 'timus', 'advanced', 'ENT', 'annual', 100, 'additional'),
    prod('Timus-ENC-100-Endpoint-Commit-Monthly-E', 700, 'timus', 'advanced', 'ENT', 'monthly', 100),
    prod('Timus-ENC-100-Endpoint-Commit-Annual-E', 8400, 'timus', 'advanced', 'ENT', 'annual', 100),
    prod('Timus-ENC-100-Endpoint-Commit-Annual-Additional-Devices-E+', 84, 'timus', 'advanced', 'ENT', 'annual', 100, 'additional'),
  ]));
  assert.deepEqual(SASE_ENC.issues, []);
  const yrAdd = P.priceProduct(row({ encAddon: true }), Object.assign({}, ENT, { billing: 'annual' }), SASE_ENC);
  assert.equal(yrAdd.error, '');
  assert.deepEqual(yrAdd.lines.slice(2).map((l) => [l.sku, l.quantity, l.annual]), [
    ['Timus-ENC-100-Endpoint-Commit-Annual-E', 1, true],
    ['Timus-ENC-100-Endpoint-Commit-Annual-Additional-Devices-E+', 20, true],
  ]);
  assert.doesNotMatch(yrAdd.hint, /ENC bills/);
  assert.deepEqual(P.priceProduct(row(), ENT, SASE).lines.map((l) => l.sku), ['Timus-SASE-100-Endpoint-Commit-Monthly-E', 'Timus-SASE-100-Endpoint-Commit-Monthly-Additional-Devices-E+']);
  const mspYearly = P.priceProduct(row(), Object.assign({}, MSP, { billing: 'annual' }), SASE);
  assert.ok(mspYearly.lines.every((l) => !l.annual));
  assert.match(mspYearly.hint, /MSP SASE plans bill monthly/);

  // A co-term still re-signs the monthly minimum.
  const co = P.priceProduct(timus({ coterm: true, minimum: 800 }), MSP, SASE);
  assert.deepEqual(co.lines.map((l) => [l.sku, l.unitPrice]), [['Timus SASE - Monthly Minimum', 800]]);

  // SASE leaves the Timus rate and minimum deal fields alone.
  const s = Object.assign({}, MSP, { paymentMethod: 'ACH', invoiceTerms: 'Net-30' });
  const q = P.buildQuote(s, [row({ uid: 4 })], {}, SASE);
  const w = P.dealWrites(q, { setup: s }, OPTIONS);
  for (const f of ['timus_price_per_user', 'timus_price_per_gateway', 'new_minimum_commitment_amount']) assert.ok(!(f in w.properties), f);
});

test('Timus deal fields are written with two decimals', () => {
  const { w } = W({}, [timus({ uid: 4, quantity: 10, gateways: 1, userRate: 4.5, gatewayRate: 50 })], {});
  assert.equal(w.properties.timus_price_per_user, '4.50');
  assert.equal(w.properties.timus_price_per_gateway, '50.00');
  assert.equal(w.properties.new_minimum_commitment_amount, '1000');
  assert.ok(!('timus_price_list' in w.properties)); // retired property is left alone
});

test('agreement length splits into ramp + plan; products off the ramp run the whole agreement', () => {
  const dns = { uid: 3, family: 'dns', edition: 'standard', quantity: 600, discountPct: 0, ramp: false };
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '16 Months' }), [ae(), dns], { enabled: true, months: 4 }, CATALOG);
  const aePlan = q.lines.find((l) => !l.ramp && l.family === 'autoelevate');
  const dnsPlan = q.lines.find((l) => l.family === 'dns');
  assert.equal(aePlan.termMonths, 12);
  assert.equal(aePlan.startMonth, 5);
  assert.equal(dnsPlan.termMonths, 16);
  assert.equal(dnsPlan.startMonth, 1);
  assert.equal(q.totals.contractMonths, 16);
  assert.equal(q.totals.tcv, 12 * 1181.25 + 16 * 360);
});

test('a ramp as long as the agreement is a conflict; missing agreement length is a conflict', () => {
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '3 Months' }), [ae()], { enabled: true, months: 3 }, CATALOG).conflicts[0], /as long as the 3-month Agreement Length/);
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '' }), [ae()], {}, CATALOG).conflicts[0], /Pick an Agreement Length/);
});

test('quote lock state follows HubSpot progression status', () => {
  assert.equal(P.quoteLockState('DRAFT'), 'open');
  assert.equal(P.quoteLockState('PENDING_APPROVAL'), 'open');
  assert.equal(P.quoteLockState('CHANGES_REQUESTED'), 'open');
  for (const s of ['PUBLISHED', 'PENDING_SIGNATURE', 'SENT', 'VIEWED', 'VIEWED_PENDING_SIGNATURE', 'ACCEPTED']) assert.equal(P.quoteLockState(s), 'locked');
  assert.equal(P.quoteLockState('VOID'), 'void');
});

test('open-quote conflicts only when a printed value actually changes', () => {
  const quotes = [{ id: 'a', title: 'A', progressionStatus: 'DRAFT' }, { id: 'b', title: 'B', progressionStatus: 'PUBLISHED' }];
  const deal = { agreement_length: '12 Months', sku_type: 'Standard' };
  assert.deepEqual(P.openQuoteConflicts(quotes, deal, { agreement_length: '12 Months', hubspot_quote_notes: 'x' }).quotes, []);
  const c = P.openQuoteConflicts(quotes, deal, { agreement_length: '24 Months' });
  assert.deepEqual(c.changed, ['agreement_length']);
  assert.deepEqual(c.quotes.map((q) => q.id), ['a']);
});

test('builder state round-trips; junk is ignored', () => {
  const s = P.parseBuilderState(P.builderState({ setup: { segment: 'MSP' }, products: [{ family: 'dns' }], ramp: { months: 2 }, notes: 'n' }, { promo: '' }));
  assert.equal(s.setup.segment, 'MSP');
  assert.deepEqual(s.dealProperties, { promo: '' });
  assert.equal(P.parseBuilderState('not json'), null);
  assert.equal(P.parseBuilderState(''), null);
});

test('multi-stage ramp: 2 months free then 2 at 50% off on a 16-month agreement', () => {
  const setup = Object.assign({}, MSP, { agreementLength: '16 Months' });
  const ramp = { enabled: true, stages: [{ months: 2, mode: 'free' }, { months: 2, mode: 'percent', percent: 50 }] };
  const q = P.buildQuote(setup, [ae({ discountPct: 10 })], ramp, CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.equal(q.ramp.months, 4);
  const r1 = q.lines.filter((l) => l.stage === 1);
  const r2 = q.lines.filter((l) => l.stage === 2);
  const plan = q.lines.filter((l) => !l.ramp);
  assert.equal(r1.length, 2);
  assert.ok(r1.every((l) => l.name.startsWith('RAMP 1 ') && l.discountPct === 100 && l.termMonths === 2 && l.startMonth === 1));
  assert.ok(r2.every((l) => l.name.startsWith('RAMP 2 ') && l.discountPct === 50 && l.termMonths === 2 && l.startMonth === 3));
  assert.ok(plan.every((l) => l.termMonths === 12 && l.startMonth === 5 && l.discountPct === 10));
  // Order on the quote: stage 1, stage 2, then the plan.
  assert.deepEqual(q.lines.map((l) => l.stage || 0), [1, 1, 2, 2, 0, 0]);
  // Values: full list per month = 1050 + 250 × 1.05 = 1312.50
  const list = 1312.5;
  assert.equal(q.totals.tcv, Math.round((2 * 0 + 2 * list * 0.5 + 12 * list * 0.9) * 100) / 100);
  assert.equal(q.totals.firstYear, Math.round((2 * list * 0.5 + 8 * list * 0.9) * 100) / 100);
  // Approval sees the total ramp (4 months), and every RAMP line carries it.
  assert.ok(q.approval.reasons.some((x) => /4-month ramp/.test(x)));
  const props = P.lineItemProperties(r2[0], { billing: 'monthly', rampMonths: q.ramp.months, sessionId: 's' });
  assert.equal(props.approval_ramp_months, '4');
  assert.equal(props.hs_recurring_billing_period, 'P2M');
  assert.equal(props.approval_discount, '0');
});

test('ramp stages: old single-stage saved ramps still work; limits are enforced', () => {
  const legacy = P.normalizeRamp({ enabled: true, months: 3, mode: 'percent', percent: 40 });
  assert.deepEqual(legacy.stages.map((s) => [s.months, s.mode, s.percent]), [[3, 'percent', 40]]);
  const single = P.buildQuote(MSP, [ae()], { enabled: true, months: 3, mode: 'free' }, CATALOG);
  assert.ok(single.lines.filter((l) => l.ramp).every((l) => l.name.startsWith('RAMP ') && !l.name.startsWith('RAMP 1')));
  const long = P.buildQuote(Object.assign({}, MSP, { agreementLength: '24 Months' }), [ae()], { enabled: true, stages: [{ months: 8 }, { months: 6, mode: 'percent', percent: 50 }] }, CATALOG);
  assert.match(long.conflicts.join(' '), /add up to 14 months/);
  const base = { setup: { segment: 'MSP', billing: 'monthly', agreementLength: '24 Months', templateId: '1', expirationDate: '2026-11-05' }, products: [ae()] };
  assert.match(P.validateSubmission(Object.assign({}, base, { ramp: { enabled: true, stages: [{ months: 8 }, { months: 6 }] } })).join(), /add up to 14/);
  assert.match(P.validateSubmission(Object.assign({}, base, { ramp: { enabled: true, stages: [{ months: 1 }, { months: 1 }, { months: 1 }, { months: 1 }, { months: 1 }] } })).join(), /at most 4 ramp stages/);
  assert.deepEqual(P.validateSubmission(Object.assign({}, base, { ramp: { enabled: true, stages: [{ months: 2, mode: 'free' }, { months: 2, mode: 'percent', percent: 50 }] } })), []);
});

test('default ramp length = months past 12 on the agreement', () => {
  assert.deepEqual(['16 Months', '18 Months', '13 Months', '24 Months', '36 Months', '12 Months', '6 Months', '12 Months - Month-to-Month'].map(P.defaultRampMonths), [4, 6, 1, 12, 12, 3, 3, 3]);
});

test('Open quote links: CPQ quotes open in the quote editor; legacy drafts in the edit wizard, published on details', () => {
  assert.equal(P.quoteUrl(2585282, '44013419580', 'CPQ_QUOTE', 'DRAFT'), 'https://app.hubspot.com/quote/2585282/editor/44013419580/content');
  assert.equal(P.quoteUrl(2585282, '1', 'CPQ_QUOTE', 'APPROVAL_NOT_NEEDED'), 'https://app.hubspot.com/quote/2585282/editor/1/content');
  assert.equal(P.quoteUrl(2585282, '2', 'CUSTOMIZABLE_QUOTE_TEMPLATE', 'DRAFT'), 'https://app.hubspot.com/quotes/2585282/edit/2');
  assert.equal(P.quoteUrl(2585282, '3', 'CUSTOMIZABLE_QUOTE_TEMPLATE', 'APPROVAL_NOT_NEEDED'), 'https://app.hubspot.com/quotes/2585282/details/3');
});

// ---------------------------------------------------------------------------
// Optimize365 ramps: only 1–5 free months on top of 12, paid monthly (MSP and Enterprise)
const OPT_CATALOG = P.indexCatalog(RECORDS.concat([
  prod('Optimize365-100-User-Commit', 200, 'optimize365', 'standard', 'MSP', 'monthly', 100),
  prod('Optimize365-100-User-Annual-Commit', 2280, 'optimize365', 'standard', 'MSP', 'annual', 100),
]));
const opt = (over = {}) => Object.assign({ uid: 2, family: 'optimize365', edition: 'standard', quantity: 100, discountPct: 0, ramp: true }, over);
const free = (months) => ({ enabled: true, stages: [{ months, mode: 'free' }] });

test('Optimize365 ramp rule: 13 → 1 free month, 14 → 2 … 17 → 5, everything else no ramp', () => {
  const rule = (agreementLength, extra = {}) => P.optimizeRampRule(Object.assign({}, MSP, { agreementLength }, extra));
  assert.deepEqual([rule('13 Months').allowed, rule('13 Months').months], [true, 1]);
  assert.deepEqual([rule('14 Months').allowed, rule('14 Months').months], [true, 2]);
  for (const len of ['12 Months', '18 Months', '24 Months']) assert.equal(rule(len).allowed, false, len);
  assert.deepEqual([rule('15 Months').allowed, rule('15 Months').months], [true, 3]);
  assert.deepEqual([rule('15 Months', { segment: 'ENT' }).allowed, rule('15 Months', { segment: 'ENT' }).months], [true, 3]);
  assert.deepEqual([rule('16 Months').allowed, rule('16 Months').months], [true, 4]);
  assert.deepEqual([rule('17 Months').allowed, rule('17 Months').months], [true, 5]);
  assert.deepEqual([rule('17 Months', { segment: 'ENT' }).allowed, rule('17 Months', { segment: 'ENT' }).months], [true, 5]);
  assert.equal(rule('18 Months').allowed, false);
  assert.match(rule('18 Months').reason, /13, 14, 15, 16 or 17-month agreement paid monthly \(1, 2, 3, 4 or 5 free months on top of 12\)/);
  assert.equal(rule('14 Months', { billing: 'annual' }).allowed, false); // annual SKUs, paid upfront
  assert.equal(rule('14 Months', { paymentFrequency: 'Annual Payments' }).allowed, false); // monthly SKUs paid annually upfront
  assert.match(rule('14 Months', { billing: 'annual' }).reason, /annually upfront/);
  assert.equal(rule('12 Months - Month-to-Month').allowed, false);
});

test('Optimize365 on a 14-month monthly agreement: 2 free months then the 12-month plan', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '14 Months' }), [opt()], free(2), OPT_CATALOG);
  assert.deepEqual(q.conflicts, []);
  const rampLine = q.lines.find((l) => l.ramp);
  assert.deepEqual([rampLine.termMonths, rampLine.discountPct], [2, 100]);
  assert.equal(q.lines.find((l) => !l.ramp).termMonths, 12);
});

test('Optimize365 on a 15-month monthly agreement: 3 free months then the 12-month plan, MSP and Enterprise', () => {
  const ENT_OPT = P.indexCatalog([prod('Optimize365-100-User-Commit-Monthly-E', 336, 'optimize365', 'standard', 'ENT', 'monthly', 100)]);
  for (const [segment, catalog] of [['MSP', OPT_CATALOG], ['ENT', ENT_OPT]]) {
    const q = P.buildQuote(Object.assign({}, MSP, { segment, agreementLength: '15 Months' }), [opt()], free(3), catalog);
    assert.deepEqual(q.conflicts, [], segment);
    const rampLine = q.lines.find((l) => l.ramp);
    assert.deepEqual([rampLine.termMonths, rampLine.discountPct], [3, 100], segment);
    assert.equal(q.lines.find((l) => !l.ramp).termMonths, 12, segment);
  }
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '15 Months' }), [opt()], free(2), OPT_CATALOG).conflicts[0], /must be 3 free months/);
});

test('Optimize365 on a 17-month monthly agreement: 5 free months then the 12-month plan', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '17 Months' }), [opt()], free(5), OPT_CATALOG);
  assert.deepEqual(q.conflicts, []);
  const rampLine = q.lines.find((l) => l.ramp);
  assert.deepEqual([rampLine.termMonths, rampLine.discountPct], [5, 100]);
  assert.equal(q.lines.find((l) => !l.ramp).termMonths, 12);
  assert.equal(q.approval.level, 'manager'); // a 5-month ramp is still the sales manager's call
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '16 Months' }), [opt()], free(3), OPT_CATALOG).conflicts[0], /must be 4 free months/);
});

test('Optimize365 ramp is blocked past 17 months, on annual payment, and when the ramp has the wrong shape', () => {
  const build = (setup, ramp) => P.buildQuote(Object.assign({}, MSP, setup), [opt()], ramp, OPT_CATALOG).conflicts;
  assert.match(build({ agreementLength: '18 Months' }, free(6))[0], /Optimize365 can only ramp on a 13, 14, 15, 16 or 17-month/);
  assert.match(build({ agreementLength: '14 Months', paymentFrequency: 'Annual Payments' }, free(2))[0], /annually upfront/);
  assert.match(build({ agreementLength: '14 Months' }, free(1))[0], /must be 2 free months/); // ramp shorter than the extra months
  assert.match(build({ agreementLength: '14 Months' }, { enabled: true, stages: [{ months: 2, mode: 'percent', percent: 50 }] })[0], /100% off/);
  assert.match(build({ agreementLength: '14 Months' }, { enabled: true, stages: [{ months: 1, mode: 'free' }, { months: 1, mode: 'percent', percent: 50 }] })[0], /one stage/);
  // Optimize without its Ramp box ticked is fine at any length; AutoElevate can still ramp longer.
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '18 Months' }), [opt({ ramp: false }), ae()], free(6), OPT_CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.equal(q.lines.filter((l) => l.ramp).length, 2); // AE lines only
});

// ---------------------------------------------------------------------------
// Per-product ramps
const dnsRow = (over = {}) => Object.assign({ uid: 3, family: 'dns', edition: 'standard', quantity: 500, discountPct: 0, ramp: true }, over);

test('each product has its own ramp: AutoElevate 2 months free, DNS 2 months at 50% off', () => {
  const s = Object.assign({}, MSP, { agreementLength: '14 Months' });
  const q = P.buildQuote(s, [ae({ rampStages: [{ months: 2, mode: 'free' }] }), dnsRow({ rampStages: [{ months: 2, mode: 'percent', percent: 50 }] })], { enabled: true }, CATALOG);
  assert.deepEqual(q.conflicts, []);
  const ramps = q.lines.filter((l) => l.ramp);
  assert.deepEqual(ramps.filter((l) => /AE/.test(l.sku)).map((l) => l.discountPct), [100, 100]);
  assert.deepEqual(ramps.filter((l) => /DNS/.test(l.sku)).map((l) => l.discountPct), [50]);
  assert.ok(q.lines.filter((l) => !l.ramp).every((l) => l.termMonths === 12));
});

test('products can ramp for different lengths; approval checks each product; each RAMP line carries its own total', () => {
  const s = Object.assign({}, MSP, { agreementLength: '16 Months' });
  const q = P.buildQuote(s, [ae({ rampStages: [{ months: 4, mode: 'free' }] }), dnsRow({ rampStages: [{ months: 2, mode: 'percent', percent: 50 }] })], { enabled: true }, CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.equal(q.ramp.months, 4);
  assert.equal(q.approval.level, 'ops'); // the DNS ramp is Ops only; the 4-month AE ramp alone would be the sales manager
  assert.deepEqual(q.approval.reasons, ['4-month ramp on AutoElevate (sales manager)', '2-month ramp on DNS Filtering (Ops only)']);
  const aePlan = q.lines.find((l) => !l.ramp && /AE/.test(l.sku));
  const dnsPlan = q.lines.find((l) => !l.ramp && /DNS/.test(l.sku));
  assert.deepEqual([aePlan.termMonths, aePlan.startMonth, dnsPlan.termMonths, dnsPlan.startMonth], [12, 5, 14, 3]);
  const props = (l) => P.lineItemProperties(l, { billing: 'monthly', sessionId: 's' });
  assert.equal(props(q.lines.find((l) => l.ramp && /AE/.test(l.sku))).approval_ramp_months, '4');
  assert.equal(props(q.lines.find((l) => l.ramp && /DNS/.test(l.sku))).approval_ramp_months, '2');
  assert.equal(props(q.lines.find((l) => l.ramp && /AE/.test(l.sku))).qb_ramp_months, '4');
  assert.equal(props(q.lines.find((l) => !l.ramp && /AE/.test(l.sku))).qb_ramp_months, '0');
  // DNS only: any ramp is Ops only (Dec 22 2026).
  assert.equal(P.buildQuote(s, [dnsRow({ rampStages: [{ months: 2, mode: 'free' }] })], { enabled: true }, CATALOG).approval.level, 'ops');
  // A 2 + 1 month AutoElevate ramp is 3 months in total: the sales manager, not pre-approved.
  const staged = P.buildQuote(s, [ae({ discountPct: 0, rampStages: [{ months: 2, mode: 'free' }, { months: 1, mode: 'percent', percent: 50 }] })], { enabled: true }, CATALOG);
  assert.equal(staged.approval.level, 'manager');
  assert.ok(staged.lines.filter((l) => l.ramp).every((l) => P.lineItemProperties(l, { billing: 'monthly', sessionId: 's' }).qb_ramp_months === '3'));
});

test('a product ramp that is too long is reported against that product', () => {
  const s = Object.assign({}, MSP, { agreementLength: '12 Months' });
  const q = P.buildQuote(s, [ae({ rampStages: [{ months: 2, mode: 'free' }] }), dnsRow({ rampStages: [{ months: 12, mode: 'free' }] })], { enabled: true }, CATALOG);
  assert.equal(q.conflicts.length, 1);
  assert.match(q.conflicts[0], /^DNS Filtering: the 12-month ramp is as long as the 12-month Agreement Length/);
});

test('Optimize365 keeps its own 2 free months while AutoElevate ramps 4 on a 14-month agreement', () => {
  const s = Object.assign({}, MSP, { agreementLength: '14 Months' });
  const q = P.buildQuote(s, [ae({ rampStages: [{ months: 4, mode: 'free' }] }), opt({ rampStages: [{ months: 2, mode: 'free' }] })], { enabled: true }, OPT_CATALOG);
  assert.deepEqual(q.conflicts, []);
  const bad = P.buildQuote(s, [opt({ rampStages: [{ months: 2, mode: 'percent', percent: 50 }] })], { enabled: true }, OPT_CATALOG);
  assert.match(bad.conflicts[0], /Optimize365's ramp must be 2 free months/);
});

test('submission checks each product ramp', () => {
  const base = { setup: { segment: 'MSP', billing: 'monthly', agreementLength: '14 Months', templateId: '1', expirationDate: '2026-11-30' } };
  const ok = P.validateSubmission(Object.assign({}, base, { products: [ae({ rampStages: [{ months: 2, mode: 'percent', percent: 50 }] })] }));
  assert.deepEqual(ok, []);
  const bad = P.validateSubmission(Object.assign({}, base, { products: [dnsRow({ rampStages: [{ months: 2, mode: 'percent', percent: 150 }] })] }));
  assert.match(bad.join(' '), /dns: ramp stage percent must be 1–99/);
});

// ---------------------------------------------------------------------------
// One-off SKUs
const oneOffRec = (id, name, sku, price, frequency = 'monthly') => ({ id, properties: { name, hs_sku: sku, hs_price_usd: String(price), hs_folder: 'One-Off SKUs', recurringbillingfrequency: frequency } });
const ONE_OFF_CATALOG = P.indexCatalog(RECORDS.concat([
  oneOffRec('7001', 'Advanced-AE-35000-Agent-Commit-2026', 'AutoElevate 35000 Agent Plan Advanced 2026', 17500),
  oneOffRec('7002', 'Optimize365 4000 User Plan', 'Optimize365-4000-User-Commit', 4800),
  oneOffRec('7003', 'Custom DNS Annual', 'DNS-Custom-Annual', 12000, 'annually'),
  oneOffRec('7004', 'Onboarding Fee', 'ONBOARD-1', 500, ''),
]));
const one = (productId, over = {}) => Object.assign({ uid: 9, family: 'oneoff', productId, quantity: 1, discountPct: 0, ramp: false }, over);

test('one-off SKUs come from their folder, untagged, with the family read from the name/SKU', () => {
  assert.deepEqual(ONE_OFF_CATALOG.issues, []);
  const byId = Object.fromEntries(ONE_OFF_CATALOG.oneOffs.map((o) => [o.id, o]));
  assert.deepEqual([byId['7001'].baseFamily, byId['7001'].baseEdition], ['autoelevate', 'advanced']);
  assert.deepEqual([byId['7002'].baseFamily, byId['7002'].baseEdition], ['optimize365', 'standard']);
  assert.equal(byId['7003'].baseFamily, 'dns');
  assert.equal(byId['7004'].baseFamily, null);
});

test('a one-off SKU prices at its own price × quantity, runs the agreement, and sets AE wording', () => {
  const s = Object.assign({}, MSP, { agreementLength: '12 Months' });
  const q = P.buildQuote(s, [one('7001', { discountPct: 10 })], {}, ONE_OFF_CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.equal(q.lines.length, 1);
  assert.deepEqual([q.lines[0].productId, q.lines[0].unitPrice, q.lines[0].net, q.lines[0].termMonths], ['7001', 17500, 15750, 12]);
  assert.equal(q.rows[0].label, 'Advanced-AE-35000-Agent-Commit-2026');
  const w = P.dealWrites(q, { setup: s }, OPTIONS).properties;
  assert.equal(w.sku_type, 'Advanced');
  assert.match(w.ae_feature_type_details, /^Elevation, Blocker, and Just-In-Time Admin Login/);
  assert.equal(P.autoQuoteName('Northwind', [one('7001')], 0, ONE_OFF_CATALOG), 'Northwind - AutoElevate');
  // An AE one-off (Advanced) next to a Standard AE row is the same feature-type conflict as two AE rows.
  assert.equal(P.buildQuote(s, [ae({ ramp: false }), one('7001')], {}, ONE_OFF_CATALOG).conflicts.length, 1);
});

test('one-off SKUs: annual products bill annually; unsupported or missing products are blocking errors', () => {
  const s = Object.assign({}, MSP, { agreementLength: '12 Months' });
  const annual = P.buildQuote(s, [one('7003')], {}, ONE_OFF_CATALOG);
  assert.equal(annual.lines[0].annual, true);
  assert.equal(P.lineItemProperties(annual.lines[0], { billing: 'monthly', sessionId: 's' }).recurringbillingfrequency, 'annually');
  assert.match(P.buildQuote(s, [one('7004')], {}, ONE_OFF_CATALOG).blocking[0].error, /one-time charges aren't supported yet/);
  assert.match(P.buildQuote(s, [one('')], {}, ONE_OFF_CATALOG).blocking[0].error, /Pick a one-off SKU/);
  assert.match(P.buildQuote(s, [one('9999')], {}, ONE_OFF_CATALOG).blocking[0].error, /no longer active in the One-Off SKUs folder/);
});

test('one-off SKUs ramp like other products, and an Optimize365 one-off follows the Optimize ramp rule', () => {
  const free2 = { ramp: true, rampStages: [{ months: 2, mode: 'free' }] };
  assert.deepEqual(P.buildQuote(Object.assign({}, MSP, { agreementLength: '14 Months' }), [one('7002', free2)], {}, ONE_OFF_CATALOG).conflicts, []);
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '18 Months' }), [one('7002', { ramp: true, rampStages: [{ months: 6, mode: 'free' }] })], {}, ONE_OFF_CATALOG).conflicts[0], /Optimize365 can only ramp/);
  const ae4 = P.buildQuote(Object.assign({}, MSP, { agreementLength: '16 Months' }), [one('7001', { ramp: true, rampStages: [{ months: 4, mode: 'free' }] })], {}, ONE_OFF_CATALOG);
  assert.deepEqual(ae4.conflicts, []);
  assert.deepEqual(ae4.lines.map((l) => [l.ramp, l.termMonths, l.discountPct]), [[true, 4, 100], [false, 12, 0]]);
});

// ---------------------------------------------------------------------------
// MSP Optimize365 (Nov 2026): per user or per tenant (5–500 tenant plans), with the volume-priced Optimize TDR
// add-on on per-tenant rows. Enterprise stays per user.
const tagged = (id, name, price, edition, component, tier, segment = 'MSP') => ({ id, properties: { name, hs_sku: name, hs_price_usd: String(price), qb_family: 'optimize365', qb_edition: edition, qb_segment: segment, qb_billing: 'monthly', qb_tier: String(tier), qb_component: component } });
const O365_CATALOG = P.indexCatalog([
  tagged('t5', 'Optimize365 5 Tenant Plan', 250, 'tenant', 'base', 5),
  tagged('t5a', 'Optimize365 5 Tenant Plan Additional Tenants', 50, 'tenant', 'additional', 5),
  tagged('t25', 'Optimize365 25 Tenant Plan', 1125, 'tenant', 'base', 25),
  tagged('t25a', 'Optimize365 25 Tenant Plan Additional Tenants', 45, 'tenant', 'additional', 25),
  tagged('tdr', 'Optimize TDR', 0, 'tdr', 'base', 1),
  tagged('u100', 'Optimize365 100 User Plan', 240, 'standard', 'base', 100),
  tagged('u100a', 'Optimize 365 100 User Plan Additional Users', 2.4, 'standard', 'additional', 100),
  tagged('e1', 'Optimize365 100 User Plan Enterprise Monthly', 336, 'standard', 'base', 100, 'ENT'),
  tagged('e2', 'Optimize 365 100 User Plan Additional Users Enterprise Monthly', 3.36, 'standard', 'additional', 100, 'ENT'),
]);
const o365 = (over = {}) => Object.assign({ uid: 4, family: 'optimize365', edition: 'tenant', quantity: 30, tdrUsers: 6000, discountPct: 10, ramp: false }, over);

test('MSP Optimize365 per tenant: 30 tenants = 25-tenant plan + 5 additional; TDR 6,000 users = one line at $0.85', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '12 Months' }), [o365()], {}, O365_CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.deepEqual(q.blocking, []);
  assert.deepEqual(q.lines.map((l) => [l.name, l.quantity, l.unitPrice, l.discountPct]), [
    ['Optimize365 25 Tenant Plan', 1, 1125, 10],
    ['Optimize365 25 Tenant Plan Additional Tenants', 5, 45, 10],
    ['Optimize TDR', 6000, 0.85, 10],
  ]);
  assert.equal(q.totals.mrr, 5805); // (1125 + 225 + 5100) × 0.9
  assert.match(q.rows[0].priced.hint, /25-tenant commit \+ 5 additional tenants for 30 tenants\. TDR: 6,000 users at \$0\.85 \(5,000–7,499 tier\)/);
  // No TDR: tenant lines only.
  assert.equal(P.buildQuote(MSP, [o365({ tdrUsers: 0 })], {}, O365_CATALOG).lines.length, 2);
});

test('Optimize TDR volume tiers: every user at the rate of the tier the total falls into', () => {
  const rate = (n) => (P.tdrTier(n) || {}).price;
  assert.deepEqual([1, 4999, 5000, 7499, 7500, 14999, 15000, 49999, 50000, 250000].map(rate), [1, 1, 0.85, 0.85, 0.7, 0.7, 0.5, 0.5, 0.5, 0.5]);
  assert.equal(P.tdrTier(0), null);
  const line = (n) => P.buildQuote(MSP, [o365({ quantity: 5, tdrUsers: n, discountPct: 0 })], {}, O365_CATALOG).lines.find((l) => l.kind === 'tdr');
  assert.equal(line(4999).gross, 4999);
  assert.equal(line(7500).gross, 5250);
});

test('MSP Optimize365 per user still prices the per-user SKUs and never adds TDR', () => {
  const q = P.buildQuote(MSP, [o365({ edition: 'standard', quantity: 120, tdrUsers: 500 })], {}, O365_CATALOG);
  assert.deepEqual(q.lines.map((l) => [l.name, l.quantity]), [['Optimize365 100 User Plan', 1], ['Optimize 365 100 User Plan Additional Users', 20]]);
  assert.match(q.rows[0].priced.hint, /100-user commit \+ 20 additional users/);
});

test('Optimize TDR missing from the catalog is a clear blocking error (until tag-products runs)', () => {
  const noTdr = P.indexCatalog([tagged('t5', 'Optimize365 5 Tenant Plan', 250, 'tenant', 'base', 5)]);
  assert.match(P.buildQuote(MSP, [o365({ quantity: 5, tdrUsers: 10 })], {}, noTdr).blocking[0].error, /Optimize TDR product isn't available/);
  assert.deepEqual(P.buildQuote(MSP, [o365({ quantity: 5, tdrUsers: 0 })], {}, noTdr).blocking, []);
});

test('MSP Optimize365 ramp (Optimize rule) covers the TDR line too; per tenant is MSP only; Enterprise stays per user', () => {
  const q = P.buildQuote(Object.assign({}, MSP, { agreementLength: '14 Months' }), [o365({ ramp: true, rampStages: [{ months: 2, mode: 'free' }] })], {}, O365_CATALOG);
  assert.deepEqual(q.conflicts, []);
  assert.deepEqual(q.lines.filter((l) => l.ramp).map((l) => [l.name.replace(/^RAMP /, ''), l.termMonths, l.discountPct]), [
    ['Optimize365 25 Tenant Plan', 2, 100],
    ['Optimize365 25 Tenant Plan Additional Tenants', 2, 100],
    ['Optimize TDR', 2, 100],
  ]);
  assert.match(P.buildQuote(Object.assign({}, MSP, { agreementLength: '18 Months' }), [o365({ ramp: true, rampStages: [{ months: 6, mode: 'free' }] })], {}, O365_CATALOG).conflicts[0], /Optimize365 can only ramp/);
  const ENT = Object.assign({}, MSP, { segment: 'ENT' });
  assert.match(P.buildQuote(ENT, [o365()], {}, O365_CATALOG).blocking[0].error, /per tenant is MSP only/);
  const ent = P.buildQuote(ENT, [o365({ edition: 'standard', quantity: 120 })], {}, O365_CATALOG);
  assert.deepEqual(ent.lines.map((l) => [l.name, l.quantity]), [['Optimize365 100 User Plan Enterprise Monthly', 1], ['Optimize 365 100 User Plan Additional Users Enterprise Monthly', 20]]);
  assert.deepEqual(P.editionsFor('optimize365', 'ENT').map((e) => e.value), ['standard']);
  assert.deepEqual(P.editionsFor('optimize365', 'MSP').map((e) => e.label), ['Per user', 'Per tenant']);
});

// ---------------------------------------------------------------------------
// Currency: quotes are priced in the deal's currency from hs_price_<currency>.
const cadProd = (sku, usd, cad, tier, component = 'base', family = 'autoelevate', edition = 'standard') => ({
  id: sku,
  properties: Object.assign({ name: sku, hs_sku: sku, hs_price_usd: String(usd), qb_family: family, qb_edition: edition, qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: String(tier), qb_component: component }, cad == null ? {} : { hs_price_cad: String(cad) }),
});
const CAD_RECORDS = [
  cadProd('AE-1000', 1050, 1390, 1000),
  cadProd('AE-1000-Add', 1.05, 1.39, 1000, 'additional'),
  cadProd('DNS-500', 300, null, 500, 'base', 'dns'),
  cadProd('Optimize365 5 Tenant Plan', 250, 340, 5, 'base', 'optimize365', 'tenant'),
  cadProd('Optimize TDR', '', null, 1, 'base', 'optimize365', 'tdr'),
  { id: 'tm', properties: { name: 'Timus SASE - Monthly Minimum', hs_sku: 'Timus SASE - Monthly Minimum', hs_price_usd: '250', qb_family: 'timus', qb_edition: 'advanced', qb_segment: 'MSP', qb_billing: 'monthly', qb_component: 'minimum' } },
  { id: '7009', properties: { name: 'One-off AE', hs_sku: 'AE-1OFF', hs_price_usd: '100', hs_folder: 'One-Off SKUs', recurringbillingfrequency: 'monthly' } },
];
const S12 = Object.assign({}, MSP, { agreementLength: '12 Months' });

test('currency: a CAD catalog prices from hs_price_cad; USD is unchanged', () => {
  const cad = P.indexCatalog(CAD_RECORDS, 'cad');
  assert.equal(cad.currency, 'CAD');
  const q = P.buildQuote(S12, [ae({ quantity: 1250, discountPct: 0, ramp: false })], {}, cad);
  assert.deepEqual(q.blocking, []);
  assert.deepEqual(q.lines.map((l) => [l.sku, l.quantity, l.unitPrice]), [['AE-1000', 1, 1390], ['AE-1000-Add', 250, 1.39]]);
  assert.equal(q.currency, 'CAD');
  const usd = P.buildQuote(S12, [ae({ quantity: 1250, discountPct: 0, ramp: false })], {}, P.indexCatalog(CAD_RECORDS));
  assert.deepEqual(usd.lines.map((l) => l.unitPrice), [1050, 1.05]);
  assert.equal(usd.currency, 'USD');
  assert.equal(P.lineItemProperties(q.lines[0], { billing: 'monthly', sessionId: 's', currency: 'cad' }).hs_line_item_currency_code, 'CAD');
  assert.equal(P.lineItemProperties(q.lines[0], { billing: 'monthly', sessionId: 's' }).hs_line_item_currency_code, 'USD');
});

test('currency: SKUs without a price in the deal currency are blocking errors, never USD', () => {
  const cad = P.indexCatalog(CAD_RECORDS, 'CAD');
  const dns = P.buildQuote(S12, [{ uid: 3, family: 'dns', edition: 'standard', quantity: 500, discountPct: 0, ramp: false }], {}, cad);
  assert.match(dns.blocking[0].error, /No CAD price on DNS-500 in the product library/);
  const oneOff = P.buildQuote(S12, [{ uid: 5, family: 'oneoff', productId: '7009', quantity: 1, discountPct: 0, ramp: false }], {}, cad);
  assert.match(oneOff.blocking[0].error, /No CAD price on AE-1OFF/);
  // Timus: the SKU default needs a CAD price, but a minimum the rep enters (in CAD) is fine.
  const timus = (minimum) => P.buildQuote(S12, [{ uid: 6, family: 'timus', edition: 'advanced', agreement: 'standard', minimum, gateways: 1, userRate: 5, gatewayRate: 10, quantity: 50, discountPct: 0, ramp: false }], {}, cad);
  assert.match(timus('').blocking[0].error, /No CAD price on Timus SASE - Monthly Minimum.*Or enter the monthly minimum in CAD/);
  assert.deepEqual(timus(400).blocking, []);
  assert.equal(timus(400).lines[0].unitPrice, 400);
  // Optimize TDR tiers are USD only.
  const tdr = (n) => P.buildQuote(S12, [{ uid: 7, family: 'optimize365', edition: 'tenant', quantity: 5, tdrUsers: n, discountPct: 0, ramp: false }], {}, cad);
  assert.match(tdr(100).blocking[0].error, /Optimize TDR tiers are only set in USD/);
  assert.deepEqual(tdr(0).blocking, []);
  assert.equal(tdr(0).lines[0].unitPrice, 340);
});

test('NetSuite auto-split fields: qb_family and qb_line_type (New / Upsell / Co-term) on every line', () => {
  assert.deepEqual(P.activeProducts({ ae_product: 'AE Active', pb_product: 'PB Terminated', dns_product: 'DNS Active', optimize_product: '' }), ['autoelevate', 'dns']);
  assert.deepEqual(P.activeProducts(null), []);
  assert.equal(P.lineTypeFor('autoelevate', false, ['autoelevate']), 'Upsell');
  assert.equal(P.lineTypeFor('autoelevate', true, ['autoelevate']), 'coterm');
  assert.equal(P.lineTypeFor('dns', false, ['autoelevate']), 'New');
  assert.equal(P.lineTypeFor('dns', true, ['autoelevate']), 'New'); // co-term only on a product the company has
  assert.equal(P.lineTypeFor('dns', true, null), 'New'); // company unknown
  assert.equal(P.lineTypeLabel('coterm'), 'Co-term');
  // The deal's own product is never a co-term: on an AutoElevate Upsell deal the AutoElevate line is the upsell.
  assert.equal(P.pipelineFamily('7659799'), 'autoelevate');
  assert.equal(P.pipelineFamily('917642399'), 'optimize365');
  assert.equal(P.pipelineFamily('123'), null);
  assert.equal(P.canCoterm('autoelevate', ['autoelevate'], 'autoelevate'), false);
  assert.equal(P.canCoterm('autoelevate', ['autoelevate'], 'optimize365'), true);
  assert.equal(P.lineTypeFor('autoelevate', true, ['autoelevate'], 'autoelevate'), 'Upsell');
  assert.equal(P.lineTypeFor('autoelevate', true, ['autoelevate'], 'optimize365'), 'coterm');

  const setup = Object.assign({}, MSP, { activeProducts: ['autoelevate'] });
  const dnsRow = { uid: 9, family: 'dns', edition: 'standard', quantity: 600, tier: '', discountPct: 0, ramp: false };
  const q = P.buildQuote(setup, [ae({ coterm: true, ramp: true }), Object.assign({}, dnsRow, { coterm: true })], { enabled: true, months: 3 }, CATALOG);
  const byFamily = (f) => q.lines.filter((l) => l.qbFamily === f);
  assert.ok(byFamily('autoelevate').length > 0 && byFamily('autoelevate').every((l) => l.lineType === 'coterm'));
  assert.ok(byFamily('autoelevate').every((l) => !l.ramp)); // co-term rows never ramp
  assert.ok(byFamily('dns').length > 0 && byFamily('dns').every((l) => l.lineType === 'New'));
  assert.deepEqual(q.rows.map((r) => r.cotermAllowed), [true, false]); // the card shows Co-term on AutoElevate only
  const props = q.lines.map((l) => P.lineItemProperties(l, { billing: 'monthly', rampMonths: 3, sessionId: 's' }));
  assert.ok(props.every((p) => p.qb_family && p.qb_line_type));

  // Upsell without co-term.
  const up = P.buildQuote(setup, [ae()], {}, CATALOG);
  assert.ok(up.lines.every((l) => l.lineType === 'Upsell' && l.qbFamily === 'autoelevate'));
  // No company or no active products: every row is New and none offers Co-term.
  const none = P.buildQuote(MSP, [ae()], {}, CATALOG);
  assert.ok(none.lines.every((l) => l.lineType === 'New') && none.rows.every((r) => !r.cotermAllowed));
});

// ---------------------------------------------------------------------------
// Automatic co-term (Nov 2026)

const COTERM_CATALOG = P.indexCatalog(RECORDS.concat([
  prod('Advanced-AE-100-Agent-Commit-2026', 200, 'autoelevate', 'advanced', 'MSP', 'monthly', 100),
  prod('Advanced-AE-100-Agent-Commit-Additional-Agents+2026', 2, 'autoelevate', 'advanced', 'MSP', 'monthly', 100, 'additional'),
  prod('Advanced-AE-250-Agent-Commit-2026', 450, 'autoelevate', 'advanced', 'MSP', 'monthly', 250),
  prod('Advanced-AE-250-Agent-Commit-Additional-Agents+2026', 1.8, 'autoelevate', 'advanced', 'MSP', 'monthly', 250, 'additional'),
  prod('Standard-AE-100-Agent-Commit-2026', 105, 'autoelevate', 'standard', 'MSP', 'monthly', 100),
  prod('Standard-AE-100-Agent-Commit-Additional-Agents+2026', 1.05, 'autoelevate', 'standard', 'MSP', 'monthly', 100, 'additional'),
]));
const M2M = { ae_payment_terms: 'Month-to-Month', pb_payment_terms: 'Month-to-Month', dns_payment_terms: 'Month-to-Month', timus_payment_terms: 'Month-to-Month', optimize_payment_terms: 'Month-to-Month' };
const company = (active, commits) => ({ activeProducts: active, commits: Object.assign({}, M2M, commits) });

test('co-term: one row per active product except the deal\'s own, in product order', () => {
  const rows = P.cotermRows(company(['optimize365', 'autoelevate', 'dns'], { ae_agent_commit: '150', ae_sku_type: 'Advanced', dns_device_commit: '600', optimize_user_commit: '40' }), { dealFamily: 'optimize365', segment: 'MSP' });
  assert.deepEqual(rows.map((r) => r.family), ['autoelevate', 'dns']);
  assert.ok(rows.every((r) => r.coterm === true && r.discountPct === 0 && r.ramp === false && r.uid === undefined));
  assert.deepEqual(P.cotermRows(null), []);
  assert.deepEqual(P.cotermRows(company([], {})), []);
});

test('co-term: AutoElevate from AE Agent Commit and AE Feature Type; Grandfathered uses Standard SKUs', () => {
  for (const [type, want] of [['Standard', 'Standard'], ['Advanced', 'Advanced'], ['Advanced (GrandFathered)', 'Standard'], ['', 'Standard']]) {
    const [row] = P.cotermRows(company(['autoelevate'], { ae_agent_commit: '150', ae_sku_type: type }), { dealFamily: 'optimize365' });
    assert.equal(row.featureType, want, type);
    assert.equal(row.edition, want === 'Advanced' ? 'advanced' : 'standard');
    assert.equal(row.quantity, 150);
  }
  // 150 agents = the 100-agent plan + 50 additional agents.
  const [row] = P.cotermRows(company(['autoelevate'], { ae_agent_commit: '150', ae_sku_type: 'Advanced (GrandFathered)' }), { dealFamily: 'optimize365' });
  assert.match(row.cotermNote, /AE Agent Commit 150 · AE Feature Type Advanced \(GrandFathered\) → Standard SKUs/);
  const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['autoelevate'], dealFamily: 'optimize365' }), [Object.assign({ uid: 1 }, row)], {}, COTERM_CATALOG);
  assert.deepEqual(q.lines.map((l) => [l.sku, l.quantity, l.lineType]), [['Standard-AE-100-Agent-Commit-2026', 1, 'coterm'], ['Standard-AE-100-Agent-Commit-Additional-Agents+2026', 50, 'coterm']]);
  assert.equal(q.aeFeature.type, 'Standard');
  // An Advanced partner still co-terms on Advanced SKUs.
  const [adv] = P.cotermRows(company(['autoelevate'], { ae_agent_commit: '150', ae_sku_type: 'Advanced' }), { dealFamily: 'optimize365' });
  const qa = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['autoelevate'], dealFamily: 'optimize365' }), [Object.assign({ uid: 1 }, adv)], {}, COTERM_CATALOG);
  assert.equal(qa.lines[0].sku, 'Advanced-AE-100-Agent-Commit-2026');
});

test('co-term: the rep can still discount it, and co-term discounts never need approval (Dec 2026)', () => {
  const [row] = P.cotermRows(company(['autoelevate'], { ae_agent_commit: '1250', ae_sku_type: 'Standard' }), { dealFamily: 'dns' });
  const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['autoelevate'], dealFamily: 'dns' }), [Object.assign({ uid: 1 }, row, { discountPct: 45 })], {}, CATALOG);
  assert.ok(q.lines.every((l) => l.discountPct === 45 && l.lineType === 'coterm'));
  assert.equal(q.approval.required, false);
  // Written with Approval Discount 0 so the HubSpot approval workflow ignores it too.
  assert.ok(q.lines.every((l) => P.lineItemProperties(l, { billing: 'monthly', sessionId: 's' }).approval_discount === '0'));
  // The new product on the same quote still counts.
  const both = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['autoelevate'], dealFamily: 'dns' }), [Object.assign({ uid: 1 }, row, { discountPct: 45 }), dnsRow({ uid: 2, discountPct: 10, ramp: false })], {}, CATALOG);
  assert.equal(both.approval.level, 'ops'); // any DNS discount is Ops only (Dec 22 2026)
  assert.match(both.approval.reasons[0], /10% discount on DNS Filtering \(Ops only\)/);
});

test('co-term: Password Manager on a pack plan rounds up to whole 2026 User Packs; DNS adds additional devices', () => {
  const rows = P.cotermRows(company(['password', 'dns'], { pb_user_commit: '200', dns_device_commit: '600', pb_current_plan: 'pb - 100 user pack' }), { dealFamily: 'autoelevate' });
  const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['password', 'dns'], dealFamily: 'autoelevate' }), rows.map((r, i) => Object.assign({ uid: i + 1 }, r)), {}, CATALOG);
  const lines = q.lines.map((l) => [l.sku, l.quantity]);
  assert.deepEqual(lines, [['PB-100-User-Pack-2026', 2], ['DNS-500-Device-Commit-2026', 1], ['DNS-500-Device-Commit-Additional-Devices+2026', 100]]);
  assert.equal(rows[0].edition, 'pack');
  assert.match(rows[0].cotermNote, /PM Current Plan pb - 100 user pack → User Packs \(2026\)/);
});

test('co-term: Password Manager not on a pack plan co-terms on User Commit (PB6), with additional users', () => {
  for (const plan of ['msp bronze - 50 users', 'pb - 250 users', null]) {
    const [row] = P.cotermRows(company(['password'], { pb_user_commit: '150', pb_current_plan: plan }), { dealFamily: 'autoelevate' });
    assert.equal(row.edition, 'commit', String(plan));
    assert.match(row.cotermNote, new RegExp(`PM Current Plan ${plan || 'blank'} → User Commit \\(PB6\\)`));
    const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['password'], dealFamily: 'autoelevate' }), [Object.assign({ uid: 1 }, row)], {}, CATALOG);
    assert.deepEqual(q.lines.map((l) => [l.sku, l.quantity]), [['PB-100-User-Commit', 1], ['PB-100-User-Commit-Additional', 50]]);
  }
  assert.ok(P.cotermCompanyProperties().includes('pb_current_plan'));
});

test('retired 2026 User Packs (all inactive, Jan 2027): co-terms still use them; new lines cannot pick them', () => {
  const retired = RECORDS.map((r) => (r.properties.qb_edition === 'pack' ? { id: r.id, properties: Object.assign({}, r.properties, { hs_status: 'inactive' }) } : r));
  const cat = P.indexCatalog(retired);
  assert.deepEqual(cat.retiredEditions, ['password|pack']);
  assert.deepEqual(P.indexCatalog(RECORDS).retiredEditions, []); // before the switch nothing is retired
  assert.deepEqual(P.sellableEditions('password', 'MSP', cat).map((e) => e.value), ['commit']);
  assert.deepEqual(P.sellableEditions('password', 'MSP', CATALOG).map((e) => e.value), ['pack', 'commit']);
  // A pack-plan co-term prices on the inactive packs.
  const [row] = P.cotermRows(company(['password'], { pb_user_commit: '200', pb_current_plan: 'pm - 100 user pack' }), { dealFamily: 'autoelevate' });
  const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['password'], dealFamily: 'autoelevate' }), [Object.assign({ uid: 1 }, row)], {}, cat);
  assert.deepEqual(q.blocking, []);
  assert.deepEqual(q.lines.map((l) => [l.sku, l.quantity]), [['PB-100-User-Pack-2026', 2]]);
  assert.deepEqual(q.retiredEditions, ['password|pack']);
  // A new (non-co-term) pack line is blocked, card and server alike.
  const r = P.priceProduct({ uid: 2, family: 'password', edition: 'pack', quantity: 300, discountPct: 0 }, MSP, cat);
  assert.match(r.error, /Password Manager User Packs \(2026\) can't be sold on new quotes any more \(co-terms only\)\. Change edition to User Commit \(PB6\)\./);
});

test('co-term: a blank commit blocks the row until Ops fixes the company (nothing is guessed)', () => {
  const [row] = P.cotermRows(company(['password'], { pb_user_commit: null }), { dealFamily: 'autoelevate' });
  assert.equal(row.quantity, 0);
  assert.match(row.cotermNote, /PM User Commit blank/);
  const r = P.priceProduct(Object.assign({ uid: 1 }, row), MSP, CATALOG);
  assert.match(r.error, /no users commit for Password Manager, so it can't be co-termed yet\. Ask Ops/);
});

test('co-term: Timus re-signs the Timus Committed MRR as the monthly minimum; rates are optional and not written', () => {
  const [row] = P.cotermRows(company(['timus'], { timus_committed_mrr: '612.5', timus_user_commit: '90' }), { dealFamily: 'autoelevate' });
  assert.equal(row.minimum, 612.5);
  const setup = Object.assign({}, MSP, { activeProducts: ['timus'], dealFamily: 'autoelevate' });
  const q = P.buildQuote(setup, [Object.assign({ uid: 1 }, row)], {}, CATALOG);
  assert.deepEqual(q.blocking, []);
  assert.deepEqual(q.lines.map((l) => [l.sku, l.unitPrice, l.lineType]), [['Timus SASE - Monthly Minimum', 612.5, 'coterm']]);
  assert.match(q.rows[0].priced.hint, /Co-term at a \$612\.50\/mo monthly minimum/);
  const w = P.dealWrites(q, { setup });
  assert.equal(w.properties.timus_price_per_user, undefined); // the Timus deal fields are left alone
  assert.equal(w.properties.new_minimum_commitment_amount, undefined);
  // No Committed MRR on the company: the rep enters the minimum (the SKU price is never assumed).
  const [blank] = P.cotermRows(company(['timus'], { timus_committed_mrr: '' }), { dealFamily: 'autoelevate' });
  assert.match(P.priceProduct(Object.assign({ uid: 1 }, blank), MSP, CATALOG).error, /Timus Committed MRR is blank/);
  assert.equal(P.priceProduct(Object.assign({ uid: 1 }, blank, { minimum: 300 }), MSP, CATALOG).error, '');
});

test('co-term: Optimize365 per tenant when the company has a tenant commit (MSP), else per user', () => {
  const opt = (commits, segment = 'MSP') => P.cotermRows(company(['optimize365'], commits), { dealFamily: 'autoelevate', segment })[0];
  assert.deepEqual([opt({ optimize_user_commit: '40' }).edition, opt({ optimize_user_commit: '40' }).quantity], ['standard', 40]);
  const t = opt({ optimize_user_commit: '40', optimize_tenant_commit: '7' });
  assert.deepEqual([t.edition, t.quantity, t.cotermCounts], ['tenant', 7, { users: 40, tenants: 7 }]);
  assert.match(t.cotermNote, /Optimize Tenant Commit 7 \(Optimize User Commit 40 not used\)/);
  assert.deepEqual([opt({ optimize_tenant_commit: '7' }, 'ENT').edition, opt({ optimize_tenant_commit: '7' }, 'ENT').quantity], ['standard', 0]); // per tenant is MSP only
});

test('co-term: the company properties it reads', () => {
  const props = P.cotermCompanyProperties();
  for (const p of ['ae_agent_commit', 'ae_sku_type', 'ae_payment_terms', 'ae_current_discount__percentage____number_based', 'ae_initial_discount____property_', 'pb_user_commit', 'pb_current_discount__percentage____number_based', 'pb_initial_discount____property_', 'dns_device_commit', 'dns_current_discount__percentage____number_based', 'dns_initial_discount____property_', 'timus_committed_mrr', 'timus_current_discount__property', 'timus_initial_discount__property', 'optimize_user_commit', 'optimize_tenant_commit', 'optimize_current_discount__property', 'optimize_initial_discount__property']) assert.ok(props.includes(p), p);
  assert.ok(!props.includes('pack'));
  assert.ok(props.every((x) => typeof x === 'string'));
});

test('co-term: the discount starts at Current Discount, else Initial Discount, else 0 (fractions → percent)', () => {
  const ae1 = (commits) => P.cotermRows(company(['autoelevate'], Object.assign({ ae_agent_commit: '1250' }, commits)), { dealFamily: 'dns' })[0];
  assert.equal(ae1({ ae_current_discount__percentage____number_based: '0.10', ae_initial_discount____property_: '0.20' }).discountPct, 10);
  assert.equal(ae1({ ae_current_discount__percentage____number_based: '0', ae_initial_discount____property_: '0.20' }).discountPct, 0); // 0 is known
  assert.equal(ae1({ ae_current_discount__percentage____number_based: null, ae_initial_discount____property_: '0.20' }).discountPct, 20);
  assert.equal(ae1({ ae_current_discount__percentage____number_based: '', ae_initial_discount____property_: '0.375' }).discountPct, 37.5);
  assert.equal(ae1({}).discountPct, 0);
  assert.equal(ae1({ ae_current_discount__percentage____number_based: '15' }).discountPct, 15); // already a percent
  assert.match(ae1({ ae_initial_discount____property_: '0.2' }).cotermNote, /AE Initial Discount 20%$/);
  assert.match(ae1({ ae_current_discount__percentage____number_based: '0.1' }).cotermNote, /AE Current Discount 10%$/);
  const timus = P.cotermRows(company(['timus'], { timus_committed_mrr: '500', timus_current_discount__property: '0.05' }), { dealFamily: 'dns' })[0];
  assert.equal(timus.discountPct, 5);
});

test('co-term: saved or submitted co-term rows are reset to the company record, keeping only the discount', () => {
  const seeds = P.cotermRows(company(['autoelevate', 'dns'], { ae_agent_commit: '1250', ae_sku_type: 'Standard', dns_device_commit: '600' }), { dealFamily: 'optimize365' });
  const saved = [
    { uid: 4, family: 'autoelevate', coterm: true, edition: 'advanced', featureType: 'Advanced', quantity: 9999, discountPct: 22 },
    { uid: 5, family: 'password', coterm: true, edition: 'pack', quantity: 200, discountPct: 5 }, // can't co-term any more
    { uid: 6, family: 'optimize365', edition: 'standard', quantity: 40, discountPct: 0 },
  ];
  const out = P.refreshCoterms(saved, seeds);
  assert.deepEqual(out.map((p) => [p.uid, p.family, !!p.coterm, p.quantity, p.featureType || '', p.discountPct]), [[4, 'autoelevate', true, 1250, 'Standard', 22], [5, 'password', false, 200, '', 5], [6, 'optimize365', false, 40, '', 0]]);
});

test('co-term: only products paid Month-to-Month; Annual Payments, Quarterly, One Time or blank terms are an Upsell', () => {
  const props = { ae_product: 'AE Active', ae_payment_terms: 'Annual Payments', pb_product: 'PB Active', pb_payment_terms: 'Month-to-Month', dns_product: 'DNS Active', dns_payment_terms: 'Quarterly', timus_product: 'Timus Active', optimize_product: 'Optimize Active', optimize_payment_terms: 'One Time' };
  assert.deepEqual(P.cotermProducts(props), ['password']);
  assert.deepEqual(P.cotermProducts(null), []);
  // Rows: only Password Manager is added (from loadDeal's list, or worked out from the commits).
  const fromList = P.cotermRows({ activeProducts: ['autoelevate', 'password', 'dns', 'timus', 'optimize365'], cotermProducts: ['password'], commits: {} }, { dealFamily: 'autoelevate' });
  assert.deepEqual(fromList.map((r) => r.family), ['password']);
  const worked = P.cotermRows({ activeProducts: ['autoelevate', 'password', 'dns', 'timus', 'optimize365'], commits: props }, { dealFamily: 'timus' });
  assert.deepEqual(worked.map((r) => r.family), ['password']);
  // An annual AutoElevate partner on an Optimize deal: a co-term row (an older saved quote) counts as an Upsell.
  const setup = Object.assign({}, MSP, { activeProducts: ['autoelevate'], cotermProducts: [], dealFamily: 'optimize365' });
  const q = P.buildQuote(setup, [ae({ coterm: true, ramp: false })], {}, CATALOG);
  assert.ok(q.lines.every((l) => l.lineType === 'Upsell') && !q.rows[0].cotermAllowed);
  // Month-to-Month: co-term.
  const ok = P.buildQuote(Object.assign({}, setup, { cotermProducts: ['autoelevate'] }), [ae({ coterm: true, ramp: false })], {}, CATALOG);
  assert.ok(ok.lines.every((l) => l.lineType === 'coterm'));
  assert.equal(P.lineTypeFor('autoelevate', true, ['autoelevate'], null, []), 'Upsell');
});

test('co-term: never on a Downgrade Pipeline deal (the partner signs a new 12-month commit)', () => {
  const co = company(['autoelevate', 'dns'], { ae_agent_commit: '1250', dns_device_commit: '600' });
  assert.equal(P.cotermRows(co, { dealFamily: null, pipeline: '30582866' }).length, 0);
  assert.equal(P.cotermRows(co, { dealFamily: null, pipeline: 30582866 }).length, 0);
  assert.equal(P.cotermRows(co, { dealFamily: 'optimize365', pipeline: '917642399' }).length, 2);
  assert.equal(P.pipelineAllowsCoterm('30582866'), false);
  assert.equal(P.pipelineAllowsCoterm('7659799'), true);
  assert.equal(P.pipelineAllowsCoterm(null), true);
  // A saved co-term row on a Downgrade deal becomes a normal row (Upsell, since the partner is Active).
  const out = P.refreshCoterms([{ uid: 1, family: 'autoelevate', coterm: true, quantity: 500, discountPct: 10 }], P.cotermRows(co, { pipeline: '30582866' }));
  assert.equal(out[0].coterm, false);
  const q = P.buildQuote(Object.assign({}, MSP, { activeProducts: ['autoelevate'], cotermProducts: [], dealFamily: null }), [ae({ coterm: true, ramp: false })], {}, CATALOG);
  assert.ok(q.lines.every((l) => l.lineType === 'Upsell'));
});

test('line type: every line on a Downgrade Pipeline deal is Downgrade', () => {
  assert.equal(P.isDowngradePipeline('30582866'), true);
  assert.equal(P.isDowngradePipeline('7659799'), false);
  assert.equal(P.lineTypeLabel('Downgrade'), 'Downgrade');
  const setup = Object.assign({}, MSP, { activeProducts: ['autoelevate'], cotermProducts: [], dealFamily: null, downgrade: true });
  const q = P.buildQuote(setup, [ae({ coterm: true, ramp: false }), dnsRow({ ramp: false })], {}, CATALOG);
  assert.deepEqual([...new Set(q.lines.map((l) => l.qbFamily))].sort(), ['autoelevate', 'dns']); // the active product and a new one
  assert.ok(q.lines.every((l) => l.lineType === 'Downgrade'));
  assert.equal(P.lineItemProperties(q.lines[0], { billing: 'monthly', sessionId: 'qb-1', currency: 'USD' }).qb_line_type, 'Downgrade');
});

test('co-term removal: only the co-term removers may leave a co-term product off', () => {
  assert.equal(P.canRemoveCoterms('tbrown@cyberfox.com'), true);
  assert.equal(P.canRemoveCoterms(' ABellini@CyberFOX.com '), true);
  assert.equal(P.canRemoveCoterms('hlampert@cyberfox.com'), true);
  assert.equal(P.canRemoveCoterms('amunson@cyberfox.com'), true);
  assert.equal(P.canRemoveCoterms('rep@cyberfox.com'), false);
  assert.equal(P.canRemoveCoterms(''), false);
  assert.equal(P.canRemoveCoterms(null), false);

  const seeds = [{ family: 'autoelevate' }, { family: 'dns' }];
  const setup = { billing: 'monthly', agreementLength: '12 Months' };
  const opt = { family: 'optimize365' };
  // A product counts as carried as a co-term, a normal row or a one-off SKU of it.
  assert.deepEqual(P.missingCoterms([opt, { family: 'autoelevate', coterm: true }], seeds), ['dns']);
  assert.deepEqual(P.missingCoterms([opt, { family: 'oneoff', baseFamily: 'dns' }, { family: 'autoelevate' }], seeds), []);

  const products = [opt, { family: 'autoelevate', coterm: true }];
  assert.equal(P.cotermRemovalError({ products, seeds, setup, email: 'tbrown@cyberfox.com' }), null);
  assert.match(P.cotermRemovalError({ products, seeds, setup, email: 'rep@cyberfox.com' }), /only be removed by Trevor Brown, Anthony Bellini, Harry Lampert, Alex Munson\. Add the DNS Filtering co-term back/);
  assert.match(P.cotermRemovalError({ products, seeds, setup, email: '' }), /DNS Filtering/);
  // Editing a quote a remover already took DNS off is fine for anyone; a newly missing product isn't.
  const editingState = { setup: { removedCoterms: ['dns'] } };
  assert.equal(P.cotermRemovalError({ products, seeds, setup, email: 'rep@cyberfox.com', editingState }), null);
  assert.match(P.cotermRemovalError({ products: [opt], seeds, setup, email: 'rep@cyberfox.com', editingState }), /AutoElevate co-term/);
  // Month-to-Month quotes never carry co-terms; nothing missing, nothing to check.
  assert.equal(P.cotermRemovalError({ products: [{ family: 'autoelevate' }], seeds, setup: { billing: 'm2m', agreementLength: '12 Months - Month-to-Month' }, email: 'rep@cyberfox.com' }), null);
  assert.equal(P.cotermRemovalError({ products: [opt, { family: 'autoelevate', coterm: true }, { family: 'dns', coterm: true }], seeds, setup, email: 'rep@cyberfox.com' }), null);

  const base = { setup: { segment: 'MSP', billing: 'monthly', agreementLength: '12 Months', templateId: '1', expirationDate: '2026-12-31' }, products: [{ family: 'dns', quantity: 600, discountPct: 0 }] };
  assert.deepEqual(P.validateSubmission(Object.assign({}, base, { setup: Object.assign({}, base.setup, { removedCoterms: ['dns'] }) })), []);
  assert.ok(P.validateSubmission(Object.assign({}, base, { setup: Object.assign({}, base.setup, { removedCoterms: ['nope'] }) })).some((e) => /removedCoterms/.test(e)));
  assert.ok(P.validateSubmission(Object.assign({}, base, { setup: Object.assign({}, base.setup, { removedCoterms: 'dns' }) })).some((e) => /removedCoterms/.test(e)));
});

test('co-term: no AutoElevate co-term when the company buys through Pax8 or BeMSP (Distributor)', () => {
  const props = (distributor) => ({ ae_product: 'AE Active', ae_payment_terms: 'Month-to-Month', pb_product: 'PB Active', pb_payment_terms: 'Month-to-Month', distributor });
  // Pax8 / BeMSP: AutoElevate drops out, other products still co-term.
  assert.deepEqual(P.cotermProducts(props('Pax8')), ['password']);
  assert.deepEqual(P.cotermProducts(props('BeMSP')), ['password']);
  assert.deepEqual(P.cotermProducts(props('pax8')), ['password'], 'case-insensitive');
  assert.deepEqual(P.cotermProducts(props('SHI;Pax8')), ['password'], 'multi-select value');
  // Any other distributor, or direct (blank): AutoElevate co-terms as before.
  for (const d of ['TD Synnex', 'D&H Distribution', '', null, undefined]) assert.deepEqual(P.cotermProducts(props(d)), ['autoelevate', 'password'], `distributor ${d}`);
  assert.equal(P.cotermExcludedByDistributor('password', { distributor: 'Pax8' }), false, 'only AutoElevate is excluded');
  // The card's fallback (rows worked out from the commits) reads Distributor too, so it's loaded with the company.
  assert.ok(P.cotermCompanyProperties().includes('distributor'));
  const rows = P.cotermRows({ activeProducts: ['autoelevate', 'password'], commits: Object.assign({}, M2M, { distributor: 'Pax8', ae_agent_commit: '150', pb_user_commit: '200' }) }, { dealFamily: 'password' });
  assert.deepEqual(rows.map((r) => r.family), []);
  const onDns = P.cotermRows({ activeProducts: ['autoelevate', 'password'], commits: Object.assign({}, M2M, { distributor: 'BeMSP', ae_agent_commit: '150', pb_user_commit: '200' }) }, { dealFamily: 'dns' });
  assert.deepEqual(onDns.map((r) => r.family), ['password']);
  const direct = P.cotermRows({ activeProducts: ['autoelevate', 'password'], commits: Object.assign({}, M2M, { distributor: '', ae_agent_commit: '150', pb_user_commit: '200' }) }, { dealFamily: 'password' });
  assert.deepEqual(direct.map((r) => r.family), ['autoelevate']);
  // AutoElevate added by hand on a Pax8 partner is an Upsell, never a Co-term.
  const setup = Object.assign({}, MSP, { activeProducts: ['autoelevate', 'password'], cotermProducts: P.cotermProducts(props('Pax8')), dealFamily: 'password' });
  const q = P.buildQuote(setup, [ae({ coterm: true, ramp: false })], {}, CATALOG);
  assert.ok(q.lines.every((l) => l.lineType === 'Upsell'));
});

test('quote expiry: the picked date is saved as the end of that day in Eastern time, and read back as the same date', () => {
  // Winter (EST, UTC-5) and summer (EDT, UTC-4), plus both daylight-saving change days.
  assert.equal(P.quoteExpiryTimestamp('2026-12-31'), '2027-01-01T04:59:59.999Z');
  assert.equal(P.quoteExpiryTimestamp('2027-07-15'), '2027-07-16T03:59:59.999Z');
  assert.equal(P.quoteExpiryTimestamp('2027-03-14'), '2027-03-15T03:59:59.999Z'); // clocks go forward that morning
  assert.equal(P.quoteExpiryTimestamp('2027-11-07'), '2027-11-08T04:59:59.999Z'); // clocks go back that morning
  assert.equal(P.quoteExpiryTimestamp(''), '');
  // Read back: HubSpot's own end-of-day value, the old builder's midnight UTC value, epoch ms, plain dates.
  assert.equal(P.quoteExpiryDate('2027-01-01T04:59:59.999Z'), '2026-12-31');
  assert.equal(P.quoteExpiryDate('2026-12-31T00:00:00Z'), '2026-12-31');
  assert.equal(P.quoteExpiryDate('2026-12-31T00:00:00.000Z'), '2026-12-31');
  assert.equal(P.quoteExpiryDate(String(Date.parse('2027-07-16T03:59:59.999Z'))), '2027-07-15');
  assert.equal(P.quoteExpiryDate('2026-11-20'), '2026-11-20');
  assert.equal(P.quoteExpiryDate(null), null);
  for (const d of ['2026-12-31', '2027-03-14', '2027-07-15', '2027-11-07']) assert.equal(P.quoteExpiryDate(P.quoteExpiryTimestamp(d)), d);
});
