# Price changes and new price books

From 2027, AutoElevate works differently from the other product families. Read the section for the family you are changing.

## AutoElevate: permanent SKUs, prices updated each year

AutoElevate products have no year in the name, SKU or folder. Each year the prices change on the same products.

| Folder | What's in it |
|---|---|
| AutoElevate - Standard | Standard plans: MSP, Enterprise, Annual, Month-to-Month |
| AutoElevate - Advanced | Advanced plans: same split |

These two folders also hold 21 custom or retired plans: Lyra plans, one-off sizes and duplicates. They are listed in `LEGACY_AE_SKUS` in `scripts/tag-products.mjs`. The tagger always skips them, so they never show up in the builder.

### The 2027 switch (status on 20 Dec 2026)

- **Done:** 208 products from the 2027 catalogue have 2027 prices in all five currencies (USD, AUD, CAD, GBP, EUR). Of these, 163 are existing products that were updated and 45 are new.
- **Done:** all 208 carry the Quote Builder tags.
- **Status:** all 208 are still **Inactive**, so reps and the builder still see the 2026 products.

On 1 January, when Trevor says go:

1. Set the 208 catalogue products to **Active**. To find exactly these 208, filter the two folders for products that have **qb_family** set; the 21 legacy products have no qb_family. Do not activate the legacy products.
2. Set the 211 products in **AutoElevate - Standard 2026** and **AutoElevate - Advanced 2026** to **Inactive**.
3. Smoke test: on the test deal, build an MSP quote, an Enterprise quote, an Annual quote and a Month-to-Month quote, then compare them to the 2027 catalogue.

No push and no `tag-products` run is needed. The builder only offers active, tagged products, so the switch takes effect as soon as the statuses change.

Rollback: reverse steps 1 and 2.

Later cleanup is optional. Remove `( 2026)?` from the two AutoElevate entries in `FOLDER_RULES`, then archive the two 2026 folders.

### Next year (2028 and on)

1. Update the prices on the same products. Ask Claude and attach the new catalogue.
2. Add any brand-new plan sizes as new products in the same folders.
3. Add new custom or retired plans to `LEGACY_AE_SKUS`.

For a change that has to start on a set date, Claude can prepare the new prices and apply them on the day.

## Other families: yearly folders

DNS Filtering, Password Boss packs, Timus and Bundles still use yearly folders. The builder sells from the year set by `PRICE_BOOK` in `scripts/tag-products.mjs`, which is currently `'2026'`.

| 2026 folder | Next year's folder |
|---|---|
| DNS Filtering - 2026 | DNS Filtering - 2027 |
| Password Boss - 2026 | Password Boss - 2027 |
| Timus - Advanced 2026 | Timus - Advanced 2027 |
| Bundles - 2026 | Bundles - 2027 |

`Password Boss 6`, `Optimize365`, `MSP Process`, `BlackPoint` and `ThreatMate` have no year. Update their prices in place.

Some families had no 2027 changes: Optimize365, and Timus ENC, which already has its 2026 Advanced folder. DNS Filtering and Password Manager were left out of the 2027 catalogue on purpose. So `PRICE_BOOK` stays `'2026'` for now.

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
- **Timus:** reps enter the per-user and per-gateway prices on each quote. If the Monthly Minimum or SATGAT SKUs are renamed, tell Claude; they are set in `TIMUS` in `shared/config.mjs`.
- **AE Feature Type wording:** update `AE_FEATURE_TYPES` in `shared/config.mjs` if the quote text changes.
- **Quote templates:** if template names change, check `TEMPLATE_HINTS`.
