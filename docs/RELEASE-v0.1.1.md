# RepoPulse v0.1.1 — draft release notes

Planned Git tag: `v0.1.1` · Package version: `0.1.1` · Status: **Unreleased**

This is a local draft, not a published release or authorization to tag, deploy or change repository settings. The [README](../README.md) badge follows the latest published stable GitHub Release, not the package version in this checkout.

## What changes

Run RepoPulse in one GitHub repository. The [RepoPulse workflow](../.github/workflows/live-pages.yml) on `main` handles manual initialization, daily or manual collection and GitHub Pages deployment. It uses a read-only target PAT for collection and native Actions job permissions for state writes and deployment. Encrypted history lives on `repopulse-state` in the same repository.

The dashboard still shows daily views, clones, unique counts and observation coverage in English and Arabic. The [local demo](../README.md#quick-start) uses synthetic data and needs no credentials.

## Before enabling live runs

- Follow [Installation](INSTALLATION.md) and [Configuration](CONFIGURATION.md). Restrict changes to `main`, workflows and the `repopulse` environment. Use a fresh, read-only `REPOPULSE_GITHUB_TOKEN` scoped to the monitored repositories, a `REPOPULSE_HISTORY_KEY` containing 32 random bytes encoded as Base64, and a private `REPOPULSE_TARGETS_JSON`.
- Keep a protected backup of the key separate from the encrypted state. Losing the key can make history unrecoverable. A branch in a public repository is public too: encryption protects the history contents, not commit times or file sizes.
- Treat Pages as potentially public even for a private repository. Verify each `expectedId` and approve `publishFrom` only for dates you may disclose. Review imported dates too: public visibility today does not establish that a repository was public in the past. Fresh identity and visibility checks cannot withdraw previously published data.
- For a **new installation with no prior history**, follow the manual `initialize` procedure once, then run `collect` and verify the encrypted revision and published feed. Neither manual nor scheduled collection is a substitute for initialization.

## Migration and rollback

**Existing installations:** this changes the storage format and workflow configuration. Do not enable a second writer or run `initialize` over an existing dataset.

1. Pause all collection and deployment jobs, wait for active runs to finish and keep the new workflow disabled. Record the reviewed code and history revisions privately. Verify a protected backup and the keys needed to restore it.
2. To retain existing observations, follow the [offline migration procedure](INSTALLATION.md) on a trusted machine. Work on a protected copy, verify the source and compare the decrypted result with the original before cutover. Only the verified encrypted state belongs on `repopulse-state`. Never put plaintext history, private configuration or keys in Git, logs, workflow artifacts or Pages. If migration is deferred, leave the original intact and do not point a new writer at it.
3. Check target IDs, publication dates and environment protections before enabling the new workflow. Run one authorized manual collection and inspect the saved revision and public output. Keep old writers disabled. Verify the next unattended collection and deployment before seeking approval to retire obsolete storage, dispatch and cross-repository read credentials.
4. **On failure**, disable further runs and wait for active jobs to finish. Check whether the state advanced even if deployment failed. Preserve the latest encrypted revision and matching key. Never clear, force-overwrite or reinitialize history. Revert code only if it can read the current state. Otherwise keep writers paused and reconcile observations since the backup offline before restoring a single compatible writer. If data was exposed, take Pages offline separately: stopping collection does not unpublish the existing site.

## Proposed repository metadata (not applied)

**Description:** Retain GitHub views and clones beyond 14 days with encrypted history, GitHub Actions and a bilingual GitHub Pages dashboard in one repository.

**Topics:** `github-traffic`, `github-actions`, `github-pages`, `repository-analytics`, `dashboard`, `javascript`, `nodejs`, `data-visualization`, `self-hosted`
