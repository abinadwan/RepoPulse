# Project state

## v0.1.4 P04-B development checkpoint — 2026-12-30

[PR #51](https://github.com/abinadwan/RepoPulse/pull/51) carries P04-04 from the P04-03 integration baseline `3f1d4979d2f2a495a32fdff5d414b49b8640a21e`. See [PROGRESS.md](PROGRESS.md) for acceptance and integration evidence. This is development work only; v0.1.3 remains the published stable release. P04-05, P04-01 and P04-02 remain TODO.

## v0.1.4 P04-A local planning and presentation candidate — 2026-12-30

The owner approved the revised **Analytics, Reporting & Installation** scope and order: P04-A health UI (P04-03), P04-B traffic KPI/analytics (P04-04) and reports/export (P04-05), then P04-C fresh install (P04-01) and migration/upgrade (P04-02). The stable v0.1.3 publication and its production/state refs are outside this candidate. Work began from `origin/develop/roadmap-vNext` at `24e0951db6c64ca3c801a34f8656c37cab0d0217` in a separate worktree. A later authenticated `git ls-remote` matched the remote development ref to that exact SHA before PR #50 was pushed. The PR targeted `develop/roadmap-vNext` and its reviewed initial head was `5ee94dc3b99ff47e84d39f50dc6d0737bb3427ba`. The primary worktree's unrelated untracked directories were left untouched.

P04-A changes presentation in `dashboard/index.html` only. Health calculation, public projection, eligibility, thresholds and verification contracts are unchanged. Roadmap and backlog updates preserve historical task IDs and completion evidence. Synthetic verification, screenshots, independent review and hosted CI are separate gates; no production collection, state mutation, settings change, merge or release is implied.

## Published v0.1.3 — 2026-12-27

The latest stable release is [v0.1.3](https://github.com/abinadwan/RepoPulse/releases/tag/v0.1.3), tagged at `be538afa70290c558349f988c84a6ba9136613fe`. P03-02 is DONE after the accepted production run recorded below. The ZIP SHA-256 is `c84ac130ab2ba31c3f0207e991c6311486876999d0c554e70a829491ab1b1216`, and `SHA256SUMS.txt` SHA-256 is `91cd7c90a87cb743dff2e3f805bb155c833cff4769c26c5949f22f25383f1459`. The release assets were downloaded and verified after publication. `develop/roadmap-vNext` was synchronized through PR #47 with identical release-tree content; the publication record itself follows the tag. The production site and feed returned HTTP 200 after publication. Historical success rates remain unknown for the accepted evidence limitation; no production configuration or state was changed for publication.

## v0.1.3 production acceptance and P03-02 closure — 2026-12-27

The owner accepted production `main` `be46d5f198f82885b2531c5b77f58f6cb4553bbe` and approved P03-02 closure and separate v0.1.3 publication. [Run 52144334083](https://github.com/abinadwan/RepoPulse/actions/runs/52144334083), attempt 1, used that exact SHA; collection, dependent deployment and independent publication inspection succeeded. The uploaded feed artifact `17989960997` and served feed were byte-identical (SHA-256 `e477b8b56cd6817928d5e646af8bbb554e467f878e9d1d7f2f210c4c05a718f7`). All eight public approved repository entries and their previously published historical rows were preserved. The attempt-bound internal health and predecessor attestation validated; the predecessor's independently verified served time is `2026-12-27T09:04:20.531Z`. The current feed's `latest` and overall remain Unknown because it is written before its own completion. Historical manual runs without retained attempt-specific mode evidence prevent a trustworthy 30-day denominator, so all three rates remain null under the approved conservative contract. The workflow remains active with `REPOPULSE_ENABLED=true` and unchanged `23 2 * * *` UTC schedule. This closure is not permission to infer numerical rates or modify state. The release tag/URL and asset hashes are to be verified at publication, not guessed in advance.

Historical checkpoints below retain their original candidate-era wording and must not be read as the current release status.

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
