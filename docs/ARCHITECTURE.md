# Architecture proposal

Node.js CLI owns authentication, API access and writes. The dashboard is one HTML file with embedded CSS and Vanilla JS, native SVG and accessible tables. JSON is the interchange contract. No runtime CDN, hosted analytics service, or framework.

```mermaid
flowchart LR
  subgraph Private[Private instance trust boundary]
    S[Selected-repository secret] --> C[Collector CLI]
    A[Actions or local operator] --> C
    C --> V[Projection and validation]
    V --> H[Private JSON history]
    H --> I[Local JSON import]
    I --> D[Private dashboard]
  end
  C -->|GET only| G[GitHub REST API]
  subgraph Public[Public source and demo]
    F[Synthetic fixture] --> U[Public demo dashboard]
  end
```

Components: GitHub client handles fixed-origin transport, credentials, pagination and retry; collector resolves identity and independently stages each series; validator consumes untrusted JSON and allowlists normalized fields; storage loads, merges and replaces the private dataset; analytics supplies UTC buckets and comparison semantics; dashboard renders or exports the sanitized view. The CLI and dashboard enforce equivalent schema rules via shared fixtures; the standalone HTML must not require JS module files. Defer the exact source organization and any build step until justified.

```mermaid
flowchart TD
  Start[Run and acquire lock] --> Load[Load and validate existing history]
  Load --> Resolve[Resolve configured stable identities]
  Resolve --> Collect[Fetch and validate series independently]
  Collect --> Merge[Merge valid observations and operation health]
  Merge --> Save[Validate and atomically replace]
  Save --> Report[Report full or partial status and release lock]
  Load -->|Invalid input| Stop[Stop without writing]
  Save -->|Write failure| Stop
  Stop --> Recover[Operator inspects and restores validated prior copy]
```

Private persistence proposal: one logical writer, exclusive lock for local collection/migration, same-directory temp file, explicit close and flush before replace, validated recovery copy, and stale-lock recovery only after an operator verifies no live writer. Never remove the prior destination to retry a failed replace. Windows/Linux behavior must be proven; do not promise crash durability across filesystems. Actions adds one concurrency group and optimistic Git update in a separate private instance: no force push; reject stale remote state, reload and recompute on a fresh baseline. Race, cancellation, branch policy and dropped scheduled runs are release test cases. Separate workflow `GITHUB_TOKEN` for private persistence from API read credentials. CI uses synthetic data; manual collection and daily cron use the same entry point.

GitHub Pages serves the static dashboard and a same-origin JSON feed. Development uses synthetic data; a real feed is an explicitly approved projection, not a copy of private history. Treat every Pages artifact as public. For each approved repository and exact batch, project only the approved display label and dated daily view and clone totals. Exclude repository identifiers, paths, referrers, release and asset data, raw history, and credentials. GitHub Actions builds the projection from privately persisted history using separate credentials; deployment remains disabled until separately authorized. Local JSON import is optional, not the primary operating path. Provide English/Arabic, explicit RTL/LTR, system/light/dark, keyboard-accessible date and repository controls, distinct missing/partial states, and accessible chart alternatives across screen widths. Public distribution never bundles private records; demo and private paths must be verified separately. Template installation supplies placeholder config, token setup instructions and a no-credential demo; keep real data in a separate private instance and do not assume Pages is private.
