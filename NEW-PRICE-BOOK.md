# Price changes and new price books

From 2027, AutoElevate works differently from the other product families. Read the section for the family you are changing.

## AutoElevate: permanent SKUs, prices updated each year

AutoElevate products have no year in the name, SKU or folder. Each year the prices change on the same products.

| Folder | What's in it |
|---|---|
| AutoElevate - Standard | Standard plans: MSP, Enterprise, Annual, Month-to-Month |
| AutoElevate - Advanced | Advanced plans: same split |

These two folders hold the price catalogue only. Custom plans (Lyra pricing, one-off sizes) and retired SKUs go in the **One-Off SKUs** folder; the 21 that were in the AutoElevate folders were moved there, inactive, in Dec 2026. An active product in One-Off SKUs can be quoted as a one-off SKU.

### The 2027 switch (status on 20 Dec 2026)

- **Done:** 208 products from the 2027 catalogue have 2027 prices in all five currencies (USD, AUD, CAD, GBP, EUR). Of these, 163 are existing products that were updated and 45 are new.
- **Done:** all 208 carry the Quote Builder tags.
- **Status:** all 208 are still **Inactive**, so reps and the builder still see the 2026 products.

On 1 January, when Trevor says go:

**Dec 31 2026: on Jan 1 only AutoElevate pricing changes. Timus is left alone** (steps 3 and 4 are on hold: SASE plans stay inactive, SATGAT stays active, Timus templates unchanged; ENC can still be sold on its own).

**Steps 1 and 2 are scripted:** `scripts/switch-2027-skus.ps1`. It also switches off the 8 CyberFOX Bundle SKUs (Bundles - 2026) and the Password Boss User Packs (the 9 in Password Boss - 2026 and the 3 legacy 500-user packs in Password Boss 6); the builder still co-terms pack-plan companies on the 2026 packs. Run it once without `-Apply` to preview the counts (210 / 208 / 8 / 9 / 3), then with `-Apply` (it asks you to type GO). It turns the old products off just before the new ones go on, writes every change to `switch-2027-skus-log.csv` (never pushed), and `-Rollback` reverses it. It asks for a HubSpot private app token with products read + write and keeps it in memory only.


1. Set the 208 products in **AutoElevate - Standard** and **AutoElevate - Advanced** to **Active** (the folders hold nothing else).
2. Set the 211 products in **AutoElevate - Standard 2026** and **AutoElevate - Advanced 2026** to **Inactive**.
3. Timus (see below): set the 54 SASE Endpoint Plans in **Timus** to Active, and the three SATGAT SKUs to Inactive. Leave the Monthly Minimum active for co-terms.
4. Update the Timus quote templates for SASE Endpoint Plans + the ENC add-on (no per-user / per-gateway rates or monthly minimum on new SASE quotes).
5. Smoke test: on the test deal, build an MSP quote, an Enterprise quote, an Annual quote and a Month-to-Month quote, plus a Timus SASE quote with the ENC add-on, then compare them to the 2027 catalogue.

No `tag-products` run is needed on the day. The builder only offers active, tagged products, so the switch takes effect as soon as the statuses change. The push with the SASE builder changes must be done **before** Jan 1.

Rollback: reverse steps 1 to 3 (and switch back to the previous Timus templates).

Later cleanup is optional. Remove `( 2026)?` from the two AutoElevate entries in `FOLDER_RULES`, then archive the two 2026 folders.

### Next year (2028 and on)

1. Update the prices on the same products. Ask Claude and attach the new catalogue.
2. Add any brand-new plan sizes as new products in the same folders.
3. Put new custom plans (Lyra pricing, one-off sizes) in the **One-Off SKUs** folder, never the AutoElevate folders.

For a change that has to start on a set date, Claude can prepare the new prices and apply them on the day.

## Timus: SASE Endpoint Plans with ENC as an add-on (2027)

From 2027 a customer must buy a **Timus SASE Endpoint Plan**; **Endpoint Network Control (ENC)** is an optional add-on. Both live in the permanent **Timus** folder (no year).

| Product | SKUs | Status on 20 Dec 2026 |
|---|---|---|
| SASE Endpoint Plans: 50 to 5,000 endpoints + Additional Endpoints | 18 MSP monthly, 18 Enterprise monthly, 18 Enterprise annual | Created and tagged, **Inactive** |
| ENC Endpoint Plans: 100 to 5,000 endpoints + Additional Endpoints | 16 MSP, 16 Enterprise (monthly) | Active (unchanged prices), moved to **Timus** |
| Monthly Minimum, SATGAT, SATGAT II, SATGAT III | 4 | Active, still in Timus - Advanced 2026 |

How the builder behaves (automatic, by product status):

- **Before the SASE plans are active (through 31 Dec):** unchanged. Agreements are Monthly minimum, SATGAT and ENC, with the per-user and per-gateway rates. ENC can be sold on its own for the pre-January promo.
- **Once the SASE plans are active for a segment (from 1 Jan):** ENC is an add-on only, never on its own. Timus is quoted only as a SASE Endpoint Plan (endpoints + plan picker). Monthly minimum, SATGAT and the rate fields disappear. An **Add Endpoint Network Control** box adds the ENC plan for the same number of endpoints (or another number).
- Enterprise quotes billed yearly use the annual SASE SKUs. MSP has monthly SASE SKUs only, and ENC has monthly SKUs only, so those lines bill monthly (the card says so).
- SASE quotes don't write Timus Price Per User / Per Gateway / New Minimum Commitment Amount.
- A Timus **co-term** re-signs what the customer has today: the company's monthly minimum. Keep the **Monthly Minimum** product active for these co-terms.

On 1 January: activate the 54 SASE plans, set the 3 SATGAT SKUs to Inactive and update the Timus quote templates (steps 3 and 4 above).

## Other families: yearly folders

DNS Filtering, Password Boss packs and Bundles still use yearly folders (the 2026 Timus folder keeps only the Monthly Minimum and SATGAT SKUs). The builder sells from the year set by `PRICE_BOOK` in `scripts/tag-products.mjs`, which is currently `'2026'`.

| 2026 folder | Next year's folder |
|---|---|
| DNS Filtering - 2026 | DNS Filtering - 2027 |
| Password Boss - 2026 | Password Boss - 2027 |
| Bundles - 2026 | Bundles - 2027 |

`Password Boss 6`, `Optimize365`, `MSP Process`, `BlackPoint` and `ThreatMate` have no year. Update their prices in place.

Optimize365 had no 2027 changes, and DNS Filtering and Password Manager were left out of the 2027 catalogue on purpose, so `PRICE_BOOK` stays `'2026'` for now.

### Switching a yearly family

1. Create the new products in the new year's folders. Name them the way the tagger reads them:
   - **Tier:** a number before "Agent", "Device" or "User", or "Bundle 500".
   - **Overage SKUs:** "Additional" in the name.
   - **Enterprise:** "Enterprise" in the name, or `-E` / `-ENT` in the SKU.
   - **Billing:** "Annual" or "Month-to-Month" in the name; otherwise monthly.
   - **One-off SKUs:** `1off` in the SKU. These are skipped on purpose.
2. Set `export const PRICE_BOOK = '2027';` and run `.\push.cmd "Switch to 2027 price book"`.
3. In GitHub, go to **Actions → Setup scripts → Run workflow** and run `tag-products` with Apply unticked. Check the counts:
   - **ok:** new products that will be tagged.
   - **untag:** last year's products leaving the builder.
   - **conflict:** two products claim the same slot. Fix these until the count is 0.
   - **skip:** read the note for each one.
4. Run it again with **Apply** ticked at the moment reps should switch.

Changing `PRICE_BOOK` does not change the AutoElevate rules.

## Things that apply to every family

- Existing deals, line items and quotes keep their old lines and prices.
- **Timus:** SKU names the builder relies on (Monthly Minimum, SATGAT, the `Timus-SASE-` and `Timus-ENC-` SKU patterns) are set in `TIMUS` in `shared/config.mjs`. Tell Claude if they change.
- **AE Feature Type wording:** update `AE_FEATURE_TYPES` in `shared/config.mjs` if the quote text changes.
- **Quote templates:** if template names change, check `TEMPLATE_HINTS`.
