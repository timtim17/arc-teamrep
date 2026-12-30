# ARC Discord Team Manager

Manage team-scoped Team Rep and Point of Contact roles for the ARC Robotics Discord server. DynamoDB is the source of truth for team membership; Discord roles are an idempotent projection of that membership.

## Stack

- `packages/shared` — shared TypeScript types and Zod schemas.
- `packages/backend` — Hono API with a Lambda handler (`src/lambda.ts`), local Node server (`src/index.ts`), DynamoDB/memory stores, and tests.
- `packages/frontend` — Preact + `wouter-preact` SPA served as static assets. Uses Bun's native HTML-import dev server and bundler (no Vite, no Astro).
- `packages/infra` — AWS CDK stack in `us-east-2`: private S3 SPA bucket, CloudFront (OAC), IAM-auth Lambda Function URL, provisioned DynamoDB tables, and SSM Parameter Store secrets.

## Local development

Use mock mode so local testing never touches the production Discord guild:

```bash
bun install
DATA_STORE_MODE=memory DISCORD_API_MODE=mock bun run dev
```

Open <http://localhost:4321> and use `/auth/mock` to sign in as a mock user.

Standalone servers are also available:

```bash
bun run --filter @arc-team-manager/backend dev   # :3000
bun run --filter @arc-team-manager/frontend dev  # :4321, proxies /api to :3000
```

## Checks

```bash
bun test
bun run typecheck
bun run build
bun run synth
bun run test:e2e
```

The Playwright E2E suite runs the full mock-mode team lifecycle (login, create team, acquire, transfer, POC add/remove, direct SPA route load) against a dedicated mock-mode server on port `4399`. Install the browser once with `bunx playwright install chromium`.

Emulator integration tests run when `DYNAMODB_ENDPOINT` or `AWS_ENDPOINT_URL` is set; see `.kiro/specs/discord-team-role-manager/handoff.md` for the AWS Emulator container recipe.

## Deployment

See [DEPLOY.md](DEPLOY.md) for creating the SSM `SecureString` parameters, deploying with CDK, and the post-deploy verification checklist.
