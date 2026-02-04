# ADR-002: API Key Authentication for Pipeline API

## Status

Proposed

## Context

The Pipeline API (api-gateway deployed on Cloud Run) is currently unauthenticated. Any client with the service URL can invoke endpoints without verification.

**Current state:**

- Cloud Run service accepts all incoming requests
- AGENT_ID header provides attribution but no authentication
- No audit trail of which agents made which calls
- No mechanism to revoke access for compromised agents

**Why we need authentication:**

- **Security:** Prevent unauthorized access to pipeline operations
- **Audit trail:** Track which agent performed each action
- **Rate limiting:** Ability to throttle or block misbehaving agents
- **Access revocation:** Disable compromised agents without redeploying

**Constraints:**

- Agents run on multiple machines (laptop, desktop, cloud VMs)
- Must be simple to configure (ideally single environment variable)
- Cannot require interactive auth flows (agents run unattended)
- Must work with existing AGENT_ID-based attribution

## Decision Drivers

1. **Simplicity for agents:** Single environment variable configuration
2. **Rotatable without code changes:** Keys can be rotated via Secret Manager without redeploying agents
3. **Works with existing AGENT_ID:** Authentication complements, doesn't replace, agent identification
4. **Cloud-native:** Leverage GCP Secret Manager for secure key storage
5. **Low operational overhead:** Minimal additional infrastructure

## Considered Options

### Option A: API Keys stored in database, passed via header

API keys are generated per-agent, hashed and stored in the database. Agents pass the key in an `X-API-Key` header. The API validates against the stored hash.

**Pros:**

- Simple to implement and understand
- Keys can be rotated without code changes
- Easy to revoke by updating database
- Audit trail via `last_used_at` timestamp

**Cons:**

- Key management overhead (generation, distribution)
- Risk of key leakage if machine compromised
- Database lookup on every request (cacheable)

### Option B: GCP IAM with service accounts per agent

Each agent machine has its own GCP service account. Cloud Run validates IAM permissions.

**Pros:**

- Native GCP integration
- No custom key management
- Automatic credential rotation

**Cons:**

- Complex setup per machine
- Requires GCP credentials on every machine
- Harder to audit which agent made calls (service account ≠ agent)
- Overkill for current scale

### Option C: JWT tokens with short expiry

Agents obtain short-lived JWT tokens from an auth endpoint, then use tokens for API calls.

**Pros:**

- Tokens expire automatically
- Can embed claims (agent_id, permissions)
- Standard auth pattern

**Cons:**

- Adds complexity (token refresh logic in agents)
- Requires auth endpoint
- Token expiry complicates long-running operations

### Option D: mTLS with client certificates

Each agent has a client certificate. Cloud Run validates certificates.

**Pros:**

- Strong cryptographic authentication
- No secrets in headers

**Cons:**

- Complex certificate management
- Certificate distribution challenges
- Overkill for current use case

## Recommended Decision

**Option A: API Keys stored in database, passed via header**

This provides the best balance of security, simplicity, and operational overhead for our scale.

### Database Schema

```sql
CREATE TABLE agent_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    key_hash TEXT NOT NULL,  -- bcrypt or argon2 hash
    name TEXT,               -- optional friendly name (e.g., "laptop-key")
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    UNIQUE(agent_id, key_hash)
);

CREATE INDEX idx_agent_keys_agent_id ON agent_keys(agent_id);
```

### API Changes

- **Header:** `X-API-Key: <key>`
- **Validation:** Hash incoming key, compare against stored hashes
- **Side effect:** Update `last_used_at` on successful auth
- **Response:** 401 Unauthorized if key invalid or revoked

### Agent Configuration

```bash
# In agent's environment (via Secret Manager)
PIPELINE_API_KEY=pk_live_abc123...
```

### Key Format

```
pk_live_<32-character-random-string>
```

Prefix makes keys identifiable if leaked in logs.

## Consequences

### Positive

- Simple single-header authentication
- Keys rotatable without code changes
- Full audit trail (created, last used, revoked)
- Easy to revoke compromised keys
- Works with existing AGENT_ID attribution
- Minimal infrastructure changes

### Negative

- Key management overhead (generation, secure distribution)
- Need process for initial key distribution to agents
- Database lookup on every request (mitigated by caching)

### Risks

- **Key leakage:** If a machine is compromised, its key may be extracted
  - _Mitigation:_ Monitor `last_used_at` for anomalies, easy revocation
- **Key in logs:** Accidental logging of API key
  - _Mitigation:_ Use recognizable prefix, add log scrubbing

## Implementation Notes

_For future implementation reference:_

### Migration Path

1. Deploy API with auth check but **warn-only mode** (log unauthenticated requests, don't reject)
2. Generate keys for all active agents
3. Distribute keys via Secret Manager
4. Update agent skills to include `X-API-Key` header
5. Monitor for unauthenticated requests (should drop to zero)
6. Enable **enforcement mode** (reject unauthenticated requests)

### Grace Period

- 2-week warn-only period after key distribution
- Alert on any unauthenticated requests during grace period
- Hard cutoff date communicated to all agent operators

### Key Rotation Procedure

1. Generate new key for agent
2. Add new key to agent's Secret Manager
3. Update agent environment to use new key
4. Verify new key works
5. Revoke old key in database

## References

- [ADR-001: Distributed Architecture](/home/cbyrne/ticket-to-pr-pipeline/docs/adr/001-distributed-architecture.md)
- [GCP Secret Manager](https://cloud.google.com/secret-manager)
