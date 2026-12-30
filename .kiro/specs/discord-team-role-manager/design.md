# Design Document

## Overview

The Discord Team Role Manager is a web application that enables ARC Robotics Discord server administrators to manage team leadership roles (Team Rep and Point of Contact) across college teams. The system uses Astro with Preact islands for the frontend, AWS CDK for infrastructure, and leverages Discord OAuth for authentication.

## Key Decisions

1. **Astro Frontend**: Provides excellent performance with minimal JavaScript, using Preact islands for interactive components
2. **AWS CDK Infrastructure**: TypeScript-based infrastructure-as-code for consistency with the application codebase
3. **Serverless Architecture**: CloudFront + S3 for frontend, Lambda for API routes, DynamoDB for data
4. **DynamoDB as Source of Truth**: Team Rep and POC membership is stored per `(teamId, userId)` in DynamoDB; Discord roles are an idempotent projection of that membership. Operator and Server Dev roles remain Discord-derived.
5. **Team-Scoped Authorization**: Every team route authorizes against DynamoDB membership for that specific team, never against the guild-wide Discord `Team Rep` or `POC` roles.
6. **Conditional Membership Writes**: Team Rep acquisition succeeds only when the team has no rep; acquisition and transfer use DynamoDB conditional writes.
7. **URL-based Access Control**: Team-specific operations use hashed URLs for security

## Architecture

```mermaid
graph TB
    subgraph "AWS Infrastructure (CDK)"
        CloudFront[CloudFront CDN]
        S3[S3 Bucket<br/>Astro Frontend]
        Lambda[Lambda Functions<br/>Astro API Routes]
        DynamoDB[(DynamoDB<br/>Teams & Membership)]
        Secrets[Secrets Manager<br/>Discord Tokens]
    end

    subgraph "External Services"
        Discord[Discord API]
        OAuth[Discord OAuth]
    end

    subgraph "Application Stack"
        Astro[Astro + Preact Islands]
        API[API Routes]
        WebAwesome[Web Awesome UI]
    end

    User --> CloudFront
    CloudFront --> S3
    S3 --> Astro
    Astro --> API
    API --> Lambda
    Lambda --> DynamoDB
    Lambda --> Secrets
    Lambda --> Discord
    Lambda --> OAuth
    User --> OAuth
```

### Components

1. **Frontend (Astro + Preact Islands)**
   - Astro framework for static site generation
   - Preact islands for interactive components (role management forms)
   - Web Awesome for UI components and styling
   - TanStack Query for data fetching in Preact components
   - Built and deployed to S3 via CDK

2. **API Layer (Astro API Routes)**
   - Built-in Astro API routes deployed as Lambda functions
   - Handles Discord OAuth, team management, and role operations
   - Serverless deployment via CDK

3. **Data Storage (DynamoDB)**
   - `teams` table: team metadata (`PK: TEAM#<id>`, `SK: METADATA`), per-`(teamId, userId)` membership records (`SK: MEMBER#<userId>`) with `isTeamRep`/`isPOC` flags, and a `member-user-index` GSI for listing a user's memberships
   - `pending_transfers` table: Team Rep transfer state with TTL
   - DynamoDB is the source of truth for Team Rep and POC membership; Discord roles are a projection

4. **Discord Integration**
   - OAuth 2.0 for authentication (stored in Secrets Manager)
   - Discord API for idempotent role projection (add/remove Team Rep and POC roles based on DynamoDB membership)
   - Bot token for role assignment operations; if sync fails, the database change is kept, the failure is reported, and a retry is allowed

5. **Infrastructure (AWS CDK)**
   - TypeScript CDK application
   - CloudFront distribution for frontend
   - S3 bucket for Astro static assets
   - Lambda functions for API routes
   - DynamoDB tables with appropriate indexes
   - Secrets Manager for Discord credentials

## Tech Stack Details

### Frontend (Astro)
- **Framework**: Astro 5.0+
- **Interactive Components**: Preact islands
- **UI Library**: Web Awesome with ARC brand theme (reuse arc-qa's theme.css)
- **Visual Assets**: Reuse ARC logos and styling from arc-qa project
- **State Management**: TanStack Query for server state
- **Routing**: Astro file-based routing
- **Styling**: CSS modules + Web Awesome utilities + arc-qa theme patterns
- **Build Tool**: Vite (via Astro)

### Backend (Astro API Routes)
- **Runtime**: Node.js 20.x (Lambda)
- **API Framework**: Astro API routes
- **Database**: DynamoDB Document Client
- **Authentication**: Discord OAuth 2.0
- **Session Management**: JWT tokens in HttpOnly cookies

### Infrastructure (AWS CDK)
- **Language**: TypeScript
- **CDK Version**: 2.x
- **Deployment**: CDK Pipelines or manual `cdk deploy`
- **Monitoring**: CloudWatch logs and metrics
- **Security**: IAM roles, WAF rules, Secrets Manager

## Components and Interfaces

### Frontend Components (Astro + Preact)

1. **Layout Components**
   - `Layout.astro`: Main application layout with header and navigation - reuse arc-qa's black header with ARC logos
   - `AuthGuard.astro`: Authentication wrapper component
   - `OperatorGuard.astro`: Operator permission wrapper

2. **Page Components**
   - `index.astro`: Home page with team URL entry - use arc-qa page layout patterns
   - `teams/[key]/index.astro`: Team management dashboard
   - `teams/[key]/transfer.astro`: Team Rep transfer interface
   - `teams/[key]/poc.astro`: Point of Contact management
   - `auth/callback.astro`: Discord OAuth callback handler

3. **Preact Island Components**
   - `TeamStatus.island.tsx`: Displays user's role status for current team
   - `POCManager.island.tsx`: Interactive POC add/remove interface
   - `TransferForm.island.tsx`: Team Rep transfer initiation form
   - `TeamList.island.tsx`: Operator team listing (with TanStack Query)

### Visual Style and Assets

**Reuse from arc-qa:**
1. **Logo Assets**: `arc-logo-extended-white.svg`, `arc-logo-graphic-white.svg`, `arc-logo-graphic.svg`
2. **Color Scheme**: ARC blue (#008FFF), ARC red (#FF3030), black header background
3. **Typography**: Inter for body, Bungee for headings (as defined in theme.css)
4. **Layout Patterns**: Page container structure, card components, filter bars
5. **Web Awesome Configuration**: Same theme.css with ARC brand colors

**Custom Styling:**
- Team-specific color coding for different team statuses
- Role badges with distinct visual treatments for Team Rep vs POC
- Transfer workflow with clear visual states
- Responsive design matching arc-qa breakpoints

### API Interfaces

#### REST API Endpoints (Astro API Routes)

**Authentication Routes**
```
GET    /api/auth/discord          - Initiate Discord OAuth
GET    /api/auth/discord/callback - OAuth callback
POST   /api/auth/logout           - Logout
GET    /api/auth/session          - Get current session
```

**Team Management Routes**
```
GET    /api/teams                  - List teams (operator only)
POST   /api/teams                  - Create new team (operator only)
GET    /api/teams/:key             - Get team info and verify access
GET    /api/teams/:key/status      - Check user's role status for team
```

**Role Management Routes**
```
POST   /api/teams/:key/acquire     - Conditionally acquire Team Rep (only if no rep)
POST   /api/teams/:key/transfer    - Initiate Team Rep transfer
POST   /api/teams/:key/transfer/confirm - Confirm transfer (conditional write)
POST   /api/transfer/confirm       - Redeem transfer token (conditional write)
POST   /api/teams/:key/poc         - Add Point of Contact
DELETE /api/teams/:key/poc/:userId - Remove Point of Contact
POST   /api/roles/poc/remove       - Self-remove POC membership (not while Team Rep)
POST   /api/roles/sync             - Retry idempotent Discord role sync
```

#### Discord API Integration

- **OAuth Scopes**: `identify`, `guilds.members.read`
- **Bot Permissions**: `Manage Roles` (for role assignment)
- **API Rate Limits**: Implement exponential backoff and retry logic

### Data Storage Interfaces

**DynamoDB Tables**
- `TeamsTable`: Single-table design with PK/SK pattern (`TEAM#<id>` / `METADATA` and `TEAM#<teamId>` / `MEMBER#<userId>`)
- `PendingTransfersTable`: Time-limited transfer state

**Secrets Manager**
- `DiscordSecrets`: Client ID, client secret, bot token

## Correctness Properties

Based on prework analysis, the following correctness properties will be implemented:

### Property 1: Unique Team Key Generation
**Validates: Requirements 2.3**
- For any two distinct team creation requests, the generated URL keys shall be unique
- Implementation: Use `crypto.randomBytes(16)` and verify uniqueness in test
- Test iterations: 100+ using random team names
- **Testing Library**: fast-check for property-based testing

### Property 2: Conditional Team Rep Transfer and Idempotent Discord Projection
**Validates: Requirements 4.2**
- Team Rep transfer shall succeed only if `fromUserId` is still the team's Team Rep (DynamoDB conditional write), updating membership atomically
- After transfer, Discord roles shall be synced idempotently from DynamoDB membership
- Test approach: Memory/Dynamo store + mock Discord client; verify conditional failure and idempotent re-sync

### Property 3: Role Verification Consistency from DynamoDB Membership
**Validates: Requirements 2.6, 3.1, 3.2**
- For any user accessing a team URL, Team Rep and POC status shall match their DynamoDB membership for that specific team, never their guild-wide Discord `Team Rep` or `POC` roles
- Operator and Server Dev status still matches Discord roles
- A Team Rep membership shall always also be a POC membership for that team
- Test iterations: 50+ with various role and membership combinations

### Property 4: POC Assignment Validation
**Validates: Requirements 6.1, 6.2**
- When a Team Rep attempts to remove a POC, the system shall verify the POC membership belongs to their team
- A Team Rep cannot remove their own POC membership while they remain Team Rep for that team
- Implementation: Check DynamoDB membership records before allowing removal
- Test iterations: Test cross-team removal attempts should always fail

### Property 5: Team-Scoped Authorization
**Validates: Requirements 3.1, 3.2, 6.2**
- A Team Rep of team A cannot manage team B unless they are also a Team Rep of team B (in DynamoDB) or an Operator/Server Dev in Discord
- One user may hold Team Rep and/or POC membership on several teams simultaneously
- Test approach: Authorize via membership for `(teamId, userId)` and verify cross-team management fails even when stale Discord roles exist

### Property 6: Conditional Team Rep Acquisition
**Validates: Requirements 3.5**
- Acquiring Team Rep shall succeed only if the team currently has no Team Rep
- Concurrent/repeated acquire attempts shall result in at most one Team Rep; failures return a conflict
- Implementation: DynamoDB conditional write (transaction/condition expression)

### Property 7: Idempotent Discord Role Sync and Retry
**Validates: Requirements 2.6**
- After any membership change, Discord Team Rep and POC roles shall be projected idempotently from all of the user's team memberships
- A Discord role shall be removed only when no remaining membership for that user needs it
- If Discord fails after a database change, the database change is retained, the sync failure is reported, and retrying sync converges to the correct role set

### Property 8: Team Rep / POC Role Invariant
**Validates: Requirements 3.1, 5.5**
- Any Team Rep membership for a team has `isPOC = true` for that same team
- A Team Rep cannot remove their own POC membership while they remain Team Rep

### Testing Strategy

**Unit Tests**
- Team key generation uniqueness
- Team-scoped membership authorization and role verification logic
- POC assignment validation and Team Rep/POC invariant
- Conditional acquire/transfer semantics
- Idempotent Discord role sync and retry behavior
- URL validation
- CDK construct validation

**Integration Tests**
- Discord OAuth flow
- Team creation and management
- Role transfer operations and conditional conflicts
- POC management with assignment validation
- DynamoDB operations and membership indexes
- Seed script CSV parsing and dry-run behavior

**End-to-End Tests**
- Complete user flows: authentication, team management, role transfers
- Cross-team isolation testing
- POC assignment security testing

**Property-Based Tests**
- Implemented with fast-check library
- Minimum 100 iterations per property test
- Focus on edge cases and boundary conditions

## Data Models

### Team Object (DynamoDB)
```typescript
interface Team {
  pk: string;           // "TEAM#${id}"
  sk: string;           // "METADATA"
  id: string;           // UUID
  key: string;          // URL-safe hash (base64url)
  name: string;         // Team display name
  createdAt: string;    // ISO timestamp
  discordGuildId: string; // Discord server ID
  createdBy: string;    // Discord user ID of creator
  teamRepUserId?: string | null; // Conditional-write guard for current rep; membership is source of truth
}
```

### Team Membership Object (DynamoDB)
```typescript
interface TeamMembership {
  pk: string;           // "TEAM#${teamId}"
  sk: string;           // "MEMBER#${userId}"
  teamId: string;       // Team ID
  userId: string;       // Discord user ID
  username?: string;    // Cached display username (non-authoritative)
  isTeamRep: boolean;   // Team Rep for this team
  isPOC: boolean;       // POC for this team (always true when isTeamRep is true)
  addedBy: string;      // Discord user ID or seed script who added this membership
  addedAt: string;      // ISO timestamp
  updatedAt: string;    // ISO timestamp
}
```

### Pending Transfer Object (DynamoDB)
```typescript
interface PendingTransfer {
  pk: string;           // "TRANSFER#${teamId}"
  sk: string;           // "PENDING"
  teamId: string;       // Reference to team
  fromUserId: string;   // Current Team Rep Discord ID
  toUserId: string;     // New Team Rep Discord ID (or empty when open invite)
  token: string;        // Unique confirmation token
  expiresAt: number;    // TTL timestamp
  createdAt: string;    // ISO timestamp
}
```

### Session Object (JWT)
```typescript
interface UserSession {
  userId: string;       // Discord user ID
  username: string;     // Discord username
  roles: string[];      // Discord role IDs (Operator/Server Dev authorization)
  isOperator: boolean;  // Derived from Discord Operator role
  isServerDev?: boolean; // Derived from Discord Server Dev role
  exp: number;          // JWT expiration
}
```

## API Routes Design

### Authentication Routes
```
GET    /api/auth/discord          - Initiate Discord OAuth
GET    /api/auth/discord/callback - OAuth callback
POST   /api/auth/logout           - Logout
GET    /api/auth/session          - Get current session
```

### Team Management Routes
```
GET    /api/teams                  - List teams (operator only)
POST   /api/teams                  - Create new team (operator only)
GET    /api/teams/:key             - Get team info and verify access
GET    /api/teams/:key/status      - Check user's role status for team
```

### Role Management Routes
```
POST   /api/teams/:key/acquire     - Conditionally acquire Team Rep (only if no rep)
POST   /api/teams/:key/transfer    - Initiate Team Rep transfer
POST   /api/teams/:key/transfer/confirm - Confirm transfer (conditional write)
POST   /api/transfer/confirm       - Redeem transfer token (conditional write)
POST   /api/teams/:key/poc         - Add Point of Contact
DELETE /api/teams/:key/poc/:userId - Remove Point of Contact
POST   /api/roles/poc/remove       - Self-remove POC membership (not while Team Rep)
POST   /api/roles/sync             - Retry idempotent Discord role sync
```

## Error Handling

1. **Authentication Errors**: Redirect to Discord OAuth or show appropriate UI
2. **Authorization Errors**: Return 403 with clear permission requirements
3. **Team Rep Conflicts**: Return 409 when acquiring a team that already has a rep or when a conditional transfer conflicts
4. **Discord API Errors**: Keep database membership changes, report the sync failure in the response, and allow retry via `POST /api/roles/sync`
5. **Rate Limiting**: Implement queueing and retry logic for Discord API calls
6. **Invalid Team Keys**: Return 404 with generic "team not found" message

## Security Considerations

1. **URL Key Security**: Use cryptographically secure random generation (CSPRNG)
2. **CSRF Protection**: All state-changing operations require CSRF tokens
3. **Session Security**: HttpOnly, Secure, SameSite cookies for JWT
4. **Discord Token Storage**: Store in Secrets Manager, never in code
5. **Team Isolation**: Authorize every team route against DynamoDB membership for that specific `(teamId, userId)`; never authorize Team Rep/POC from guild-wide Discord roles
6. **POC Assignment Validation**: Verify POC membership belongs to team before allowing removal; Team Rep always retains POC membership
7. **Cross-Team Protection**: Prevent Team Reps from managing other teams' POCs
8. **AWS Security**: Least-privilege IAM roles, encrypted resources, WAF

## CDK Infrastructure Design

### Stack Components
1. **FrontendStack**: S3 bucket, CloudFront distribution, WAF
2. **BackendStack**: Lambda functions, API Gateway, DynamoDB tables
3. **AuthStack**: Cognito user pool (optional), OAuth configuration
4. **MonitoringStack**: CloudWatch alarms, dashboards, logging

### Deployment Pipeline
```typescript
// Example CDK pipeline
new pipelines.CodePipeline(this, 'Pipeline', {
  synth: new pipelines.ShellStep('Synth', {
    input: pipelines.CodePipelineSource.connection('repo/name', 'main'),
    commands: ['npm ci', 'npm run build', 'npx cdk synth']
  })
});
```

## Development Workflow

1. **Local Development**: `npm run dev` for Astro hot reload
2. **API Testing**: Local Lambda emulation or direct API route testing
3. **Infrastructure**: `cdk synth` to generate CloudFormation
4. **Deployment**: `cdk deploy` to push changes
5. **Testing**: Jest/Vitest for unit tests, Cypress for E2E

## Testing Strategy

See the Correctness Properties section above for the full unit, integration, E2E, and property-based testing strategy (including DynamoDB conditional writes, team-scoped authorization, role invariant, and idempotent Discord sync tests).

## Implementation Phases

### Phase 1: Foundation
- CDK infrastructure setup
- Astro project initialization
- Basic authentication flow
- Team creation (operators only)

### Phase 2: Core Features
- Team URL access control
- Role verification and display
- POC management interface
- Team Rep transfer initiation

### Phase 3: Polish
- Error handling and user feedback
- Responsive design
- Performance optimization
- Security hardening

### Phase 4: Deployment
- Production infrastructure
- Monitoring and alerts
- Documentation
- User onboarding

## Implementation Notes (2026-12-28)

- **Package manager:** `bun` (matching existing `bun.lock`).
- **Astro runtime:** Astro 7 configured with `output: 'server'` and `@astrojs/node` in `standalone` mode for SSR pages, middleware, and API routes.
- **CDK layout:** Standard root TypeScript CDK layout (`bin/app.ts`, `lib/auth-stack.ts`, `lib/backend-stack.ts`, `lib/frontend-stack.ts`, `lib/monitoring-stack.ts`, `cdk.json`). Templates synthesize via `bun run cdk:synth`.
- **Single-table DynamoDB:** `TeamsTable` stores both team metadata (`PK: TEAM#<id>`, `SK: METADATA`, GSI `key-index`, `teamRepUserId` conditional-write guard) and per-`(teamId, userId)` memberships (`PK: TEAM#<teamId>`, `SK: MEMBER#<userId>`, GSI `member-user-index` on `userId`/`teamId`). `PendingTransfersTable` stores active transfer tokens with TTL on `expiresAt` and a `token-index` GSI for single-token `/transfer/<token>` redemption (`POST /api/transfer/confirm`).
- **Local dev & emulator modes:**
  - `DATA_STORE_MODE=memory` (default) uses `MemoryDataStore`; `DATA_STORE_MODE=dynamodb` uses `DynamoDataStore` with optional `DYNAMODB_ENDPOINT` for DynamoDB Local / LocalStack.
  - `DISCORD_API_MODE=mock` (default) uses `MockDiscordClient` and enables `/auth/mock` with pre-seeded test users; `DISCORD_API_MODE=live` uses `LiveDiscordClient` built on `@discordjs/rest` + `discord-api-types/v10` (built-in per-route rate-limit buckets, no Gateway WebSocket).
- **Testing:** Uses Bun's built-in `bun:test` + `fast-check` (Vitest removed), plus unit tests for `LiveDiscordClient` (`tests/discord.test.ts`). Verified `tests/emulator/dynamodb.integration.test.ts` (3/3 passing) against the official AWS Emulator (`github.com/aws/aws-emulator`, port `9297`).
- **Session & CSRF:** `jose` (HS256) JWT in HttpOnly cookie (`arc_session`), plus double-submit CSRF cookie/header (`arc_csrf` / `X-CSRF-Token`) enforced in `src/middleware.ts`.
- **Branding & UI:** Installed `@awesome.me/webawesome` and copied its full `dist/styles/` directory, `arc-qa`'s `theme.css`, and all three ARC logo SVGs into `public/styles/` and `public/assets/`. `Layout.astro` uses `class="wa-light"` matching `arc-qa`.
- **Team Rep & POC roles:** DynamoDB membership per `(teamId, userId)` is the source of truth; Discord roles are an idempotent projection. A Team Rep is also a POC for that team and cannot remove their own POC membership while they remain rep. Acquire/transfer use DynamoDB conditional writes. On transfer, the outgoing Team Rep loses `isTeamRep` but keeps their POC membership on that team (and the new Team Rep can remove it if desired). After membership changes, Discord sync adds/removes roles only as needed across all teams for that user; if Discord fails, the DB change is kept, the failure is reported, and sync can be retried (`POST /api/roles/sync`).
- **Operator & Server Dev roles:** Tracked as separate concepts (`DISCORD_OPERATOR_ROLE_ID` / `isOperator` and `DISCORD_SERVER_DEV_ROLE_ID` / `isServerDev`) with distinct UI badges (`Operator` vs `Server Dev`), sharing admin privileges via `isAdmin()`.
