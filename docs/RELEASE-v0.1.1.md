# RepoPulse v0.1.1 — Single Repository Architecture

Planned Git tag: `v0.1.1` · Package version: `0.1.1` · Status: **Unreleased**

Draft only. The README badge tracks the latest published stable release.

## What changes

One workflow on `main` initializes the installation, collects daily or on demand, writes approved traffic to `repopulse-state/history.json`, and publishes a separately verified Pages feed. The bilingual dashboard and its exports remain unchanged. No external storage or history key is required.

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
