# Security model

Trust boundaries: GitHub responses and browser imports are hostile input. Credentials exist only in the Node process environment or private Actions Secrets; never export them to the dashboard. Selected-target credentials are read-only per API contract. The separate workflow token may write only the private persistence repository. Use explicit job permissions, SHA-pinned verified actions, isolate CI from collection, and do not expose collection secrets to pull requests. Document expiry, revocation and rotation; verify the replacement privately before revoking the old credential where possible.

```mermaid
flowchart LR
  Net[Untrusted upstream JSON] --> API[Network and schema checks]
  API --> Private[Private validated store]
  File[Untrusted local import] --> UI[Bounded parser and text-only rendering]
  Private -->|Explicit local import| UI
  Synthetic[Synthetic allowlisted fixture] --> Public[Public demo artifact]
```

Threat controls: exact API origin and validated redirect/pagination paths; explicit request budgets; project-owned file roots and filenames; no deriving filesystem paths from remote strings; bounded input size/depth/array length; reject unsupported schemas; copy only approved fields using safe maps; no raw API bodies/errors in logs. Render untrusted text with DOM text APIs, never as HTML or href. CSV must quote delimiters and neutralize formula triggers, including leading whitespace/control characters. Before writing/importing/exporting, reduce referrers to public-looking host labels and popular content to allowlisted repository-relative path shapes; drop URL query, fragment and userinfo, and omit free-form page titles. Bound release/asset names and reject obvious credential-like text; names and paths can still contain sensitive information, so keep them private. Private Git history retains prior versions; treat leaked credentials as compromised even after removing a value. No private analytics uploads, raw history in public artifacts, or private browser telemetry. Pages must be treated as public: publish only synthetic fixtures or an explicitly approved projection for an exact repository and batch, containing only approved display labels and daily view and clone totals. Build into an isolated output directory from an allowlist; never copy the private store or credential files. Public-package tests verify provenance and projected fields; a claimed synthetic flag alone is not proof. Document that download/export and browser extensions are outside dashboard containment.

Failure recovery: leave validated history unchanged if the write fails. Preserve last-good samples when individual endpoints fail. Do not automatically restore a backup over unexplained corruption: identify revision and writer state, validate the selected prior copy, and require operator-confirmed restoration. Keep actual tokens, identities and historical datasets outside reusable source and release artifacts.
