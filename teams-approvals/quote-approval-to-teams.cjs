// HubSpot workflow custom code action: "Quote Approval to Teams".
// Runs when a quote's Internal quote status becomes Pending approval. Reads the quote, its deal, company,
// owner and line items, builds a Teams Adaptive Card (overview + line items + an Approved button), and sends
// it to the Power Automate flow that posts it in the approvals channel and handles the click.
//
// Paste this whole file into the workflow's custom code action (Node.js 24.x).
// This file is plain ASCII on purpose (non-ASCII characters are \u escapes), so copying it through Windows
// PowerShell or Notepad can't garble characters like the em dash or middle dot.
// Secrets (Settings -> workflow custom code secrets; never in this file):
//   QUOTE_APPROVALS_HUBSPOT_TOKEN  "Quote Approvals (Microsoft Teams)" private app token, read scopes: crm.objects.quotes.read, crm.objects.deals.read,
//                                  crm.objects.companies.read, crm.objects.line_items.read, crm.objects.owners.read
//   QUOTE_APPROVALS_FLOW_URL       the Power Automate "When a HTTP request is received" URL (it contains a key).
//                                  Set it to dry-run to read the quote and build the card without sending it.
//   QUOTE_APPROVALS_FLOW_KEY       optional for now: shared key sent in the x-cfx-flow-key header. Add it when the flow's
//                                  header check is turned on (same value as quote-approval-flow-key in Key Vault).
// Output fields: posted ("yes", or "dry-run"), approver (routed approver's name), reasons (why approval is
// needed), lines (line items on the card), cardBytes (card size; Teams allows about 28,000).

const CONFIG = {
  portalId: 2585282,
  apiVersion: '2026-09',
  // Who approves, by the deal's Sales Team (matches the Quote Approval Workflow). HubSpot owner IDs.
  approverBySalesTeam: {
    MSP: 52200549, // Tina Harvey
    ENT: 189572944, // Adam Friedman
    AM: 94415503, // Julie Webb
  },
  // Ops can approve any quote, including their own; they're the only approvers of Ops-only quotes.
  opsApprovers: [203165110, 2100374439, 16957424, 52200551], // Trevor Brown, Harry Lampert, Alex Munson, Anthony Bellini
  // Approval policy per product (Dec 22 2026; keep in step with the HubSpot line item property "Approval Level"
  // that the Quote Approval Workflow branches on, and the Quote Builder's APPROVAL_RULES). Discount (whole %) and
  // ramp (total months): up to `auto` = pre-approved, up to `manager` = sales manager or Ops, above = Ops only.
  // Ramp lines count as the ramp, not a discount; co-term lines never count. The highest result on the quote wins.
  approvalRules: {
    dns: { label: 'DNS Filtering', discount: { auto: 0, manager: 0 }, ramp: { auto: 0, manager: 0 } },
    password: { label: 'Password Manager', discount: { auto: 0, manager: 0 }, ramp: { auto: 0, manager: 2 } },
    optimize365: { label: 'Optimize365', discount: { auto: 0, manager: 30 }, ramp: { auto: 1, manager: 5 } },
    autoelevate: { label: 'AutoElevate', discount: { auto: 10, manager: 30 }, ramp: { auto: 2, manager: 5 } },
    default: { label: null, discount: { auto: 0, manager: 50 }, ramp: { auto: 0, manager: 5 } },
  },
  // When one of the Ops approvers requests approval themselves, the quote is approved straight away (no Teams card).
  autoApproveForOps: true,
  // Seconds to let the Quote Approval Workflow finish setting up its approval before auto-approving.
  autoApproveDelaySeconds: 8,
  maxLinesOnCard: 25,
};

const BASE = 'https://api.hubapi.com';
const OBJ = `/crm/objects/${CONFIG.apiVersion}`;

const QUOTE_PROPS = ['hs_title', 'hs_status', 'hs_quote_amount', 'hs_currency', 'hs_expiration_date', 'hubspot_owner_id', 'hs_template_type', 'hs_quote_number', 'hs_tcv'];
const DEAL_PROPS = ['dealname', 'sales_team', 'agreement_length', 'payment_terms', 'payment_method', 'invoice_terms', 'deal_currency_code'];
const LINE_PROPS = [
  'name', 'hs_sku', 'quantity', 'price', 'hs_discount_percentage', 'discount', 'amount', 'recurringbillingfrequency',
  'hs_recurring_billing_period', 'hs_term_in_months', 'hs_position_on_quote', 'ramp', 'approval_discount', 'approval_ramp_months',
  'qb_line_type', 'qb_family', 'qb_ramp_months',
];

// ---------------------------------------------------------------------------
// HubSpot API

function makeClient(token, fetchImpl) {
  const f = fetchImpl || fetch;
  return async function hs(path, { method = 'GET', body } = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await f(BASE + path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      const text = await res.text();
      const data = text ? JSON.parse(text) : null;
      if (!res.ok) throw new Error(`HubSpot ${method} ${path.split('?')[0]} failed (${res.status}): ${(data && data.message) || text.slice(0, 200)}`);
      return data;
    }
  };
}

async function associatedIds(hs, fromType, fromId, toType) {
  const res = await hs(`/crm/associations/${CONFIG.apiVersion}/${fromType}/${toType}/batch/read`, { method: 'POST', body: { inputs: [{ id: String(fromId) }] } });
  return ((res && res.results) || []).flatMap((r) => (r.to || []).map((t) => String(t.toObjectId)));
}

async function owner(hs, ownerId) {
  if (!ownerId) return null;
  try {
    const o = await hs(`/crm/owners/${CONFIG.apiVersion}/${encodeURIComponent(ownerId)}`);
    return { id: String(o.id), userId: o.userId != null ? String(o.userId) : '', name: [o.firstName, o.lastName].filter(Boolean).join(' ') || o.email || String(o.id), email: String(o.email || '').toLowerCase() };
  } catch (err) {
    return null;
  }
}

async function loadQuote(hs, quoteId) {
  const quote = await hs(`${OBJ}/quotes/${encodeURIComponent(quoteId)}?properties=${QUOTE_PROPS.join(',')}`);
  const [dealIds, companyIds, lineIds] = await Promise.all([
    associatedIds(hs, 'quotes', quoteId, 'deals'),
    associatedIds(hs, 'quotes', quoteId, 'companies'),
    associatedIds(hs, 'quotes', quoteId, 'line_items'),
  ]);
  const [deal, company, lines] = await Promise.all([
    dealIds[0] ? hs(`${OBJ}/deals/${dealIds[0]}?properties=${DEAL_PROPS.join(',')}`) : null,
    companyIds[0] ? hs(`${OBJ}/companies/${companyIds[0]}?properties=name`) : null,
    lineIds.length ? hs(`${OBJ}/line_items/batch/read`, { method: 'POST', body: { inputs: lineIds.slice(0, 100).map((id) => ({ id })), properties: LINE_PROPS } }) : { results: [] },
  ]);
  return { quote, deal, company, lines: (lines.results || []).map((l) => Object.assign({ id: String(l.id) }, l.properties)) };
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

function money(value, currency) {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(num(value));
  } catch (_) {
    return `${num(value).toFixed(2)} ${currency || ''}`.trim();
  }
}

function termMonths(line) {
  const m = String(line.hs_recurring_billing_period || '').match(/^P(\d+)M$/i);
  if (m) return Number(m[1]);
  const y = String(line.hs_recurring_billing_period || '').match(/^P(\d+)Y$/i);
  if (y) return Number(y[1]) * 12;
  return num(line.hs_term_in_months) || null;
}

function isRamp(line) {
  return String(line.ramp) === 'true' || /^RAMP\b/i.test(line.name || '');
}

function per(line) {
  return { monthly: '/mo', annually: '/yr', quarterly: '/qtr' }[line.recurringbillingfrequency] || '';
}

// Why the quote needs approval and at which tier, from the line items (same policy as the Quote Approval
// Workflow): { level: 'none' | 'manager' | 'ops', reasons }. Each line is checked against its own product's limits
// (qb_family, written by the Quote Builder; otherwise read from the name / SKU like the line item tables).
// Discounts show and compare as whole percents, rounded to the nearest whole number the same way as the HubSpot
// "Approval Discount %" calculation (round_nearest(..., 0)), so a discount worked back from a rounded line amount
// (49.0001) reads and routes as 49%, and the Teams card and the HubSpot Quote Approval Workflow always agree.
const wholePct = (v) => Math.max(0, Math.round(num(v)));
const LEVELS = ['none', 'manager', 'ops'];

function familyOf(line) {
  const f = String(line.qb_family || '').trim();
  if (f && f !== 'oneoff') return f;
  const k = productKey(line);
  return k === 'other' ? 'default' : k;
}
function tierOf(value, limits) {
  if (!(value > 0) || value <= limits.auto) return 0;
  return value <= limits.manager ? 1 : 2;
}
// A ramp line's whole ramp: qb_ramp_months (all stages, from the Quote Builder), else this stage's months.
function rampMonthsOf(line) {
  if (!isRamp(line)) return 0;
  return num(line.qb_ramp_months) || num(line.approval_ramp_months) || termMonths(line) || 0;
}

function approvalNeeds(lines) {
  // Highest discount and longest ramp per product, then each against that product's limits.
  const byFamily = new Map();
  for (const l of lines) {
    if (isCoterm(l)) continue;
    const fam = familyOf(l);
    const e = byFamily.get(fam) || { discount: 0, discountLine: null, ramp: 0 };
    if (isRamp(l)) e.ramp = Math.max(e.ramp, rampMonthsOf(l));
    else {
      const d = wholePct(l.approval_discount != null && l.approval_discount !== '' ? l.approval_discount : l.hs_discount_percentage);
      if (d > e.discount) Object.assign(e, { discount: d, discountLine: l });
    }
    byFamily.set(fam, e);
  }
  const reasons = [];
  let top = 0;
  const say = (t) => (t === 2 ? 'Ops only' : 'sales manager');
  for (const [fam, e] of byFamily) {
    const rules = CONFIG.approvalRules[fam] || CONFIG.approvalRules.default;
    const dt = tierOf(e.discount, rules.discount);
    const rt = tierOf(e.ramp, rules.ramp);
    const product = rules.label || (e.discountLine && e.discountLine.name) || 'a product';
    if (dt) reasons.push(`${e.discount}% discount on ${e.discountLine.name} (${say(dt)})`);
    if (rt) reasons.push(`${e.ramp}-month ramp on ${product} (${say(rt)})`);
    top = Math.max(top, dt, rt);
  }
  return { level: LEVELS[top], reasons };
}
const approvalReasons = (lines) => approvalNeeds(lines).reasons;

// Line items by product, like the "Line items by product" quote module (quote-modules/.../productGroups.js;
// keep the two in step, tests/teams-approvals.test.mjs checks they agree). Copied here because the workflow
// code step is one pasted file.
const PRODUCT_GROUPS = [
  { key: 'autoelevate', label: 'AutoElevate', match: /autoelevate|(^|[^a-z])ae([^a-z]|$)/i },
  { key: 'password', label: 'Password Manager', match: /password|(^|[^a-z])pb([^a-z0-9]|\d|$)/i },
  { key: 'dns', label: 'DNS Filtering', match: /dns/i },
  { key: 'timus', label: 'Timus SASE', match: /timus|satgat/i },
  { key: 'optimize365', label: 'Optimize365', match: /optimi[sz]e\s*365|optimize|(^|[^a-z])tdr([^a-z]|$)/i },
  { key: 'mspprocess', label: 'MSP Process', match: /msp process|verification plus/i },
  { key: 'blackpoint', label: 'Blackpoint', match: /black ?point|mdr essentials|cr essentials|response bundle/i },
  { key: 'threatmate', label: 'ThreatMate', match: /threat ?mate|(^|[^a-z])armor([^a-z]|$)/i },
  { key: 'other', label: 'Other', match: /$^/ },
];
const MATCH_ORDER = ['mspprocess', 'blackpoint', 'threatmate', 'timus', 'optimize365', 'dns', 'password', 'autoelevate'];

function productKey(line) {
  const text = `${line.name || ''} ${line.hs_sku || ''}`.replace(/\bRAMP\s*\d*\s+/gi, '');
  for (const key of MATCH_ORDER) if (PRODUCT_GROUPS.find((g) => g.key === key).match.test(text)) return key;
  return 'other';
}

// A co-term line: a product the customer already has, on the quote so its term lines up (qb_line_type = coterm).
function isCoterm(line) {
  return String(line.qb_line_type || '').toLowerCase().replace(/[^a-z]/g, '') === 'coterm';
}

// [{ label, lines }] per product in product order (AutoElevate first), lines in quote order within each.
function groupByProduct(lines) {
  const sorted = lines.slice().sort((a, b) => num(a.hs_position_on_quote) - num(b.hs_position_on_quote));
  return PRODUCT_GROUPS.map((g) => ({ label: g.label, lines: sorted.filter((l) => productKey(l) === g.key) })).filter((g) => g.lines.length);
}

// How the card lists the line items: [{ heading, groups: [{ label, lines }] }]. A co-term quote gets two
// sections, "New subscriptions" then "Current subscriptions (co-term)"; any other quote gets one section with
// no heading. Product labels show when the quote has more than one product (or is a co-term quote); a
// one-product quote is a plain list like before.
function lineSections(lines) {
  const coterm = lines.filter(isCoterm);
  const sections = coterm.length
    ? [{ heading: 'New subscriptions', groups: groupByProduct(lines.filter((l) => !isCoterm(l))) },
       { heading: 'Current subscriptions (co-term)', groups: groupByProduct(coterm) }].filter((s) => s.groups.length)
    : [{ heading: null, groups: groupByProduct(lines) }];
  const labelled = coterm.length > 0 || sections[0].groups.length > 1;
  for (const s of sections) for (const g of s.groups) if (!labelled) g.label = null;
  return sections;
}

function quoteLink(quoteId, templateType) {
  if (templateType === 'CPQ_QUOTE') return `https://app.hubspot.com/quote/${CONFIG.portalId}/editor/${quoteId}/content`;
  return `https://app.hubspot.com/quotes/${CONFIG.portalId}/details/${quoteId}`;
}

const cell = (text, opts = {}) => Object.assign({ type: 'TextBlock', text: String(text), wrap: true, size: 'Small' }, opts);

// Placeholders the flow fills in (replace()) when it updates the same Teams card after a click.
const STATUS = '{{STATUS}}';
const STATUS_COLOR = '{{STATUS_COLOR}}'; // Good, Warning or Attention
// The card's reason box; the flow reads it as body('Post_card_and_wait')?['data']?['reason'].
const REASON_INPUT = 'reason';

// The Adaptive Card posted in Teams. Version 1.4 (what Teams renders for Power Automate cards).
// mode 'open': the card with the Approved button. mode 'done': the same card after a click, with a status line
// (who approved and when, or why not) in place of the Approved button; the flow swaps it into the same tile.
function buildCard(d, mode = 'open') {
  const done = mode === 'done';
  // Tag who needs to act: the routed sales manager, or every Ops approver on an Ops-only quote.
  const opsOnly = d.level === 'ops';
  const mention = opsOnly ? mentionAll(d.opsPeople) : mentionAll([{ name: d.approverName, email: d.approverEmail }]);
  const currency = d.currency;
  // Line items are stacked, not a 6-column table: fixed-width columns squeeze the product name to nothing on a
  // phone. Each line: product name and Net on one row (Net sized to fit), then qty, unit price, discount and term
  // underneath. Works the same on desktop and mobile. Split by product (and new vs co-term) like the quote.
  const lineRow = (l, i) => {
    const pct = wholePct(l.hs_discount_percentage);
    const disc = pct > 0 ? `${pct}% off` : num(l.discount) > 0 ? `${money(l.discount, currency)} off` : '';
    const term = termMonths(l);
    const details = [`Qty ${num(l.quantity).toLocaleString('en-US')}`, `${money(l.price, currency)} each`, disc, term ? `${term} mo` : ''].filter(Boolean).join(' \u00b7 ');
    return {
      type: 'Container',
      separator: i > 0,
      spacing: i > 0 ? 'Small' : 'Default',
      items: [
        { type: 'ColumnSet', columns: [
          { type: 'Column', width: 'stretch', items: [cell(l.name || l.hs_sku || 'Line item', { weight: 'Bolder' })] },
          { type: 'Column', width: 'auto', items: [cell(`${money(l.amount, currency)}${per(l)}`, { weight: 'Bolder', horizontalAlignment: 'Right' })] },
        ] },
        cell(details, { isSubtle: true, spacing: 'None' }),
      ],
    };
  };
  const lineRows = [];
  let shownCount = 0;
  for (const s of lineSections(d.lines)) {
    if (shownCount >= CONFIG.maxLinesOnCard) break;
    if (s.heading) lineRows.push({ type: 'TextBlock', text: s.heading, weight: 'Bolder', color: 'Accent', spacing: 'Large', wrap: true });
    for (const g of s.groups) {
      if (shownCount >= CONFIG.maxLinesOnCard) break;
      if (g.label) lineRows.push(cell(g.label, { weight: 'Bolder', isSubtle: true, spacing: 'Medium' }));
      g.lines.slice(0, CONFIG.maxLinesOnCard - shownCount).forEach((l, i) => lineRows.push(lineRow(l, i)));
      shownCount += Math.min(g.lines.length, CONFIG.maxLinesOnCard - shownCount);
    }
  }
  const facts = [
    ['Company', d.companyName],
    ['Deal', d.dealName],
    ['Rep (quote owner)', d.ownerName],
    ['Sales team', d.salesTeam],
    ['Approver', opsOnly ? 'Ops only' : d.approverName ? `${d.approverName} or Ops` : 'Ops'],
    ['Quote amount', money(d.amount, currency) + (currency && currency !== 'USD' ? ` (${currency})` : '')],
    ['Agreement length', d.agreementLength],
    ['Payment', [d.paymentTerms, d.paymentMethod].filter(Boolean).join(' \u00b7 ')],
    ['Invoice terms', d.invoiceTerms],
    ['Expires', d.expires],
  ].filter(([, v]) => v);

  const body = [
    { type: 'TextBlock', text: done ? 'Quote approval' : 'Quote approval needed', weight: 'Bolder', size: 'Large', color: 'Accent' },
    { type: 'TextBlock', text: d.title || `Quote ${d.quoteId}`, weight: 'Bolder', wrap: true, spacing: 'None' },
    done ? { type: 'TextBlock', text: STATUS, wrap: true, weight: 'Bolder', color: STATUS_COLOR, spacing: 'Small' } : null,
    // Tag the routed approver so they get a Teams notification, not just a channel post (open card only, so an
    // update after a click doesn't ping them again).
    !done && mention
      ? { type: 'TextBlock', text: opsOnly ? `${mention.text}, this quote needs Ops approval.` : `${mention.text}, this quote needs your approval (or anyone in Ops).`, wrap: true, spacing: 'Small' }
      : null,
    d.reasons.length ? { type: 'TextBlock', text: `Needs approval for: ${d.reasons.join('; ')}`, wrap: true, color: 'Warning' } : null,
    { type: 'FactSet', facts: facts.map(([title, value]) => ({ title, value: String(value) })) },
    { type: 'TextBlock', text: 'Line items', weight: 'Bolder', spacing: 'Large' },
    ...lineRows,
    d.lines.length > shownCount ? cell(`+ ${d.lines.length - shownCount} more line items in HubSpot`, { isSubtle: true, spacing: 'Small' }) : null,
    // Reject needs a reason: it is saved to the quote's Approval feedback and sent to the rep.
    done ? null : { type: 'Input.Text', id: REASON_INPUT, isMultiline: true, maxLength: 1000, spacing: 'Large',
      label: 'To reject, say what needs to change', placeholder: 'Required for Reject (e.g. discount over 50% on AE needs a term of 24 months)' },
  ].filter(Boolean);

  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    msteams: Object.assign({ width: 'Full' }, !done && mention ? { entities: mention.entities } : {}),
    body,
    actions: [
      done ? null : { type: 'Action.Submit', title: 'Approved', style: 'positive', data: { action: 'approve', quoteId: d.quoteId } },
      done ? null : { type: 'Action.Submit', title: 'Reject', style: 'destructive', data: { action: 'reject', quoteId: d.quoteId } },
      { type: 'Action.OpenUrl', title: 'Open in HubSpot', url: d.quoteUrl },
    ].filter(Boolean),
  };
}

// Teams @mention of the routed approver (by their sign-in email). Null when there's no routed approver.
function approverMention(name, email) {
  if (!name || !email) return null;
  const text = `<at>${name}</at>`;
  return { text, entity: { type: 'mention', text, mentioned: { id: email, name } } };
}

// Several @mentions: "<at>A</at>, <at>B</at> and <at>C</at>" plus one entity each. Null when there's nobody.
function mentionAll(people) {
  const ms = (people || []).map((p) => p && approverMention(p.name, p.email)).filter(Boolean);
  if (!ms.length) return null;
  const texts = ms.map((m) => m.text);
  const text = texts.length > 1 ? `${texts.slice(0, -1).join(', ')} and ${texts[texts.length - 1]}` : texts[0];
  return { text, entities: ms.map((m) => m.entity) };
}

// A small card for a tile whose click didn't approve (e.g. the quote owner clicked); the full card is reposted below it.
function buildNoteCard(d) {
  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body: [
      { type: 'TextBlock', text: d.title || `Quote ${d.quoteId}`, weight: 'Bolder', wrap: true },
      { type: 'TextBlock', text: STATUS, wrap: true, color: STATUS_COLOR, spacing: 'Small' },
    ],
    actions: [{ type: 'Action.OpenUrl', title: 'Open in HubSpot', url: d.quoteUrl }],
  };
}

// Everything the flow needs: the card plus who may approve.
function buildPayload({ quote, deal, company, lines }, people) {
  const qp = quote.properties || {};
  const dp = (deal && deal.properties) || {};
  const currency = String(qp.hs_currency || dp.deal_currency_code || 'USD').toUpperCase();
  const quoteId = String(quote.id);
  const { level, reasons } = approvalNeeds(lines);
  const quoteUrl = quoteLink(quoteId, qp.hs_template_type);
  const salesTeam = dp.sales_team || '';
  // Ops-only quotes skip the sales manager.
  const opsOnly = level === 'ops';
  const routed = opsOnly ? null : people.routed;
  const ops = (people.ops || []).filter((p) => p && p.email);
  const allowed = [routed].concat(ops).filter((p) => p && p.email);
  const opsEmails = ops.map((p) => p.email);
  // A quote's owner can't approve it, unless they're in Ops (Ops often build quotes for reps).
  const ownerBlocked = people.owner && people.owner.email && !opsEmails.includes(people.owner.email) ? people.owner.email : null;
  const opsNames = ops.map((p) => p.name.split(' ')[0]);
  const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}` : xs[0] || 'Ops');
  const cardData = {
    quoteId,
    title: qp.hs_title,
    companyName: company && company.properties ? company.properties.name : '',
    dealName: dp.dealname || '',
    ownerName: people.owner ? people.owner.name : '',
    salesTeam,
    approverName: routed ? routed.name : '',
    approverEmail: routed ? routed.email : '',
    level,
    opsPeople: ops,
    amount: qp.hs_quote_amount,
    currency,
    agreementLength: dp.agreement_length,
    paymentTerms: dp.payment_terms,
    paymentMethod: dp.payment_method,
    invoiceTerms: dp.invoice_terms,
    expires: qp.hs_expiration_date ? String(qp.hs_expiration_date).slice(0, 10) : '',
    reasons,
    lines,
    quoteUrl,
  };
  const card = buildCard(cardData);
  return {
    quoteId,
    quoteTitle: qp.hs_title || `Quote ${quoteId}`,
    quoteUrl,
    dealId: deal ? String(deal.id) : '',
    salesTeam,
    reasons,
    level,
    routedApprover: routed ? { name: routed.name, email: routed.email } : null,
    // Teams sign-in emails of everyone allowed to approve (lowercase). The quote owner isn't, unless they're in Ops.
    allowedApprovers: [...new Set(allowed.map((p) => p.email))].filter((e) => e !== ownerBlocked),
    // The flow's "can't approve" note: "<name> can't approve or reject this quote. It needs ...".
    notApproverText: opsOnly
      ? `can't approve or reject this quote. It needs Ops (${orList(opsNames)}) because of its discount or ramp (see Needs approval for). Use the card below.`
      : `can't approve or reject this quote. It needs ${routed ? routed.name : 'its sales team approver'} or Ops, and a quote's owner can't approve it unless they're in Ops. Use the card below.`,
    allowedApproverNames: allowed.map((p) => p.name),
    ownerEmail: people.owner ? people.owner.email : '',
    ownerName: people.owner ? people.owner.name : '',
    card,
    cardJson: JSON.stringify(card),
    // After a click the flow updates the same tile with one of these, replacing {{STATUS}} and {{STATUS_COLOR}}.
    doneCardJson: JSON.stringify(buildCard(cardData, 'done')),
    noteCardJson: JSON.stringify(buildNoteCard(cardData)),
  };
}

// ---------------------------------------------------------------------------
// Workflow entry point

// Header the flow can check before doing anything (planned: secret header on the HTTP trigger).
const FLOW_KEY_HEADER = 'x-cfx-flow-key';

// Who asked for approval: the user who last set Internal quote status to Pending approval (property history).
async function approvalRequester(hs, quoteId) {
  try {
    const q = await hs(`${OBJ}/quotes/${encodeURIComponent(quoteId)}?propertiesWithHistory=hs_status`);
    const hist = (q && q.propertiesWithHistory && q.propertiesWithHistory.hs_status) || [];
    const entry = hist
      .filter((h) => String(h.value) === 'PENDING_APPROVAL')
      .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))[0];
    return entry && entry.updatedByUserId != null ? String(entry.updatedByUserId) : '';
  } catch (err) {
    return '';
  }
}

// An Ops approver asked for approval: approve the quote now, the same way the Teams Approved button does.
// The requester comes from the status history; when HubSpot didn't record a user, the quote's owner is used (only
// the owner or creator can request approval, and the Quote Builder makes whoever builds the quote its owner).
async function autoApproveForOps(hs, quoteId, data, quoteOwner, ops, env) {
  if (!CONFIG.autoApproveForOps) return null;
  const requesterUserId = await approvalRequester(hs, quoteId);
  const requester = requesterUserId
    ? ops.find((p) => p.userId && p.userId === requesterUserId)
    : quoteOwner && ops.find((p) => p.id === quoteOwner.id);
  if (!requester) return null;
  const wait = env.QUOTE_APPROVALS_AUTO_APPROVE_DELAY_SECONDS != null ? Number(env.QUOTE_APPROVALS_AUTO_APPROVE_DELAY_SECONDS) : CONFIG.autoApproveDelaySeconds;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000));
  // Still waiting for approval? (Someone may have recalled it in the meantime.)
  const now = await hs(`${OBJ}/quotes/${encodeURIComponent(quoteId)}?properties=hs_status`);
  if (!now || !now.properties || now.properties.hs_status !== 'PENDING_APPROVAL') return { requester, skipped: 'no longer pending approval' };
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  await hs(`${OBJ}/quotes/${encodeURIComponent(quoteId)}`, {
    method: 'PATCH',
    body: { properties: { hs_status: 'APPROVED', hs_feedback: `Auto-approved: requested by ${requester.name} (Ops) on ${stamp}.` } },
  });
  return { requester, approved: true };
}

async function run(quoteId, env, fetchImpl) {
  if (!env.QUOTE_APPROVALS_HUBSPOT_TOKEN) throw new Error('Secret QUOTE_APPROVALS_HUBSPOT_TOKEN is not set on this custom code action.');
  if (!env.QUOTE_APPROVALS_FLOW_URL) throw new Error('Secret QUOTE_APPROVALS_FLOW_URL is not set on this custom code action.');
  const hs = makeClient(env.QUOTE_APPROVALS_HUBSPOT_TOKEN, fetchImpl);
  const data = await loadQuote(hs, quoteId);
  const salesTeam = data.deal && data.deal.properties ? data.deal.properties.sales_team : '';
  const [quoteOwner, routed, ...ops] = await Promise.all([
    owner(hs, data.quote.properties && data.quote.properties.hubspot_owner_id),
    owner(hs, CONFIG.approverBySalesTeam[salesTeam]),
    ...CONFIG.opsApprovers.map((id) => owner(hs, id)),
  ]);
  const payload = buildPayload(data, { owner: quoteOwner, routed, ops: ops.filter(Boolean) });
  payload.lineCount = data.lines.length;
  // Dry runs never change the quote.
  const dry = String(env.QUOTE_APPROVALS_FLOW_URL).trim().toLowerCase() === 'dry-run';
  if (!dry) {
    const auto = await autoApproveForOps(hs, quoteId, data, quoteOwner, ops.filter(Boolean), env);
    if (auto && auto.approved) return Object.assign(payload, { autoApproved: true, autoApprovedBy: auto.requester.name });
    if (auto && auto.skipped) return Object.assign(payload, { autoApproveSkipped: auto.skipped, autoApprovedBy: auto.requester.name });
  }
  // Dry run: everything except sending to Teams (for testing before the flow exists).
  if (dry) return Object.assign(payload, { dryRun: true });
  // The header is sent only when the secret exists (launch is token-in-Key-Vault only; the header check comes later).
  const headers = { 'Content-Type': 'application/json' };
  if (env.QUOTE_APPROVALS_FLOW_KEY) headers[FLOW_KEY_HEADER] = env.QUOTE_APPROVALS_FLOW_KEY;
  const res = await (fetchImpl || fetch)(env.QUOTE_APPROVALS_FLOW_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (res.status === 401 || res.status === 403) throw new Error('Power Automate flow rejected the request: QUOTE_APPROVALS_FLOW_KEY does not match the flow-key secret in Key Vault.');
  if (!res.ok) {
    // Power Automate explains a rejected trigger call in the response body (e.g. flow turned off, bad request).
    let detail = '';
    try { detail = String(await res.text()).replace(/\s+/g, ' ').slice(0, 400); } catch (e) { /* no body */ }
    throw new Error(`Power Automate flow returned ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  return payload;
}

// Works with both custom code styles: Node.js 24+ returns the outputs, older versions pass a callback.
exports.main = async (event, callback) => {
  const quoteId = event.object.objectId;
  const payload = await run(quoteId, process.env);
  if (payload.dryRun) console.log('Dry run: card built, not sent.', JSON.stringify({ quote: payload.quoteTitle, approvers: payload.allowedApproverNames, owner: payload.ownerName, reasons: payload.reasons, lines: payload.lineCount }));
  const result = {
    outputFields: {
      posted: payload.dryRun ? 'dry-run' : payload.autoApproved ? `auto-approved (${payload.autoApprovedBy})` : payload.autoApproveSkipped ? `not posted: ${payload.autoApproveSkipped}` : 'yes',
      approver: payload.level === 'ops' ? 'Ops only' : payload.routedApprover ? payload.routedApprover.name : 'Ops',
      reasons: payload.reasons.join('; ') || 'none found',
      lines: payload.lineCount,
      cardBytes: payload.cardJson.length,
    },
  };
  if (typeof callback === 'function') callback(result);
  return result;
};

// For the repo's tests only (HubSpot ignores these).
exports._test = { CONFIG, productKey, familyOf, approvalRequester, isCoterm, lineSections, FLOW_KEY_HEADER, approverMention, mentionAll, approvalNeeds, STATUS, STATUS_COLOR, REASON_INPUT, approvalReasons, buildCard, buildNoteCard, buildPayload, run, termMonths, money };
