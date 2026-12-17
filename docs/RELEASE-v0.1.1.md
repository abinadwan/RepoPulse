# RepoPulse v0.1.1 — Single Repository Architecture

Planned Git tag: `v0.1.1` · Package version: `0.1.1` · Status: **Unreleased**

Draft only. The README badge tracks the latest published stable release.

## What changes

The candidate's **RepoPulse** workflow on `main` initializes the installation on demand, collects on demand or daily at 02:23 UTC (`23 2 * * *`), writes approved traffic to `repopulse-state/history.json`, and publishes a separately verified Pages feed. The bilingual dashboard and its exports remain unchanged. No external storage or history key is required. The workflows prefixed **CI —** validate source or synthetic output and do not publish live traffic.

Configure `REPOPULSE_GITHUB_TOKEN` and `REPOPULSE_TARGETS_JSON` in the protected collection environment. Set `REPOPULSE_ENABLED` only after approval. Native job permissions handle state writes and Pages deployment.

In a public repository, Git history is permanent public disclosure; even a private installation must only enable publication-approved targets. `publishFrom` must exclude all dates not independently approved for public disclosure. Current visibility is not historical consent. The JSON history limit is 48 MiB; the separate public feed limit is 16 MiB. Monitor growth and plan annual shards before reaching the limit; no automatic truncation or sharding is implemented.

## Migration, cutover and rollback

1. For fresh installations only, initialize empty history once. For upgrades, follow [offline migration](INSTALLATION.md#offline-migration) instead.
2. At an authorized cutover, pause existing writers and deployments, verify backups, and compare the approved public records through the offline dry run and explicit create-only apply. Keep all excluded data and the source repository untouched. Never copy private Git history.
3. Verify a manual run and the next unattended cycle before seeking approval to retire obsolete credentials.
4. On failure, pause writers, preserve the current revisions and reconcile any newer observations before restoring one compatible writer. Do not overwrite or reinitialize history. Stop Pages separately if previously published content must be taken offline.

## Proposed repository metadata (not applied)

**Description:** Retain GitHub views and clones beyond 14 days with approved public JSON history, GitHub Actions and a bilingual GitHub Pages dashboard in one repository.

**Topics:** `github-traffic`, `github-actions`, `github-pages`, `repository-analytics`, `dashboard`, `javascript`, `nodejs`, `data-visualization`, `self-hosted`

**Website:** [https://abinadwan.github.io/RepoPulse/](https://abinadwan.github.io/RepoPulse/). The Pages API reports this URL, and it returned HTTP 200 during the candidate review. This verifies the existing site, not deployment of this candidate.

**Social preview:** Reuse [the existing 1280 × 640 PNG](images/social-preview.png). It shows the RepoPulse brand and an illustrative chart without repository labels or traffic counts. Review GitHub's preview before saving.

## Owner checklist

- [ ] Review the exact candidate revision and its independent review and CI evidence before separately approving any integration into `main`.
- [ ] Review the proposed description, topics, website and social preview. Approve repository settings changes separately from the code and release.
- [ ] Approve each public target, numeric ID, historical date range and the exact records eligible for permanent Git disclosure. Verify environment restrictions, state protections, backups and the dry run before approving migration apply and live enablement.
- [ ] Verify both a manual live run and an unattended collection and deployment from the new workflow before approving retirement of legacy credentials. Keep recovery material protected.
- [ ] Approve the exact release revision and notes before separately authorizing tagging and publication. Integration, metadata changes and cutover do not authorize either release operation.
