# Architecture

The [RepoPulse workflow](../.github/workflows/live-pages.yml) runs from `main` in the installation repository. `REPOPULSE_ENABLED=true` enables manual runs and the daily 02:23 UTC schedule. The workflow uses the `github-pages` concurrency group with `cancel-in-progress: false` to serialize collection through deployment.

```mermaid
flowchart LR
  T[GitHub REST API] -->|Read only| C[Collect and merge]
  C <-->|Restore and save| H[(Encrypted repopulse-state)]
  C --> P[Select approved public traffic]
  P --> A[Static Pages artifact]
  A --> D[Recheck and deploy]
  D --> B[Dashboard and exports]
```

## Collection and storage

Manual `initialize` creates empty encrypted state only. Manual or scheduled `collect` requires existing state. The `repopulse` job environment holds the [target approvals, history key and read-only PAT](CONFIGURATION.md). The job uses its `GITHUB_TOKEN` with `contents: write` for state storage, never as a collection credential.

The [collector](../src/github/collector.mjs) checks pinned repository IDs around bounded GitHub REST reads. It normalizes repository metrics, views, clones, referrers, paths and releases with asset observations. The [history merge](../src/history/history.mjs) keys repositories by stable ID and series by UTC day. Failed observations do not replace better samples. Encrypted history retains all normalized series, including nonpublic targets and pre-cutoff dates, subject to validation and the 16 MiB history limit.

The [state store](../src/automation/state.mjs) checks the installation identity and reads a pinned commit from `repopulse-state`. Its tree contains only `history.enc`. Before saving, the store verifies the current revision and checks retention of existing observations and asset evidence. An unchanged snapshot needs no commit. Changed snapshots advance the branch without a force update. A conflict requires a fresh restore, not an overwrite. Check the saved revision even if later stages fail.

## Publication

The live projection uses authenticated GitHub metadata to check the configured slug, pinned ID and current visibility. Only enabled, verified public repositories qualify. Private and internal repositories stay out of the feed. A missing or inaccessible enabled target prevents a successful run. Each target's `publishFrom` date is inclusive. The feed covers at most 3,660 UTC days ending on the update date.

The [live feed schema](../src/history/live-feed-schema.mjs) allows a feed timestamp, public repository labels, UTC dates, daily views and clones, corresponding daily unique counts and observation states. Partial and missing values are not zero. The Pages artifact contains only `index.html`, `feed.json` and `LICENSE`.

After any `github-pages` approval, deployment checks the installation's `main` and state SHAs, freshness and current public identities via authenticated GitHub metadata. It uses native `contents: read`, `pages: write` and `id-token: write` permissions without the PAT, key or configuration. Failure can leave the last site online.

The [dashboard](../dashboard/index.html) fetches same-origin `./feed.json` without credentials and filters, compares and exports in the browser. The [local preview](../README.md#quick-start) and synthetic CI use a pinned fixture, not live secrets or state. CI does not deploy. See [analytics rules](ANALYTICS_RULES.md) and the [security model](SECURITY_MODEL.md).
