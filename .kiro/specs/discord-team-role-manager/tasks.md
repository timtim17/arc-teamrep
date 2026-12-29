# Implementation Plan: Discord Team Role Manager

## Overview

This implementation plan outlines the step-by-step development of the Discord Team Role Manager using Astro with Preact islands, AWS CDK for infrastructure, and Discord OAuth for authentication. The plan follows a logical dependency flow from infrastructure setup through core features to testing and deployment.

## Tasks

### Project Setup and Infrastructure
_Requirements: 7.1, 7.3_

- [x] 1. Initialize Astro project with TypeScript and Preact integration
- [x] 2. Set up AWS CDK project structure (`bin/app.ts`, `lib/*.ts`, `cdk.json`)
- [x] 3. Configure development environment (Prettier, TypeScript, Vitest, `.env.example`, `.gitignore`)
- [x] 4. Copy Web Awesome UI library and ARC branding from arc-qa (`public/styles/webawesome.css`, `public/styles/theme.css`, `public/styles/global.css`, `public/assets/arc-logo-*.svg`)
- [x] 5. Configure build and deployment scripts (`package.json` using `bun`)

### Core CDK Infrastructure
_Requirements: 7.1, 7.2_

- [x] 6. Create CDK stacks: `FrontendStack`, `BackendStack`, `AuthStack`, `MonitoringStack`
- [x] 7. Implement S3 bucket and CloudFront distribution for Astro frontend
- [x] 8. Set up Lambda function construct for API routes (placeholder handler until container/adapter bundle deploy)
- [x] 9. Configure API Gateway (HTTP API v2) with proper routing
- [x] 10. Set up Secrets Manager for Discord credentials

### Database and Data Models
_Requirements: 2.4, 2.5, 6.3_

- [x] 11. Create DynamoDB tables with CDK
- [x] 12. Implement Team table with `key-index` GSI
- [x] 13. Implement POCAssignment single-table items with `poc-user-index` GSI
- [x] 14. Implement PendingTransfer table with TTL on `expiresAt`
- [x] 15. Create data access layer with TypeScript interfaces (`MemoryDataStore` + `DynamoDataStore` with `DYNAMODB_ENDPOINT` emulator support)

### Authentication Foundation
_Requirements: 1.1, 1.2, 1.4_

- [x] 16. Implement Discord OAuth 2.0 integration (`LiveDiscordClient` + `MockDiscordClient`)
- [x] 17. Create JWT-based session management (`jose`, HS256)
- [x] 18. Implement authentication middleware for API routes (`src/middleware.ts`, `src/lib/auth.ts`)
- [x] 19. Create auth callback handler and session endpoints
- [x] 20. Set up secure cookie handling for sessions (HttpOnly, SameSite=Lax, Secure in prod)

### Team Management (Operator Features)
_Requirements: 2.1, 2.2, 2.3_

- [x] 21. Implement team creation API (operator only)
- [x] 22. Create unique team key generation with CSPRNG (`crypto.randomBytes(16).toString('base64url')`)
- [x] 23. Implement team listing API for operators
- [x] 24. Create operator guard middleware and UI components (`OperatorGuard.astro`)
- [x] 25. Build operator dashboard UI (`TeamList.island.tsx`)

### Team Access and Role Verification
_Requirements: 3.1, 3.2, 3.5_

- [x] 26. Implement team URL access verification
- [x] 27. Create role verification logic against Discord API
- [x] 28. Build team status endpoint and UI display (`TeamStatus.island.tsx`)
- [x] 29. Implement Team Rep acquisition flow (`POST /api/teams/[key]/acquire`)
- [x] 30. Create team-specific access guards

### Team Rep Transfer System
_Requirements: 4.1, 4.2, 4.3_

- [x] 31. Implement Team Rep transfer initiation (`POST /api/teams/[key]/transfer`)
- [x] 32. Create atomic role transfer logic with rollback on failure (`executeAtomicTeamRepTransfer`)
- [x] 33. Build transfer confirmation flow with state tracking (`POST /api/teams/[key]/transfer/confirm`)
- [x] 34. Implement transfer authorization checks
- [x] 35. Create transfer UI components (`TransferForm.island.tsx`)

### Point of Contact Management
_Requirements: 5.1, 5.2, 5.3, 5.4_

- [x] 36. Implement POC addition API with Discord role assignment (`POST /api/teams/[key]/poc`)
- [x] 37. Create POC removal API with validation (`DELETE /api/teams/[key]/poc/[userId]`)
- [x] 38. Build POC management UI for Team Reps (`POCManager.island.tsx`)
- [x] 39. Implement Discord username lookup and validation
- [x] 40. Create POC listing and management interface

### POC Assignment Security
_Requirements: 6.1, 6.2, 6.4, 6.5_

- [x] 41. Implement POC assignment validation logic (`assertPOCBelongsToTeam`)
- [x] 42. Create cross-team protection for POC management
- [x] 43. Build POC assignment record keeping
- [x] 44. Implement POC self-removal functionality (`POST /api/roles/poc/remove`)
- [x] 45. Create assignment cleanup on role removal

### User Interface and Experience
_Requirements: 3.3, 3.4, 5.5, 5.6_

- [x] 46. Create main application layout and navigation (`Layout.astro`)
- [x] 47. Build team dashboard with role-specific features (`src/pages/teams/[key]/index.astro`)
- [x] 48. Implement POC self-management interface (`SelfRemovePOC.island.tsx`)
- [x] 49. Create responsive design with ARC branding fallback CSS variables (ready for `arc-qa` theme drop-in)
- [x] 50. Build error handling and user feedback UI

### Security and Error Handling
_Requirements: 1.4, 4.3, 6.2_

- [x] 51. Implement CSRF protection for all state-changing operations
- [x] 52. Create comprehensive error handling middleware (`src/lib/errors.ts`)
- [x] 53. Implement rate limiting / retry with exponential backoff for Discord API calls
- [x] 54. Add security headers (middleware + CloudFront ResponseHeadersPolicy) and CORS configuration
- [x] 55. Create audit logging for role changes (`src/lib/audit.ts`)

### Testing Strategy Implementation
_Requirements: Property validation from design_

- [x] 56. Set up testing framework (`bun:test`)
- [x] 57. Implement unit tests for core logic (`tests/store.test.ts`, `tests/session.test.ts`)
- [x] 58. Create integration tests for DynamoDB / AWS Emulator (`tests/emulator/dynamodb.integration.test.ts`, `Dockerfile.aws-emulator`) — _verified 3/3 passing against official AWS Emulator (`aws-emulator` on port 9297)_
- [x] 59. Implement property-based tests with fast-check (`tests/properties.test.ts`)
- [x] 60. Create/verify E2E mock-mode user flow (verified interactively in browser at `http://localhost:4321`)

### Deployment and Monitoring
_Requirements: 7.1, 7.3_

- [ ] 61. Configure CDK deployment pipeline
- [x] 62. Set up CloudWatch monitoring and alerts (`lib/monitoring-stack.ts`)
- [x] 63. Implement health checks and status endpoints (`GET /api/health`)
- [ ] 64. Create deployment documentation (including bundling Astro standalone server for Lambda)
- [ ] 65. Set up staging/production environments

### Documentation and Polish
_Requirements: All_

- [ ] 66. Create user documentation and guides
- [ ] 67. Implement analytics and usage tracking
- [ ] 68. Perform security audit and penetration testing
- [ ] 69. Optimize performance and bundle size
- [ ] 70. Conduct user acceptance testing

## Task Dependency Graph

```json
{
"waves": [
  { "id": 0, "tasks": ["1", "2", "3", "4", "5"] },
  { "id": 1, "tasks": ["6", "7", "8", "9", "10", "11", "12", "13", "14", "15"] },
  { "id": 2, "tasks": ["16", "17", "18", "19", "20"] },
  { "id": 3, "tasks": ["21", "22", "23", "24", "25", "26", "27", "28", "29", "30"] },
  { "id": 4, "tasks": ["31", "32", "33", "34", "35", "36", "37", "38", "39", "40"] },
  { "id": 5, "tasks": ["41", "42", "43", "44", "45", "46", "47", "48", "49", "50"] },
  { "id": 6, "tasks": ["51", "52", "53", "54", "55", "56", "57", "58", "59", "60"] },
  { "id": 7, "tasks": ["61", "62", "63", "64", "65", "66", "67", "68", "69", "70"] }
]
}
```

## Notes

1. **Infrastructure First**: Tasks 1-15 establish the AWS infrastructure and data models.
2. **Authentication Foundation**: Tasks 16-20 provide Discord OAuth (mockable locally) and JWT sessions.
3. **Mock/Emulator Support**: Set `DATA_STORE_MODE=memory` and `DISCORD_API_MODE=mock` for zero-dependency local dev, or `DATA_STORE_MODE=dynamodb` with `DYNAMODB_ENDPOINT` pointing at DynamoDB Local / LocalStack for emulator testing.
4. **arc-qa Assets**: Copied from `arc-qa` (`theme.css`, SVG logos) alongside `@awesome.me/webawesome`'s `webawesome.css` into `public/styles/` and `public/assets/`.
