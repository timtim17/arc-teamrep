# ARC Discord Team Manager — Agent Notes

## Current state

- Phase 1 (team-scoped DynamoDB membership) is complete.
- Phase 2 (Bun workspace monorepo) is complete.
- Phase 3 is the frugal AWS infrastructure port; do not run `cdk deploy` without approval.
- Phase 4 verification is complete and the legacy Astro app/config/dependencies have been removed. Deployment notes live in `DEPLOY.md`.
- Authoritative migration plan: `.kiro/specs/discord-team-role-manager/task-remove-astro.md`.
- Other spec files (`requirements.md`, `design.md`, `tasks.md`, `handoff.md`) predate the Astro-free port; sections describing Astro, API Gateway, Lambda Web Functions, or Secrets Manager are superseded. Check `task-remove-astro.md` and current code before changing routes, schemas, or authorization.

## Workspace layout

- `packages/shared/` — shared types and Zod schemas for API requests/responses.
- `packages/backend/` — Hono app (`src/app.ts`), Lambda event handler (`src/lambda.ts`), local Node server (`src/index.ts`), services/store, tests, seed script.
- `packages/frontend/` — Bun + Preact + `wouter-preact` SPA. Uses Bun's native HTML-import dev server and Bun's bundler; **no Vite**.
- `packages/infra/` — CDK stack in `lib/arc-team-manager-stack.ts` targeting `us-east-2`: private S3 SPA bucket, CloudFront (OAC for S3 and API), `NodejsFunction` (`nodejs26.x`, Arm64, 512 MB) + IAM-auth Function URL, DynamoDB tables in provisioned mode, SSM Parameter Store for secrets (not Secrets Manager).
- Root `scripts/dev.ts` — full-stack Bun dev server; root keeps only root-script dev dependencies. Dependencies belong in each workspace package.

## Commands

- Install: `bun install`
- Full-stack dev server: `bun run dev` (Bun serves SPA + mounts Hono directly at `/api/*` on `:4321`).
- Standalone servers:
  - `bun run --filter @arc-team-manager/backend dev` (`:3000`)
  - `bun run --filter @arc-team-manager/frontend dev` (proxies `/api` to `:3000`)
- Tests: `bun test`
- Browser E2E (Playwright, mock mode, port `4399`): `bun run test:e2e` (install browser once with `bunx playwright install chromium`)
- Typecheck: `bun check` (or `bun check -p packages/<name>`); root `bun run typecheck` checks root plus all four workspace packages. Do not add `tsc`/`prettier` dependencies or alias scripts.
- CDK synth: `bun run synth` (or `bun run --filter @arc-team-manager/infra synth`).
- Root `bun run build` builds the frontend SPA to `packages/frontend/dist`.
- Format: `bun fmt` / `bun fmt --check` (Bun reads `.prettierrc`).
- Frontend build: `bun run --filter @arc-team-manager/frontend build` (runs `bun check` then `bun build ./index.html ...`).
- Seed: `bun run packages/backend/scripts/seed.ts` (dry-run default).

## Testing safety

- `.env` may point at the **production** Discord guild. Use mock mode for all local testing and never print secret values:

```bash
DATA_STORE_MODE=memory DISCORD_API_MODE=mock bun run dev
```

- Route tests override env in `beforeAll` and use `app.request()`, `MemoryDataStore`, and `MockDiscordClient`.
- Emulator tests are skipped unless `DYNAMODB_ENDPOINT`/`AWS_ENDPOINT_URL` is set. See the AWS Emulator notes in `.kiro/specs/discord-team-role-manager/handoff.md`.

## Important conventions/gotchas

- **Production fail-fast**: `NODE_ENV=production`/`STAGE=prod` requires `DATA_STORE_MODE=dynamodb`, `DISCORD_API_MODE=live`, and a strong non-default `JWT_SECRET`.
- **Bun built-ins**: prefer Bun commands directly over package-script aliases; package scripts live in each workspace's `package.json`. Root `bun check` only checks root tsconfig — use `-p packages/<name>` for workspace packages.
- **Frontend assets**: import SVGs statically in TSX so Bun emits hashed assets; runtime string paths like `/assets/x.svg` are not discovered by the bundler. Favicon links in `index.html` use relative paths so the HTML bundler picks them up.
- **Web Awesome CSS**: imported from `@awesome.me/webawesome` in `src/main.tsx`; only ARC `theme.css`/`global.css` live in `public/styles`. `native.css` applies `border-radius` to all `img` elements, so logo classes explicitly set `border-radius: 0`; avatar classes set `999px`.
- **wouter**: use `wouter-preact`, not `wouter` (the React package).
- **`@types/node`**: packages using `process.env`/Node APIs must declare `@types/node`; frontend/backend tsconfigs include `["bun", "node"]`.
- **Frontend API wrapper**: all calls go through `packages/frontend/src/api.ts` using relative `/api/...` paths. Mutating requests (`POST`/`PUT`/`PATCH`/`DELETE`) must set `x-amz-content-sha256` to the hex SHA-256 of the exact sent body (empty-string hash when no body).
- **Session/CSRF**: `HttpOnly`, `SameSite=Lax`, `Secure` in prod; double-submit CSRF via `arc_csrf` cookie + `X-CSRF-Token` header.
- **Audit logging**: mutating/auth actions call `logAuditEvent()` (`src/lib/audit.ts`), which emits structured JSON with `level: 'AUDIT'`; never log secrets or tokens.
- **Frugal AWS constraints**: total DynamoDB provisioned capacity across all tables and GSIs must stay within **25 RCU / 25 WCU** (currently 5/5). Do not add API Gateway, Lambda Web Functions, Secrets Manager, WAF, provisioned concurrency, NAT Gateway/VPC, or Route 53 hosted zones without approval.
- **Security headers**: Hono API responses set nosniff, frame-deny, referrer policy, and CSP. Phase 3 CloudFront response headers policy should apply the same CSP to the SPA HTML (the Lambda header only covers `/api/*`).
- **SPA helper routes**: `GET /api/teams/:key/transfer` (Team Rep only) and `GET /api/transfer/:token` (authenticated) preserve fetch behavior that Astro previously did server-side. `/api/auth/session` also returns additive `user.repTeams`.
- **Discord default avatar**: when `avatar` is null, derive Discord's default embed avatar (`(BigInt(userId) >> 22n) % 6n`) rather than inventing an initial fallback.
- **Shared Zod schemas**: request schemas validate unknown JSON in backend routes; response schemas are consumed by route tests as API contract checks. Only `packages/shared` depends on `zod`.
- **No generic role endpoints**: never add arbitrary add/remove-any-role-for-any-user endpoints; Team Rep/POC changes stay team-scoped and membership-derived.

## User preferences

- Keep things simple; avoid overengineering and unnecessary scripts/abstractions.
- Use Bun native tooling (`bun check`, `bun fmt`, `bun build`, `Bun.serve` HTML imports).
- Keep the frontend Astro-free and use Bun native tooling.
