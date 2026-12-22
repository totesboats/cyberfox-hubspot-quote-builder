// Tests for the "Quote approval → Teams" workflow code step (teams-approvals/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { _test: T } = require('../teams-approvals/quote-approval-to-teams.cjs');

const line = (over) => Object.assign({ name: 'AutoElevate 1000 Agent Plan 2026', hs_sku: 'AE-1000', quantity: '1', price: '1050', amount: '1050', recurringbillingfrequency: 'monthly', hs_recurring_billing_period: 'P12M', hs_position_on_quote: '2' }, over);

// A fake HubSpot + Power Automate.
function fakeApis({ salesTeam = 'MSP', ownerId = '77', lines, disc = '55', requesterUserId, status = 'PENDING_APPROVAL' } = {}) {
  const calls = [];
  const owners = {
    77: { id: '77', firstName: 'Riley', lastName: 'Rep', email: 'Riley.Rep@cyberfox.com' },
    52200549: { id: '52200549', firstName: 'Tina', lastName: 'Harvey', email: 'tina@example.com' },
    189572944: { id: '189572944', firstName: 'Adam', lastName: 'Friedman', email: 'adam@example.com' },
    94415503: { id: '94415503', firstName: 'Julie', lastName: 'Webb', email: 'julie@example.com' },
    203165110: { id: '203165110', userId: 9001, firstName: 'Trevor', lastName: 'Brown', email: 'trevor@example.com' },
    2100374439: { id: '2100374439', userId: 9002, firstName: 'Harry', lastName: 'Lampert', email: 'harry@example.com' },
    16957424: { id: '16957424', userId: 9003, firstName: 'Alex', lastName: 'Munson', email: 'alex@example.com' },
    52200551: { id: '52200551', userId: 9004, firstName: 'Anthony', lastName: 'Bellini', email: 'anthony@example.com' },
  };
  const items = lines || [
    line({ id: 'L1', name: 'RAMP AutoElevate 1000 Agent Plan 2026', ramp: 'true', hs_discount_percentage: '100', amount: '0', hs_recurring_billing_period: 'P4M', approval_ramp_months: '4', approval_discount: '0', hs_position_on_quote: '1' }),
    line({ id: 'L2', hs_discount_percentage: disc, amount: String(1050 * (1 - Number(disc) / 100)), approval_discount: disc }),
  ];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method || 'GET', path: u.pathname, host: u.host, body, auth: init.headers && init.headers.Authorization, headers: init.headers || {} });
    const ok = (data) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
    const p = u.pathname;
    if (u.host === 'flow.example.com') {
      const key = init.headers['x-cfx-flow-key'];
      if (key !== undefined && key !== 'test-flow-key') return { ok: false, status: 401, text: async () => '' };
      return { ok: true, status: 202, text: async () => '' };
    }
    if (/\/v[34]\//.test(p)) throw new Error(`legacy path ${p}`);
    if (p === '/crm/objects/2026-09/quotes/Q9' && (init.method || 'GET') === 'PATCH') return ok({ id: 'Q9', properties: body.properties });
    if (p === '/crm/objects/2026-09/quotes/Q9' && u.searchParams.get('propertiesWithHistory') === 'hs_status') {
      const hist = requesterUserId ? [{ value: 'PENDING_APPROVAL', timestamp: '2026-12-22T15:00:00Z', updatedByUserId: requesterUserId }, { value: 'DRAFT', timestamp: '2026-12-22T14:00:00Z', updatedByUserId: 1 }] : [];
      return ok({ id: 'Q9', properties: {}, propertiesWithHistory: { hs_status: hist } });
    }
    if (p === '/crm/objects/2026-09/quotes/Q9') return ok({ id: 'Q9', properties: { hs_title: 'Example MSP - AutoElevate', hs_status: status, hs_quote_amount: '682.5', hs_currency: 'USD', hs_expiration_date: '2026-12-19T00:00:00Z', hubspot_owner_id: ownerId, hs_template_type: 'CPQ_QUOTE' } });
    const ab = p.match(/^\/crm\/associations\/2026-09\/quotes\/(\w+)\/batch\/read$/);
    if (ab) {
      const to = { deals: ['123'], companies: ['7'], line_items: items.map((l) => l.id) }[ab[1]] || [];
      return ok({ results: [{ from: { id: 'Q9' }, to: to.map((id) => ({ toObjectId: id })) }] });
    }
    if (p === '/crm/objects/2026-09/deals/123') return ok({ id: '123', properties: { dealname: 'Example MSP - AE upsell', sales_team: salesTeam, agreement_length: '16 Months', payment_terms: 'Month-to-Month', payment_method: 'Credit Card', invoice_terms: 'Due Upon Receipt', deal_currency_code: 'USD' } });
    if (p === '/crm/objects/2026-09/companies/7') return ok({ id: '7', properties: { name: 'Example MSP' } });
    if (p === '/crm/objects/2026-09/line_items/batch/read') return ok({ results: body.inputs.map((i) => ({ id: i.id, properties: items.find((l) => l.id === i.id) })) });
    const o = p.match(/^\/crm\/owners\/2026-09\/(\d+)$/);
    if (o) return owners[o[1]] ? ok(owners[o[1]]) : { ok: false, status: 404, text: async () => '{"message":"not found"}' };
    throw new Error(`unexpected ${p}`);
  };
  return { fetchImpl, calls };
}
const ENV = { QUOTE_APPROVALS_HUBSPOT_TOKEN: 'test-token', QUOTE_APPROVALS_FLOW_URL: 'https://flow.example.com/trigger', QUOTE_APPROVALS_FLOW_KEY: 'test-flow-key', QUOTE_APPROVALS_AUTO_APPROVE_DELAY_SECONDS: '0' };

test('teams approvals: posts the quote overview, line items and Approved button to the flow', async () => {
  const { fetchImpl, calls } = fakeApis();
  const payload = await T.run('Q9', ENV, fetchImpl);
  const sent = calls.find((c) => c.host === 'flow.example.com');
  assert.ok(sent, 'posted to the flow');
  assert.equal(sent.headers['x-cfx-flow-key'], 'test-flow-key', 'sends the shared key header');
  assert.equal(T.FLOW_KEY_HEADER, 'x-cfx-flow-key');
  // The HubSpot token never goes to the flow.
  assert.ok(!JSON.stringify(sent).includes('test-token'));
  assert.deepEqual(sent.body, JSON.parse(JSON.stringify(payload)));
  assert.equal(payload.quoteTitle, 'Example MSP - AutoElevate');
  assert.equal(payload.quoteUrl, 'https://app.hubspot.com/quote/2585282/editor/Q9/content');
  // AutoElevate (Dec 22 2026): 55% is over 30%, Ops only, so the sales manager isn't routed or allowed.
  assert.deepEqual(payload.reasons, ['55% discount on AutoElevate 1000 Agent Plan 2026 (Ops only)', '4-month ramp on AutoElevate (sales manager)']);
  assert.equal(payload.level, 'ops');
  assert.equal(payload.routedApprover, null);
  assert.deepEqual(payload.allowedApprovers, ['trevor@example.com', 'harry@example.com', 'alex@example.com', 'anthony@example.com']);
  assert.match(payload.notApproverText, /^can't approve or reject this quote\. It needs Ops \(Trevor, Harry, Alex or Anthony\) because of its discount or ramp/);
  // 20% with the 4-month ramp: the sales manager or Ops.
  const mgr = await T.run('Q9', ENV, fakeApis({ disc: '20' }).fetchImpl);
  assert.equal(mgr.level, 'manager');
  assert.deepEqual(mgr.reasons, ['20% discount on AutoElevate 1000 Agent Plan 2026 (sales manager)', '4-month ramp on AutoElevate (sales manager)']);
  assert.deepEqual(mgr.routedApprover, { name: 'Tina Harvey', email: 'tina@example.com' });
  assert.deepEqual(mgr.allowedApprovers, ['tina@example.com', 'trevor@example.com', 'harry@example.com', 'alex@example.com', 'anthony@example.com']);
  assert.match(mgr.notApproverText, /It needs Tina Harvey or Ops, and a quote's owner can't approve it unless they're in Ops/);
  assert.equal(payload.ownerEmail, 'riley.rep@cyberfox.com');
  // Every HubSpot call used the token and the 2026-09 API.
  assert.ok(calls.filter((c) => c.host === 'api.hubapi.com').every((c) => c.auth === 'Bearer test-token'));
  // The card.
  const card = payload.card;
  assert.equal(card.version, '1.4');
  assert.equal(JSON.parse(payload.cardJson).type, 'AdaptiveCard');
  assert.deepEqual(card.actions.map((a) => [a.type, a.title]), [['Action.Submit', 'Approved'], ['Action.Submit', 'Reject'], ['Action.OpenUrl', 'Open in HubSpot']]);
  assert.deepEqual(card.actions[0].data, { action: 'approve', quoteId: 'Q9' });
  assert.deepEqual(card.actions[1].data, { action: 'reject', quoteId: 'Q9' });
  assert.equal(card.actions[1].style, 'destructive');
  // The reason box the flow reads for Reject.
  const reason = card.body.find((b) => b.type === 'Input.Text');
  assert.equal(reason.id, 'reason');
  assert.equal(reason.isMultiline, true);
  const text = JSON.stringify(card);
  for (const s of ['Quote approval needed', 'Example MSP', 'Riley Rep', 'Ops only', '$472.50', '16 Months', 'Month-to-Month · Credit Card', 'Due Upon Receipt', '2026-12-19', 'Needs approval for: 55% discount', 'RAMP AutoElevate', 'Qty 1 · $1,050.00 each · 55% off · 12 mo', 'Qty 1 · $1,050.00 each · 100% off · 4 mo', '$472.50/mo']) {
    assert.ok(text.includes(s), `card shows ${s}`);
  }
  // Line items in quote order (the ramp line, position 1, first), stacked so they fit a phone: no fixed-width
  // columns anywhere on the card; the name stretches and Net sizes to fit.
  const lines = card.body.filter((b) => b.type === 'Container');
  assert.equal(lines.length, 2);
  assert.match(lines[0].items[0].columns[0].items[0].text, /^RAMP/);
  assert.deepEqual(lines[0].items[0].columns.map((c) => c.width), ['stretch', 'auto']);
  assert.ok(!/"width":"\d+px"/.test(JSON.stringify(card)), 'no fixed pixel widths');
});

test('teams approvals: done and note cards for updating the same tile after a click', async () => {
  const { fetchImpl } = fakeApis();
  const payload = await T.run('Q9', ENV, fetchImpl);
  // Done card: same content, status line instead of the Approved button.
  const done = JSON.parse(payload.doneCardJson);
  assert.deepEqual(done.actions.map((a) => a.title), ['Open in HubSpot']);
  assert.ok(!done.body.some((b) => b.type === 'Input.Text'), 'no reason box once handled');
  assert.equal(done.body[0].text, 'Quote approval');
  assert.equal(done.body[2].text, '{{STATUS}}');
  assert.equal(done.body[2].color, '{{STATUS_COLOR}}');
  assert.ok(payload.doneCardJson.includes('RAMP AutoElevate') && payload.doneCardJson.includes('$472.50/mo'));
  // What the flow does: replace() the placeholders; the result must still be valid JSON.
  const filled = payload.doneCardJson.replace('{{STATUS}}', '✅ Approved by Alex Munson on Nov 19, 2026 1:47 PM ET').replace('{{STATUS_COLOR}}', 'Good');
  assert.equal(JSON.parse(filled).body[2].text, '✅ Approved by Alex Munson on Nov 19, 2026 1:47 PM ET');
  // Note card: small, title + status + Open in HubSpot.
  const note = JSON.parse(payload.noteCardJson);
  assert.equal(note.body.length, 2);
  assert.deepEqual(note.actions.map((a) => a.type), ['Action.OpenUrl']);
  // The open card is unchanged: Approved first, no placeholders.
  assert.ok(!payload.cardJson.includes('{{STATUS}}'));
  assert.ok(payload.doneCardJson.length < 28000);
});

test('teams approvals: the code step file is plain ASCII (safe to copy through Windows PowerShell)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../teams-approvals/quote-approval-to-teams.cjs', import.meta.url), 'utf8');
  const bad = [...src].filter((c) => c.charCodeAt(0) > 127);
  assert.deepEqual(bad, [], 'non-ASCII characters in quote-approval-to-teams.cjs');
});

test('teams approvals: the routed approver is @mentioned on the open card only; Ops-only quotes tag every Ops approver', async () => {
  const payload = await T.run('Q9', ENV, fakeApis({ disc: '20' }).fetchImpl);
  const card = payload.card;
  assert.deepEqual(card.msteams.entities, [{ type: 'mention', text: '<at>Tina Harvey</at>', mentioned: { id: 'tina@example.com', name: 'Tina Harvey' } }]);
  const line = card.body.find((b) => b.type === 'TextBlock' && b.text.includes('<at>'));
  assert.equal(line.text, '<at>Tina Harvey</at>, this quote needs your approval (or anyone in Ops).');
  // Updates after a click don't ping again.
  assert.ok(!payload.doneCardJson.includes('<at>') && !payload.noteCardJson.includes('<at>'));
  assert.equal(JSON.parse(payload.doneCardJson).msteams.entities, undefined);
  // No routed approver (unknown sales team): no mention.
  const none = await T.run('Q9', ENV, fakeApis({ salesTeam: '', disc: '20' }).fetchImpl);
  assert.ok(!none.cardJson.includes('<at>') && !none.card.msteams.entities);
  // Ops only: all four Ops approvers are tagged, and the card says Ops only.
  const ops = await T.run('Q9', ENV, fakeApis().fetchImpl);
  assert.deepEqual(ops.card.msteams.entities.map((e) => e.mentioned.id), ['trevor@example.com', 'harry@example.com', 'alex@example.com', 'anthony@example.com']);
  const opsLine = ops.card.body.find((b) => b.type === 'TextBlock' && b.text.includes('<at>'));
  assert.equal(opsLine.text, '<at>Trevor Brown</at>, <at>Harry Lampert</at>, <at>Alex Munson</at> and <at>Anthony Bellini</at>, this quote needs Ops approval.');
  assert.ok(ops.cardJson.includes('"title":"Approver","value":"Ops only"'));
});

test('teams approvals: routes ENT to Adam and AM to Julie; owners can\'t approve their own quote unless they\'re in Ops', async () => {
  const ent = await T.run('Q9', ENV, fakeApis({ salesTeam: 'ENT', disc: '20' }).fetchImpl);
  assert.equal(ent.routedApprover.name, 'Adam Friedman');
  const am = await T.run('Q9', ENV, fakeApis({ salesTeam: 'AM', disc: '20' }).fetchImpl);
  assert.equal(am.routedApprover.name, 'Julie Webb');
  // Ops member Alex owns a quote a rep requested approval on: Alex can still approve it from the card.
  const ownQuote = await T.run('Q9', ENV, fakeApis({ ownerId: '16957424', disc: '20', requesterUserId: 4242 }).fetchImpl);
  assert.ok(!ownQuote.autoApproved);
  assert.ok(ownQuote.allowedApprovers.includes('alex@example.com'));
  assert.ok(ownQuote.allowedApprovers.includes('tina@example.com'));
  // Tina owns a quote on her own team: she can't approve it; Ops can.
  const tinaOwns = await T.run('Q9', ENV, fakeApis({ ownerId: '52200549', disc: '20' }).fetchImpl);
  assert.ok(!tinaOwns.allowedApprovers.includes('tina@example.com'));
  assert.equal(tinaOwns.allowedApprovers.length, 4);
  // A rep's own quote: the rep was never an approver.
  const repOwns = await T.run('Q9', ENV, fakeApis({ disc: '20' }).fetchImpl);
  assert.ok(!repOwns.allowedApprovers.includes('riley.rep@cyberfox.com'));
  // Unknown sales team: Ops only.
  const none = await T.run('Q9', ENV, fakeApis({ salesTeam: '', disc: '20' }).fetchImpl);
  assert.equal(none.routedApprover, null);
  assert.equal(none.allowedApprovers.length, 4);
});

test('teams approvals: approval tiers per product (Dec 22 2026), matching the Quote Builder', () => {
  const needs = (ls) => T.approvalNeeds(ls);
  const ae = (o) => line(o);
  const dns = (o) => line(Object.assign({ name: 'DNS 500 Device Commit', hs_sku: 'DNS-500', qb_family: 'dns' }, o));
  const pm = (o) => line(Object.assign({ name: 'PB 100 User Pack', hs_sku: 'PB-100-User-Pack', qb_family: 'password' }, o));
  const opt = (o) => line(Object.assign({ name: 'Optimize365 100 User Plan', hs_sku: 'Optimize365-100-User-Commit' }, o));
  const timus = (o) => line(Object.assign({ name: 'Timus SASE 100 Endpoint Plan', hs_sku: 'Timus-SASE-100-Endpoint-Commit' }, o));
  const ramp = (mk, months, o) => mk(Object.assign({ name: 'RAMP ' + mk({}).name, ramp: 'true', hs_discount_percentage: '100', hs_recurring_billing_period: `P${months}M` }, o));
  assert.deepEqual(needs([ae({ hs_discount_percentage: '0' })]), { level: 'none', reasons: [] });
  // AutoElevate: up to 10% and 2 months pre-approved; 11–30% / 3–5 months the sales manager; above Ops.
  assert.deepEqual(needs([ae({ hs_discount_percentage: '10' }), ramp(ae, 2)]), { level: 'none', reasons: [] });
  assert.deepEqual(needs([ae({ hs_discount_percentage: '11' })]), { level: 'manager', reasons: ['11% discount on AutoElevate 1000 Agent Plan 2026 (sales manager)'] });
  assert.equal(needs([ae({ hs_discount_percentage: '30' })]).level, 'manager');
  assert.equal(needs([ae({ hs_discount_percentage: '31' })]).level, 'ops');
  assert.deepEqual(needs([ramp(ae, 3)]), { level: 'manager', reasons: ['3-month ramp on AutoElevate (sales manager)'] });
  assert.deepEqual(needs([ramp(ae, 6)]), { level: 'ops', reasons: ['6-month ramp on AutoElevate (Ops only)'] });
  // Multi-stage: qb_ramp_months carries the whole ramp (2 + 1 = 3 months), not the stage.
  assert.equal(needs([ramp(ae, 2, { qb_ramp_months: '3' }), ramp(ae, 1, { qb_ramp_months: '3' })]).level, 'manager');
  // DNS Filtering: any discount or ramp is Ops.
  assert.equal(needs([dns({ hs_discount_percentage: '1' })]).level, 'ops');
  assert.equal(needs([ramp(dns, 1)]).level, 'ops');
  // Password Manager: 1–2 month ramp the sales manager, longer Ops; any discount Ops.
  assert.deepEqual([needs([ramp(pm, 2)]).level, needs([ramp(pm, 3)]).level, needs([pm({ hs_discount_percentage: '5' }), ramp(pm, 1)]).level], ['manager', 'ops', 'ops']);
  // Optimize365 (read from the name when qb_family is blank): 1-month ramp pre-approved, 2–5 manager; 1–30% manager, over Ops.
  assert.deepEqual([needs([ramp(opt, 1)]).level, needs([ramp(opt, 2)]).level, needs([opt({ hs_discount_percentage: '30' })]).level, needs([opt({ hs_discount_percentage: '31' })]).level], ['none', 'manager', 'manager', 'ops']);
  // Everything else keeps the general limits: any discount or ramp, Ops over 50% / 5 months.
  assert.deepEqual([needs([timus({ hs_discount_percentage: '1' })]).level, needs([timus({ hs_discount_percentage: '50' })]).level, needs([timus({ hs_discount_percentage: '51' })]).level], ['manager', 'manager', 'ops']);
  // The highest wins across products.
  assert.equal(needs([ae({ hs_discount_percentage: '10' }), dns({ hs_discount_percentage: '5' })]).level, 'ops');
  // Recalculated discounts read and route as whole percents (10.4% on AutoElevate is pre-approved, 10.5% isn't).
  assert.equal(needs([ae({ approval_discount: '10.4' })]).level, 'none');
  assert.equal(needs([ae({ approval_discount: '10.5' })]).level, 'manager');
  // Co-term discounts never count, even on hand-built lines.
  assert.equal(needs([ae({ hs_discount_percentage: '45', qb_line_type: 'coterm' })]).level, 'none');
});

test('teams approvals: an Ops approver who requests approval gets the quote approved straight away (no card)', async () => {
  // Trevor (user 9001) requested approval on an Ops-only quote: approved in HubSpot, nothing posted to Teams.
  const { fetchImpl, calls } = fakeApis({ requesterUserId: 9001 });
  const res = await T.run('Q9', ENV, fetchImpl);
  assert.equal(res.autoApproved, true);
  assert.equal(res.autoApprovedBy, 'Trevor Brown');
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.equal(patch.body.properties.hs_status, 'APPROVED');
  assert.match(patch.body.properties.hs_feedback, /^Auto-approved: requested by Trevor Brown \(Ops\) on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\.$/);
  assert.ok(!calls.some((c) => c.host === 'flow.example.com'), 'no Teams card');
  // A rep (or a sales manager) requests approval: no auto-approval, the card is posted as usual.
  for (const uid of [4242, undefined]) {
    const rep = fakeApis({ requesterUserId: uid });
    const r = await T.run('Q9', ENV, rep.fetchImpl);
    assert.ok(!r.autoApproved);
    assert.ok(!rep.calls.some((c) => c.method === 'PATCH'));
    assert.ok(rep.calls.some((c) => c.host === 'flow.example.com'));
  }
  // No user in the status history: the quote's owner decides (Alex owns it, so it's approved).
  const owned = fakeApis({ ownerId: '16957424', disc: '20' });
  assert.equal((await T.run('Q9', ENV, owned.fetchImpl)).autoApprovedBy, 'Alex Munson');
  // Recalled before the check: nothing is changed and no card is posted.
  const recalled = fakeApis({ requesterUserId: 9003, status: 'DRAFT' });
  const rr = await T.run('Q9', ENV, recalled.fetchImpl);
  assert.equal(rr.autoApproveSkipped, 'no longer pending approval');
  assert.ok(!recalled.calls.some((c) => c.method === 'PATCH' || c.host === 'flow.example.com'));
  // Dry runs never approve.
  const dry = fakeApis({ requesterUserId: 9001 });
  const d = await T.run('Q9', Object.assign({}, ENV, { QUOTE_APPROVALS_FLOW_URL: 'dry-run' }), dry.fetchImpl);
  assert.equal(d.dryRun, true);
  assert.ok(!dry.calls.some((c) => c.method === 'PATCH'));
});

test('teams approvals: long quotes are trimmed on the card; foreign currency shows its code', () => {
  const lines = Array.from({ length: 30 }, (_, i) => line({ name: `Line ${i + 1}`, hs_position_on_quote: String(i + 1) }));
  const card = T.buildCard({ quoteId: 'Q1', title: 'Big', lines, reasons: [], currency: 'CAD', amount: 1390, quoteUrl: 'https://x' });
  const text = JSON.stringify(card);
  assert.ok(text.includes('+ 5 more line items in HubSpot'));
  assert.ok(text.includes('CA$1,390.00 (CAD)'));
  assert.ok(!text.includes('Needs approval for'));
});

test('teams approvals: missing secrets fail with a clear message', async () => {
  await assert.rejects(T.run('Q9', {}, fakeApis().fetchImpl), /QUOTE_APPROVALS_HUBSPOT_TOKEN/);
  await assert.rejects(T.run('Q9', { QUOTE_APPROVALS_HUBSPOT_TOKEN: 'x' }, fakeApis().fetchImpl), /QUOTE_APPROVALS_FLOW_URL/);
});

test('teams approvals: the flow key header is optional, sent when set, and a wrong key gives a clear error', async () => {
  const noKey = { QUOTE_APPROVALS_HUBSPOT_TOKEN: 'x', QUOTE_APPROVALS_FLOW_URL: 'https://flow.example.com/trigger' };
  const { fetchImpl, calls } = fakeApis();
  await T.run('Q9', noKey, fetchImpl);
  const sent = calls.find((c) => c.host === 'flow.example.com');
  assert.ok(sent && !('x-cfx-flow-key' in sent.headers), 'no header without the secret');
  await assert.rejects(T.run('Q9', { ...noKey, QUOTE_APPROVALS_FLOW_KEY: 'wrong' }, fakeApis().fetchImpl), /rejected the request/);
  // A rejected call shows Power Automate's reason.
  const off = async (url, init) => (new URL(url).host === 'flow.example.com'
    ? { ok: false, status: 400, text: async () => '{"error":{"code":"WorkflowNotEnabled","message":"The flow is turned off."}}' }
    : fakeApis().fetchImpl(url, init));
  await assert.rejects(T.run('Q9', noKey, off), /returned 400: .*WorkflowNotEnabled/);
  // Dry run doesn't need the key.
  const dry = await T.run('Q9', { ...noKey, QUOTE_APPROVALS_FLOW_URL: 'dry-run' }, fakeApis().fetchImpl);
  assert.equal(dry.dryRun, true);
});

test('teams approvals: dry-run builds the card without sending it', async () => {
  const { fetchImpl, calls } = fakeApis();
  const payload = await T.run('Q9', { QUOTE_APPROVALS_HUBSPOT_TOKEN: 'x', QUOTE_APPROVALS_FLOW_URL: 'dry-run' }, fetchImpl);
  assert.equal(payload.dryRun, true);
  assert.equal(payload.lineCount, 2);
  assert.ok(payload.cardJson.length > 1000 && payload.cardJson.length < 28000);
  assert.equal(calls.filter((c) => c.host === 'flow.example.com').length, 0);
});

test('teams approvals: main returns the outputs (Node 24 style) and also calls a callback (older style)', async () => {
  const mod = require('../teams-approvals/quote-approval-to-teams.cjs');
  const { fetchImpl } = fakeApis();
  const realFetch = global.fetch;
  const env = { ...process.env };
  global.fetch = fetchImpl;
  process.env.QUOTE_APPROVALS_HUBSPOT_TOKEN = 'x';
  process.env.QUOTE_APPROVALS_FLOW_URL = 'dry-run';
  try {
    let called = null;
    const result = await mod.main({ object: { objectId: 'Q9' } }, (r) => { called = r; });
    assert.deepEqual(called, result);
    assert.equal(result.outputFields.posted, 'dry-run');
    assert.equal(result.outputFields.approver, 'Ops only'); // 55% is over 50%
    const noCallback = await mod.main({ object: { objectId: 'Q9' } });
    assert.equal(noCallback.outputFields.lines, 2);
  } finally {
    global.fetch = realFetch;
    process.env = env;
  }
});

test('teams approvals: product matching agrees with the quote module', async () => {
  const qm = await import('../quote-modules/src/cms-assets/cyberfox-quote-modules/components/modules/ProductLineItems/productGroups.js');
  const names = [
    ['AutoElevate 2500 Agent Plan Advanced 2026', 'Standard-AE-2500'], ['Agent Plan', 'Standard-AE-500-Agent-Commit-2026'],
    ['Password Boss 100 User Pack 2026', ''], ['Password Manager 50 User Plan', ''], ['CyberFOX DNS Filtering 1500 Device Plan 2026', ''],
    ['Timus SASE 25 User Plan', ''], ['SATGAT Gateway', ''], ['Optimize365 2500 User Plan', ''], ['RAMP Optimize365 2500 User Plan', ''],
    ['TDR - Additional User', ''], ['RAMP 1 DNS Filtering 500 Device Plan 2026', ''], ['Professional Services Onboarding', ''],
    ['CyberFOX Bundle 500 MSP 2026', 'Bundle-500-Monthly-2026'],
    ['Verification Plus MSP', 'Verification Plus MSP'], ['Verification Plus Additional Technicians ENT Month-to-Month', ''],
    ['Response Bundle Non-Pooled 250 Endpoints', ''], ['MDR Essentials 250 Endpoints', ''], ['CR Essentials 250 Endpoints', ''],
    ['Armor (2,000 assets)', 'Armor'], ['RAMP Armor (2,000 assets)', 'Armor'],
  ];
  for (const [name, hs_sku] of names) assert.equal(T.productKey({ name, hs_sku }), qm.productKeyFor({ name, hs_sku }), name);
  assert.deepEqual(qm.PRODUCT_GROUPS.map((g) => g.key).concat('other'), ['autoelevate', 'password', 'dns', 'timus', 'optimize365', 'mspprocess', 'blackpoint', 'threatmate', 'other']);
});

test('teams approvals: a co-term quote lists new subscriptions, then current (co-term) ones, by product', () => {
  const lines = [
    line({ name: 'AutoElevate 2500 Agent Plan Advanced 2026', qb_line_type: 'coterm', hs_position_on_quote: '1' }),
    line({ name: 'RAMP Optimize365 2500 User Plan', hs_sku: 'O365', qb_line_type: 'New', hs_position_on_quote: '2' }),
    line({ name: 'Optimize365 2500 User Plan', hs_sku: 'O365', qb_line_type: 'New', hs_position_on_quote: '3' }),
  ];
  const sections = T.lineSections(lines);
  assert.deepEqual(sections.map((s) => s.heading), ['New subscriptions', 'Current subscriptions (co-term)']);
  assert.deepEqual(sections.map((s) => s.groups.map((g) => [g.label, g.lines.length])), [[['Optimize365', 2]], [['AutoElevate', 1]]]);
  const card = T.buildCard({ quoteId: 'Q1', title: 'T', lines, reasons: [], currency: 'USD', amount: 1, quoteUrl: 'https://x' });
  const texts = card.body.filter((b) => b.type === 'TextBlock').map((b) => b.text);
  const at = (t) => texts.indexOf(t);
  assert.ok(at('Line items') < at('New subscriptions') && at('New subscriptions') < at('Optimize365'));
  assert.ok(at('Optimize365') < at('Current subscriptions (co-term)') && at('Current subscriptions (co-term)') < at('AutoElevate'));
  assert.equal(card.body.filter((b) => b.type === 'Container').length, 3);
});

test('teams approvals: a multi-product quote is split by product; a one-product quote stays a plain list', () => {
  const multi = T.lineSections([
    line({ name: 'DNS Filtering 500 Device Plan', hs_sku: 'DNS', hs_position_on_quote: '1' }),
    line({ name: 'AutoElevate 500 Agent Plan', hs_position_on_quote: '2' }),
    line({ name: 'Password Manager 50 User Plan', hs_sku: 'PM', hs_position_on_quote: '3' }),
  ]);
  assert.deepEqual(multi.map((s) => s.heading), [null]);
  assert.deepEqual(multi[0].groups.map((g) => g.label), ['AutoElevate', 'Password Manager', 'DNS Filtering']);
  const single = T.lineSections([line({}), line({ name: 'RAMP AutoElevate 1000 Agent Plan 2026' })]);
  assert.deepEqual(single[0].groups.map((g) => g.label), [null]);
});
