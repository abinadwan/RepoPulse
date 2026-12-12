# Architecture

The Node.js collector writes private history. The standalone HTML dashboard reads a separate, same-origin JSON feed. The two paths are not connected by the shipped workflows.

```mermaid
flowchart LR
  subgraph Private[Private instance]
    A[Confirmed manual run] --> C[Collector]
    C -->|GET only| G[Tracked repositories]
    C --> V[Validation and merge]
    V --> H[Local history]
    H <-->|Restore and revision-checked save| S[Private storage repository]
  end
  subgraph Demo[Synthetic site]
    F[Pinned synthetic fixture] --> B[Pages build]
    U[HTML dashboard and license] --> B
    B --> D[Static files only]
  end
```

## Collection and persistence

The GitHub client handles fixed-origin requests, pagination and retries. The collector checks pinned repository identities and records separate outcomes for each operation. History validation and merging preserve earlier good data when an operation fails. [Analytics rules](ANALYTICS_RULES.md) describe the private series and the narrower dashboard view.

Local collection and migration acquire `history.lock` exclusively before reading and validating `history.json`. Changed history is validated before replacement. The store writes the prior validated bytes to `history.previous.json` when available, then replaces the primary. Both replacements use a same-directory temporary file, synced and closed before rename. Do not assume crash durability across filesystems. Check for a live writer before recovering a stale lock.

The opt-in [private installation workflow](../.github/workflows/private-installation.yml) runs manually on the private instance's default branch. It restores existing history, collects under the local lock, then saves through the GitHub Contents API using the restored file's blob SHA. On a revision conflict, start a fresh run against the new baseline; there is no force push or automatic merge. An incomplete collection can save valid observations and still exit with status 2.

The workflow has read-only contents permission. `REPOPULSE_GITHUB_TOKEN` reads tracked repositories; a distinct `REPOPULSE_STORAGE_TOKEN` writes to the configured private storage repository. If a development checkout contains `p05-collect.yml`, exclude it from new installations. It checks out a historical revision and does not schedule the current private workflow.

## Dashboard and publication boundary

The [dashboard](../dashboard/index.html) embeds CSS and JavaScript and fetches `./feed.json` without credentials. It renders daily views and clones with observed-day coverage and repository comparison. The dashboard accepts the public-feed schema only. Serve the synthetic demo over HTTP; no CDN or hosted analytics service is required.

The [Pages builder](../src/automation/pages.mjs) checks the synthetic fixture's digest and packages only the HTML, feed and license. CI verifies this build without deploying. Treat every Pages artifact as public.

A separate [v1 projection library](../src/history/public-feed.mjs) binds manual batch approval to the private selection and exact public bytes. The opt-in [v2 exporter](../src/automation/export-live-feed.mjs) verifies current public identities and produces a limited feed from persisted history. The read-only producer artifact and dispatch are checked on the consumer before the production build. See [activation and recovery](INSTALLATION.md#operate-opt-in-live-pages).
