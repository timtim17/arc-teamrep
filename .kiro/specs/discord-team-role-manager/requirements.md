# Requirements Document

## Introduction

The Discord Team Role Manager is a web application that helps ARC Robotics Discord server administrators manage team leadership roles (Team Rep and Point of Contact) across college teams. The application uses Discord OAuth for authentication and authorization, stores minimal state about team mappings, and provides role transfer/invitation functionality without requiring persistent bot processes.

## Glossary

- **System**: The Discord Team Role Manager web application
- **Operator**: A user with administrative privileges who can manage all teams
- **Team**: A college team participating in ARC Robotics competition
- **Team Rep**: Discord role representing the primary team leader
- **Point of Contact (POC)**: Discord role representing secondary team leadership
- **Team URL**: Unique URL containing a hash/key for team-specific operations
- **Discord Server**: The ARC Robotics Discord server where roles are managed

## Requirements

### Requirement 1: Authentication and Authorization

**User Story:** As a user, I want to authenticate with my Discord account so that I can access the team role management features securely.

#### Acceptance Criteria
1.1 THE System SHALL authenticate users via Discord OAuth
1.2 WHEN a user authenticates via Discord OAuth, THE System SHALL identify their Discord user ID and roles
1.3 WHILE a user has the Operator role in Discord, THE System SHALL grant them Operator privileges in the application
1.4 IF a user lacks Discord authentication, THEN THE System SHALL redirect them to Discord OAuth

### Requirement 2: Team Management

**User Story:** As an Operator, I want to create and manage teams so that I can organize the competition structure effectively.

#### Acceptance Criteria
2.1 WHERE a user is an Operator, THE System SHALL allow them to create new teams
2.2 WHEN a user is an Operator, THE System SHALL display links and information for all teams
2.3 WHEN creating a new team, THE System SHALL generate a unique URL key/hash for the team
2.4 THE System SHALL store the mapping between team URL keys and team information
2.5 THE System SHALL store which Points of Contact are assigned to each team
2.6 THE System SHALL store Team Rep and Point of Contact membership in DynamoDB as the source of truth, per `(teamId, userId)`, with Discord roles projected from that membership

### Requirement 3: Team Role Assignment and Verification

**User Story:** As a Team Rep, I want the system to recognize my role and provide appropriate management options so that I can lead my team effectively.

#### Acceptance Criteria
3.1 WHEN a user accesses a team URL and has Team Rep membership in DynamoDB for that specific team, THE System SHALL recognize them as that team's representative
3.2 WHEN a user accesses a team URL and lacks Team Rep membership in DynamoDB for that specific team, THEN THE System SHALL not grant them team representative privileges for that team
3.3 WHILE a user is recognized as team representative, THE System SHALL provide them with a URL to transfer the Team Rep role
3.4 WHILE a user is recognized as team representative, THE System SHALL provide them with a web interface to manage Points of Contact
3.5 WHERE a user is given a team URL by an Operator and the team currently has no Team Rep, THE System SHALL allow them to acquire Team Rep membership for that team

### Requirement 4: Role Transfer Management

**User Story:** As a Team Rep, I want to transfer my role to another user and manage role changes securely so that team leadership can transition smoothly.

#### Acceptance Criteria
4.1 WHEN transferring the Team Rep role, THE System SHALL track state to know which user to remove the role from
4.2 THE System SHALL handle Team Rep role transfers as a single operation (remove from current, add to new)
4.3 IF a user attempts to transfer the Team Rep role without being the current Team Rep, THEN THE System SHALL prevent the transfer

### Requirement 5: Point of Contact Management

**User Story:** As a Team Rep, I want to easily add or remove Point of Contact roles for my team members through a simple web interface so that I can manage team leadership efficiently.

#### Acceptance Criteria
5.1 WHILE a user is recognized as team representative, THE System SHALL provide a web interface to manage Points of Contact
5.2 WHEN a team representative enters a Discord username in the POC management interface, THE System SHALL add the Point of Contact role to that user
5.3 WHEN a team representative selects a Point of Contact to remove, THE System SHALL remove the Point of Contact role from that user
5.4 THE System SHALL use Discord API calls to add and remove POC roles
5.5 WHILE a user has Point of Contact membership and is not Team Rep for that team, THE System SHALL allow them to remove their own POC membership via a simple button
5.6 WHEN a user logs into the main application page and has the Point of Contact role, THE System SHALL provide an option to remove the role

### Requirement 6: POC Assignment Security

**User Story:** As a Team Rep, I want to ensure that I can only manage POCs for my own team, and as a POC, I want to ensure that only my own Team Rep can remove me.

#### Acceptance Criteria
6.1 WHEN a team representative attempts to remove a Point of Contact, THE System SHALL verify that the POC belongs to their team
6.2 IF a team representative attempts to remove a Point of Contact from another team, THEN THE System SHALL prevent the removal
6.3 THE System SHALL maintain a mapping of which POCs belong to which teams
6.4 WHEN adding a new Point of Contact, THE System SHALL record the team assignment
6.5 WHEN a Point of Contact removes their own role, THE System SHALL update the team-POC mapping

### Requirement 7: Architecture and Implementation

**User Story:** As a developer, I want the system to be implemented with minimal infrastructure and no persistent processes so that it's cost-effective and simple to maintain.

#### Acceptance Criteria
7.1 THE System SHALL be implemented as an AWS Lambda Web Function
7.2 THE System SHALL store minimal state (team URL key mappings and team-POC assignments)
7.3 THE System SHALL not require a persistent bot user process
7.4 WHERE school roles are unreliable, THE System SHALL not depend on them for role management
