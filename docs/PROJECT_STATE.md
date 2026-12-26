# Project state

## P03-02 operational compatibility candidate

The v0.1.3 production baseline remains paused. Operational inventory binds logical runs and attempts using their common identity and independently validated creation timestamps. Historical job roles are selected using the authenticated workflow file's Git blob at the run head. A changed workflow definition requires an explicitly reviewed profile before it can contribute operational evidence.

Reconciled inventory remains non-atomic. The logical cutoff, observation interval, health evaluation time, and attempt completion upper bound retain separate meanings. Eligibility and historical rates remain unknown whenever the required evidence is incomplete.

Internal health envelope v2 retains collection completion, deployment completion, and the distinct served-byte verification time. The reader checks the original attempt's pinned workflow and inspection step before restoring these facts. Existing v1 envelopes remain readable without asserting missing timestamps. The public projection retains its existing field allowlist and never transfers internal proof fields.

## v0.1.1 â€” Single Repository Architecture (unreleased)

Development branch: `feature/v0.1.1-single-repository`. Base: `9eb4bc8cb5204a0445872f7880043d753bb5f734`, the protected PR #24 merge. Its first unattended cycle after repair passed collection, persistence, dispatch, deployment and browser verification. That evidence belongs to the previous architecture, not this candidate. The original recovery notes and source remain separate. No release or Git tag existed at the baseline audit.

| Boundary | Verified production baseline | Candidate |
| --- | --- | --- |
| Execution | Separate producer and Pages workflows in different repositories | One main-only workflow; scheduled or manual collection and a dependent Pages job |
| History | Private v1 JSON in another repository | Approved public traffic only in `repopulse-state` as normalized JSON; excluded records remain in the original source |
| Credentials | Target, storage, dispatch and two feed-read credentials | One target-read PAT, private approval configuration and native job tokens |
| Publishing | Cross-repository proof and feed retrieval | Same-run digest-bound public projection, numeric identity proof and current ref checks |
| Dashboard | Bilingual v2 traffic feed | Same schema, assets, metrics and exports; explicit per-target disclosure date |

## Verification and decision boundary

Use only synthetic inputs for tests. Exercise fresh initialization, canonical JSON round trips and conflict rejection, import and exact replay, partial collection, date cutoffs, identity changes, stale deployments, dashboard rendering and the locked security checks. A fixture pass does not certify live GitHub grants or a real migration. The draft PR's check runs are the evidence for the specific submitted revision. The [CI audit](audits/TEST_SUITE_CI_OPTIMIZATION.md) distinguishes the encrypted baseline, the integrated public JSON baseline, and the optimized revision.

No installation changes, metadata updates, publication, real import or release are authorized by this branch. Before a separately approved cutover, review the [owner checklist](RELEASE-v0.1.1.md#owner-checklist), [security model](SECURITY_MODEL.md) and [migration instructions](INSTALLATION.md#offline-migration). Preserve the old writer until the cutover window, and keep an immutable backup and the old recovery source. Never use empty initialization instead of migration. Verify a manual run and an unattended cycle before retiring any prior credentials. See [rollback](INSTALLATION.md#recovery-and-rollback).
