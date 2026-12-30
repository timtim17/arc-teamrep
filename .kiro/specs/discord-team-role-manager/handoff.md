# User Notes

My observations on top of the below handoff notes.

- Bug: After creating two teams, I can accept the team rep role for one, but when I open the second team I have team rep marker for that team too. I can't claim team rep for team 2 and I can add their POCs.
    - This seems to be left over from using Discord as source of truth, when I remove the role in Discord they go away in the app as well. Given the data we need to track, I think we need to keep all data in our DB instead. Discord interface is just to add/remove roles as needed.
- Active team reps should be unable to remove their POC
- May need to consider i18n. English is fine for most, but our community includes Chinese international students, as well as students from places including Japan, Italy, Türkiye, Singapore, Hong Kong, East Canada, China.
    - Maybe AI assisted translation, but with a notification, label, alert modal, etc. that disclaims that there may be inaccuracies?
- Need to load initial state, which I am keeping manually in a Google Sheet for now (existing teams, their reps and POCs)
- The ARC lightning bolt icon in the top left has rounded corners (circle?). It is cutting off the edges of the bolt, and should not be rounded.
- Tested live discord auth and role add/remove, which seems to work correctly.
- What is the staging stage for, exactly? Testing infra? We only really have the 1 set of discord creds and guild/role ids
- Why is `stage` a string in CDK, surely it'd be a enum or type?
- Where is the deployment target for everything? Certain API/backend needs compute (lambda?), but could the rest be a static app on GitHub Pages or other host?
- Why Node 22 in CDK and not Node 24+?
- Why do we need API Gateway? Is there an added cost? Why not just... uh, vibes against a Lambda URL
- Why is OperatorGuard.astro necessary? Nothing specific is guarded by it.
- Since we are using a fuzzy search for finding discord users to add POC to, maybe we should have some sort of confirmation step?
    - Always double check? Or maybe if the username is an exact match we can just do it.
- Was Astro the right choice for framework? This is mostly a small interactive tool, not a content-first website. Is it worth changing this decision?
    - Svelte, Preact+bun? Though, Astro is the same framework for the main website.
    - Separate bun/hono/rust???/Lambda web function for the API?


# Agent Handoff — Next Steps

_Last updated: 2026-12-29_

## Current State

The application, AWS CDK stacks, branding assets, unit/property tests, and AWS Emulator DynamoDB integration tests are all implemented and passing.

- **Dev server:** Running in background at `http://localhost:4321` (`bun run dev`, stop with `bun run dev:stop`, logs with `bun run dev:logs`).
- **Tests:**
  - `bun test` — `17 pass, 3 skip (emulator), 0 fail` (597 `expect()` calls) across `tests/store.test.ts`, `tests/discord.test.ts`, `tests/properties.test.ts`, `tests/session.test.ts`.
  - `bun run test:emulator` — **Verified 3/3 passing** against the official AWS Emulator (`github.com/aws/aws-emulator`, built via `Dockerfile.aws-emulator`, port `9297`). Container was stopped cleanly afterward.
  - `bun run typecheck` — clean (`tsc --noEmit`).
  - `bun run cdk:synth --quiet` — synthesizes all 4 stacks (`Auth`, `Backend`, `Frontend`, `Monitoring`) to `cdk.out`.
- **`.env`:** Configured for **live Discord smoke test** against the prod guild (`DISCORD_API_MODE=live`, `DATA_STORE_MODE=memory`, `AWS_REGION=us-east-2`), with separate `DISCORD_OPERATOR_ROLE_ID` and `DISCORD_SERVER_DEV_ROLE_ID`. `JWT_SECRET` and `CSRF_SECRET` are still local placeholders and must be replaced before prod deploy. **Do not print `.env` secret values.**

## Key Decisions Made

- **Package manager & test runner:** `bun` + `bun:test` + `fast-check` (Vitest removed).
- **Astro runtime:** Astro 7 with `output: 'server'` and `@astrojs/node` in `standalone` mode.
- **CDK layout:** Standard root TypeScript layout (`bin/app.ts`, `lib/*.ts`, `cdk.json`).
- **Discord client:** `LiveDiscordClient` uses `@discordjs/rest` + `discord-api-types/v10` (no Gateway WebSocket). Accepts optional `restOptions: Partial<RESTOptions>` for clean `makeRequest` injection in unit tests.
- **Role model:**
  - `Operator` (`DISCORD_OPERATOR_ROLE_ID`) and `Server Dev` (`DISCORD_SERVER_DEV_ROLE_ID`) are tracked as **separate concepts** (`isOperator` / `isServerDev`) with distinct UI badges, sharing admin privileges via `isAdmin()`.
  - Acquiring or accepting **Team Rep** grants **both** `Team Rep` and `POC` Discord roles. On transfer, outgoing Team Rep always loses `Team Rep`, and only loses `POC` if `listPOCAssignmentsByUser(fromUserId)` is empty.
- **Single-table DynamoDB:**
  - `TeamsTable`: `key-index` GSI, `poc-user-index` GSI, and `rep-user-index` GSI (non-authoritative `teamRepUserId` shortcut so Team Reps see **Your Team(s)** directly on `/`).
  - `PendingTransfersTable`: TTL on `expiresAt` and `token-index` GSI for single-token `/transfer/<token>` redemption (`POST /api/transfer/confirm`).
- **UX refinements completed:**
  - Auth required before viewing team URLs or opening team lookup on `/`.
  - Transfer links are bearer URLs (`/transfer/<token>`, no username lock, 24h TTL); `/teams/[key]/transfer` shows any existing active link in a read-only input with a copy icon and a **Replace Link** button.
  - Operator dashboard shows **Manage POCs** directly (plus copy-code and copy-link icons), and `/` shows **Claim a Team** for entering a team code.
  - All `arc-qa` assets copied: `public/assets/arc-logo-*.svg`, `public/styles/theme.css`, and full `node_modules/@awesome.me/webawesome/dist/styles/` copied to `public/styles/`.

## Immediate Next Steps

1. **Finish live Discord smoke test (with the user):**
   - Ask the user to sign out and sign back in at `http://localhost:4321` via **Login with Discord** (read-only) and verify their **Server Dev** badge and admin dashboard render properly.
   - Optionally verify **Add POC → Remove POC** on the user's own account or a consenting alt to confirm the bot's `Manage Roles` permission and role hierarchy (bot role must sit above `Team Rep` and `POC` in Discord).
   - Note: `DISCORD_GUILD_ID` is the **production** ARC guild — do not mutate other members' roles.
2. **Replace placeholder Lambda handler for production deployment (`lib/backend-stack.ts`):**
   - Currently `BackendStack` deploys an inline placeholder handler that only answers `/api/health`.
   - Package the built Astro standalone server (`dist/server/entry.mjs`) for AWS Lambda (e.g., Lambda Web Adapter + Docker/zip asset), and deploy `dist/client/` to the `FrontendStack` S3 bucket (e.g., `aws-s3-deployment`).
3. **Production secrets & env hardening:**
   - Replace placeholder `JWT_SECRET` and `CSRF_SECRET` in Secrets Manager (`AuthStack`), populate Discord credentials, and test `cdk deploy` to a staging stage (`-c stage=staging`) before prod.
4. **Remaining `.kiro/specs/discord-team-role-manager/tasks.md` items:**
   - Task 61: CI/CD deployment pipeline.
   - Task 64: Deployment documentation (Astro standalone → Lambda + Secrets Manager + `cdk deploy`).
   - Task 65: Staging/production environment rollout.
   - Tasks 66–70: User guide, analytics (optional), security audit, bundle optimization, UAT.

## Gotchas Discovered

- **Web Awesome v3 CSS tokens:** Use `--wa-color-neutral-border-normal` / `--wa-color-neutral-border-quiet` (not `--wa-color-neutral-200/300`), and reset `margin: 0` on custom `<li>` items inside `<ul>`.
- **ARC extended logo SVG:** `public/assets/arc-logo-extended-white.svg` has a `250×150` viewBox with lots of vertical padding; `.site-logo-extended` intentionally uses `height: 5.25rem` inside `.site-header { overflow: hidden }`.
- **AWS Emulator (`github.com/aws/aws-emulator`):** Generates TLS CA + credentials under `~/.aws/emulator/9297/` and requires `waitUntilTableExists({ client, maxWaitTime: 15, minDelay: 1 }, ...)` after `CreateTableCommand`. Command to run tests:
  ```bash
  docker build -f Dockerfile.aws-emulator -t aws-emulator .
  mkdir -p ~/.aws/emulator
  docker run -d --rm --name arc-aws-emulator --memory=2g --memory-swap=2g \
    -p 127.0.0.1:9297:9297 -e HOME=/home/emulator \
    -v ~/.aws/emulator:/home/emulator/.aws/emulator aws-emulator
  AWS_ENDPOINT_URL=https://127.0.0.1:9297 AWS_REGION=us-east-1 \
    NODE_EXTRA_CA_CERTS=~/.aws/emulator/9297/ca.pem \
    AWS_SHARED_CREDENTIALS_FILE=~/.aws/emulator/9297/emulator_credentials \
    bun run test:emulator
  ```
- **HMR singletons:** `src/lib/store.ts` caches `MemoryDataStore` on `globalThis.__arcDataStore`; if you add new methods to `DataStore`, update the validity check in `getDataStore()`.
