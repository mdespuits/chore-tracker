# Chore board

A family chore tracker that runs in the browser, with optional end-to-end encrypted sync between devices. No accounts.

```bash
npm install
cp .env.example .env   # then fill in the Upstash Redis credentials (only needed for sync)
npm run dev     # local development
npm test        # data model and sync tests
npm run build   # static site in dist/
```

## Deploying

Import the repository in Vercel (it detects Vite), or run `npx vercel --prod`. For sync, add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the Vercel project's environment variables. Without them the app still works, and sync reports that the server isn't responding.

## How it works

- **Saved chores:** chores you add are one-offs unless you save them (the bookmark on a card, or the Saved chores panel, which also lists recent one-offs worth saving). Only saved chores are suggested when adding.
- **Storage:** everything lives in this browser's `localStorage`, per site address. Use one stable URL, since each Vercel preview URL has its own separate data.
- **Install it:** on iPhone and iPad, Safari deletes a site's data after about a week without a visit, but apps added to the Home Screen keep theirs. The app shows Safari users how to add it. The Home Screen app has its own storage and starts empty, so export from Safari and import in the app. Once installed, it works offline (`sw.js` is generated at build time by the `offline` plugin in `vite.config.ts`).
- **New days:** the first time the board is open on a new day, it copies the most recent recorded day with everything unchecked.
- **Sync:** tap Sync → Start syncing on one device, then scan its QR code (or type its family code) on the others. Each device downloads the family's copy, merges it in, and uploads the result: when the app opens, shortly after each edit, every minute while it's open, and on reconnecting. Merging is safe in any order (the latest change to each item wins, and deletions carry over), so devices never overwrite each other, and joining never erases a device's chores.
- **Encryption:** the family code (80 random bits) never leaves the device. PBKDF2 turns it into an AES-GCM key and, separately, a room id. The server (`api/sync.ts` → `lib/sync-handler.ts`, Upstash Redis) only sees the room id and ciphertext; it stores one blob per family with a version number, and a save that lost a race returns 409 so the device retries. Requests are rate limited per IP. A family that doesn't sync for 400 days is deleted.
- **Backup file:** Sync → Export / Import still works offline, and merges the same way. Export files contain names and chores in plain text.

## Code

- `src/model.ts` holds all data logic (pure functions); `src/store.ts` handles persistence.
- `src/sync.ts` has the encryption and sync round (tested with a fake server in `src/sync.test.ts`); `src/useSync.ts` decides when to sync. `npm run dev` serves `/api/sync` through a small Vite plugin, using `.env`.
- The UI is React with Tailwind CSS v4 and [shadcn/ui](https://ui.shadcn.com) components in `src/components/ui` (add more with `npx shadcn@latest add <name>`).
- Theme colours are CSS variables in `src/index.css`. The app opens in dark mode; the sun/moon button switches it, and the choice is remembered per device.
- `src/shadcn.css` holds the few variants and animation utilities the shadcn components need, in place of the `tw-animate-css` and `shadcn/tailwind.css` packages.
