# Deployment Notes

The production environment is a single stack, `ArcTeamManager-prod`, deployed to `us-east-2`. It contains:

- CloudFront distribution serving the SPA from a private S3 bucket and `/api/*` from an IAM-authenticated Lambda Function URL via OAC.
- `NodejsFunction` (`nodejs26.x`, Arm64, 512 MB) with DynamoDB tables in provisioned mode (5 RCU / 5 WCU total, including GSIs).
- SSM Parameter Store standard `SecureString` parameters (AWS-managed `alias/aws/ssm` key) for Discord credentials and signing secrets. The Lambda receives only parameter names and reads/decrypts values at runtime with caching.
- An SSM `String` parameter, `/arc-team-manager/prod/public-app-url`, created by CDK for the configured public/OAuth redirect base URL.

## 1. Prerequisites

- Bun 1.5+ and Node 22+.
- AWS CLI credentials with permission to deploy the stack in account `267253737119` (or the target account) and region `us-east-2`.
- CDK bootstrapped in the target account/region (`cdk bootstrap aws://<account>/us-east-2`) if not already done.
- Discord application OAuth redirect URI set to `<PUBLIC_APP_URL>/api/auth/discord/callback` (for the production custom domain, `https://teamrep.arc-r.org/api/auth/discord/callback`).
- Discord bot has `Manage Roles` and its role is above the `Team Rep` and `POC` roles. It also needs `Send Messages` permission in the audit report channel.

## 2. Create SSM SecureString Parameters

Create these parameters in `us-east-2` as `SecureString` values using the AWS-managed key (`alias/aws/ssm`, the default) and standard tier. Use the exact names below; CDK passes these names to the Lambda and grants `ssm:GetParameter` only on them.

| Parameter name                                      | Value                                            |
| --------------------------------------------------- | ------------------------------------------------ |
| `/arc-team-manager/prod/discord/client-id`          | Discord application/client ID                    |
| `/arc-team-manager/prod/discord/client-secret`      | Discord OAuth client secret                      |
| `/arc-team-manager/prod/discord/bot-token`          | Discord bot token                                |
| `/arc-team-manager/prod/discord/guild-id`           | Production Discord guild ID                      |
| `/arc-team-manager/prod/discord/operator-role-id`   | Operator role ID                                 |
| `/arc-team-manager/prod/discord/server-dev-role-id` | Server Dev role ID                               |
| `/arc-team-manager/prod/discord/team-rep-role-id`   | Team Rep role ID                                 |
| `/arc-team-manager/prod/discord/poc-role-id`        | POC role ID                                      |
| `/arc-team-manager/prod/discord/audit-channel-id`   | Optional until weekly audit is enabled: channel ID |
| `/arc-team-manager/prod/jwt-secret`                 | Random secret, at least 32 characters            |
| `/arc-team-manager/prod/csrf-secret`                | Random secret, at least 32 characters            |

Example AWS CLI commands (`--region us-east-2` on every command):

```bash
aws ssm put-parameter --region us-east-2 \
  --name /arc-team-manager/prod/discord/client-id \
  --type SecureString --value '<value>'

# Repeat for every parameter in the table above.
# To rotate an existing value, add --overwrite.
```

The public URL parameter `/arc-team-manager/prod/public-app-url` is a plain `String` parameter managed by CDK; do **not** create it manually. CDK sets it to `https://<custom-domain>` when `ARC_CUSTOM_DOMAIN` is configured, or to the CloudFront distribution domain otherwise. Override it explicitly with `ARC_PUBLIC_APP_URL` if needed. The Lambda derives `DISCORD_REDIRECT_URI` as `<PUBLIC_APP_URL>/api/auth/discord/callback`.

## 3. Build and Deploy

CDK defaults (`packages/infra/cdk.json` and `bin/app.ts`):

- `stage`: `prod` (only supported value; unknown stages and typos are rejected during synth/startup)
- `projectName`: `arc-team-manager`
- `customDomain`: `teamrep.arc-r.org`
- `certificateArn`: existing ACM certificate ARN in `us-east-1`
- `enableRoleAuditSchedule`: `false` (enable only after data load and audit channel setup)

These can be overridden with context (`-c customDomain=... -c certificateArn=... -c enableRoleAuditSchedule=true`) or environment variables `ARC_STAGE`, `ARC_PROJECT_NAME`, `ARC_CUSTOM_DOMAIN`, `ARC_CERTIFICATE_ARN`, `ARC_PUBLIC_APP_URL`, and `ARC_ENABLE_ROLE_AUDIT`. `customDomain` and `certificateArn` must be provided together; the ACM certificate must be in `us-east-1`.

Build the SPA before deploying (the stack uploads `packages/frontend/dist` with `BucketDeployment` and invalidates CloudFront):

```bash
bun install
bun run typecheck
bun run build
bun run synth
```

Optional: review the diff before deploying:

```bash
bun run --filter @arc-team-manager/infra diff
```

Deploy only after approval:

```bash
bun run --filter @arc-team-manager/infra cdk deploy
```

Deployment creates/updates the DynamoDB tables, Lambda function, Function URL, CloudFront distribution, S3 bucket, security headers policy, SPA rewrite CloudFront Function, SSM public URL parameter, and CloudFront invalidation. DynamoDB tables are retained on stack deletion.

Note: if the DynamoDB tables already exist in AWS with different definitions, stop and review before changing them.

## 4. Post-Deploy Verification Checklist

Use the CloudFront URL (`https://teamrep.arc-r.org` or the `DistributionDomainName` stack output):

1. **SPA load and direct route**: open `/` and directly load `/teams/<some-key>`. The SPA should load both times (CloudFront Function rewrites extensionless paths to `/index.html`), with no CloudFront error page.
2. **Health**: `GET https://<domain>/api/health` returns `200` JSON with `status: "ok"`.
3. **Login**: sign in with Discord and confirm the session loads your username and role badges. If mock mode is somehow enabled in production, fail the check—production must have `DISCORD_API_MODE=live`.
4. **POST**: as an Operator, create a team in the UI (or create/claim via the app). Confirm `200`/`201` and that the new team appears. Mutating requests include the CSRF token and `x-amz-content-sha256`.
5. **DELETE**: as a Team Rep or Operator, add a POC and then remove a POC from a team you manage. Confirm the delete succeeds and the list refreshes. Only add/remove roles on your own account unless you have explicit approval for another account.
6. **Real 403 returns JSON**: make a mutating request without the CSRF token, for example:

   ```bash
   curl -i -X POST https://<domain>/api/auth/logout
   ```

   Expect HTTP `403` with `Content-Type: application/json` and a body containing `{"error":"Invalid or missing CSRF token","code":"CSRF_INVALID"}`. This confirms the API error is not replaced by a CloudFront HTML error page.

7. **Real 404 returns JSON**:

   ```bash
   curl -i https://<domain>/api/does-not-exist
   ```

   Expect HTTP `404` with `Content-Type: application/json` and a body containing `{"error":"Resource not found","code":"NOT_FOUND"}`.

8. **Raw Function URL rejects unauthenticated requests**:

   ```bash
   FUNCTION_URL=$(aws cloudformation describe-stacks \
     --stack-name ArcTeamManager-prod --region us-east-2 \
     --query "Stacks[0].Outputs[?OutputKey=='ApiFunctionUrl'].OutputValue" \
     --output text)
   curl -i "${FUNCTION_URL}api/health"
   ```

   Because the Function URL uses `AWS_IAM` auth, direct unauthenticated requests should return HTTP `403` (JSON/Forbidden) rather than the health payload. Requests through CloudFront should still succeed.

9. **Security headers**: confirm responses include `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and HSTS on both SPA HTML and `/api/*`.

10. **Audit logs**: check the `/aws/lambda/arc-team-manager-prod-api` log group for structured `level: "AUDIT"` entries and no secret values.

## 5. Initial Data Load and Role Audit

The seed script imports teams, Team Reps and POCs from a CSV export of the Google Sheet. Use the canonical header:

```csv
team_name,team_key,rep_usernames,poc_usernames
Team A,team-a-code,rep_username,"poc_one; poc_two"
```

- `team_key` is optional; a key is generated when omitted.
- Separate multiple usernames with semicolons, or use commas inside a quoted field.
- Usernames must match Discord usernames exactly; unmatched names and conflicts are flagged and skipped.
- Run from the repository root with the same environment your backend uses (including live Discord credentials and DynamoDB table names for production).

```bash
# Print the header template
bun run packages/backend/scripts/seed.ts --template

# Dry run (default): no writes, prints planned actions and unmatched usernames
bun run packages/backend/scripts/seed.ts --csv /path/to/teams.csv

# Write teams and memberships to DynamoDB only (Discord roles untouched)
bun run packages/backend/scripts/seed.ts --csv /path/to/teams.csv --apply

# Also sync Team Rep/POC Discord roles for affected users (optional)
bun run packages/backend/scripts/seed.ts --csv /path/to/teams.csv --apply --sync
```

Compare DynamoDB memberships with Discord roles at any time:

```bash
# Report-only drift check (exits nonzero if drift exists)
bun run packages/backend/scripts/audit-roles.ts

# Reconcile missing/unexpected Team Rep and POC roles
bun run packages/backend/scripts/audit-roles.ts --fix
```

The weekly EventBridge audit is **off by default** so it is not enabled before the initial data load and audit channel exist. Once you have loaded data and created `/arc-team-manager/prod/discord/audit-channel-id`, enable it with `-c enableRoleAuditSchedule=true` or `ARC_ENABLE_ROLE_AUDIT=true`; the existing Lambda then runs the audit weekly and posts a summary to that Discord channel when drift is found. The audit channel SSM parameter is optional at runtime, so the API continues to start if it is absent.

## 6. GitHub Actions Continuous Deployment

`.github/workflows/ci.yml` runs typecheck, unit tests, build, CDK synth, Playwright E2E, and DynamoDB emulator integration tests on pushes and pull requests. A `deploy` job in the same workflow depends on all three CI jobs (`needs: [checks, e2e, emulator]`), only runs on `main`, downloads the frontend build artifact, and deploys to production automatically through the GitHub `production` environment. On `main`, superseded runs are not cancelled mid-deploy.

The deploy job authenticates to AWS with GitHub OIDC, so no long-lived AWS access keys are stored in GitHub. This is a one-time AWS setup per account.

1. Create the GitHub OIDC identity provider in account `267253737119` if it does not already exist:

   ```bash
   aws iam list-open-id-connect-providers
   aws iam create-open-id-connect-provider \
     --url https://token.actions.githubusercontent.com \
     --client-id-list sts.amazonaws.com
   ```

2. Create a deploy role that only trusts this repository's `production` environment. Replace the `sub` value with this repository's exact GitHub OIDC subject (GitHub may include immutable owner/repo IDs, e.g. `repo:OWNER@OWNER_ID/REPO@REPO_ID:environment:production`; check a CloudTrail `AssumeRoleWithWebIdentity` event if unsure):

   ```bash
   cat > trust-policy.json <<'JSON'
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::267253737119:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
             "token.actions.githubusercontent.com:sub": "repo:OWNER/REPO:environment:production"
           }
         }
       }
     ]
   }
   JSON

   aws iam create-role \
     --role-name GitHubActionsArcTeamManagerDeploy \
     --assume-role-policy-document file://trust-policy.json

   # CDK needs broad permissions to manage CloudFormation, IAM, Lambda, DynamoDB, S3, CloudFront, and SSM.
   aws iam attach-role-policy \
     --role-name GitHubActionsArcTeamManagerDeploy \
     --policy-arn arn:aws:iam::aws:policy/AdministratorAccess

   aws iam get-role \
     --role-name GitHubActionsArcTeamManagerDeploy \
     --query Role.Arn --output text

   rm trust-policy.json
   ```

3. Add the role ARN as the GitHub repository secret `AWS_DEPLOY_ROLE_ARN` (Settings → Secrets and variables → Actions → New repository secret).

4. Create the GitHub environment `production` (Settings → Environments → New environment). Optionally restrict deployment branches to `main`.

Before the first automated deploy, make sure the SSM `SecureString` parameters from section 2 exist. After all CI jobs succeed on `main`, the deploy job assumes the role and runs `cdk deploy --require-approval never`.
