# Security model

**Treat each state commit, feed artifact and Pages deployment as public.** A private installation follows the same rules. Do not use this design if any stored field must remain confidential or if publication permission can depend on future removal.

## Who can do what

| Boundary | Authority |
| --- | --- |
| Collection in `repopulse` | A fine-grained read-only PAT with Metadata and Administration reads the approved targets. The job has the target configuration. Its native `GITHUB_TOKEN` has `contents: write` for installation state. |
| Deployment in `github-pages` | Native `contents: read`, `pages: write` and `id-token: write` for verification and deployment. No target PAT or configuration. |
| Offline migration | Dry run needs no credential. Only `--apply` needs a short-lived token with Metadata read, public identity access and Contents read/write limited to the installation. |
| Pull requests, synthetic CI and local preview | Synthetic data only. No live secrets, state writes or deployment. |
| Browser | Fetches the same-origin public feed without a GitHub credential. Anyone with repository read access can also inspect history directly. |

Restrict both environments to `main`. Verify required checks, reviewers and effective branch rules. Limit write and administrative access to trusted maintainers. A Contents grant is **not branch-scoped**. Review code and pinned actions before approval. Never run untrusted pull request code with secrets. Do not rely on log masking for JSON, transformed secrets or upstream responses.

## Public history

The [state store](../src/automation/state.mjs) writes plain `history.json` to `repopulse-state`. This design needs no encryption key because it excludes confidential material before writing. It cannot make a private archive safe by hiding fields on Pages. Anyone who can read the repository can copy the entire branch and earlier revisions.

- Enabling a target authorizes permanent disclosure of its numeric ID, public name, eligible daily views and clones, daily uniques, coverage states, partial values and observation times. Review the [exact schema](DATA_MODEL.md#public-traffic-history) and [target approval](CONFIGURATION.md#target-approval) first.
- Require the approved name, numeric ID and current public visibility. Check dates individually, especially after a visibility change or transfer. Public visibility today does not prove earlier traffic is safe to publish. Exclude unauthorized dates with `publishFrom` before the first write.
- Keep source snapshots, target configuration, credentials, private labels, raw responses and diagnostics out of Git, CI, artifacts, reports and Pages. The legacy import selects approved traffic only. Never publish the original dataset.
- Block force pushes and deletion. Restrict state writes to trusted actors. Track the last verified revision independently and protect backups. Git object checks and non-force updates guard against corruption and competing writers, not a malicious writer or rollback to an older valid revision.

## Disclosure and verification

The [GitHub client](../src/github/client.mjs) bounds API requests. Treat metadata, traffic and feeds as untrusted. Identity and visibility checks are point-in-time observations, not a lock. Collection can commit state before a later failure; the feed artifact can exist before deployment approval.

After any deployment approval, the workflow verifies the exact feed, freshness, source and state revisions, and public identities. It does not read later changes to the approval secret. Before changing approvals, pause new runs, cancel queued and pending jobs, and wait for active jobs to stop. Use a fresh authorized collection, never a stale deployment retry.

Disabling a target, changing visibility, tightening a cutoff or turning off Pages cannot recall approved records. They remain in history and may exist in caches, downloads or forks. A failed deployment can leave the previous site online.

## Rotation and incident response

Review PAT scope and expiry regularly. Test an authorized read-only replacement and revoke obsolete credentials. For suspected compromise, pause live runs, cancel pending jobs, revoke affected credentials and preserve redacted evidence privately. If unauthorized data was disclosed, take Pages offline separately, restrict access to affected repositories and artifacts, and assess Git revisions and downstream copies. Deleting a file or reverting code does not remove prior exposure. Follow [recovery and rollback](INSTALLATION.md#recovery-and-rollback) and [report vulnerabilities privately](../SECURITY.md).
