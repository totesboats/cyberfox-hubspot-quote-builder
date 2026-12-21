// Tags the current price book's products with the qb_* properties the Quote Builder reads.
//   node scripts/tag-products.mjs            # dry run → product-tagging-review.csv
//   node scripts/tag-products.mjs --apply    # tags "ok" rows, clears "untag" rows
// Review the CSV first: rows marked "conflict" or "skip" are never written; fix them in
// HubSpot (or tag by hand) and re-run. Safe to re-run any time.
import { writeFileSync } from 'node:fs';
import { hs, searchAll, apply, csv, HS_PATHS } from './lib/api.mjs';
import { TIMUS, OPTIMIZE_TDR, BAND_PRICING } from '../shared/config.mjs';

// The price book the builder sells from. For a new price book (e.g. the 2027 SKUs) change this one
// value and run tag-products (dry run, then Apply): the new folders get tagged and the previous
// book's products are untagged, so reps only see current prices. Steps: NEW-PRICE-BOOK.md.
export const PRICE_BOOK = '2026';

// Which product folders feed the builder, and what they mean. Folders without a year don't change with the price book.
const book = (prefix) => new RegExp(`^${prefix} ${PRICE_BOOK}`);
// AutoElevate (from 2027): permanent SKUs with no year, in the permanent "AutoElevate - Standard" / "AutoElevate -
// Advanced" folders; prices are updated on the same products each year. The 2026 folders stay matched until the
// Jan 2027 switch (only active products are tagged, so the inactive permanent SKUs don't clash with them until then).
const FOLDER_RULES = [
  { folder: /^AutoElevate - Standard( 2026)?$/, family: 'autoelevate', edition: 'standard' },
  { folder: /^AutoElevate - Advanced( 2026)?$/, family: 'autoelevate', edition: 'advanced' },
  { folder: book('DNS Filtering -'), family: 'dns', edition: 'standard' },
  { folder: book('Password Boss -'), family: 'password', edition: 'pack' },
  { folder: /^Password Boss 6/, family: 'password', edition: 'commit' },
  { folder: /^Optimize365/, family: 'optimize365', edition: 'standard' },
  { folder: book('Timus - Advanced'), family: 'timus', edition: 'advanced' },
  { folder: book('Bundles -'), family: 'bundle', edition: 'standard' },
  // Partner products (Dec 2026).
  { folder: /^MSP Process$/i, family: 'mspprocess', edition: 'standard' },
  { folder: /^Black ?point$/i, family: 'blackpoint', edition: 'response' },
  { folder: /^ThreatMate$/i, family: 'threatmate', edition: 'standard' },
];
// Custom or retired AutoElevate plans that share the permanent folders but aren't in the price catalogue
// (Lyra plans, one-off sizes, duplicates). Never offered in the builder, whatever their status.
const LEGACY_AE_SKUS = new Set([
  'Standard-AE-1500-Agent-Annual-Commit', 'Advanced-AE-32000-Agent-Annual-Commit-E', 'Standard-AE-400-Agent-Commit-Annual',
  'Advanced-AE-400-Agent-Annual-Commit', 'Standard-AE-2000-Agent-Annual-Commit-E', 'M2M-Standard-AE-500-Agent-Commit-Additional-Agents-E+',
  'M2M-Advanced-AE-500-Agent-Commit-Additional-Agents-E+', 'M2M-Advanced-AE-500-Agent-Commit-E', 'M2M-Standard-AE-500-Agent-Commit-E',
  'Advanced-AE-40000-Agent-Commit', 'Advanced-AE-16000-Agent-Monthly-Commit-E', 'Standard-AE-1000-Agent-Commit-Monthly-Lyra-Additional-Agents+',
  'Standard-AE-1000-Agent-Commit-Monthly-Lyra', 'Advanced-AE-1000-Agent-Commit-Monthly-Lyra-Additional-Agents+', 'Advanced-AE-1000-Agent-Commit-Monthly-Lyra',
  'Advanced-AE-2500-Agent-Commit-Monthly-Lyra-Additional-Agents+', 'Advanced-AE-2500-Agent-Commit-Monthly-Lyra', 'M2M-Standard-AE-350-Agent-Commit-E1',
  'M2M-Standard-AE-350-Agent-Commit-E', 'AE-10000-Agent-Commit', 'AE-200-Agent-Commit-Additional-Agents+',
]);
// MSP Process Verification Plus: technicians included in the plan (the base SKUs' description says "5 Technicians").
const MSP_PROCESS_PLAN_TECHNICIANS = 5;
const SATGAT_TIER = Object.fromEntries(Object.entries(TIMUS.satgatSkuByMinimum).map(([min, sku]) => [sku, Number(min)]));

export function classify(p) {
  const name = (p.name || '').trim();
  const sku = (p.hs_sku || '').trim();
  const folder = (p.hs_folder || '').replace(/ \(auto_generated.*$/, '');
  const rule = FOLDER_RULES.find((r) => r.folder.test(folder));
  if (!rule) return null;
  const n = name.toLowerCase();
  const tags = { qb_family: rule.family, qb_edition: rule.edition };
  if (/1off/i.test(sku)) return { tags, status: 'skip', note: 'one-off SKU' };
  if (rule.family === 'autoelevate' && (LEGACY_AE_SKUS.has(sku) || /lyra/i.test(sku))) return { tags, status: 'skip', note: 'custom or retired AutoElevate plan (not in the price catalogue)' };
  if (rule.edition === 'commit' && /pack/i.test(name)) return { tags, status: 'skip', note: 'legacy user pack in the PB6 folder' };

  if (rule.family === 'mspprocess') return classifyMspProcess(p, name, tags);
  if (rule.family === 'blackpoint') return classifyBlackpoint(p, name, tags);
  if (rule.family === 'threatmate') {
    // Armor: one band-priced product (bands in BAND_PRICING, shared/config.mjs), sold to MSP and Enterprise.
    if (sku !== BAND_PRICING.threatmate.sku && name !== BAND_PRICING.threatmate.sku) return { tags, status: 'skip', note: 'not the Armor product' };
    Object.assign(tags, { qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '1' });
    return { tags, status: 'ok', note: 'ThreatMate Armor (band prices in config; MSP and Enterprise)' };
  }

  if (rule.family === 'timus') {
    if (sku === TIMUS.minimumSku) Object.assign(tags, { qb_component: 'minimum', qb_tier: '' });
    else if (SATGAT_TIER[sku]) Object.assign(tags, { qb_component: 'satgat', qb_tier: String(SATGAT_TIER[sku]) });
    else if (TIMUS.enc.skuPattern.test(sku)) {
      // Endpoint Network Control: plan + Additional Endpoints; Enterprise SKUs end in -E / -E+.
      const plan = sku.match(TIMUS.enc.skuPattern)[1];
      const segment = /-E\+?$/i.test(sku) ? 'ENT' : 'MSP';
      Object.assign(tags, { qb_component: /additional/i.test(sku) ? 'additional' : 'base', qb_tier: plan, qb_segment: segment, qb_billing: 'monthly' });
      return { tags, status: 'ok', note: `Timus ${TIMUS.enc.label} ${segment}` };
    } else return { tags, status: 'skip', note: 'unrecognised Timus SKU' };
    return { tags: Object.assign(tags, { qb_segment: 'MSP', qb_billing: 'monthly' }), status: 'ok', note: '' };
  }

  if (rule.family === 'optimize365') {
    // Optimize TDR (Nov 2026): one volume-priced product; its tiers live in OPTIMIZE_TDR (shared/config.mjs).
    if (sku === OPTIMIZE_TDR.sku || /^Optimize TDR$/i.test(name)) {
      Object.assign(tags, { qb_edition: OPTIMIZE_TDR.edition, qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: '1' });
      return { tags, status: 'ok', note: 'Optimize TDR add-on (volume tiers in config)' };
    }
    // MSP per-tenant plans (Nov 2026): "Optimize365 25 Tenant Plan" + "... Additional Tenants". Billing defaults
    // to monthly: the plans are monthly-only and one of them has no billing frequency set in HubSpot.
    const tenant = name.match(/(\d+) Tenant Plan/i);
    if (tenant) {
      Object.assign(tags, { qb_edition: 'tenant', qb_component: /additional/i.test(name) ? 'additional' : 'base', qb_segment: 'MSP', qb_billing: p.recurringbillingfrequency === 'annually' ? 'annual' : 'monthly', qb_tier: tenant[1] });
      return { tags, status: 'ok', note: 'MSP Optimize365 per tenant' };
    }
    // Retired Oct 2026 per-tenant/TDR SKUs (Tenant Base, Additional Tenant, TDR – User Base / Additional User).
    if (/tenant|^TDR\b/i.test(name)) return { tags: Object.fromEntries(QB_FIELDS.map((f) => [f, ''])), status: 'untag', note: 'retired Oct 2026 Optimize365 tenant/TDR SKU' };
  }

  tags.qb_component = /additional/i.test(name) ? 'additional' : 'base';
  tags.qb_segment = /enterprise/i.test(name) || /-E(\+|-|$)|-ENT/.test(sku) ? 'ENT' : 'MSP';
  tags.qb_billing = /month-to-month/i.test(n) || /M2M/.test(sku) ? 'm2m' : /annual/i.test(n) || p.recurringbillingfrequency === 'annually' ? 'annual' : 'monthly';
  const m = name.match(/(\d+) (?:Agent|Device|User)/) || name.match(/Bundle (\d+)/) || name.match(/(\d+) Additional/);
  if (!m) return { tags, status: 'skip', note: 'no tier number in the product name' };
  tags.qb_tier = m[1];
  return { tags, status: 'ok', note: '' };
}

// MSP Process Verification Plus: "Verification Plus MSP" / "... ENT" (+ " Month-to-Month") is the 5-technician
// plan; "Verification Plus Additional Technicians MSP|ENT" (+ " Month-to-Month") is the overage. Annual (billed
// monthly) unless the name says Month-to-Month. A SKU without MSP or ENT in its name is left out.
function classifyMspProcess(p, name, tags) {
  const segment = /\bENT\b|enterprise/i.test(name) ? 'ENT' : /\bMSP\b/.test(name.replace(/^MSP Process/i, '')) ? 'MSP' : null;
  if (!segment) return { tags, status: 'skip', note: 'no MSP or ENT in the name' };
  const included = Number(((p.description || '').match(/(\d+)\s+Technicians?/i) || [])[1]) || MSP_PROCESS_PLAN_TECHNICIANS;
  Object.assign(tags, {
    qb_component: /additional/i.test(name) ? 'additional' : 'base',
    qb_segment: segment,
    qb_billing: /month-to-month/i.test(name) ? 'm2m' : 'monthly',
    qb_tier: String(/additional/i.test(name) ? MSP_PROCESS_PLAN_TECHNICIANS : included),
  });
  return { tags, status: 'ok', note: 'MSP Process Verification Plus' };
}

// Blackpoint: "Response Bundle Non-Pooled 250 Endpoints", "MDR Essentials 250 Endpoints", "CR Essentials 250 Endpoints".
// Endpoint packages, Annual (billed monthly), sold to MSP and Enterprise (tagged MSP; the builder serves both).
// "MDR Essentials No Commit Endpoints" is month-to-month per endpoint, which isn't sold through the builder.
function classifyBlackpoint(p, name, tags) {
  if (/no commit/i.test(name)) return { tags, status: 'skip', note: 'no-commit (month-to-month) SKU; Blackpoint is sold Annual only' };
  const edition = /response bundle/i.test(name) ? 'response' : /^MDR Essentials/i.test(name) ? 'mdr' : /^CR Essentials/i.test(name) ? 'cr' : null;
  const m = name.match(/(\d+) Endpoints/i);
  if (!edition || !m) return { tags, status: 'skip', note: 'unrecognised Blackpoint SKU' };
  Object.assign(tags, { qb_edition: edition, qb_component: 'base', qb_segment: 'MSP', qb_billing: 'monthly', qb_tier: m[1] });
  return { tags, status: 'ok', note: 'Blackpoint (MSP and Enterprise)' };
}

export const QB_FIELDS = ['qb_family', 'qb_edition', 'qb_segment', 'qb_billing', 'qb_tier', 'qb_component'];

// What happens to each active product: ok (tag), skip / conflict (left alone), untag (clear old tags).
export function planTagging(products) {
  const rows = [];
  for (const p of products) {
    const base = { id: p.id, sku: p.properties.hs_sku, name: p.properties.name, price: p.properties.hs_price_usd };
    const c = classify(p.properties);
    if (!c) {
      // Tagged earlier but no longer in a builder folder (e.g. last year's price book): clear it so the card stops offering it.
      if (p.properties.qb_family) rows.push({ ...base, ...Object.fromEntries(QB_FIELDS.map((f) => [f, ''])), status: 'untag', note: `was ${p.properties.qb_family}; not in the ${PRICE_BOOK} builder folders` });
      continue;
    }
    rows.push({ ...base, ...c.tags, status: c.status, note: c.note });
  }

  // Two products claiming the same slot → both become conflicts.
  const slot = (r) => [r.qb_family, r.qb_edition, r.qb_segment, r.qb_billing, r.qb_component, r.qb_tier].join('|');
  const seen = new Map();
  for (const r of rows.filter((r) => r.status === 'ok')) {
    const k = slot(r);
    if (seen.has(k)) {
      for (const other of [seen.get(k), r]) Object.assign(other, { status: 'conflict', note: `same slot as another SKU (${k})` });
    } else seen.set(k, r);
  }
  return rows;
}

async function main() {
  const products = await searchAll('products', {
    filterGroups: [{ filters: [{ propertyName: 'hs_status', operator: 'EQ', value: 'active' }] }],
    properties: ['name', 'hs_sku', 'hs_folder', 'hs_price_usd', 'recurringbillingfrequency', 'qb_family', 'description'],
  });
  const rows = planTagging(products);

  writeFileSync('product-tagging-review.csv', csv(rows));
  const count = (s) => rows.filter((r) => r.status === s).length;
  console.log(`Price book ${PRICE_BOOK}: ${rows.length} products: ${count('ok')} ok, ${count('conflict')} conflict, ${count('skip')} skip, ${count('untag')} untag → product-tagging-review.csv`);

  if (!apply) return console.log('Dry run. Review the CSV, then re-run with --apply.');
  const writes = rows.filter((r) => r.status === 'ok' || r.status === 'untag');
  for (let i = 0; i < writes.length; i += 100) {
    const inputs = writes.slice(i, i + 100).map((r) => ({ id: r.id, properties: Object.fromEntries(QB_FIELDS.map((f) => [f, r[f]])) }));
    await hs(`${HS_PATHS.objects}/products/batch/update`, { method: 'POST', body: { inputs } });
    console.log(`updated ${Math.min(i + 100, writes.length)}/${writes.length}`);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await main();
