# ADR 001: Distributed Architecture

**Status**: Accepted  
**Date**: 2026-02-01  
**Decision Makers**: Platform Team

## Context

The ticket-to-PR pipeline originally used a local file-based architecture:

- Ticket state stored in `runs/<ticket-id>/` directories
- Skills read/wrote JSON files directly
- Notion synchronization happened inline during skill execution
- Single-agent design assumed one machine running the pipeline

This approach had several limitations as usage grew:

1. **No multi-agent support**: Multiple VMs couldn't share state
2. **Unreliable Notion sync**: If Notion API failed, entire skill execution blocked
3. **No visibility**: Hard to see pipeline status across all tickets
4. **Lost state**: If a machine was terminated, in-progress work was lost
5. **No rate limiting**: Multiple agents could exceed Notion API limits

## Decision

Adopt a distributed architecture with:

1. **Centralized database** (Cloud SQL/PostgreSQL) for ticket state
2. **REST API Gateway** for agents to read/write state
3. **Pub/Sub message queues** for async work (Notion sync, PR checking)
4. **Background workers** (Cloud Run) processing queues with retries
5. **Redis** for distributed locks, rate limiting, and caching

### State Management

- All ticket state lives in PostgreSQL, not local files
- State transitions follow a defined state machine with validation
- Full audit trail in `state_history` table
- Skills use a thin client library (`@pipeline/pipeline-client`) to interact with API

### Async Notion Sync

- State changes publish messages to `notion-sync-requests` queue
- Dedicated `notion-sync` worker processes queue with rate limiting
- Failed syncs go to dead-letter queue, retried with exponential backoff
- Agents never block on Notion API calls

### PR Monitoring

- `pr-checker` worker runs on schedule (every 4 hours)
- Queries GitHub API for PR status in batches
- Detects merges and updates ticket state to `DONE`
- Optional GitHub webhook for real-time merge detection

## Consequences

### Positive

- **Multi-agent support**: Any number of VMs can work on tickets concurrently
- **Resilient Notion sync**: API failures don't block agent work
- **Full observability**: Query database for pipeline status across all tickets
- **Durable state**: Ticket state survives machine terminations
- **Rate limit compliance**: Centralized rate limiting prevents API abuse
- **Audit trail**: Complete history of state transitions

### Negative

- **Increased complexity**: More moving parts to deploy and monitor
- **Infrastructure cost**: Cloud SQL, Redis, Cloud Run instances
- **Network dependency**: Agents require network access to API
- **Migration effort**: Existing skills needed updates to use client library

### Neutral

- **Learning curve**: Team needs to understand distributed system patterns
- **Terraform management**: Infrastructure now managed as code

## Alternatives Considered

### 1. Shared File Storage (GCS/S3)

Store JSON files in cloud storage instead of database.

**Rejected because**:

- No transactional guarantees
- Race conditions with concurrent writes
- No query capability for aggregate views
- Still has Notion sync reliability issues

### 2. Firebase/Firestore

Use Firebase Realtime Database or Firestore.

**Rejected because**:

- Vendor lock-in concerns
- Less SQL query flexibility
- Team more familiar with PostgreSQL
- Higher cost at scale

### 3. Local SQLite with Sync

SQLite per agent with background sync to central store.

**Rejected because**:

- Complex conflict resolution
- Potential data loss during sync gaps
- Still need central API for cross-agent visibility

### 4. Keep File-Based, Add Notion Retry Queue

Add local retry queue for Notion failures, keep files.

**Rejected because**:

- Doesn't solve multi-agent problem
- Local queue still lost on machine termination
- Doesn't provide observability

## Implementation

See [docs/distributed-architecture.md](../distributed-architecture.md) for full technical specification including:

- Database schema
- API endpoints
- Pub/Sub topics and subscriptions
- Worker implementations
- Deployment configuration
