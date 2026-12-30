# Task: Migrate the Discord Team Role Manager from Astro to Preact + Hono
 
## Objective
Replace Astro with a static Preact SPA and a Hono API on a standard (event) AWS Lambda, in a Bun workspace monorepo. Fix team-scoped roles first. Keep running cost at or near $0.
 
Users are a small group, traffic is very low.
 
## Ground Rules
- Read the code and `.kiro/specs/discord-team-role-manager/` before changing anything. Where this document and the code disagree about routes or features, list the differences and ask.
- The Discord guild in `.env` is **production**. Use mock mode for all testing. Do not print secret values.
- Do not run `cdk deploy` without approval.
- Do the phases in order. Each ends with tests and typecheck passing, and its own commit.
 
---
 
## Phase 1: Fix Team-Scoped Roles (still in Astro)
 
Discord roles are guild-wide and cannot say which team a user leads. **DynamoDB becomes the source of truth; Discord roles are a projection of it.**
 
- Update requirements 2.6, 3.1, 3.2 and the design properties to match.
- Store Team Rep and POC membership per `(teamId, userId)`. A user may hold roles on several teams.
- Authorize every team route against membership for that team. Never authorize from the Discord `Team Rep` or `POC` role. Operator and Server Dev still come from Discord.
- A Team Rep is also a POC for that team and cannot remove their own POC membership while they are rep.
- Acquire succeeds only if the team has no rep. Acquire and transfer use conditional writes.
- After a membership change, sync Discord idempotently. Remove a Discord role only if the user has no other membership that needs it. If Discord fails, keep the database change, report it, and allow a retry.
- Add a seed script that imports teams, reps and POCs from a CSV export of the current Google Sheet, with a dry-run default. Flag usernames that do not match a guild member exactly.
- Add tests: a rep of team A cannot manage team B; one user can be rep of two teams; losing one role keeps the Discord role needed by the other.
 
## Phase 2: Port to a Monorepo
 
```text
packages/
  shared/    # types and Zod schemas for API requests and responses
  frontend/  # Vite + Preact SPA
  backend/   # Hono app, services, data store, tests
  infra/     # AWS CDK
```
 
### Backend
- `src/app.ts` exports the Hono app. `src/lambda.ts` wraps it with `handle` from `hono/aws-lambda`. `src/index.ts` runs it locally with `@hono/node-server` on port 3000.
- Keep existing route paths and behavior, including teams, acquire, transfer and token redemption, POC management, self-removal, auth, session and `GET /api/health`.
- Do **not** add generic "add/remove any role for any user" endpoints.
- Preserve JWT cookies (HttpOnly, SameSite=Lax, Secure in prod), double-submit CSRF, audit logging, Discord retry/backoff, and memory + mock modes.
- Production must use the DynamoDB store. Fail at startup if it is set to memory.
- Move all tests, including `tests/` property and emulator tests. Exercise routes with `app.request()`.
 
### Frontend
- Preact with `wouter`. Keep the existing URLs, including `/teams/:key` and `/transfer/:token`.
- Replace Astro middleware and guards with a session context fed by the session endpoint. Delete `OperatorGuard`. Server checks remain the real protection.
- Move Web Awesome styles, `theme.css` and the ARC logos. Keep the mock login page available only in mock mode.
- Put all API calls in one typed wrapper using relative `/api/...` paths. For POST, PUT, PATCH and DELETE, set `x-amz-content-sha256` to the hex SHA-256 of the exact body sent (use the empty-string hash when there is no body). CloudFront OAC with a Function URL needs this.
- Vite proxies `/api` to `http://localhost:3000` in development.
 
## Phase 3: Infrastructure (frugal)
 
One production environment in `us-east-2`. No deployed staging stage.
 
| Piece | Choice |
| --- | --- |
| API | `NodejsFunction`, `nodejs26.x`, Arm64, 512 MB, short timeout |
| Endpoint | Lambda Function URL with `AWS_IAM` auth |
| CDN | CloudFront: private S3 for the SPA, `/api/*` to the Function URL |
| Data | DynamoDB provisioned mode, Standard class |
| Secrets | SSM Parameter Store, standard `SecureString`, AWS-managed key |
| Logs | 2-week retention |
 
**Do not add:** API Gateway, Lambda Web Functions, Secrets Manager, WAF, provisioned concurrency, NAT gateway or VPC, or a Route 53 zone without asking.
 
- **DynamoDB:** total provisioned capacity across all tables **and GSIs** must stay within 25 RCU and 25 WCU. Keep the SDK's retries. CDK owns the tables; if they already exist in AWS, stop and ask before changing their definitions.
- **CloudFront to Lambda:** use `FunctionUrlOrigin.withOriginAccessControl` with a current `aws-cdk-lib`, and confirm the synthesized template grants both `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction`.
- **`/api/*` behavior:** caching disabled, all methods, `ALL_VIEWER_EXCEPT_HOST_HEADER`.
- **SPA routing:** attach a small CloudFront Function to the default behavior only, rewriting paths without a file extension to `/index.html`. Confirm team keys and transfer tokens never contain a dot. Do **not** use distribution-wide 403/404 error responses, which would replace API errors.
- **Headers:** keep the existing security headers with a CloudFront response headers policy.
- **Secrets:** pass parameter names to Lambda, read and decrypt values at runtime, and cache them. Grant read access to those parameters only.
- **Public URL:** the OAuth redirect URI comes from configuration, not the request's `Host` header. Support an optional custom domain with an existing ACM certificate in `us-east-1`, using DNS managed wherever it is today.
- **Deploy:** upload the SPA with `BucketDeployment` and invalidate.
 
## Phase 4: Verify, Then Remove Astro
- Run `bun install`, `bun test`, emulator tests, `bun run typecheck`, `bun run build` and `bun run synth`.
- Walk through mock mode in a browser: login, create team, acquire, transfer, add and remove POC, direct-load a team URL.
- Only then delete the Astro source, config and dependencies, and rerun the checks.
- Update `.env.example` and write deployment notes, including how to create the SSM parameters.
- After an approved deploy, verify through CloudFront: login, a POST, a DELETE, a real 403 and 404 returning JSON, and that the Function URL rejects direct requests. Only add and remove roles on my own account, and ask me first.
 
## Out of Scope
i18n, username-match confirmation UI, logo corner styling and a CI/CD pipeline. Track these separately.
 
