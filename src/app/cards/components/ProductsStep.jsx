import React from 'react';
import { Accordion, Alert, Button, Checkbox, Dropdown, Flex, Heading, NumberInput, Select, Tag, Text, Tile } from '@hubspot/ui-extensions';
import { Row, NONE, toSelect, fromSelect } from './Layout.jsx';
import { AE_FEATURE_TYPES, BAND_PRICING, BILLING, FAMILIES, FAMILY_ORDER, M2M_FAMILIES, OPTIMIZE_TDR, SEGMENTS, TIMUS_AGREEMENTS } from '../lib/config.js';
import { editionsFor, formatMoney, isRetiredEdition, lineTypeLabel, unitsFor } from '../lib/pricing.js';
import { LineTable } from './LineTable.jsx';
import { ProductRamp, RampSection } from './RampSection.jsx';
import { PrintedReference } from './PrintedReference.jsx';

// The main row: Feature Type / Pricing (when the product has a choice), count, plan, TDR users (per-tenant
// Optimize365) and discount. The row wraps to fewer columns on a narrow card.
function StandardFields({ input, priced, family, segment, retiredEditions = [], onUpdate }) {
  // Co-term rows come from the company record: only the discount can change.
  const locked = !!input.coterm;
  const units = unitsFor(input.family, input.edition);
  const ae = input.family === 'autoelevate';
  // Retired editions (the 2026 PM User Packs from Jan 2027) stay listed only on a row that already uses one.
  const editions = editionsFor(input.family, segment).filter((e) => e.value === input.edition || !isRetiredEdition(input.family, e.value, retiredEditions));
  const tdrField = input.family === 'optimize365' && input.edition === OPTIMIZE_TDR.withEdition;
  const tdrTiers = OPTIMIZE_TDR.tiers.map((t) => `${t.from.toLocaleString('en-US')}${t.to == null ? '+' : `–${t.to.toLocaleString('en-US')}`}: ${formatMoney(t.price)}`).join(', ');
  const banded = !!BAND_PRICING[input.family];
  const tierOptions = priced.tierOptions.length
    ? [{ label: banded ? 'Default — band for the count' : `Default${priced.bestTier ? ` — ${priced.bestTier.toLocaleString('en-US')} tier` : ''}`, value: NONE }].concat(priced.tierOptions.map((o) => ({ label: o.label, value: String(o.value) })))
    : [{ label: 'No tiers for this combination', value: NONE }];
  const picker = ae ? (
    <Select
      label="Feature Type"
      name={`feature-${input.uid}`}
      options={AE_FEATURE_TYPES.map((f) => ({ label: f.value, value: f.value }))}
      readOnly={locked}
      value={input.featureType || 'Standard'}
      onChange={(v) => onUpdate({ featureType: String(v), tier: '' })}
    />
  ) : editions.length > 1 ? (
    <Select
      label={family.pickerLabel || 'Edition'}
      name={`edition-${input.uid}`}
      options={editions.map((e) => ({ label: e.label, value: e.value }))}
      readOnly={locked}
      value={input.edition}
      onChange={(v) => onUpdate({ edition: String(v), tier: '' })}
    />
  ) : null;
  return (
    <Flex direction="column" gap="medium">
      <Row>
        {picker}
        <NumberInput label={`Total ${units.unit}`} name={`qty-${input.uid}`} min={0} precision={0} readOnly={locked} value={Number(input.quantity) || 0} onChange={(v) => onUpdate({ quantity: v })} />
        <Select
          label="Plan"
          name={`tier-${input.uid}`}
          tooltip={banded ? 'One flat monthly price for the band the count falls in. Pick a bigger band to round up.' : 'Highest tier at or below the count, plus additional units. Pick a bigger tier to round up.'}
          options={tierOptions}
          readOnly={locked}
          value={toSelect(input.tier)}
          onChange={(v) => onUpdate({ tier: fromSelect(v) === '' ? '' : Number(v) })}
        />
        {tdrField && (
          <NumberInput
            label="TDR users"
            name={`tdr-${input.uid}`}
            tooltip={`Volume priced per user per month: ${tdrTiers}. 0 = no TDR.`}
            min={0}
            precision={0}
            readOnly={locked}
            value={Number(input.tdrUsers) || 0}
            onChange={(v) => onUpdate({ tdrUsers: v })}
          />
        )}
        <NumberInput label="Discount %" name={`disc-${input.uid}`} min={0} max={100} precision={2} value={Number(input.discountPct) || 0} onChange={(v) => onUpdate({ discountPct: v })} />
      </Row>
    </Flex>
  );
}

// One-off SKU: pick the product from the One-Off SKUs folder; its price and billing come from HubSpot.
function OneOffFields({ input, priced, oneOffs, onUpdate }) {
  const options = oneOffs.length
    ? [{ label: 'Choose a one-off SKU', value: NONE }].concat(
        oneOffs.map((o) => ({ label: `${o.name} — ${formatMoney(o.price)}${o.frequency === 'annually' ? '/yr' : '/mo'}`, value: o.id }))
      )
    : [{ label: 'No active products in the One-Off SKUs folder', value: NONE }];
  return (
    <Row>
      <Select
        label="One-off SKU"
        name={`oneoff-${input.uid}`}
        options={options}
        value={toSelect(input.productId)}
        onChange={(v) => {
          const id = fromSelect(v);
          const picked = oneOffs.find((o) => o.id === id);
          onUpdate({ productId: id, baseFamily: picked ? picked.baseFamily : null });
        }}
      />
      <NumberInput label="Quantity" name={`qty-${input.uid}`} min={0} precision={0} value={Number(input.quantity) || 0} onChange={(v) => onUpdate({ quantity: v })} />
      <NumberInput label="Discount %" name={`disc-${input.uid}`} min={0} max={100} precision={2} value={Number(input.discountPct) || 0} onChange={(v) => onUpdate({ discountPct: v })} />
    </Row>
  );
}

// 2027 Timus: SASE Endpoint Plan (endpoints + plan) with an optional Endpoint Network Control add-on.
function TimusSaseFields({ input, priced, onUpdate }) {
  const t = priced.timus || {};
  const saseTiers = t.saseTiers || [];
  const encTiers = t.encTiers || [];
  return (
    <Flex direction="column" gap="medium">
      <Row>
        <Select label="Agreement" name={`ag-${input.uid}`} options={[{ label: 'SASE Endpoint Plan', value: 'sase' }]} value="sase" readOnly onChange={() => {}} />
        <NumberInput label="Endpoints" name={`ep-${input.uid}`} min={0} precision={0} value={Number(input.endpoints) || 0} onChange={(v) => onUpdate({ endpoints: v, saseTier: '' })} />
        {saseTiers.length > 0 && (
          <Select
            label={t.annual ? 'Plan (billed yearly)' : 'Plan'}
            name={`sase-${input.uid}`}
            options={saseTiers.map((o) => ({ label: o.label, value: o.value }))}
            value={String(priced.chosenTier || '')}
            onChange={(v) => onUpdate({ saseTier: Number(v) })}
          />
        )}
        <NumberInput label="Discount %" name={`disc-${input.uid}`} min={0} max={100} precision={2} value={Number(input.discountPct) || 0} onChange={(v) => onUpdate({ discountPct: v })} />
      </Row>
      {t.encAvailable && (
        <Row>
          <Checkbox name={`encadd-${input.uid}`} checked={!!input.encAddon} onChange={(v) => onUpdate({ encAddon: !!v, encTier: '' })}>
            Add Endpoint Network Control
          </Checkbox>
          {input.encAddon && (
            <NumberInput
              label="ENC endpoints"
              name={`encep-${input.uid}`}
              tooltip="Blank = the same number as the SASE plan."
              min={0}
              precision={0}
              value={input.encEndpoints === '' || input.encEndpoints == null ? undefined : Number(input.encEndpoints)}
              onChange={(v) => onUpdate({ encEndpoints: v, encTier: '' })}
            />
          )}
          {input.encAddon && encTiers.length > 0 && (
            <Select
              label="ENC plan"
              name={`enc-${input.uid}`}
              options={encTiers.map((o) => ({ label: o.label, value: o.value }))}
              value={String(t.encChosenTier || '')}
              onChange={(v) => onUpdate({ encTier: Number(v) })}
            />
          )}
        </Row>
      )}
    </Flex>
  );
}

function TimusFields({ input, priced, onUpdate }) {
  const t = priced.timus || { satgatTiers: [] };
  if (t.agreement === 'sase') return <TimusSaseFields input={input} priced={priced} onUpdate={onUpdate} />;
  // A Timus co-term re-signs the company's Timus Committed MRR: only the discount can change.
  const locked = !!input.coterm;
  const agreement = input.agreement || 'standard';
  const satgat = agreement === 'satgat';
  const enc = agreement === 'enc';
  // Endpoint Network Control is only offered where the deal's segment has ENC SKUs (MSP and Enterprise); a quote that
  // already picked it keeps it in the list so the error explains why it can't price.
  const offered = t.agreements || TIMUS_AGREEMENTS.filter((a) => a.value !== 'enc' && a.value !== 'sase');
  const agreements = offered.some((a) => a.value === agreement) ? offered : offered.concat(TIMUS_AGREEMENTS.filter((a) => a.value === agreement));
  const num = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));
  const encTiers = t.encTiers || [];
  return (
    <Flex direction="column" gap="medium">
    <Row>
      <Select
        label="Agreement"
        name={`ag-${input.uid}`}
        options={agreements.map((a) => ({ label: a.label, value: a.value }))}
        value={agreement}
        readOnly={locked}
        onChange={(v) => onUpdate({ agreement: String(v) })}
      />
      {enc ? (
        <NumberInput label="Endpoints" name={`ep-${input.uid}`} min={0} precision={0} value={Number(input.endpoints) || 0} onChange={(v) => onUpdate({ endpoints: v, encTier: '' })} />
      ) : satgat ? (
        <Select
          label="SATGAT tier"
          name={`sat-${input.uid}`}
          options={t.satgatTiers.map((tier) => ({ label: `${formatMoney(tier, 0)} minimum`, value: String(tier) }))}
          value={String(Number(input.satgatTier) || t.satgatTiers[0] || '')}
          onChange={(v) => onUpdate({ satgatTier: Number(v) })}
        />
      ) : (
        <NumberInput
          label="Monthly minimum"
          name={`min-${input.uid}`}
          tooltip={locked ? undefined : 'Blank = the Monthly Minimum SKU price.'}
          min={0}
          precision={2}
          readOnly={locked}
          value={num(input.minimum)}
          onChange={(v) => onUpdate({ minimum: v })}
        />
      )}
      {satgat && !locked && (
        <NumberInput
          label="SATGAT price"
          name={`satp-${input.uid}`}
          tooltip="Monthly price for the SATGAT line. Blank = the tier's SKU price."
          min={0}
          precision={2}
          value={num(input.satgatPrice)}
          onChange={(v) => onUpdate({ satgatPrice: v })}
        />
      )}
      {enc && encTiers.length > 0 && (
        <Select
          label={t.annual ? 'Plan (billed yearly)' : 'Plan'}
          name={`enc-${input.uid}`}
          options={encTiers.map((o) => ({ label: o.label, value: o.value }))}
          value={String(priced.chosenTier || '')}
          onChange={(v) => onUpdate({ encTier: Number(v) })}
        />
      )}
      <NumberInput label="Discount %" name={`disc-${input.uid}`} min={0} max={100} precision={2} value={Number(input.discountPct) || 0} onChange={(v) => onUpdate({ discountPct: v })} />
    </Row>
    {!locked && !enc && (
    <Row>
      <NumberInput
        label="Timus Price Per User"
        name={`rate-${input.uid}`}
        required={!input.coterm}
        min={0}
        precision={2}
        value={num(input.userRate)}
        onChange={(v) => onUpdate({ userRate: v })}
      />
      <NumberInput
        label="Timus Price Per Gateway"
        name={`gwrate-${input.uid}`}
        required={!input.coterm}
        min={0}
        precision={2}
        value={num(input.gatewayRate)}
        onChange={(v) => onUpdate({ gatewayRate: v })}
      />
    </Row>
    )}
    </Flex>
  );
}

function ProductTile({ row, quote, canRemoveCoterms, onUpdate, onRemove, onStage, onAddStage, onRemoveStage }) {
  const optimizeRamp = quote.optimizeRamp;
  const { input, priced } = row;
  const family = FAMILIES[input.family];
  const edition =
    input.family === 'autoelevate'
      ? { label: input.featureType || 'Standard' }
      : input.family === 'oneoff'
        ? { label: priced.baseFamily && FAMILIES[priced.baseFamily] ? `One-off · ${FAMILIES[priced.baseFamily].label}` : 'One-off' }
        : family.editions.find((e) => e.value === input.edition) || family.editions[0];
  const mrr = row.mainLines.length ? `${formatMoney(row.mainMrr)}/mo` : '—';
  const update = (patch) => onUpdate(input.uid, patch);
  const optimizeLocked = row.family === 'optimize365' && optimizeRamp && !optimizeRamp.allowed && !input.ramp;
  const lineCount = row.rampLines.length + row.mainLines.length;
  const detailsTitle = lineCount ? `Details · ${lineCount} line item${lineCount === 1 ? '' : 's'}` : 'Details';
  return (
    <Tile>
      <Flex direction="column" gap="medium">
        <Flex justify="between" align="center" gap="small" wrap>
          <Flex gap="small" align="center" wrap>
            <Heading>{input.family === 'oneoff' ? priced.productName || family.label : family.label}</Heading>
            {input.family === 'oneoff' && <Tag>{edition.label}</Tag>}
            {row.ramped && <Tag variant="warning">{`${row.rampMonths}-mo ramp`}</Tag>}
            {row.lineType && <Tag variant={row.lineType === 'coterm' ? 'info' : row.lineType === 'Downgrade' ? 'warning' : 'default'}>{lineTypeLabel(row.lineType)}</Tag>}
          </Flex>
          <Flex gap="small" align="center">
            <Text format={{ fontWeight: 'demibold' }}>{mrr}</Text>
            {/* Co-term rows stay (every product the company is Active on is co-termed); only the co-term
                removers (config COTERM_REMOVERS) get Remove on them. */}
            {(!input.coterm || canRemoveCoterms) && (
              <Button variant="secondary" size="sm" onClick={() => onRemove(input.uid)}>
                Remove
              </Button>
            )}
          </Flex>
        </Flex>

        {input.coterm && <Text variant="microcopy">{`From the company record: ${input.cotermNote || 'its current commit'}. Only the discount can change.`}</Text>}

        {input.family === 'timus' ? (
          <TimusFields input={input} priced={priced} onUpdate={update} />
        ) : input.family === 'oneoff' ? (
          <OneOffFields input={input} priced={priced} oneOffs={quote.oneOffs || []} onUpdate={update} />
        ) : (
          <StandardFields input={input} priced={priced} family={family} segment={quote.segment} retiredEditions={quote.retiredEditions} onUpdate={update} />
        )}

        {priced.error ? (
          <Alert title="Can't price this product" variant="warning">
            {priced.error}
          </Alert>
        ) : priced.hint ? (
          priced.hintLevel === 'warning' ? (
            <Alert title="Check this" variant="warning">
              {priced.hint}
            </Alert>
          ) : (
            <Text variant="microcopy">{priced.hint}</Text>
          )
        ) : null}

        {/* Ramp and the line items, out of the way until needed. */}
        <Accordion title={detailsTitle} size="sm" defaultOpen={!!input.ramp}>
          <Flex direction="column" gap="medium">
            {/* Optimize365 can only ramp 1–5 free months on a 13- to 17-month monthly agreement; otherwise the box
                is locked (still untickable if it was ticked before Setup changed). */}
            {!input.coterm && (
              <Checkbox
                name={`ramp-${input.uid}`}
                checked={!!input.ramp}
                readOnly={optimizeLocked}
                description={optimizeLocked ? optimizeRamp.reason : undefined}
                onChange={(checked) => update({ ramp: checked })}
              >
                Ramp
              </Checkbox>
            )}
            {input.ramp && !input.coterm && <ProductRamp row={row} quote={quote} onStage={onStage} onAddStage={onAddStage} onRemoveStage={onRemoveStage} />}
            {row.mainLines.length > 0 && <LineTable lines={row.rampLines.concat(row.mainLines)} />}
          </Flex>
        </Accordion>
      </Flex>
    </Tile>
  );
}

export function ProductsStep({ quote, setup, ramp, writes, dealOptions, canRemoveCoterms = false, removedCoterms = [], onRestoreCoterm, onEditSetup, onAdd, onUpdate, onRemove, onStage, onAddStage, onRemoveStage, onClearRamp }) {
  const segment = (SEGMENTS.find((s) => s.value === setup.segment) || SEGMENTS[0]).label;
  // Removed co-terms the quote doesn't carry some other way (a product added back by hand counts).
  const carried = new Set(quote.rows.map((r) => (r.input.family === 'oneoff' ? r.input.baseFamily || r.priced.baseFamily : r.input.family)));
  const removed = removedCoterms.filter((f) => !carried.has(f));
  return (
    <Flex direction="column" gap="medium">
      <Flex direction="column" gap="extra-small">
        <Heading>Products & ramp</Heading>
        <Text variant="microcopy">{`${segment} · ${BILLING[quote.billing].label}${quote.currency && quote.currency !== 'USD' ? ` · ${quote.currency}` : ''}${quote.m2m ? ` · ${M2M_FAMILIES.map((f) => FAMILIES[f].label).join(' and ')} only` : ''}`}</Text>
      </Flex>

      <PrintedReference writes={writes} dealOptions={dealOptions} ramp={ramp} quote={quote} onEdit={onEditSetup} />

      {quote.conflicts.map((c) => (
        <Alert key={c} title="Fix before continuing" variant="warning">
          {c}
        </Alert>
      ))}

      {quote.rows.map((row) => (
        <ProductTile key={row.input.uid} row={row} quote={quote} canRemoveCoterms={canRemoveCoterms} onUpdate={onUpdate} onRemove={onRemove} onStage={onStage} onAddStage={onAddStage} onRemoveStage={onRemoveStage} />
      ))}

      {removed.map((f) => (
        <Flex key={f} gap="small" align="center" wrap>
          <Text variant="microcopy">{`${FAMILIES[f] ? FAMILIES[f].label : f} co-term removed.`}</Text>
          {onRestoreCoterm && (
            <Button variant="transparent" size="sm" onClick={() => onRestoreCoterm(f)}>
              Add back
            </Button>
          )}
        </Flex>
      ))}

      <Flex>
        <Dropdown buttonText="Add product" variant="secondary" buttonSize="sm">
          {FAMILY_ORDER.filter((f) => !quote.m2m || M2M_FAMILIES.includes(f)).map((f) => (
            <Dropdown.ButtonItem key={f} onClick={() => onAdd(f)}>
              {FAMILIES[f].label}
            </Dropdown.ButtonItem>
          ))}
        </Dropdown>
      </Flex>

      {quote.anyRamp && <RampSection quote={quote} onClear={onClearRamp} />}
    </Flex>
  );
}
