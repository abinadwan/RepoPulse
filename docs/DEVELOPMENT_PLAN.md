# Development plan

Move through the gates in order unless a documented dependency allows an independent task. Use focused branches from `main` and target `main`; verify candidate and owner authorization before any operation affecting integration or release.

For v0.1.1, use the [current acceptance matrix](ACCEPTANCE_CRITERIA.md) to verify the traffic-only workflow and the approved migration subset. Preserve the original collector evidence as history; it does not replace candidate verification or authorize a live migration, cutover or publication.

| Task | Depends on | Scope and checkpoint |
| --- | --- | --- |
| P00-01 | Workspace approval | Local clone, verify exact baseline and preserve original history and license. |
| P00-02 | P00-01 | Create local branches and project documentation; no executable behavior. |
| P00-03 | P00-02 | Audit changed scope, history and tracked artifacts; commit and capture evidence. Stop for owner acceptance. |
| P01 | P00 acceptance | Architecture, schema, metrics catalog, permissions contract, UTC/aggregation rules, failure semantics, retention and concurrency design. |
| P02 | P01 | Collector ports and API adapter; fixtures precede implementation, with authorized live verification deferred until credentials are configured securely. |
| P03 | P02 | Persistence, validation, migration and aggregation with failure/replay and concurrent-write tests. |
| P04 | P03 and visual approval | Single-file interface and local synthetic demo; verify bidi, comparison, themes, data states and exports. |
| P05 | P04 | Synthetic CI, opt-in traffic collection and Pages workflow, public state branch, pre-write disclosure checks, secret handling and failure visibility. |
| P06 | P05 | Threat model, provenance, data boundaries, credential and privacy verification. |
| P07 | P06 | Verify supported runtimes, platforms, browsers and independent review. |
| P08 | P07 | Installation, configuration, upgrade, troubleshooting and template guides. |
| P09 | P08 | Rehearse candidate packaging, verify hashes and all mandatory release evidence. |
| P10 | P09 and explicit operation authorization | Integration and public distribution only once all publication gates pass. |

P01 defines the collector, storage and dashboard interfaces and the privacy boundary before selecting storage layouts. Document the live endpoints separately from the legacy API reference. Keep the [architecture](ARCHITECTURE.md), [data model](DATA_MODEL.md) and [security model](SECURITY_MODEL.md) aligned. Resolve open questions about endpoint behavior before opening P02. Do not request credentials in chat.
