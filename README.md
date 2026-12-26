# Kids Costs Tracker

A small web app for tracking shared kids' expenses between co-parents and who owes whom.
It grew out of the original `Kids Cost Tracker.xlsx` (Child · Date · Item · Cost · Each · Eric Paid · Lauren Paid,
plus an "Outstanding Due" box and a pivot by year and child).

- **Frontend:** React + TypeScript + Vite, built to static files and served by **Cloudflare** (Workers static assets).
- **Backend:** the shared Supabase project **PTO Tracker** (`espdwcusavzaouxgzxmn`). Every database object
  this app owns is prefixed **`kct_`**; nothing else in that project is touched.

## Features

- **Dashboard:** outstanding balance ("Lauren owes Eric $X"), total spent, paid by each parent, spending by
  child and by category, a year × child table (like the spreadsheet pivot), recent expenses. Filter by year.
- **Expenses:** add / edit / delete, filter by child, year, category and text, CSV export. Each expense is for one
  child or *Shared* (the spreadsheet's "Both"). Split % per parent (default 50/50, editable per expense) and the
  amount each parent actually paid, with quick-fill buttons ("Each paid their share", "Eric paid all").
- **Expected and actual amounts (optional):** turn on in Settings to add an expected amount to each expense. The actual
  amount can stay blank until it's known; until then the expense is *Pending* and doesn't count toward spending or balances.
- **Recurring expenses (optional):** turn on in Settings, then tick *Recurring expense* on an expense and pick a frequency and
  start date. Each due date becomes a normal expense with the same amounts, split and payments, added the next time anyone opens
  the app (there is no cron job). Schedules are listed under Expenses → Recurring, where they can be edited, paused or stopped.
- **Settle up:** running balance per parent, suggested payment, and a log of reimbursements between parents.
- **Settings:** parents and default split, children (archive when no longer needed), categories,
  invite a co-parent by email, and **import the original .xlsx** (auto-maps "Name Paid" columns and guesses categories).
- Sign in with Google, a magic link, or email + password (Supabase Auth; Google is already enabled on the shared project). Data is private to each tracker's members via RLS.

## Data model (Supabase, `public` schema)

| Object | Purpose |
| --- | --- |
| `kct_households` | A tracker (one per family); `track_expected` turns on expected amounts, `track_recurring` turns on recurring expenses |
| `kct_members` | Which auth users can access a tracker (`owner` / `member`) |
| `kct_invites` | Pending email invites; accepted automatically on sign-in |
| `kct_parents` | Parents who share costs (name, default share %) |
| `kct_children` | Children |
| `kct_categories` | Expense categories (seeded per tracker) |
| `kct_expenses` | One row per expense; `child_id` null = shared; `cost` is the actual amount, null while only `expected_cost` is known |
| `kct_recurring`, `kct_recurring_splits` | Recurring schedules and the split copied onto each expense; `kct_expenses.recurring_id` points back to the schedule |
| `kct_expense_splits` | Per expense × parent: `share_pct` and `paid` |
| `kct_settlements` | Reimbursements between parents |
| `kct_parent_balances` (view) | Per parent owed / paid / net (security invoker) |
| `kct_is_member()`, `kct_is_owner()` | RLS helpers |
| `kct_save_recurring()`, `kct_generate_recurring()`, `kct_pause_recurring()`, `kct_set_track_recurring()` | Recurring RPCs |
| `kct_create_household()`, `kct_accept_invites()`, `kct_save_expense()`, `kct_list_members()` | RPCs |

Balance math: for each parent, `net = paid − share + reimbursements sent − reimbursements received`.
Positive net means the other parent owes them. The SQL is in [`supabase/migrations`](supabase/migrations)
and has already been applied to the PTO Tracker project.

## Local development

```bash
npm install
cp .env.example .env.local   # Supabase URL + publishable key (public, browser-safe)
npm run dev                  # http://localhost:5173
npm run build                # type-check + build to dist/
```

## Deploy to Cloudflare (Workers static assets)

The repo includes `wrangler.jsonc`, which serves `dist/` as static assets with SPA fallback
(`not_found_handling: single-page-application`). No Worker code is involved.

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → `ezjensen/kids-costs-tracker`.
2. Build settings:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
3. **Build variables** (Settings → Build → Variables and secrets). These are baked in at build time:
   - `VITE_SUPABASE_URL` = `https://espdwcusavzaouxgzxmn.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_NpFAnZrcL-A9pCwM4vZ67g_S31sEE5b`
   - Node version comes from `.nvmrc` / `.node-version` (22.24.0). Don't add a `NODE_VERSION` build variable: it overrides those files,
     and a wrong value fails every build with "error occurred while installing tools or dependencies".
4. `public/_headers` sets basic security and cache headers. Don't add a `_redirects` SPA rule; `wrangler.jsonc` handles that.
5. **Supabase Auth redirect URLs** (required for magic links / email confirmation):
   Supabase dashboard → PTO Tracker → **Authentication → URL Configuration → Redirect URLs** → add
   `https://kids-costs-tracker.<your-subdomain>.workers.dev/**` (and any custom domain, plus `http://localhost:5173/**` for dev).
   Leave **Site URL** alone, since the PTO Tracker app shares it.

You can also deploy from your machine with `npx wrangler login` then `npm run deploy`.

## First run

1. Open the site, sign in (magic link or create a password account).
2. Create the tracker: your name, your co-parent's name, the kids' names.
3. Settings → **Import spreadsheet…** → choose `Kids Cost Tracker.xlsx` to load the existing rows (import once).
4. Settings → **Who can access** → invite your co-parent's email. They get access the next time they sign in with that email.
