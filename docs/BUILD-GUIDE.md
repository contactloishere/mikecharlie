# Mike Charlie Co. Build Guide

How the Mike Charlie Co. website, member dashboard, partner portal and admin dashboard were built, step by step, and why. Written so the same system can be rebuilt or adapted for a similar business, and so a new Claude session can pick up the project from this file alone.

Last updated: 2026-12-01.

---

## 1. What was built

One website at https://www.mikecharlieco.com made of four connected parts that share one database.

| Part | Who uses it | Address | Main files |
|---|---|---|---|
| Storefront (shop) | Anyone | `/` and clean product links like `/bamboo-cup` | `index.html`, `api/product.js` |
| Member dashboard and checkout | Retail customers | `/account`, `/checkout` | `account.html`, `checkout.html`, `partials/account.js`, `partials/checkout.js` |
| Partner portal | Hotels and retail stores buying wholesale | `/partner-portal` | `partner-portal/*` |
| Admin dashboard | The owner and staff | `/admin` | `admin/*` |

Plus a public partner program page (`/partner-program`), a preloved items page (`/preloved`), and a privacy page.

## 2. The stack (and why it is simple on purpose)

- **Front end:** plain HTML and vanilla JavaScript, no framework, no build step. Every tab is its own `.js` file, so a small change edits one file only.
- **Hosting:** Vercel. Pushing to the `main` branch on GitHub (`contactloishere/mikecharlie`) deploys automatically.
- **Database, login and files:** Supabase (project `cdczxunygdmswgdzkbed`). Postgres tables, Supabase Auth (email and Google), Row Level Security (RLS), SQL functions (RPC), triggers, and one storage bucket `proof-of-payment` for payment screenshots.
- **Server code:** three small Vercel functions in `api/`:
  - `notify-telegram.js` sends Telegram alerts (bot token lives only in Vercel environment variables).
  - `create-partner-account.js` lets the admin create a partner login (uses the Supabase service key, stored only in Vercel, and checks the caller is an admin).
  - `product.js` serves clean product URLs with real titles, descriptions and Google product data for search engines and AI crawlers.
- **Shared code:** `partials/` holds the header, footer, shared helpers, shipping rates and invoice drawing used by more than one page.

Rule that keeps the system safe: **the browser never decides prices.** The browser sends what was ordered (item ids and quantities). The database prices it. Admin-only fields are protected by RLS and guard triggers.

## 3. The database

### Tables (public schema)

Shop and stock
- `skus`: every sellable or stocked item and variant. Prices (`retail_price_direct`, `retail_price_shopee`, `sale_price`, `is_on_sale`), `current_stock`, `weight_g`, `is_sellable`, `is_active`, `web_status`.
- `product_listings`: the shop page for a product (title, photos, descriptions, slug, `sort_order` for drag ordering). A listing's `title` matches `skus.product_name`.
- `variant_photos`, `categories`, `product_recipes` (how raw materials become finished items), `inventory_transactions` (every stock movement, with `stock_date`), `sku_stock_in_summary` (view).
- `sales`, `sale_items`: the sales record. Both website orders and partner orders write here automatically.

Members (retail)
- `profiles` (role per login), `mcc_customers`, `mcc_orders`, `mcc_order_items`, `mcc_likes`.

Partners (wholesale)
- `mcc_partners`: one row per business login. `is_hotel`, `is_retail`, `couriers`, `is_active`, `is_approved`.
- `mcc_partner_addresses` (max 5 per partner), `mcc_partner_orders`, `mcc_partner_payments`, `mcc_partner_invoices` (every revision), `mcc_partner_price_tiers` (wholesale prices by quantity), `mcc_partner_sets` (the 4 bundles).

Other
- `notifications` (admin bell), `hotels` (older, unused now).

### Important behaviour inside the database

- **Sign-up triggers** on `auth.users`: `handle_new_user` makes a profile; `mcc_create_customer_on_signup` makes a member record; `mcc_create_partner_on_signup` makes a partner record when the sign-up says it is a partner (reads `account_type`, `partner_types`, `business_name`, `full_name`, `contact_number` from the sign-up data); `notify_new_signup` sends a Telegram alert.
- **Approval:** `mcc_partners_before_insert` sets `is_approved`. New partners wait for the owner, except an admin/staff-created row, a login that already has the hotel role, and the owner-approved exception (Jungle KingDomes). `mcc_partner_order_before_insert` refuses orders from unapproved partners with "Your account is waiting for approval by Mike Charlie Co."
- **Guard:** `mcc_partners_guard` stops non-admins from changing couriers, `is_active`, `is_approved` or id.
- **Partner pricing:** `mcc_partner_order_compute` runs before insert/update on partner orders. For a normal partner it rebuilds the items itself (name, unit price, weight, wholesale flag) from `skus`, `mcc_partner_sets` and `mcc_partner_price_tiers`. A tier counts pieces pooled across variants of the same product (`mcc_partner_pool_qty`). Below a tier minimum the sale price applies. For an admin insert it trusts the items sent. It also sets `variants_assigned`, bumps `invoice_rev` when the total changes, and moves `pay_status`.
- **Payments:** `mcc_partner_submit_payment` (partner), `mcc_partner_payment_sync` and `mcc_partner_pay_status` (derive `unpaid / proof_submitted / partial / paid`). `mcc_partner_request_change` lets a partner ask for an order change.
- **Invoices:** `mcc_partner_invoice_snapshot` stores each revision.
- **Stock and sales:** `deduct_member_order_stock`, `return_member_order_stock`, `record_sale`, `process_sale_deduction`, `mcc_orders_auto_sale` (confirming payment on a member order creates the sale and deducts stock automatically). Partner orders deduct when paid and variants are assigned.
- **Full payment only:** `mcc_partner_submit_payment` refuses any amount other than the full balance due. If an order is edited and the total grows, the partner uploads one more proof for the new balance.
- **Prep checklist and progress:** `mcc_partner_orders.prep` (jsonb of ticked boxes), `progress` (what the client sees) and `work_progress` (the owner's real progress, counts ticks even before payment). `mcc_partner_prep_counts` counts the boxes, trigger `mcc_partner_progress_trg` keeps `progress` and the Crafting / Final Quality Check stages in step, and `mcc_admin_set_prep` (admin only) ticks or unticks boxes.
- **Order for a partner:** `mcc_admin_place_partner_order` (admin only) places an order as the partner (temporarily acting as that partner inside one transaction), so the normal wholesale pricing and checks apply.
- **Alerts:** `mcc_telegram` plus `notify_new_order`, `notify_new_partner`, `notify_new_partner_order`, `notify_partner_payment`.
- **Safety:** `is_admin_or_staff()` is used in policies; `prevent_role_self_escalation` stops a user from making themselves admin.

Run order for a fresh database: the files in `sql/` (inventory movement and stock-in dates, then `partner-portal-setup`, `stage2`, `stage2b-femme`, `approval`, `member-order-auto-sale`). Supabase migrations are the source of truth for later fixes (list them with the Supabase tools or dashboard).

## 4. Key business rules (decided with the owner)

Pricing
- Sale price is the official website price. Wholesale tier applies at its minimum, below it the sale price.
- Tiers count total pieces across variants of the same product.
- Mini samplers and hotel samplers are sold to partners only.
- Sets (Trial Sampler, Trial Mini, Sampler Reserve, Mini Reserve) are fixed bundles at fixed prices.
- No label-design fee at checkout. The owner adds custom lines (such as a design fee) on the invoice.

Shipping
- Rates live in `partials/shipping-rates.js` (SPX and J&T by region and weight; Siquijor copies Central Visayas; regions list is alphabetical).
- Partner orders add hidden packing weight: product weight 0 to 3 kg adds nothing, over 3 and under 5 kg adds 0.4 kg, 5 kg and up adds 0.7 kg. Partners never see this.
- LBC is for Palawan partners only, priced on product weight alone (no packing add-on): up to 1 kg 240, 3 kg 290, 5 kg 500, 10 kg 770, 19 kg 1,200. Above 19 kg the owner types the fee on the invoice.
- Members get SPX/J&T only (no LBC).

Tracking
- Tracking number is required for all couriers. J&T link is always `https://www.jtexpress.ph/track-and-trace`; LBC `https://www.lbcexpress.com/track/`; SPX link is pasted per order. Tracking JSON: `{type, number, link}`. The link always shows; "Edit tracking" stays; changes appear live on the customer's dashboard (polls every 20 seconds).

Orders and stages
- Partner stages (ids): placed, paid, preparing, packed, shipped, delivered. Names shown: Order placed, Payment confirmed, Crafting your order, Final Quality Check and Packaging, Shipped Out Order. Member timeline uses "Crafting your order" too.
- Progress bar (same number for owner and partner): placed 10%, payment confirmed 20%, making 20% to 90% (every ticked checklist box counts equally), shipped 100%.
- The client's step list shows the step being worked on as checked (`active_stage`), while `current_stage` only changes when a step is fully done.
- Before payment the client bar stays at 10%, while the owner's bar already counts ticked boxes (it says "The client sees 10% until payment is confirmed").
- Invoices show an assorted line as just the product name and "Assorted" (no variant list), in the PNG, the portal view and the admin Items section; the chosen variants live inside the line (`assigned`), like sets.
- Prep checklist (admin, partner orders): Printing labels; Cutting labels, Cutting soaps, Wrapping soaps (one box per variant, soap bars only); then under Final Quality Check and Packaging: Packaging (one box per variant, every item). Crafting ticks itself when its boxes are all ticked, Final Quality Check and Packaging only when every box is ticked. Boxes can be unticked. Needs variants assigned first.
- Partners pay the full balance only, no part payments.
- Invoice contact email is info@mikecharlieco.com; BPI is no longer listed as a payment option.
- The Telegram new partner order alert shows the total per item line.
- Admin can delete a partner only if they have no orders at all (otherwise Pause). Member stages: received, waiting for payment, confirmed, preparing, shipped.
- Customers see a vertical process line (works on mobile) and a progress bar with percentage.

Accounts
- Partner accounts must be approved by the owner before they can order. Approve in Admin > Partner Clients > Partners. The waiting page opens the dashboard by itself within about 20 seconds of approval.
- Partner details (login, addresses, contacts) are stored in the database so they follow the business across devices.
- Dashboards (`/admin`, `/partner-portal`, `/account`, `/checkout`) are blocked from search engines with `X-Robots-Tag` headers in `vercel.json`.

## 5. How it was built, step by step

Each step was small, committed and pushed (or applied to Supabase) before the next started, so a session that stops midway loses nothing.

**Phase A: Shop and admin foundation**
1. Storefront with product cards, variant dropdown ("Select Variant" default), clean product URLs via `api/product.js`, domain moved to mikecharlieco.com.
2. Admin dashboard with tabs: Home, Products, Inventory, Inventory Movement, Take Order, Sales, Orders (member), Reports, Updates. Each tab is a file in `admin/`.
3. Inventory with stock-in dates, the Inventory Movement sheet, an "Unavailable" website status, and recipes (raw materials to finished items).
4. Member accounts (email and Google), cart, checkout, order timeline, payment screenshot upload, Telegram alerts, auto sale and stock deduction on payment.

**Phase B: Partner program**
5. Hotel partner program page and menu ("Be Our Hotel/Retail Partner", submenu for the program and log in).
6. Hotel portal grew into a general Partner Portal at `/partner-portal` (hotels and retail stores).
7. Stage 1: wholesale price tiers table. Stage 2: server-side pricing, payments, invoice revisions, assorted lines (`sql/partner-portal-stage2.sql`).
8. Stage 3: dashboard shell and partner shop page with sets on top, wholesale prices, running total, saved draft.
9. Stage 4: variant picker (tick variants, "All", even split, Assorted where the owner picks variants herself, price nudge "add N more pcs").
10. Stage 5: checkout (saved addresses, region, courier, notes, QR payment, screenshot, privacy note, receipt animation).
11. Stage 6: Payment tab (balance, partial payments, invoice versions, screenshot upload).
12. Stage 7: Home, Track my Order (with change requests), History (invoice, order again).
13. Stage 8: admin Partner Clients tab (confirm payments, assign variants, edit orders with repricing, revised invoice, stages, tracking, cancel with stock return, pause partner, "View as partner" read-only).
14. Stage 9: stock and alerts verified; stage 10: went live on `main` when the owner said go.

**Phase C: After go-live (Nov 2026)**
15. Partner invoice as downloadable PNG in the brand style, with printed-receipt animation; same for members.
16. Tracking links per courier, live tracking, mobile member dashboard with vertical process line.
17. LBC rates added; Siquijor added; regions alphabetical.
18. Drag-to-reorder product listings (`product_listings.sort_order`, used by the member shop and the partner shop); wholesale price editor in Products > General settings (renaming a product also renames its tiers and set contents); partner cover photo fallbacks.
19. Bug fix: partner sign-up failed ("We could not save your details") because a trigger compared the user role enum to a role that does not exist. Fixed by casting to text. Full audit run for email sign-up and ordering for both partners and members.
20. Dec 2026: partners pay in full only; invoice email and payment options updated; Delete partner; Telegram per-item totals; stages renamed (Crafting, Final Quality Check and Packaging); prep checklist with one shared progress bar; "Place order for partner" (admin opens the partner portal in order mode: `/partner-portal?viewas=<id>&order=1`).
21. Waiting-for-approval page auto-opens when approved; owner-approved exception for Jungle KingDomes; their order was entered by hand (PO-2611-0008).

## 6. Folder map

```
index.html                 storefront
account.html, checkout.html  member dashboard and checkout
privacy.html, preloved/    other public pages
partner-program/           public partner program page
partner-portal/            portal: index.html, auth.js, portal.js and one file per tab
                           (shop, picker, checkout, payment, track, history, home, settings, invoice-partner)
admin/                     index.html, shared.js and one file per tab
partials/                  header.html, footer.html, shared.js, shipping-rates.js,
                           account.js, checkout.js, invoice.js, invoice-member.js
api/                       notify-telegram.js, create-partner-account.js, product.js
sql/                       setup SQL in run order
vercel.json                redirects, clean URL rewrite, noindex headers
docs/BUILD-GUIDE.md        this file
partner-portal/BUILD-PLAN.md  the original stage-by-stage plan
```

## 7. Setup checklist for a new copy of this system

1. Create a GitHub repo and a Vercel project connected to it.
2. Create a Supabase project. Run the SQL in `sql/` in the order above, then apply later fixes. Create the public storage bucket `proof-of-payment` (jpeg, png, webp, heic; allow insert for anon and authenticated).
3. In Supabase Auth, enable email and Google sign-in, set the site URL and redirect URLs, and set up custom SMTP so confirmation emails do not hit the default sending limit.
4. In Vercel environment variables set: `SUPABASE_URL`, the Supabase service role key (server only), the Telegram bot token and chat id. Never put secrets in the repo.
5. Put the Supabase project URL and public anon key in the front-end files (the anon key is safe in the browser because RLS protects data).
6. Create the first admin: sign up, then set that profile's role to admin in the database.
7. Add products in the admin Products tab, then wholesale tiers and sets.
8. Test with a rolled-back SQL check and one real order before telling anyone it is live.

## 8. Lessons and gotchas

- Do not let the browser send prices. Compute in the database.
- When product names change, update the price tiers and set contents too (they are keyed by `product_name`). The Products tab does this on rename.
- Postgres enums: compare with `::text` if the label might not exist, or the whole insert fails and the user only sees a generic error.
- Testing in SQL: set `request.jwt.claims` and `set local role authenticated` to behave like a user. `reset role` does not clear the claims.
- Admin-inserted partner orders are not repriced. To create an order on a partner's behalf with correct prices, insert it as that partner (or use a dedicated RPC).
- Supabase default email sending is limited. Check Authentication > Emails before launch.
- Keep each tab in its own file; push small commits; keep a written plan in the repo so a new session can resume.
- In-app browsers (Instagram, Facebook) can behave differently from Safari or Chrome. Test sign-in there.

## 9. Open items (as of 2026-11-30)

- Custom SMTP check; remaining product weights and Sampler Plus / Mini Plus prices; revoke the old mock Telegram bot.

## 10. How to reuse this for a new project

Send Claude this file (or its PDF) with a message like: "Build a system like this for my business: [what you sell], [who buys wholesale vs retail], [couriers], [how you want to approve accounts], [what changes]." Claude can then reuse the structure (shop, member dashboard, partner portal, admin tabs), the database pattern (server-side pricing, approval trigger, payment and invoice revisions), and the working method (small stages, one file per tab, tests in rolled-back SQL, written plan in the repo).
