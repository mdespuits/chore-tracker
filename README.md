# Chore board

A family chore tracker that runs entirely in the browser. No server, database or accounts.

```bash
npm install
npm run dev     # local development
npm test        # data model and sync tests
npm run build   # static site in dist/
```

## Deploying

Import the repository in Vercel (it detects Vite; no settings needed), or run `npx vercel --prod`.

## How it works

- **Saved chores:** chores you add are one-offs unless you save them (the bookmark on a card, or the Saved chores panel, which also lists recent one-offs worth saving). Only saved chores are suggested when adding.
- **Storage:** everything lives in this browser's `localStorage`, per site address. Use one stable URL, since each Vercel preview URL has its own separate data.
- **New days:** the first time the board is open on a new day, it copies the most recent recorded day with everything unchecked.
- **Sync:** Export on one device, Import on the other. Import merges: for each item, the latest change wins, and deletions carry over. For a two-way sync, import on B, then export from B and import that on A.
- Export files contain names and chores in plain text.

`src/model.ts` holds all data logic (pure functions); `src/store.ts` handles persistence; the rest is UI.
