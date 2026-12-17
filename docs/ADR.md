# Architecture decision record

DEC-01 through DEC-12 were accepted for foundation planning. New material decisions need a rationale, alternatives, consequences, and owner approval before affected implementation.

| ID | Decision | Rationale and consequence |
| --- | --- | --- |
| DEC-01 | Vanilla JavaScript and Node.js LTS | Native Fetch and test runner avoid framework/runtime dependencies. |
| DEC-02 | Single-file HTML interface | Simple local distribution; application CSS and JS are inline, and JSON remains separate. |
| DEC-03 | JSON history | Portable, inspectable records; schema and write coordination are required. |
| DEC-04 | Arabic and English, RTL and LTR | Both directions require explicit UI verification. |
| DEC-05 | No runtime CDN | Offline use and fewer third-party requests; use native assets and SVG or Canvas. |
| DEC-06 | GitHub Template compatibility | Each consumer owns an independent instance. |
| DEC-07 | Separate public source and private data | Separate repositories are superseded for v0.1.1. Keep private inputs out of Git and approved public state off the source branch. |
| DEC-08 | MIT | Preserve the original repository license verbatim. |
| DEC-09 | SemVer 2.0.0 | Compatibility is reported through version changes; see [versioning](VERSIONING.md). |
| DEC-10 | Zero-footprint monitoring | Use read-only target APIs; no target-side files, workflows or settings. |
| DEC-11 | Protect the integration branch before public release | `main` is now the sole integration branch. Verify protection; this ADR does not authorize changing remote settings. |
| DEC-12 | DevOrch lifecycle | Use evidence-based phase gates, recovery checkpoints, and independent review where required. |

## P01 decisions — accepted with limitations at `738537bb5d5b04b1f44e9cc28e7e15a539f75dfa`

Historical scope: the v0.1.1 candidate below supersedes ADR-01 through ADR-03 for live operation. The private v1 model is only for offline compatibility. The old exact-batch policy does not govern scheduled v2 publication.

- ADR-01: A single private JSON dataset with one writer and a validated recovery copy rather than per-repository shards. This minimizes v1 operational complexity and supports a whole-dataset replace; large datasets and cross-platform crash behavior are risks that must be tested.
- ADR-02 (amended by owner): GitHub Pages hosts the static dashboard and its same-origin JSON feed. Treat Pages as public. A deployment may include synthetic data or an explicitly approved public projection of real data; private JSON import is optional and is not the primary operating path. Each real publication requires approval for the repository and exact batch. The public allowlist is an approved display label and dated daily view and clone totals; no other source fields are implicitly approved. GitHub Actions collects, aggregates and builds without an external service. Raw history stays in private persistence, and actual deployment remains disabled pending separate owner authorization.
- ADR-03: Selected-repository read-only credentials separate from the private persistence token. Enable only the metrics the credential can read; no fallback to broad tokens. A token without traffic permission cannot satisfy the traffic acceptance criterion.
- ADR-04: The [official Node.js Release schedule](https://raw.githubusercontent.com/nodejs/Release/main/schedule.json) places Node 26 Lithium in LTS from 2026-10-28, the newest LTS series as of 2026-12-09. The [official distribution index](https://nodejs.org/dist/index.json) lists v26.14.0 as the latest Lithium release on that date. Prefer a current patched 26.x LTS build for implementation verification, superseding the preliminary 24.x recommendation if accepted. Local v26.10.0 does not report LTS; verify `process.release.lts` on the actual selected build. No installation is authorized. **Amended for P02:** the owner adopted Node.js 24 and 26 LTS, with configured patch floors 24.21.0 and 26.14.0 respectively. Use existing bundled 24.21.0 for local development; plan CI for both lines. At P02, actual 26 LTS execution was NOT RUN. See the [changelog](../CHANGELOG.md) for subsequent runtime verification. The unsigned/unverified download route remains closed.

## Live public traffic delivery — v0.1.1 candidate

**Decision: public traffic only (Option B).** One opt-in [RepoPulse workflow](../.github/workflows/live-pages.yml) on `main` replaces cross-repository transfer and dispatch. Use two environment secrets: target approvals and a fine-grained PAT with Metadata and Administration read access. The installation's native token writes `history.json` (up to 48 MiB) to `repopulse-state`.

**Why:** A second repository adds coordination and credentials. Encrypting a full private archive in the installation would require a key, independent backup and rotation procedures. Instead, remove private data from the live model altogether. Keep the original private dataset as a separate recovery source; never copy it into the installation's Git history. Migration projects only approved traffic. Historical collector verification is not evidence for this candidate.

**Consequence:** Writing Git objects is itself publication, even if Pages never deploys. Before any write, verify the target's public visibility, numeric ID and label. Approve permanent disclosure of those fields, daily views and clones, daily uniques, states and observation dates from each inclusive `publishFrom` date. Apply the same rules to imports. Earlier commits may remain accessible after exclusion or a visibility change. Recheck public identity before deploying the narrower v2 feed. This decision does not authorize cutover or publication. See [installation and migration](INSTALLATION.md).
