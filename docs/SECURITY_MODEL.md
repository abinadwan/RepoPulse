# Security model

Treat GitHub responses and dashboard feeds as untrusted input. The dashboard has no file import control. Credentials exist only in the Node process environment or private Actions Secrets; never export them to the dashboard. Selected-target credentials are read-only per API contract. The separate workflow token may write only the private persistence repository. Use explicit job permissions, SHA-pinned verified actions, isolate CI from collection, and do not expose collection secrets to pull requests. Private runner preflight rejects identical credential values before contacting storage. Distinct values do not establish effective grants; verify repository scope and permissions out of band. Document expiry, revocation and rotation; verify the replacement privately before revoking the old credential where possible. Use a fresh operator-controlled history directory and trusted ancestors, inaccessible to untrusted writers; the storage adapter assumes that boundary when saving runner-local history.

```mermaid
flowchart LR
  Net[Untrusted upstream JSON] --> API[Network and schema checks]
  API --> Private[Private validated store]
  Private -->|Repository and batch approval| Projection[Allowlisted public projection]
  Projection --> Candidate[Separate candidate feed only]
  Synthetic[Pinned synthetic fixture] --> Public[Static Pages build]
  Public --> UI[Same-origin feed and text-only rendering]
```

Threat controls: exact API origin and validated redirect/pagination paths; explicit request budgets; project-owned file roots and filenames; no deriving filesystem paths from remote strings; bounded input size/depth/array length; reject unsupported schemas; copy only approved fields using safe maps; no raw API bodies/errors in logs. Render untrusted text with DOM text APIs, never as HTML or href. CSV currently emits only canonical dates, nonnegative integer counts and empty cells. Before adding any text columns, introduce a CSV encoder that quotes delimiters and neutralizes formula triggers, including leading whitespace/control characters. Before writing/importing/exporting, reduce referrers to public-looking host labels and popular content to allowlisted repository-relative path shapes; drop URL query, fragment and userinfo, and omit free-form page titles. Bound release/asset names and reject obvious credential-like text; names and paths can still contain sensitive information, so keep them private. Private Git history retains prior versions; treat leaked credentials as compromised even after removing a value. No private analytics uploads, raw history in public artifacts, or private browser telemetry. Pages must be treated as public: publish only synthetic fixtures or an explicitly approved projection for an exact repository and batch, containing only approved display labels and daily view and clone totals. Build into an isolated output directory from an allowlist; never copy the private store or credential files. Public-package tests verify provenance and projected fields; a claimed synthetic flag alone is not proof. Document that download/export and browser extensions are outside dashboard containment.

## Provenance and release checks

- The root `LICENSE` covers project source and documentation; preserve its MIT notice in source distributions. `package.json` declares no runtime or development dependencies. The dashboard uses browser-native APIs and the Pages build uses Node built-ins; do not add external scripts, assets or package dependencies without reviewing their source and redistribution terms.
- GitHub Actions are workflow dependencies, not vendored application files. The current [checkout pin](https://github.com/actions/checkout/blob/11bd71901bbe5b1630ceea73d27597364c9af683/LICENSE) and [setup-node pin](https://github.com/actions/setup-node/blob/49933ea5288caeca8642d1e84afbd3f7d6820020/LICENSE) both carry upstream MIT notices. Review upstream source, license and exact commit whenever introducing or changing a pin. Keep checkout credentials out of the working tree and do not pass collection secrets to CI or Pages builds.
- Before release, inspect the exact package inventory and reachable Git metadata separately. A clean package does not make private author metadata or older Git objects safe to publish. An allowlisted file path or a checksum alone does not establish that its contents are safe to publish.

## Recovery

Failure recovery: leave validated history unchanged if the write fails. Preserve last-good samples when individual endpoints fail. Do not automatically restore a backup over unexplained corruption: identify revision and writer state, validate the selected prior copy, and require operator-confirmed restoration. Keep actual tokens, identities and historical datasets outside reusable source and release artifacts.
