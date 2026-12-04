# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

TRIHO Supply Chain: purchasing (PO and BOM), warehouse stock, and inbound/outbound documents. npm workspaces: `backend/` (Express, Prisma 7, PostgreSQL, zod) and `frontend/` (React, Vite, Tailwind). Code comments, error messages, test names and most UI text are in Vietnamese; follow that.

## Commands

Run from the repository root unless noted. First-time setup is in `README.md`.

```bash
npm run dev          # app + API on http://localhost:3000 (tsx watch)
npm run typecheck    # both workspaces; also regenerates the Prisma client
npm test             # backend integration tests, then frontend unit tests (vitest)
npm run lint         # ESLint, both workspaces (react-hooks/exhaustive-deps stays a warning)
npm run format       # Prettier, whole repo (.prettierignore skips generated code, migrations, Markdown); format:check to verify
npm run build        # frontend/dist and backend/dist
npm start            # serve the build; needs NODE_ENV=production
npm run migrate      # prisma migrate deploy
npm run db:push      # dev only: apply schema.prisma without a migration file
npm run seed         # users and 3 locations (no fake data); `-- --reset` wipes business data and uploads first
```

Frontend tests (`*.test.ts`, `npm test -w frontend`) cover pure logic only: Gantt timeline, notification parsing, BOM line codes. There are no UI tests.

Single test (from `backend/`):

```bash
node --import tsx --test --test-reporter=spec --test-name-pattern="<part of the test name>" test/api.test.ts
```

`backend/test/api.test.ts` only imports `helpers.ts` (database and server setup, `api`, `loginAs`) and the groups in `test/suites/`. All tests share one database and run in import order. Some depend on data created by earlier tests and fail when run alone, so confirm a failure with `npm test`; add a test to the matching suite and do not run a suite file by itself. Because the database is shared, a test that adds odd data (such as fractional quantities) can break a later test that reads the same list (`/stock/transactions` is newest first); filter the data you need.

Tests need a running PostgreSQL that can create databases (`DATABASE_URL`, or `TEST_PG_URL`). They create `<db>_test`, run `migrate deploy` (no `db push`), seed demo data, listen on port 4999, and drop the database afterwards.

### Git workflow

Follow `CONTRIBUTING.md` (read it before branching or committing). Never commit or push to `dev` or `main`; open a PR into `dev`. The remote is `tanpuhnpt/supply-chain-system`. `gh` is not installed; open PRs through the GitHub REST API with the token from `git credential fill`.

### Local environment

- The repository lives in WSL. From a Windows shell, run Node commands inside the distro (`wsl.exe -d Ubuntu-E --cd /home/tanpuh/projects/supply-chain -- bash -lic '...'`). `$variables` in that string are expanded too early, so put anything with variables or nested quotes in a script file.
- PostgreSQL is the Docker container `postgres16-alpine`. Its compose file is outside this repository (`~/infra/postgresql/compose.yaml`).
- Backend settings are in `backend/.env` (template: `backend/.env.example`).
- There is one `node_modules`, at the root. TypeScript is split with npm aliases because typescript-eslint only works with the TypeScript 6 API: the root `typescript` is `@typescript/typescript6` (what ESLint imports; its binary is `tsc6`), and `@typescript/native` (`typescript@^7`, in both workspaces) provides the `tsc` that `npm run typecheck` uses. Do not add a plain `typescript` dependency to a workspace: npm would nest a second copy in `backend/node_modules` or `frontend/node_modules`. Revisit when typescript-eslint supports TypeScript 7.1 or later.

## Database changes

`backend/prisma/schema.prisma` cannot express the `inventory_balances` view, the triggers (including the one that fills `stock_balances`), the CHECK constraints or the generated column `po_lines.expected_date`. These exist only in migration SQL under `backend/prisma/migrations/`, and `db push` does not create them.

- Anything meant to last needs a hand-written migration (`N_snake_name/migration.sql`), including data-moving SQL. Drop and recreate the view when a column it uses changes.
- Prisma applies migrations in name order, so `10_` would run before `1_`. After `9_` the names continue `9a_`, `9b_`, …
- A new dev database needs `npm run migrate` before any `db push`. After using `db push`, do not run `migrate:dev` on that database.
- Tests build their database from migrations only, so a schema change without a migration fails the tests that touch it. Untested parts are not covered: on a database built only by `migrate deploy`, this should report no difference (from `backend/`): `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`

The Prisma client is generated into `backend/src/generated/` (ignored, do not edit).

## Architecture

### One server

`backend/src/server.ts` creates a single HTTP server. `app.ts` mounts the `/api` routers, then `frontend.ts` attaches Vite middleware with HMR (dev) or serves `frontend/dist` (production). There is no separate Vite server or proxy, so use the root `npm run dev`.

### Backend

Route files in `backend/src/routes/` contain the business logic; there is no service layer. `core.ts` holds config, the Prisma client and the shared helpers:

- `wrap`, `parse` (zod), `tx`, and `bad` / `forbidden` / `notFound`, which take an error code from `errors.ts`; for a validation message set the code as the zod message. The error handler in `app.ts` returns `{ error, code, params }` and turns trigger errors and foreign-key violations into 400.
- Concurrency: `lockRow` (row locks) and `advisoryLock` (namespace 1 = stock per material, 2 = document number per date).
- Responses keep the database's snake_case names. `core.ts` patches `toJSON` so `BigInt` and `Decimal` serialize as numbers; use `num()` for arithmetic and `ymd()` for `date` columns.
- Queries mix the Prisma client and `$queryRaw`.
- Long lists (`/pos`, `/catalog/*`, `/stock/balances`, `/stock/transactions`, `/stock/receivable-lines`, `/documents`) page with `pageOf` / `sendPage`: `?limit` and `?offset`, and the header `X-Has-More: 1` when rows remain. Tables with numbered pages (all of these except `receivable-lines`) also send `X-Total-Count`; the frontend shows them 10 rows a page with `usePaged` and `Pagination` (`ui.tsx`), and other callers read one page with `getPage`. Totals shown above a paged list come from the server (`/pos/stats`), not from the loaded rows.
- Path ids go through `idParam` (not a positive integer → 404); query enums and dates are parsed with zod (`isoDate` rejects dates that do not exist), so bad input never reaches SQL as a 500. Unhandled unique violations become `duplicate_value`.
- `app.ts` sets security headers (`X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, HSTS in production).
- Background jobs start in `server.ts`: `stageAlerts.ts` (hourly) and `maintenance.ts` (daily: deletes BOM images no workspace references, unreferenced files under `uploads/`, read notifications older than 180 days; only things older than one day).
- ESM with NodeNext: relative imports end in `.js`.

`bomRouter` is mounted on `/api/pos` before `posRouter`, because `posRouter` applies its role guard to everything that reaches it.

### Access control

Sessions are cookies (`triho.sid`) stored in PostgreSQL. `authenticate` reloads the user on every request, so role changes and deactivation apply immediately. Roles:

- `admin`: everything. Admin accounts come only from `npm run seed`: the user API refuses to create one or to change another role into `admin`.
- `purchaser`: only assigned POs, enforced with `assertPoAccess`, `assertLineAccess` or the SQL fragment `purchaserScope`. Unassigned POs return 404, not 403.
- `warehouse`: no access to the PO routes. It gets PO line data only through `/api/stock` (such as `receivable-lines` and `material-lines`), which must not expose prices, suppliers or payment data.

The navigation role lists in `frontend/src/App.tsx` only hide menus.

### Stock

- `stock_transactions` is an append-only ledger (a trigger blocks UPDATE and DELETE). An insert trigger adds each row into `stock_balances` (one row per place, `position_key` = `position` with null as `''`, so the ledger refuses an empty position); the `inventory_balances` view reads that table. Never compute balances by summing the ledger. Corrections are `adjustment` rows created by a stocktake.
- A low-stock notification is sent only when a write takes the material total from above `min_qty` to at or below it. Quantities are compared as `Prisma.Decimal`.
- Stock is counted per place: `(material, location, position)`. `position` is free text inside a location; `null` means unrecorded. Inbound requires it. Outbound and stocktake must send the key explicitly, even when `null`. Typed names are normalized and matched case-insensitively to an existing spelling.
- The low-stock threshold `materials.min_qty` applies to a material's total across all places.
- Stocktake only accepts materials that have at least one `inbound` transaction (`stocktake_not_received`). Only BOM line generation creates PO lines, so the Stock page has no way to add materials by hand: its first tab lists every material with its balances (`/stock/balances?all=1`).
- Inbound always references a PO line. `recomputeLineStatus` (`lineStatus.ts`) sets `half_delivery` and `delivered`; users cannot set them.
- The payment steps of a PO line (`contract_done`, `prepayment_done`, `final_payment_done`) are independent flags: any step can be ticked or unticked, in any order.
- Deadlines: `po_lines.expected_date` = `contract_date + lead_time_days`. A line not yet `delivered` is overdue after that date and "due soon" when at most `purchase_orders.due_warning_days` days remain (set per PO, admins only, default 7). Both are the SQL fragments `OVERDUE` / `DUE_SOON` in `routes/pos.ts`. There is no global threshold setting.

### BOM workbench

Each PO's workbench is one JSON document (`bom_workspaces.state`). The last save wins; there is no conflict detection. Saves and line generation for one PO are serialized by locking the PO row. The BOM never locks. "Generate lines" (`POST /pos/:id/bom/generate-lines`, repeatable, `dry_run` returns counts) brings the PO's BOM lines in line with the markers: a new marker gets one material and one line; a changed marker updates code, category, name, spec and material (a code change is appended to `po_lines.code_change_log`); a removed marker deletes its line, comments and material unless it has stock transactions or a stocktake (issue `line_in_use`). Any issue means nothing is written. Editing name, spec or material on a BOM line writes them back to its marker (`writeBackToBom` in `routes/pos.ts`). Line edits lock the PO row before the line row, the same order as BOM saves and line generation. On the frontend `bom.state` is mutated in place and every change ends with `bom.commit()`; see the header of `pages/bom/useBomController.ts`.

### Prototyping progress (Gantt)

The `prototyping` status has six stages (`STAGES` in `backend/src/stageAlerts.ts`, `StageKey` in `frontend/src/types.ts`): 模具发运, 检查+试模安排, 试模, 制作镶件, 生产+过程磨合+检验, 出货. `po_line_stages` holds one row per line and stage with planned and actual dates, all entered by hand (`PUT /lines/:id/stages` replaces them, the only write). It refuses lines not in `prototyping` (`line_not_prototyping`); rows are kept when the status moves on. `GET /pos/:id/timeline` returns only lines with rows. A stage is late when its line is in `prototyping`, `actual_end` is null and `planned_end` is past (`STAGE_LATE`); `/pos/:id/summary` counts them and `checkLateStages` (hourly, from `server.ts`) notifies once per stage (`late_notified_at`, cleared when `planned_end` changes). Writes publish the `stages` event. Code that deletes lines must delete their stage rows. In the Gantt, a line in `prototyping` has a calendar button in its left cell that opens `StagesEditor` (the date form; its quick start/finish buttons only fill in today (Vietnam time), nothing is written until Save; "Xóa tất cả" asks for confirmation first). Plan and actual share one row per line: a solid block per planned stage and a dashed line under it for the actual dates, red past the planned end; clicking anywhere else in the left cell opens the same line edit modal as the list view (`onEditLine` from `PoDetail`). The PO summary card "Làm mẫu trễ" is always shown and only takes the alert style when the count is above zero.

### Server events (SSE)

`GET /api/events` (`backend/src/events.ts`) pushes "something changed" signals; the browser refetches through the normal API, so events carry no data. Types: `notifications`, `bom`, `comments`, `stages`. Writers call `publish(db, event)` from `core.ts` (`pg_notify`, delivered only on commit); `notify()` already does. One dedicated `LISTEN` connection fans out to the open streams, checking recipients at delivery time (`bom` and `comments`: admins and assigned purchasers). Streams are closed every 5 minutes so the browser reconnects through `authenticate`. A reverse proxy must not buffer the response and should serve HTTP/2.

The frontend shares one `EventSource` (`serverEvents.ts`, `useServerEvents`), closed while the tab is hidden; a `sync` event after every (re)connect means refetch. When a BOM is changed elsewhere (another save, told apart by the `X-Client-Id` header, or a line edit written back), the open workbench pauses saving until the user picks reload or keep-mine; the server still lets the last save win. Anything that changes `bom_workspaces.state` must set `updated_at` and publish `bom`.

### Documents and uploads

Documents cannot be edited. PDFs are rendered with pdfkit using a font that covers Vietnamese and Chinese. The frontend shows every PDF (saved or preview) in `PdfDialog.tsx`, drawn with pdf.js (`pdfjs.ts`, loaded on first open) so phones and TVs need no browser PDF viewer; `showPdf` in `api.ts` opens a new tab only when that dialog is not mounted. PDFs and images are stored under `UPLOAD_DIR` (default `backend/uploads`), which must be backed up with the database.

### Keep in sync by hand

Nothing is shared between the workspaces at runtime (the frontend imports only the `ErrorCode` type from the backend):

| Backend | Frontend (`frontend/src/`) |
| --- | --- |
| line-code format in `bomLines.ts` | `itemCode` in `pages/bom/lib/model.ts` |
| `Issue` type in `bomLines.ts` | `pages/bom/lib/remote.ts` |
| mention detection in `mentions.ts` | `mentions.tsx` |
| API response shapes | `types.ts` |
| notification sentences in `notify()` calls; `NOTIFICATION_GROUPS` in `routes/misc.ts` | patterns and groups in `notifications.ts` |
| `AppEvent` in `core.ts` | `ServerEvent` in `serverEvents.ts` |
| error codes in `errors.ts` (type-checked: the frontend imports `ErrorCode`) | `API_ERRORS` in `errors.ts` |
| `STAGES`, `STAGE_NAME_VI` in `stageAlerts.ts` | `StageKey` in `types.ts`, `STAGE_NAMES` in `notifications.ts` |

### Layout sizes

There are two device classes: phones, and everything else (portrait and landscape tablets, laptops). `styles.css` defines the variants:

- `phone:` (narrower than 640px, or a short touch screen, so landscape phones count): the phone design. Unprefixed classes are the design for all other devices.
- `touch:` (coarse pointer, or phone width): tap-target sizes only.

Plain CSS repeats the two media queries literally (`styles.css`, `pages/bom/bom.css`); change them together. Do not add a third design. A few `max-md:` / `lg:` / `max-lg:` classes and one BOM query only make the non-phone design fit portrait tablets; otherwise use `flex-wrap` or `auto-fit` grids.

The BOM workbench on a phone works in landscape only: a portrait phone gets a rotate-the-phone screen. It shows either the drawing or the item list (`ViewSwitch`), with the back button, PO number, toolbar and view icons in one row, and the drawing handles touch itself (`touch-action: none`, two-finger zoom in `Stage.tsx`; Safari's `gesture*` events are blocked). Two extra media queries exist for this: portrait phone (`bom.css`) and landscape phone, which hides the header and the menu on that page (`styles.css`). On phones the section menu is a bar fixed to the bottom, the language switcher sits in the user menu, modals are bottom sheets, stat cards (`StatGrid` / `statGridClass`) sit two to a row below `lg` and on phones with the icon on the left (an odd last card, such as the status mix, takes its own row); the Stock page uses `StatGrid trio`, three to a row on phones. On phones its tabs are one horizontally scrolling row with icons and the scan button floats above the bottom menu, and `TableCard` rows become cards, so every cell except the first and the actions needs `data-label`. Elsewhere a table wider than its card scrolls sideways with the first column pinned.

### Translations

`frontend/src/i18n/` provides `vi` and `zh`; a missing `zh` translation is a type error. The BOM workbench and Gantt chart use message keys (`locales/{vi,zh}/bom.ts`, `gantt.ts`, read with `t`). Every other screen writes the Vietnamese text in place and wraps it in `tx('…')` (inside components, from `useI18n`) or `msg('…')` (constants outside components, shown later through `tx`); `locales/zh/ui.ts` maps each Vietnamese sentence to Chinese, so a new or changed sentence needs a line there. Error messages: the backend replies `{ error, code, params }` from the catalogue in `backend/src/errors.ts`; the frontend writes and translates its own sentence per `code` (`frontend/src/errors.ts`) and never shows `error`. Throw `UiError` for a frontend message the user should see; `errorText` replaces any other error with a generic sentence. Notifications are stored as Vietnamese sentences; `notifications.ts` parses them back into parameters and shows them through `tx`, so a changed sentence needs its pattern updated (unmatched ones show as stored). Data that users name in both languages uses `LocalizedName`.

## Project rules

- Do not edit, or propose edits to, `docs/TRIHO_Supply_Chain_System_Design.md` or `docs/TRIHO_Supply_Chain_System_Design_zh-CN.md` unless the user asks.
- Removed on request, so do not reintroduce them unprompted: the supplier catalog (a supplier is free text in `po_lines.supplier_name`), the reports module, the audit log, deactivating materials, the `bom_markers` table (markers live in `bom_workspaces.state.items`), and BOM save versioning (`bom_workspaces.version`).

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**This project has a knowledge graph. Start with the code-review-graph
MCP tools to narrow scope, then read the source.** The graph is cheaper than scanning files and
gives you structural context (callers, dependents, test coverage) that file search cannot.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes_tool(include_source=True, expand_neighbors=True)`
- **Understanding impact**: `get_impact_radius_tool` instead of manually tracing imports
- **Code review**: `detect_changes_tool` + `get_review_context_tool` instead of reading entire files
- **Finding relationships**: `query_graph_tool` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview_tool` + `list_communities_tool`

### Verify in the source

- Answer from `include_source=True, expand_neighbors=True`; read a file only if truncated.
- Do not change code from graph output alone: for any non-trivial change,
  read the implementation and the relevant tests before concluding.
- Verify the exact source when touching behavior, database logic, migrations, retries, fallbacks,
  recovery, or compatibility code.
- When the graph and the source disagree, the source wins. The graph may be stale.
- An empty graph result can mean "not indexed" or "not statically visible", not "does not exist".

### Key Tools

| Tool | Use when |
| ------ | ---------- |
| `detect_changes_tool` | Reviewing code changes — gives risk-scored analysis |
| `get_review_context_tool` | Need source snippets for review — token-efficient |
| `get_impact_radius_tool` | Understanding blast radius of a change |
| `get_affected_flows_tool` | Finding which execution paths are impacted |
| `query_graph_tool` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes_tool` | Finding functions/classes by name or keyword |
| `get_architecture_overview_tool` | Understanding high-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes_tool` for code review.
3. Use `get_affected_flows_tool` to understand impact.
4. Use `query_graph_tool` pattern="tests_for" to check coverage.
<!-- /code-review-graph MCP tools -->
