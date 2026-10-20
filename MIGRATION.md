# Migrating from JSON files to SQLite

The app now persists everything (users, books, orders, carousel, divine blessings, events,
event image/video sections, and sessions) in a single SQLite database file:
`data/bound-and-told.db`. The old `data/*.json` files are no longer read or written by
`server.js` — they're left in place only so the one-time migration script below can import them.

## What changed and why

- **No more read-modify-write races.** The old code read a whole JSON file, mutated it in
  memory, and wrote it back — two simultaneous requests (e.g. checkout + admin fulfillment)
  could interleave and corrupt or lose data. SQLite (in WAL mode, which is enabled) handles
  concurrent reads/writes safely by default.
- **Real atomicity.** Checkout confirms every cart item in a single transaction — either all
  of it commits or none of it does, instead of a loop of separate file writes that could be
  interrupted partway through.
- **Race-free IDs.** Orders and carousel slides now use SQLite's `AUTOINCREMENT`, so two
  simultaneous inserts can never compute the same "next ID" (the old `Math.max(...) + 1`
  approach could).
- **Sessions** moved from a hand-rolled JSON file store to a `sessions` table, using the same
  `express-session` Store interface — no behavior change from the browser's point of view,
  logins still survive a server restart.
- **Every HTTP route, request/response shape, and page URL is unchanged.** The front-end
  (`public/*.html`, `public/js/main.js`) needed zero edits.

## One-time steps after pulling this update

```bash
npm install            # installs the new better-sqlite3 dependency
npm run migrate         # imports any existing data/*.json content into data/bound-and-told.db
npm start
```

`npm run migrate` is safe to run once on a fresh database — it checks for existing rows before
inserting so it won't duplicate data if you accidentally run it twice, with one caveat: orders
and carousel slides don't have a natural unique key from the old JSON, so if the `orders` or
`carousel` tables already have *any* rows, the script skips migrating that table entirely rather
than guessing which rows are duplicates. Run it once, right after creating `data/bound-and-told.db`
for the first time, and you're covered.

Once you've confirmed the site works (log in, browse books, place a test order, check the admin
views), you can delete the old `data/*.json` files — nothing reads them anymore.

## Backups

A SQLite file is a single file, which makes backups simple:

```bash
# while the app is running (WAL-safe):
sqlite3 data/bound-and-told.db ".backup data/backup-$(date +%Y%m%d-%H%M%S).db"
```

Consider running that on a cron job if this goes to production.

## Notes for hosting

- `better-sqlite3` is a native module — if you deploy to a different OS/architecture than you
  developed on, run `npm install` on the target machine (or in your build step) rather than
  copying `node_modules` over.
- If you ever need multiple server processes/instances behind a load balancer, SQLite (single
  file, single writer) stops being the right fit — that's the point at which to move to
  Postgres/MySQL. For a single-process deployment, this is a solid, zero-ops choice.
