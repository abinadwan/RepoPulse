# Security model

RepoPulse assumes trusted maintainers, reviewed code on `main`, trusted runners and GitHub's enforcement of repository, environment and token permissions. **Treat the Pages artifact and the entire site as public**, even if the installation repository is private. A dashboard filter is not access control.

## Who can do what

| Boundary | Authority |
| --- | --- |
| Collection in `repopulse` | One fine-grained read-only PAT for GET requests to monitored repositories. The installation's `GITHUB_TOKEN` has `contents: write` for encrypted storage. The history key and target configuration are available here. |
| Deployment in `github-pages` | Native `contents: read`, `pages: write` and `id-token: write` for verification and Pages deployment. No target PAT, configuration or history key. |
| Pull requests, synthetic CI and local preview | Synthetic data only. No live secrets, state writes or deployment. |
| Browser | Same-origin public feed. No GitHub credential or access to decrypted history. |

Restrict both environments to the `main` branch. Verify required checks, reviewers and effective branch protections. Limit write and administrative access to trusted maintainers. A contents grant is **not branch-scoped**. Anyone able to change trusted workflow code could misuse its permissions or disclose decrypted data. Review every workflow, action pin and code change before approval. Never run untrusted pull request code with secrets. Do not rely on log masking for JSON, transformed secrets or API responses.

## Encrypted history

`repopulse-state` has the same visibility as its repository. In a public installation anyone can copy every revision. Commit times, authorship, sizes and update frequency remain visible. The [state store](../src/automation/state.mjs) encrypts private JSON with AES-256-GCM, a fresh random 12-byte nonce and a 16-byte authentication tag. Authentication binds the ciphertext to the installation's numeric repository ID and the parent revision (or root). Pasting an old blob into a different position or repository is not a restore.

Encryption does not protect against a compromised runner, malicious trusted code, key disclosure, branch deletion or a reset to a valid older commit. Block force pushes and deletion. Track the last verified revision independently and keep protected backups of the encrypted branch and its ancestry. Store the 32-byte key separately in a secure vault and test recovery privately. **Losing the only key can make all history unreadable.** Changing the secret alone does not rotate the key. Re-encryption requires a separately reviewed migration; it cannot protect past copies if the old key leaked.

## Disclosure and verification

- Treat upstream JSON and feeds as untrusted. The [GitHub client](../src/github/client.mjs) limits origin, paths, pagination, response sizes and retries. Persist normalized records, not raw responses. Even normalized names, paths, referrers and release data may be sensitive. Keep plaintext, backups, credentials and private diagnostics out of Git, CI, logs, public issues and artifacts.
- The owner approves each target and inclusive `publishFrom` date in [Configuration](CONFIGURATION.md). Verify all eligible dates, including imported records and traffic from before a visibility change. Public visibility today does not establish historical consent. The [live feed](ARCHITECTURE.md#publication) contains only approved public labels, daily traffic and coverage information, not the full history.
- Projection checks authenticated metadata against the configured name, ID and visibility. After any deployment approval, the workflow checks source and state revisions, freshness and authenticated public identities again. These are point-in-time checks, not a lock on visibility. A change between checks or after deployment may go undetected. Review disclosure **before** collection: the artifact can exist before deployment approval.
- A missing or inaccessible enabled target blocks success. Failure, disabling a target or pausing a schedule does not unpublish a prior site. Downloads, caches, previous artifacts and browser extensions are outside the dashboard's control.
- Deployment checks the exact bytes and public identities approved by the collection job, not a later configuration change. Before tightening disclosure, pause new runs, cancel queued and pending deployments, and wait for active jobs to stop. Never retry an old deployment after changing approvals. Use a fresh authorized collection and remove the existing site separately if necessary.

## Rotation and incident response

Review token scopes and expiry regularly. Test an authorized read-only replacement, then revoke obsolete and temporary credentials. For suspected compromise, pause live runs, cancel pending approvals, revoke affected tokens immediately and preserve revisions and redacted evidence privately. If disclosure is possible, take Pages offline separately and review artifact, log and backup access. Treat a leaked key as exposure of all accessible snapshots encrypted with it. Follow [recovery and rollback](INSTALLATION.md#recovery-and-rollback) and [report vulnerabilities privately](../SECURITY.md).
