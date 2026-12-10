# Project state

Checkpoint: P00 ACCEPTED WITH LIMITATIONS by the owner at `ce60391865c85455753ee6f445abf55d11eb167c`. A clean local `develop` fast-forwarded from `509c58525046872117f630cd8e3a5375067bbe29` to the accepted revision; `feature/p00-foundation` was retained and `feature/p01-architecture` started from that result. Remote `main` was unchanged. P01 is authorized for local design only; P02 requires owner acceptance.

## Current decision — P02 accepted for development

The owner accepted code candidate `bd3353a59c58b7074420822190ec94858fc25bce` (**ACCEPTED WITH LIMITATIONS**) at evidence checkpoint `796dc2cda3bbdb1b4c7b1cc1c73db9bf759e87fc`. Accepted progress: **3/11 (27.27%)**. The owner-operated read-only run at `2026-12-09T20:01:32.119Z` (PowerShell 7.6.11, Node v24.21.0 LTS, Windows x64) verified repository identity and HTTP 200 for metadata, views, clones, referrers, paths and releases. Assets **NOT RUN** (no asset request observed); overall **INCOMPLETE**, exit 2. This does not establish an asset permission failure.

The owner explicitly deferred the live asset check to mandatory P09 evidence before first release-candidate acceptance: use a separately authorized target with an existing published release and uploaded asset, and verify live HTTP 200 and normalized asset data without recording private values. Supported Node 26 LTS verification remains **NOT RUN** and mandatory in the pre-release runtime matrix. No release or integration operation is implied by development acceptance. P03 uses the approved JSON v1 persistence design after the `develop` integration prerequisite; P04 still requires visual approval.

## Current checkpoint — P05 automation in progress

P04 was accepted at `ee12f58be9bfcaf38b884a85cb62dc5ef6a5aae9` and integrated via PR #3 into `develop` at `207cb0a15cb437de0435d2b1974a3a4b94e454d7`. Owner visual review and Edge interaction checks covered locale direction, themes, matching-range comparison, CSV/JSON payloads, keyboard tooltip navigation, and 320/768/1280 px layouts. Accepted progress: **5/11 (45.45%)**.

P05 adds a synthetic CI workflow, a pinned synthetic Pages build, and a runner-local collection entry point. No live collection has been dispatched and Pages deployment is not configured. The owner selected `abinadwan/RepoPulse-Data` for private persistence. GitHub MCP verified private visibility, repository ID `1491384743`, and configured default branch `main`. The owner authorized one-time initialization of the previously empty repository. `main` now has the empty private v1 history at `047864b341b57b763cf19af6375a8bdc4b3e712d`; the initialized blob was read back through GitHub MCP. The source workflow is manual-only, restricted to the P05 feature ref and an explicit confirmation input; GitHub requires a dispatch workflow on the source repository's default branch before dispatch is available. Configure the separate `REPOPULSE_STORAGE_TOKEN` in the source repository's Actions Secrets using a fine-grained PAT scoped only to `RepoPulse-Data`, with repository Contents read/write and Metadata read. The owner reported configuring both credential secrets. Live use of those credentials still requires separate authorization. Keep collector and storage credentials separate. Hosted synthetic P05 CI passed at `cf313bf4744c729f67be8fe906b7a89f54011c6e` ([run 48563527564](https://github.com/abinadwan/RepoPulse/actions/runs/48563527564), no artifacts). The local persistence orchestration tests cover save-before-status for incomplete runs and failure propagation; the wired GitHub adapter restores a validated blob pinned to a commit and saves using the restored blob SHA. The adapter is verified only with synthetic transport; the initialized history has not yet been restored or updated by the Actions workflow. Manual run [48650243226](https://github.com/abinadwan/RepoPulse/actions/runs/48650243226) failed at CLI preflight: the targets configuration reached the runner empty; both credential variables were masked in the log. Restore, collection and save were not reached. The owner reported that an independent audit confirmed `REPOPULSE_TARGETS_JSON` was absent and that the Repository Secret was subsequently added with the approved v1 targets. The corrected hosted configuration has not yet been exercised. The local diagnostic fix reports fixed stage/error codes. Before any separately authorized retry, update the pinned candidate in the main-branch registration through its own reviewed change. Scheduling remains NOT RUN; Pages is not enabled.

## Historical checkpoint — P04 dashboard candidate

P03 was accepted by the owner at `f27163cce7a6c3670d6388673fe4fca2f2ae6d14` after [synthetic Linux CI](https://github.com/abinadwan/RepoPulse/actions/runs/48555458114) passed without artifacts. PR #2 integrated it into `develop` at `9e618b86c3c18fc67be6dbaf8b3f3b60c25f9d7c`. Accepted progress: **4/11 (36.36%)**.

P04 implements a same-origin static dashboard, public-feed projection bound to source selection and exact bytes, and a synthetic preview. Node 24 on Windows: 59/59 tests passed. Independent targeted re-review cleared the scoped findings. Loopback HTTP returned the HTML and the synthetic feed. Interactive browser acceptance remains **NOT RUN**: the confined Edge launch was denied. P05 has not started. No Pages deployment or real feed publication has been enabled.

## Historical checkpoint — P03 local implementation

P02 integration: private PR #1 merged into `develop` at `e54661ddcee792bd55e536768d6601eb8239b8d0`; the integrated tree matched the feature tip. `feature/p03-storage-aggregation` starts at that merge.

P03 implements the approved JSON v1 store, validated recovery copies, exclusive writer lock, migrations, collector integration, replay-safe upserts, UTC aggregation, and bounded asset observation evidence. Windows x64, Node v24.21.0 LTS: `node --test --test-isolation=none` passed 57 tests, zero failures or skips. Linux filesystem verification is **NOT RUN**: local WSL access was denied and the Docker Desktop Linux engine was unavailable. P03 remains unaccepted and P04 still requires visual approval.

## Historical checkpoint — P02 resumed (2026-12-09, Asia/Riyadh)

Accepted progress remains **2/11 (18.18%)**. P02 local synthetic verification **PASS**; full phase acceptance **BLOCKED**. The resumed work started at `1881a449b3261d33aac088d278d9b55b7d17bb5a` on `feature/p02-metrics-collector`; the local code candidate is `bd3353a59c58b7074420822190ec94858fc25bce` (`fix(collector): enforce response and identity boundaries`). GitHub MCP verified the private repository identity, the baseline feature tip, and unchanged `main` and `develop` before candidate synchronization. Synchronization is subject to separate native dry-run and push approvals; publishing a checkpoint does not constitute acceptance.

- P02 hardens configuration rejection, rate-limit timing and classification, interrupted response handling, UTC rollover, and cross-release attribution. A repository-changing redirect discards the staged release series without following the redirect. Conflicting asset IDs are withheld even when one observation is an open upload.
- Windows x64, bundled Node.js `v24.21.0` (Krypton LTS), no added dependencies: baseline `node --test --test-isolation=none` passed 25/25. The final candidate ran `node --test --test-isolation=none --experimental-test-coverage --test-coverage-include=src/github/*.mjs`: 37 passed, 0 failed, 0 skipped, 0 cancelled, exit 0. Native coverage for the three collector modules: lines 100.00%, branches 89.78%, functions 94.55%. Targeted tests reproduced and then verified the fixes. Synthetic coverage includes all seven endpoints, pagination across multiple pinned targets, malformed and duplicate observations, partial failures, and redacted logging.
- Independent static review and targeted re-reviews verified the redirect, asset attribution, retry timing, and UTC rollover corrections. No remaining material finding in the reviewed scope. Local privacy checks covered fixed-origin read-only requests, no raw response or credential in logs, and a bounded staged-content scan. A slug swap and restoration between metadata checks remains an upstream identity limitation.
- Supported Node.js 26 LTS suite and live endpoint response/access verification: **NOT RUN**. Node 24 is authorized for P02 local testing by ADR-04, not a substitute for either check. The development plan defers live verification until secure credentials are configured; the acceptance matrix still requires observed read-only live results, and no separate P02 acceptance or waiver is recorded. No live collection is authorized in this session.
- Next: verify feature-branch synchronization through MCP if the native operations are approved. Then obtain operation-specific authorization for the required live check and owner acceptance of the exact candidate. Do not start P03 (persistence, migration, and aggregation) before P02's prerequisite is satisfied and its `develop`-based workflow is available. P04 also requires visual approval; P05 requires P04. No integration or release is authorized.

The remaining sections are historical checkpoints retained as project evidence.

## Observed environment and actions

- DSH desktop package 0.2.2-rc.5, DevOrch 0.2.0, PowerShell 7.6.10, Git for Windows 2.51.0 and GitHub CLI 2.95.0. Exact DevOrch skills loaded for discovery, orchestration, planning, execution, debugging, and verification. Native PowerShell ran in the authorized workspace.
- GitHub MCP account lookup passed but private branch listing returned 404. GitHub CLI read confirmed private visibility, default main, baseline, MIT classification, and no remote develop. Main was reported unprotected. No remote changes were made.
- Default Git HTTPS clone failed in Schannel. With verified TLS using OpenSSL, sandboxed Git shell could not create its signal pipe for the credential helper. A one-shot approved retry with the existing GitHub CLI credential helper cloned successfully without disabling TLS verification or persisting a credential setting.
- P00-01: local repository root and exact baseline verified; both requested branches created. The enclosing home-directory Git repository is outside project scope.
- Node v26.10.0 executed but did not report an LTS designation; no LTS runtime was verified. Recommend patched Node.js 24 LTS. No installs or system changes.
- Executable product tests, live collection, browser checks, GitHub Actions and independent code review: NOT RUN. No product code in P00. Review support and live permissions remain future gates.

## P02 runtime amendment

The owner superseded the Node 26-only requirement and halted the download. Runtime suitability PASS: DSH workspace-dependencies tool resolves the installed bundled Node executable (`dsh-primary-runtime/dependencies/node/bin/node.exe`); direct invocation reported v24.21.0 Krypton, win32 x64, matching executable path and project working directory. Native `node:test` and native Fetch passed a local synthetic smoke test. This is not independent binary provenance attestation. Node 26 LTS and live GitHub collection are NOT RUN. The standard test runner spawn is denied in this sandbox; `--test-isolation=none` uses the native runner without spawning. Initial transport tests failed before implementation and then passed (3/3). Eleven synthetic private paths were ignored and seven intended public paths remained visible.

## P02 local candidate evidence

Code candidate `e34a75076cc0dcb15152076ce4dab358a4fb130b`: 25 synthetic tests passed (Node v24.21.0, `node --test --test-isolation=none`). Independent static review and targeted re-reviews covered redirect pinning, conflicting asset ownership, interrupted response streams, Link parsing, request-cap recovery and bare HTTP 429 handling; the final targeted review confirmed resolution of the last reported conflict. The checkpoint after that candidate changes documentation only. Live verification and Node 26 execution remain NOT RUN. Do not integrate or start P03 before owner acceptance. P03 will implement atomic replacement, writer protection, interruption/recovery, idempotence, asset discontinuities, growth limits, migration and UTC aggregation; verify filesystem behavior on Windows and Linux.

## GitHub integration closure

**ACCEPTED WITH LIMITATIONS** by the owner. This closes GitHub integration verification only; P00 and P01 remain accepted with limitations, and P02 remains paused. Overall accepted-phase progress: 2/11 (18.18%). Node.js 26 LTS verification and live metrics collection: NOT RUN. The earlier provisioning and authentication notes remain historical evidence.

| Check | Result and evidence source |
| --- | --- |
| GitHub MCP discovery and read access | PASS — 17 tools in the reported prior configuration; 47 in the current active loader inventory. MCP independently confirmed authenticated account `abinadwan`, private repository `abinadwan/RepoPulse`, stable ID `1489047638`, and readable remote refs. |
| MCP test branch creation and cleanup | PASS — a previously authorized MCP call created `test/dsh-mcp-write-verification` at the existing `main` SHA without creating a commit. The owner reported manually deleting the branch; independent MCP readback confirmed it is absent. |
| Native Git transport inside DSH | BLOCKED — the previous Schannel probe failed at `AcquireCredentialsHandle`; the scoped OpenSSL probe failed at the Windows signal pipe before Git could obtain a username. Not retried during closure. |
| Owner-managed PowerShell Git transport | PASS — owner evidence, outside DSH. |
| Atomic Dry Run | PASS — owner evidence. |
| Atomic Git Push | PASS — owner evidence; remote readback does not independently establish atomic execution. |
| Post-Push Verification | PASS — independent MCP readback matched the original nine outgoing commit SHAs and their local parent chain. Closure readback confirmed exactly the three refs below. |
| Token scope and effective branch protection | Token scope UNKNOWN. Effective branch protection UNVERIFIED: MCP reported `protected: false` for the three refs, but effective rulesets were not verified. |

| Remote branch | Verified SHA |
| --- | --- |
| `main` | `509c58525046872117f630cd8e3a5375067bbe29` |
| `develop` | `738537bb5d5b04b1f44e9cc28e7e15a539f75dfa` |
| `feature/p02-metrics-collector` | `acc9c4fe2de65e8e3f3db026060ec9862a90ea3c` |

Before this documentation edit, the local working tree was clean on `feature/p02-metrics-collector` at the verified remote SHA. The approved workflow is DSH for development, testing, documentation and authorized local commits; PowerShell outside DSH for owner-managed native Git pushes; and GitHub MCP for remote verification and explicitly authorized remote operations. No commit, push, merge, settings change, or P02 resumption is authorized by this closure.

## DSH Native Git Integration — ACCEPTED WITH LIMITATIONS

Verified execution environment: DSH Desktop 0.2.2-rc.5 on Windows, `pwsh` 7.6.11, and Git for Windows 2.51.0.windows.1. The default session policy remains `workspace-write` according to the tool contract. Each wider execution was approved for one exact command; no persistent permission was granted.

| Check | Decision and evidence |
| --- | --- |
| GT-01 | PASS — reproduced restricted Schannel `AcquireCredentialsHandle` failure (`SEC_E_NO_CREDENTIALS`, explicitly reported exit 128) and Git shell initialization failure (`signal pipe`, Win32 error 5). Owner evidence showed both operations succeed outside DSH. |
| GT-02 | ACCEPTED WITH LIMITATIONS — the tool contract explicitly prohibits named pipes in restricted Windows execution. Evidence strongly links this restriction to Git shell failure; the underlying Schannel cause remains UNKNOWN. |
| GT-03 | PASS — native per-command approval let the harmless Git shell command complete without output or an error marker. |
| GT-04 / GT-05 | PASS — approved native Git execution and HTTPS read returned `refs/heads/main` at `509c58525046872117f630cd8e3a5375067bbe29`. |
| GT-06 | PASS — the approved push dry run reported the proposed test ref; independent MCP readback confirmed it was not created. |
| GT-07 | PASS WITHIN SCOPE — the approved native push created `test/dsh-native-git-transport` at `3a3a75763c28d93bd7b79cb468d3812de617b24b`. MCP matched all 11 commit SHAs in order against local history, preserving commit identity and ancestry. The commit already existed remotely. |
| GT-08 | PASS — a single approved conditional deletion used an explicit lease on the test ref at its verified SHA. Git reported deletion; independent MCP confirmed absence and exactly three remaining refs. The local HEAD and clean worktree were verified before this documentation edit. |

Successful scoped execution calls did not print explicit numeric exit codes. Success was inferred from completion without a nonzero exit marker and, for remote mutations, independently confirmed by MCP readback. After cleanup, `main` remained at `509c58525046872117f630cd8e3a5375067bbe29`, `develop` at `738537bb5d5b04b1f44e9cc28e7e15a539f75dfa`, and `feature/p02-metrics-collector` at `3a3a75763c28d93bd7b79cb468d3812de617b24b`.

Native Git inside DSH is verified only for the tested, individually approved operations. Uploading new Git objects, writing to protected branches, and transport under the default sandbox remain unverified or blocked by prior evidence. No standing approval follows from this record. P02 remains paused.

## Privacy and next action

Keep actual monitored targets, metrics and credentials in a separate private instance. Do not commit inventories of personal targets to reusable source. Git records authorship separately from file content; contributor metadata must be checked before any transfer or publication. Document any privacy implications without copying addresses into project documents.

P00-03 evidence for foundation commit `83b06c1e471a47e5948149d0337fd3f9ab7e54ba`: the final whitespace check passed after correcting a blank line; all six relative links resolved; the 12-file documentation diff did not change the license; and a bounded scan of tracked content in both reachable revisions found no common credential markers, email addresses, or personal target names. One inherited non-noreply Git authorship field remains in baseline metadata; do not rewrite history or publish it without owner review. New local commits use a GitHub no-reply identity. Automated pattern checks are not proof that arbitrary secrets cannot exist. P01 design references official GitHub REST documentation; permissions, rate limits and traffic cadence were checked without collecting live data. Official Node distribution index reports v26.14.0 Lithium as latest LTS at review; local LTS execution remains blocked. Independent documentation review identified identity, pagination, counter-reset and minimization issues; the revised design requires ID pins and bracket checks, exact release-bound paging, durable observations and reset markers, and minimized persisted fields. Targeted re-review confirmed the final asset-baseline and release-pagination findings were addressed; upstream and runtime behavior were outside review scope. The owner accepted P01 and its ADRs WITH LIMITATIONS at `738537bb5d5b04b1f44e9cc28e7e15a539f75dfa`. Local `develop` fast-forwarded to that exact revision and `feature/p02-metrics-collector` was created from it; prior branches were retained. P02 source work awaits provisioning of the selected runtime. A bundled Node v24.21.0 reports Krypton LTS, but it is not the accepted 26.x target. System Node v26.10.0 does not report LTS. No download, installation, or repository push was performed. P02 runtime gate: official HTTPS availability checks returned 200 for the v26.14.0 Windows x64 ZIP, checksum list and detached signature; the index confirmed Lithium and x64 matched the local runtime architecture. Existing Git for Windows `gpg.exe` and `gpgv.exe` both failed to start in the current sandbox (Win32 error 5 creating a signal pipe); no other verifier was found on PATH. The signature is unverified. No package was downloaded, extracted, or executed. P02 should start with fixture-driven API transport and validation tests, then pagination/retry/identity tests, then the collector orchestration and separately authorized live verification. No push, tag, deployment, release or settings change is authorized.
