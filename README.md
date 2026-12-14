# SaraDev Business Manager

Inventory, NLC & profit manager for **SaraDev Enterprises** (Bengaluru).
React + TypeScript + Vite + Tailwind on the front, Supabase (Postgres, Auth, Storage) at the back, deployed on Vercel.

You enter products, photos, NLC, prices, purchases and orders by hand. The app works out stock, unit cost, estimated profit and real profit. It never invents NLC, products or transactions.

---

### Updating an existing install
Run each new file in `supabase/migrations/` that you haven't run yet, in order, in Studio → SQL Editor (paste and Run).
- `20261214000006_channel_packing.sql`: separate **online** (Meesho/Flipkart) and **offline** packing cost per piece. Existing products keep their packing as the online cost, and offline packing starts at ₹0. Old sales are not changed.

## 1. Set up on your self-hosted Supabase (InstaBox)

> **Quickest way:** create your login (step 3 below), then paste **`supabase/install_all.sql`** into Studio → SQL Editor and click **Run** once. It checks for problems first, creates everything, makes `saravanan17021997@gmail.com` the owner and tells the API to serve the `saradev` schema — so steps 1, 2 and 4 are done for you. If anything is wrong it stops and changes nothing. (To use another owner email, change it in the three places it appears in that file.)

SaraDev keeps **all its data in its own `saradev` schema**. Your other apps on the same Supabase (e.g. the AI Chat site) keep their tables, users, permissions and sign-up settings exactly as they are. **Do not turn off sign-ups** — your other app needs them. Logins from other apps get no access to SaraDev unless you add them.

1. **Let the API see the `saradev` schema** (one-time server change).
   On the InstaBox machine, open the Supabase Docker `.env` (e.g. `/data/supabase/docker/.env`), find `PGRST_DB_SCHEMAS` and add `,saradev` to the end, for example:
   ```
   PGRST_DB_SCHEMAS=public,storage,graphql_public,saradev
   ```
   Then restart the API container from that folder: `docker compose up -d rest` (or `docker compose restart rest`).
2. **Run the 5 migrations** in Studio → SQL Editor, in order (paste each file → Run):
   `…01_core_schema` → `…02_security` → `…03_stock_functions` → `…04_views` → `…05_storage`
3. **Create the logins** in Studio → Authentication → Users → **Add user** (tick *Auto confirm user*): one for you and one for the second person.
4. **Make yourself the owner:** open `supabase/setup_owner.sql`, put your email in place of `YOUR-EMAIL@example.com`, and run it in the SQL Editor. It should show your email with role `owner`.
5. **Keys** for `.env.local` / Vercel:
   - `VITE_SUPABASE_URL` = your instance address only, e.g. `https://8000-xxxx.instabox.tech` (no `/project/default`)
   - `VITE_SUPABASE_ANON_KEY` = the **publishable** key (`sb_publishable_…`) from Studio → API Keys. **Never** the secret key.
6. After you sign in to the app, add the second person in **Settings → Users → Add member**.

Note: a free InstaBox machine can go to sleep. When it is asleep the app can't load data until the machine wakes up.

*Using Supabase cloud instead?* The same steps work. Skip step 1 (in the cloud dashboard add `saradev` under Settings → API → Exposed schemas instead).

## 2. Run it on your computer

```bash
npm install
cp .env.example .env.local      # then paste your URL and anon key
npm run dev                     # open http://localhost:5173
```

## 3. Deploy on Vercel

1. Push this folder to a GitHub repository.
2. Vercel → **Add New Project** → import the repo (framework preset: **Vite**).
3. Add Environment Variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then click **Deploy**.
4. Open the Vercel link on each phone/laptop and sign in **once** — you stay signed in on that device until you press Sign out. Forgotten password? Reset it in Studio → Authentication → Users.

`vercel.json` already handles page refreshes on deep links and adds basic security headers.

---

## 4. Entering your first purchase (13 Dec 2026 estimate: ₹6,954 · 31 lines · 122 pcs)

1. **Purchases → New purchase.** Pick the supplier and date, and under *Supplier estimate* type **6954 / 31 / 122**. Save. Products can be added later.
2. Open the bill and click **New product** for each line on the handwritten estimate. Add the photo, name, quantity, purchase rate, NLC, packing, MRP and selling prices.
3. The bill shows **Data entry progress** (lines, pieces and amount entered compared with the estimate) so you know when all 31 items are in and whether the total matches.

No product records are created from the estimate automatically.

## 5. How the numbers work

| Figure | Formula |
|---|---|
| Total purchase cost | Purchase qty × Purchase price per piece |
| Total NLC | Purchase qty × NLC per piece *(NLC is always typed by you)* |
| Total packing cost | Purchase qty × Packing cost per piece |
| **Internal unit cost** | NLC + packing *(default; see "What your NLC includes" below)* |
| Estimated profit / piece (per channel) | Channel price − unit cost − your selling-expense estimate for that channel |
| Margin % | Estimated profit ÷ selling price × 100 |
| Estimated total profit | Profit per piece × available pieces |
| Sale net profit | (Qty × price − discount) − product cost − shipping − marketplace charges − other expenses |

- **What your NLC includes** (Settings): tell the app whether your NLC already contains the purchase price, transport and packing. Only the parts it doesn't include are added, so nothing is counted twice.
- **Estimated vs realized:** product pages show *estimated* profit. Profit becomes **realized** only when an order is marked **Delivered**. Pending/shipped orders are shown as **expected**.
- **Returns / RTO / cancellations:** revenue becomes 0 and the stock goes back (or into *damaged* if not resaleable). Shipping and charges already spent stay as a loss.
- **Cost snapshot:** each sale stores the unit cost at the moment of sale, so editing NLC later never changes old profit.
- **GST** is kept separate. Store HSN and GST rate on each product for your records. Profit figures exclude GST.
- **Selling expenses** for an order go on the sale. The Expenses page is for general costs (packing material, transport, ads). The app warns you if an entry might be counted twice.

## 6. Safety rules built into the database

- Everything is in its own `saradev` schema; other apps on the same Supabase are not touched.
- Row Level Security is on for every table. Only members you add (owner/staff) can see or change data. Logins from other apps and logged-out visitors get nothing, and nobody becomes owner automatically.
- Stock is changed **only** by server functions that run in one transaction, lock the product row and write a stock-history line. The browser cannot edit stock counters directly.
- You can't sell more than available stock. Only the owner can override, and a reason is required and recorded.
- Financial records are **never deleted**. Purchases are *reversed*, orders are *cancelled/returned*, and expenses and products are *archived*. Full stock history is kept.
- A product can't be sold until its NLC is entered, so profit is always calculable.
- The same marketplace order ID can't be entered twice for a channel.
- Photos go to the `saradev-product-images` bucket (public read so photos load fast; members-only upload/delete). Invoices and receipts go to the private `saradev-documents` bucket (members only, opened with short-lived links). Only JPG/PNG/WEBP (and PDF for documents) up to 5 MB are accepted, and phone photos are resized automatically.

| Who | Can do |
|---|---|
| Owner | Everything, plus settings, stock adjustments, stock override, purchase reversal, adding/removing members |
| Staff | Add/edit products, purchases, sales, expenses; record damage |
| Any other login | Nothing |

## 7. Tests

```bash
npm test          # 23 unit tests: cost/profit maths and dashboard figures
npm run test:db   # 85 database tests on a local Postgres (stock, returns, security, sharing with other apps)
                  #   needs PostgreSQL 15+; set PGHOST/PGPORT/PGUSER if not default
npm run build     # type-check + production build
```

`supabase/tests/00_supabase_stub.sql` imitates the parts of Supabase the migrations need, **for local testing only**. Never run it on your real project.

## 8. Project layout

```
supabase/migrations/   database: tables, security, stock functions, views, storage
supabase/setup_owner.sql  run once to make yourself owner
supabase/tests/        database test suite (local only)
src/lib/calc.ts        cost & profit maths (same rules as the database)
src/lib/metrics.ts     dashboard & report figures
src/lib/api.ts         data loading / saving
src/pages/             Dashboard, Products, Add/Edit Product, Purchases, Sales, Expenses, Reports, Settings
src/components/        UI kit, photo manager, product picker, layout
```
