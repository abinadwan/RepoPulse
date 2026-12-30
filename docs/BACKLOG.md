# Next-version implementation backlog

Planning and task-status artifact, not a publication record. P00/P01/P02 were integrated into `develop/roadmap-vNext`; v0.1.2 release integration and publication remain gated. The [roadmap](ROADMAP.md) defines planned phases; [PROGRESS.md](PROGRESS.md) records current evidence and [RELEASE_PROCESS.md](RELEASE_PROCESS.md) defines mandatory release gates. Preserve historical v0.1.1 evidence in [PROJECT_STATE.md](PROJECT_STATE.md). Each batch contains one to three related tasks. Do not treat target versions as released versions.

## Task record convention

Every task has **Task ID**, **Priority**, **Target version**, **Scope**, **Dependencies**, **Expected deliverables**, **Acceptance criteria**, **Testing requirements**, **Security considerations**, **Rollback considerations**, and **Completion status**. Allowed completion statuses: `TODO`, `READY`, `IN_PROGRESS`, `BLOCKED`, `REVIEW`, `DONE`. Move status only with recorded evidence. Priorities are relative planning choices (`P0` blocker, `P1` important, `P2` enhancement), not permission to bypass gates. Each batch ends with a reviewable checkpoint; independent review is required for material changes.

## P00 — planning and baseline

### Batch P00-A (1 task)

**P00-01 — Establish vNext planning foundation**
- **Task ID:** P00-01; **Priority:** P0; **Target version:** v0.1.2 planning; **Completion status:** DONE.
- **Scope:** Confirm merged `main` revision, preserve the historical v0.1.1 checkpoint, and draft roadmap, backlog, KPI, visualization, API/data-model, decision and progress documents on the planning branch.
- **Dependencies:** None.
- **Expected deliverables:** Roadmap, backlog and planning progress record with verified branch and baseline SHA.
- **Acceptance criteria:** Main SHA and planning branch are recorded, both documents are internally consistent and P01 remains unimplemented.
- **Testing requirements:** Check documentation links, task IDs, dependencies and file scope; record actual results in progress.
- **Security considerations:** No live secrets, traffic or private imports in evidence.
- **Rollback considerations:** Documentation-only; revert this note without touching live state.

## P01 — self-monitoring

### Batch P01-A (2 tasks)

**P01-01 — Design safe own-repository target**
- **Task ID:** P01-01; **Priority:** P0; **Target version:** v0.1.2; **Completion status:** DONE (PR #26, development integration).
- **Scope:** Define explicit opt-in for the installation repository as a traffic target, reconciling the current exclusion of the writable installation. Separate read-only target collection from authorized state writing; assess traffic contamination caused by dashboard visits or automated verification.
- **Dependencies:** P00-01.
- **Expected deliverables:** Architecture decision, permissions matrix, disclosure contract, contamination assessment and failure model.
- **Acceptance criteria:** Numeric identity and public visibility checked before persistence and deployment; target API access cannot write to the monitored repository; unauthorized write attempts are rejected; no implicit self-target.
- **Testing requirements:** Threat-model review and synthetic permission/identity/visibility/contamination cases before implementation.
- **Security considerations:** Explicit publication approval and narrow token scope; never use installation write credentials as target credentials.
- **Rollback considerations:** Disable own-target opt-in without resetting or silently deleting previously public history; document irreversibility of Git disclosures.

**P01-02 — Implement own-target history and presentation**
- **Task ID:** P01-02; **Priority:** P0; **Target version:** v0.1.2; **Completion status:** DONE (PR #26, development integration).
- **Scope:** Collect views, unique viewers, clones and unique cloners for an explicitly approved own-repository target; retain daily history and support display, date filtering, comparison and CSV/JSON export using established semantics.
- **Dependencies:** P01-01 and owner approval of its design.
- **Expected deliverables:** Target configuration, collector integration, validated history projection, dashboard integration and updated operator instructions.
- **Acceptance criteria:** Own target remains isolated by numeric ID; approved date cutoff and visibility checks apply; daily unique sums are labeled accurately; missing data stays distinct from zero; every presentation/export path honors filters and disclosure bounds.
- **Testing requirements:** Synthetic regression for own/other target isolation, replay, partial traffic, filter, compare and export; independent review before authorized production activation.
- **Security considerations:** Reject unauthorized write routes, secrets in outputs and unapproved public state; test target/read versus state/write credentials separately.
- **Rollback considerations:** Disable collection and presentation safely while retaining valid history and backups; no history reset.

## P02 — reliability

### Batch P02-A (2 tasks)

**P02-01 — Harden collection and replay**
- **Task ID:** P02-01; **Priority:** P0; **Target version:** v0.1.2; **Completion status:** DONE (PR #29, development integration).
- **Scope:** Scheduled/manual runs, backfill, partial failures, retry and rate-limit bounds, artifacts, freshness, coverage, UTC overlap, idempotent replay and per-target errors.
- **Dependencies:** P01-02.
- **Expected deliverables:** Failure fixtures, collector safeguards and diagnostic contract.
- **Acceptance criteria:** A failed endpoint preserves last good observations; replays do not duplicate rows; unknown data is not converted to zero.
- **Testing requirements:** Native synthetic fault-injection and multi-target regression; record retry and failure outcomes.
- **Security considerations:** Redact tokens, private target configuration and API response details.
- **Rollback considerations:** Revert collector changes without rewinding valid history.

**P02-02 — Protect state and recovery**
- **Task ID:** P02-02; **Priority:** P0; **Target version:** v0.1.2; **Completion status:** DONE (PR #30, development integration).
- **Scope:** Validate schema/size before writes, reject concurrent conflicts, preserve backups and rehearse recovery.
- **Dependencies:** P02-01.
- **Expected deliverables:** Concurrency and interrupted-write tests, recovery runbook updates.
- **Acceptance criteria:** No silent lost update, truncation, empty reinitialization or invalid history; rollback preserves newer valid observations.
- **Testing requirements:** Synthetic simultaneous-writer, conflict, size-limit and interrupted-write cases.
- **Security considerations:** Public state contains only approved traffic; backups remain controlled.
- **Rollback considerations:** Pause writers, restore verified state only by documented owner-approved operation.

## P03 — system health

### Batch P03-A (1 task; contract review gate)

**P03-01 — Define health and coverage contracts**
- **Task ID:** P03-01; **Priority:** P1; **Target version:** v0.1.3; **Completion status:** DONE (owner-approved design; independently verified; implementation remains P03-03/P03-02).
- **Scope:** Specify collection/deployment success rates, last successful runs, delay, freshness, coverage, completeness, partial failures and failure diagnostics without conflating workflow success with data completeness. Reconcile selected UTC date-window denominators, per-metric observed-day counts, partial observations and measured zeros with [analytics rules](ANALYTICS_RULES.md) and the existing data contract before selecting a formula. Identify trustworthy signal provenance and publication boundaries.
- **Dependencies:** P02-02.
- **Expected deliverables:** [Approved health/coverage contract](P03-HEALTH-COVERAGE-CONTRACT.md), provenance, limited public disclosure allowlist, 30/48-hour freshness thresholds, rolling 30-day rate eligibility, deterministic synthetic cases and review evidence.
- **Acceptance criteria:** Each signal has source, timestamp, stale/unknown behavior and operator action; no arbitrary uptime or freshness threshold is presented as a fact without owner decision.
- **Testing requirements:** Synthetic state matrix for available, missing, partial, measured zero, stale, absent, failed and unknown signals, including collection success followed by deployment failure; single/multi-day ranges, repository/date filters and empty data.
- **Security considerations:** Health output excludes credentials and private repository details.
- **Rollback considerations:** Disable health presentation without changing collection/history.

### Batch P03-B (1 task; after P03-01 contract review)

**P03-03 — Correct chart coverage accuracy**
- **Task ID:** P03-03; **Priority:** P1; **Target version:** v0.1.3; **Completion status:** DONE (owner-approved development-task closure; PR #32 integrated at `5fb60c033862fdf08f44e67ceca1beb193ce5661`, with subsequent exact-tree automatic CI at `c728b809fd8ad020d33d4dfb765407e3b5500a99`).
- **Scope:** Reproduce the chart note's dated-row count defect, add failing tests, then align chart coverage with the approved per-metric date-window semantics and KPI indicators. Preserve genuine zero, distinguish both-null and partial rows, and use accurate English/Arabic wording without changing exports or historical state.
- **Dependencies:** P03-01 approved semantics and final review; P02-02 and the passed scheduled production acceptance gate. The approved minimal public eligible-start date requires schema/privacy compatibility review.
- **Expected deliverables:** Focused coverage regression, minimal dashboard correction, bilingual labels and documented chart/KPI/export consistency.
- **Acceptance criteria:** Both-null rows never claim a measured day; zero counts as measured; missing metrics stay missing; partial rows report only measured metrics; denominators follow approved UTC window rules. No contradictory chart/KPI claims, state edits or CSV/JSON contract changes.
- **Testing requirements:** Demonstrate the regression failing before the correction and passing afterward; synthetic complete/missing/zero/partial/empty/single- and multi-day data, repository/date filters, EN/AR, desktop/mobile and CSV/JSON compatibility; run applicable full CI checks and independent review.
- **Security considerations:** No public metadata beyond the approved minimal `eligibleStart`; schema/privacy review required; synthetic fixtures only.
- **Rollback considerations:** Revert presentation independently; never rewrite retained observations.

**CI Development Branch Hardening completion (not a new P03 task):** Owner-merged PR #33 at `c728b809fd8ad020d33d4dfb765407e3b5500a99` enables automatic development-branch push verification. The exact merge SHA passed 12/12 hosted jobs: [Node.js run 50647239434](https://github.com/abinadwan/RepoPulse/actions/runs/50647239434), [browser run 50647239471](https://github.com/abinadwan/RepoPulse/actions/runs/50647239471), [Synthetic Pages run 50647239475](https://github.com/abinadwan/RepoPulse/actions/runs/50647239475) and [security audit run 50647239447](https://github.com/abinadwan/RepoPulse/actions/runs/50647239447). This is not retrospective hosted verification of the original PR #32 merge; its immediate post-merge result remains PARTIAL. Manual dispatch of the three newly configured workflows is unverified.

### Batch P03-C (1 task; after P03-03 review)

**P03-02 — Surface operational health**
- **Task ID:** P03-02; **Priority:** P1; **Target version:** v0.1.3; **Completion status:** DONE (owner-approved closure after production acceptance of PR #45, run `52144334083` attempt 1 on `be46d5f198f82885b2531c5b77f58f6cb4553bbe`).
- **Scope:** Add privacy-safe operator and dashboard collection/deployment/pipeline health indicators where approved; surface freshness, coverage, failed and unknown states without implying that workflow success proves data completeness.
- **Dependencies:** P03-01 and P03-03 coverage correction; approved public-health disclosure decision before exposing additional metadata.
- **Expected deliverables:** Indicators, troubleshooting links and automated state tests.
- **Acceptance criteria:** Failed or stale runs are visible; gaps are not reported as measured zero; public UI reveals only approved metadata.
- **Testing requirements:** Synthetic browser and workflow-output checks, accessible status announcements, EN/AR rendering, desktop/mobile layouts, stale and unknown signals and separate collection/deployment failures.
- **Security considerations:** Explicit review before exposing operational metadata through Pages.
- **Rollback considerations:** Revert UI/diagnostics independently of saved traffic.

P03-02 closes the existing health presentation task, after P03-01 contract review and P03-03 coverage correction. The authenticated post-merge collection, dependent Pages deployment, independent served-byte inspection and eight-repository history preservation passed; the public current attempt remains Unknown and a verified predecessor is separately time-qualified. The three 30-day success rates remain unavailable because some historical manual attempts lack retained mode/eligibility evidence. This is the approved fail-closed contract, not a numeric failure or an inferred 100% rate. Release publication remains a separate gate from task closure.

## P04 — Analytics, Reporting & Installation

### Batch P04-A (1 task)

**P04-03 — Operational Health UI/UX Refinement**
- **Task ID:** P04-03; **Priority:** P1; **Target version:** v0.1.4; **Completion status:** DONE (synthetic browser and Node verification, 12/12 initial hosted checks, independent review; final integration evidence in [PROGRESS.md](PROGRESS.md)).
- **Scope:** Redesign the existing operational health presentation using the current design system. Lead with freshness, group the last verified completed operation, show collection/deployment/pipeline states, and distinguish an unverified latest operation from its verified predecessor. Consolidate rate presentation while preserving each rate's meaning.
- **Dependencies:** P03-02 accepted production health contract and P03-03 coverage semantics. No calculation or evidence-contract change is permitted.
- **Expected deliverables:** Responsive EN/AR, RTL/LTR health interface, synthetic state fixtures, before/after screenshots and independent review.
- **Acceptance criteria:** Success, failed, stale, partial, unknown and unavailable states remain distinct; unknown never becomes success; unavailable rates remain unavailable; dates and status labels wrap without horizontal overflow; light/dark/system themes and keyboard/screen-reader structure work.
- **Testing requirements:** Synthetic health matrix including verified predecessor with unverified latest, available/unavailable rates, desktop/tablet/mobile, EN/AR, themes, accessibility and dashboard regression.
- **Security considerations:** Render only validated public health fields as text; do not expose internal evidence or change credentials, state or live collection.
- **Rollback considerations:** Revert the dashboard presentation commit; retain health projection, thresholds, contracts and public history unchanged.

### Batch P04-B (2 tasks; after P04-A review)

**P04-04 — KPI & Analytics Enhancement**
- **Task ID:** P04-04; **Priority:** P1; **Target version:** v0.1.4; **Completion status:** DONE upon verified integration of [PR #51](https://github.com/abinadwan/RepoPulse/pull/51); see [PROGRESS.md](PROGRESS.md) and the PR checks.
- **Scope:** Traffic totals and accurately labeled daily unique sums; equivalent-period growth, daily averages, peaks, repository rankings/comparisons and coverage-aware calculations. Explicit missing, zero, partial and unavailable semantics.
- **Dependencies:** P04-03 review gate and existing traffic/coverage contracts. Do not add collection metrics or reinterpret rolling windows.
- **Expected deliverables:** Bilingual KPI/analytics UI, a pure dashboard calculation module and [documented calculation rules](ANALYTICS_RULES.md#p04-04-dashboard-kpi-contract). Keep primary repository CSV/JSON unchanged.
- **Acceptance criteria:** Every displayed number has a source, date window, unit and coverage. Use an immediately preceding equal-length UTC window; report observed totals and measured-day averages, but require full per-metric coverage for changes and rankings. Zero prior totals permit absolute change only. Consolidated totals include all observed cells; consolidated averages and peaks use fully measured dates only. Show all tied peak dates; no changes or ranking with unknown legacy coverage.
- **Testing requirements:** Synthetic arithmetic oracle, sparse/partial/zero fixtures, EN/AR browser and responsive/accessibility regression.
- **Security considerations:** Use only approved public fields, text-safe rendering and disclosure cutoffs.
- **Rollback considerations:** Remove new presentation/calculation paths without modifying traffic history or existing exports.

**P04-05 — Reports & Export**
- **Task ID:** P04-05; **Priority:** P1; **Target version:** v0.1.4; **Completion status:** TODO.
- **Scope:** Overview, individual repository, comparison and operational health reports for daily, weekly, monthly and custom periods; PDF and Excel export; improve existing CSV/JSON export; print-friendly bilingual output.
- **Dependencies:** P04-04 approved calculations and P04-03 health presentation semantics.
- **Expected deliverables:** Reproducible report views and PDF/Excel/CSV/JSON files with period, units, coverage and provenance labels.
- **Acceptance criteria:** Exported numbers match the filtered screen and approved data; unavailable and partial values stay explicit; EN/AR layout and print output remain legible.
- **Testing requirements:** Synthetic export round trips, date boundaries, formula-injection protection, PDF/Excel structure, print snapshots, accessibility and browser regression.
- **Security considerations:** Never export secrets, private configuration or pre-disclosure records; neutralize spreadsheet formulas and unsafe content.
- **Rollback considerations:** Disable new report/export entry points and revert their code while preserving existing CSV/JSON and public history.

### Batch P04-C (2 tasks; after P04-B review)

**P04-01 — Fresh install rehearsal**
- **Task ID:** P04-01; **Priority:** P1; **Target version:** v0.1.4; **Completion status:** TODO.
- **Scope:** Produce full English and Arabic guides for GitHub Pages/Actions, fine-grained PAT permissions, secrets, variables, environments, REPOPULSE_TARGETS_JSON numeric expectedId, safe examples, initialization, collection, recovery and troubleshooting.
- **Dependencies:** P03-02 and P04-05; update installation screenshots only after the dashboard and reporting interface is accepted.
- **Expected deliverables:** Complete bilingual installation guides, verified screenshots and synthetic rehearsal evidence.
- **Acceptance criteria:** A new operator can distinguish demo, initialization, collection and Pages; default setup does not enable self-monitoring or expose unapproved traffic.
- **Testing requirements:** Follow instructions in a clean synthetic installation; record ambiguities and corrections.
- **Security considerations:** No credentials in examples or test logs.
- **Rollback considerations:** Disable workflow safely without deleting state.

**P04-02 — Migration and upgrade rehearsal**
- **Task ID:** P04-02; **Priority:** P1; **Target version:** v0.1.4; **Completion status:** TODO.
- **Scope:** Document bilingual migration/upgrade, backups, eligible subset import, compatibility, exact replay, recovery and troubleshooting; verify screenshots against the actual interface.
- **Dependencies:** P04-01 and P04-05.
- **Expected deliverables:** Migration/upgrade guide and synthetic evidence.
- **Acceptance criteria:** Existing installations do not reinitialize; import rejects excluded or conflicting records; old recovery source remains intact.
- **Testing requirements:** Synthetic fresh-versus-migrating paths, import replay and rollback preserving newer rows.
- **Security considerations:** Private legacy history never enters public artifacts or logs.
- **Rollback considerations:** Pause writes and restore from immutable backup under separate owner approval.

## P05 — security

### Batch P05-A (2 tasks)

**P05-01 — Audit expanded trust boundary**
- **Task ID:** P05-01; **Priority:** P0; **Target version:** v0.1.5; **Completion status:** TODO.
- **Scope:** Review security, regression, backward compatibility, migration rollback, self-monitoring, state publication, token paths, identity/visibility, XSS, CSV formulas, path safety and action provenance.
- **Dependencies:** P01-02, P02-02, P04-02; v0.1.2 release readiness still requires independent code/security review of its actual release diff, not a claim that P05 is done.
- **Expected deliverables:** Threat model, findings and mitigations.
- **Acceptance criteria:** No unresolved material finding; public projection matches exact owner disclosure.
- **Testing requirements:** Synthetic adversarial fixtures and independent security review.
- **Security considerations:** Never reproduce real secrets or metrics in reports.
- **Rollback considerations:** Disable affected collection or publication before repair; published Git history cannot be recalled.

**P05-02 — Verify security gates**
- **Task ID:** P05-02; **Priority:** P0; **Target version:** v0.1.5; **Completion status:** TODO.
- **Scope:** Recheck security fixes, regression, backward compatibility, migration rollback, distribution inventory and release readiness without authorizing a release.
- **Dependencies:** P05-01.
- **Expected deliverables:** Evidence-linked security sign-off or explicit blockers.
- **Acceptance criteria:** Tests and reviewer recheck pass; production activation is not inferred from fixture evidence.
- **Testing requirements:** Repeat affected suites and inspect package/public outputs for synthetic-only data.
- **Security considerations:** Operation-specific owner authorization remains mandatory.
- **Rollback considerations:** Keep prior safe revision and documented disable procedure.

## Phase 2 — extended collection

### Batch E-A (2 tasks)

**E-01 — Select additional metrics by contract**
- **Task ID:** E-01; **Priority:** P1; **Target version:** post-foundation; **Completion status:** TODO.
- **Scope:** Inventory Stars, Forks, Subscribers, referrers, popular paths and repository metadata endpoints/fields, retention, pagination, rate limits, permissions, privacy and aggregation; do not assume any candidate belongs in the live workflow.
- **Dependencies:** P05-02.
- **Expected deliverables:** Per-metric decision matrix and approved subset.
- **Acceptance criteria:** Each selected metric has exact semantics, disclosure approval and a rejection/deferral reason for unsuitable metrics.
- **Testing requirements:** Contract fixtures and endpoint evidence only with separately authorized read-only access.
- **Security considerations:** Minimize token permissions and public fields.
- **Rollback considerations:** Feature-gate each new metric independently; preserve old schema readers.

**E-02 — Add approved metrics incrementally**
- **Task ID:** E-02; **Priority:** P1; **Target version:** post-foundation; **Completion status:** TODO.
- **Scope:** Implement only owner-selected Stars, Forks, Subscribers, referrers, popular paths and metadata contracts with daily snapshots, growth/rate semantics, validated storage and export.
- **Dependencies:** E-01.
- **Expected deliverables:** Collector, schema versioning, migration and docs per accepted metric.
- **Acceptance criteria:** Existing traffic semantics and valid history survive; exclusions and public date cutoffs hold.
- **Testing requirements:** Synthetic backfill, partial, replay, rate-limit, schema and old-reader compatibility cases.
- **Security considerations:** No automatic widening of credentials or disclosure.
- **Rollback considerations:** Disable metric collection and retain compatible valid history.

## Phase 3 — dashboard v0.3.1–v0.3.7

Each target version is one independently reviewed increment; split its implementation if it grows beyond one small batch. P04-04 advances the traffic-only portions of D-01 (KPI cards) and D-05 (advanced comparisons); P04-05 advances report/export portions. Their IDs and TODO status remain for broader metrics, D-02 time-series, chart/interaction work and independently reviewed quality that v0.1.4 does not deliver. Reconcile specific delivered behavior against these records before starting each D task; do not mark it DONE solely from P04 evidence.

### Batch D-1 (2 tasks)

**D-01 — KPI cards**
- **Task ID:** D-01; **Priority:** P1; **Target version:** v0.3.1; **Completion status:** TODO.
- **Scope:** Present approved KPI totals with units, period, coverage and change context.
- **Dependencies:** P03-02, E-01.
- **Expected deliverables:** KPI cards and semantic descriptions.
- **Acceptance criteria:** Cards match filtered source data, distinguish gaps from zero and label sums of daily uniques accurately.
- **Testing requirements:** Synthetic arithmetic oracle, EN/AR and keyboard browser checks.
- **Security considerations:** Approved public fields and text-safe rendering only.
- **Rollback considerations:** Remove cards without changing history.

**D-02 — Time-series views**
- **Task ID:** D-02; **Priority:** P1; **Target version:** v0.3.2; **Completion status:** TODO.
- **Scope:** Show approved metric trends across inclusive UTC date ranges and multiple coverage states.
- **Dependencies:** D-01.
- **Expected deliverables:** Accessible series visualization and tabular equivalent.
- **Acceptance criteria:** No interpolated gap is presented as measurement; chart, table and export agree.
- **Testing requirements:** Synthetic sparse-date, keyboard and viewport cases.
- **Security considerations:** No third-party runtime assets or unsafe labels.
- **Rollback considerations:** Keep tabular display available.

### Batch D-2 (2 tasks)

**D-03 — Circular breakdowns**
- **Task ID:** D-03; **Priority:** P1; **Target version:** v0.3.3; **Completion status:** TODO.
- **Scope:** Add circular visualizations only for approved categorical metrics with meaningful denominators.
- **Dependencies:** D-02.
- **Expected deliverables:** Accessible breakdown, legend and table.
- **Acceptance criteria:** Slices sum to defined whole; absent/partial categories are explicit and never misleadingly normalized.
- **Testing requirements:** Synthetic zero, partial and rounding cases across supported browsers.
- **Security considerations:** Escape category labels and respect public projection.
- **Rollback considerations:** Retain table fallback.

**D-04 — Activity views**
- **Task ID:** D-04; **Priority:** P1; **Target version:** v0.3.4; **Completion status:** TODO.
- **Scope:** Present date-based activity and coverage without treating API gaps as inactivity.
- **Dependencies:** D-03.
- **Expected deliverables:** Activity visualization and accessible date summary.
- **Acceptance criteria:** Observed zero, missing and unavailable states have distinct appearance and text.
- **Testing requirements:** Sparse-history fixtures, RTL/keyboard/mobile checks.
- **Security considerations:** No private event detail appears in public feed.
- **Rollback considerations:** Revert view without altering observations.

### Batch D-3 (2 tasks)

**D-05 — Advanced analysis views**
- **Task ID:** D-05; **Priority:** P1; **Target version:** v0.3.5; **Completion status:** TODO.
- **Scope:** Add approved comparisons and deeper breakdowns using shared dates, denominators and documented metric semantics.
- **Dependencies:** D-04.
- **Expected deliverables:** Advanced panels with transparent filters and coverage.
- **Acceptance criteria:** Comparisons use equivalent ranges and never imply period-unique users from daily sums.
- **Testing requirements:** Multi-repository synthetic oracle and chart/table/export parity.
- **Security considerations:** No additional disclosure through hidden or downloadable fields.
- **Rollback considerations:** Disable advanced panels independently.

**D-06 — Interactive controls**
- **Task ID:** D-06; **Priority:** P1; **Target version:** v0.3.6; **Completion status:** TODO.
- **Scope:** Refine filters, interactions, drill-down and exports for approved data.
- **Dependencies:** D-05.
- **Expected deliverables:** Accessible controls and interaction tests.
- **Acceptance criteria:** Date, repository and metric selections agree across views and CSV/JSON; keyboard/pointer parity holds.
- **Testing requirements:** Browser interaction matrix and CSV-formula injection fixtures.
- **Security considerations:** Sanitize URL-driven input and spreadsheet cells.
- **Rollback considerations:** Restore prior controls without migrating history.

### Batch D-4 (1 task)

**D-07 — Dashboard quality**
- **Task ID:** D-07; **Priority:** P1; **Target version:** v0.3.7; **Completion status:** TODO.
- **Scope:** Verify accessibility, EN/AR bidi, system/light/dark themes, responsive behavior, performance and compatibility of the single-file dashboard.
- **Dependencies:** D-06.
- **Expected deliverables:** Quality matrix, reproducible large-fixture findings and targeted fixes.
- **Acceptance criteria:** Supported browser flows and owner-approved performance budgets pass; no unapproved runtime dependency.
- **Testing requirements:** Synthetic cross-browser, viewport, keyboard and export regression.
- **Security considerations:** No remote telemetry or unapproved data access.
- **Rollback considerations:** Revert scoped UI optimization without state changes.
## Phase 4 — v0.4 development analytics

### Batch V-A (2 tasks)

**V-01 — Specify development metric contracts**
- **Task ID:** V-01; **Priority:** P1; **Target version:** v0.4; **Completion status:** TODO.
- **Scope:** Evaluate commits, contributors, issues, pull requests and languages, including API limits, attribution, history granularity, coverage and permission needs.
- **Dependencies:** D-07.
- **Expected deliverables:** Endpoint/field matrix, disclosure decision and schema proposal.
- **Acceptance criteria:** Each selected metric has an exact definition, missing/unavailable semantics and authorized publication boundary.
- **Testing requirements:** Synthetic contract and edge-case fixtures; authorized read-only endpoint verification separately.
- **Security considerations:** No implicit permission expansion or private contributor disclosure.
- **Rollback considerations:** Defer individual metrics independently.

**V-02 — Implement approved development analytics**
- **Task ID:** V-02; **Priority:** P1; **Target version:** v0.4; **Completion status:** TODO.
- **Scope:** Add selected commits, contributors, issues, pull requests and languages incrementally, retaining existing traffic behavior.
- **Dependencies:** V-01.
- **Expected deliverables:** Collector, validated schema, dashboard and documentation for approved metrics.
- **Acceptance criteria:** Provenance and units are clear; existing history and filters remain compatible.
- **Testing requirements:** Synthetic pagination, changes, partial failures, replay, UI and export regression.
- **Security considerations:** Scope tokens minimally and validate public projection.
- **Rollback considerations:** Disable new metrics without resetting traffic history.

## Phase 5 — v0.5 release analytics

### Batch R-A (2 tasks)

**R-01 — Specify release and asset semantics**
- **Task ID:** R-01; **Priority:** P1; **Target version:** v0.5; **Completion status:** TODO.
- **Scope:** Define release and release-asset identity, pagination, publication dates and download snapshot/delta semantics.
- **Dependencies:** V-02.
- **Expected deliverables:** API contract, aggregation rules and privacy approval decision.
- **Acceptance criteria:** Overlapping snapshots cannot inflate totals; omitted or decreasing asset counters have explicit treatment.
- **Testing requirements:** Synthetic pagination, asset identity and decrease/omission fixtures.
- **Security considerations:** Review public asset metadata and token permissions.
- **Rollback considerations:** Keep release collection opt-in until validated.

**R-02 — Implement approved release analytics**
- **Task ID:** R-02; **Priority:** P1; **Target version:** v0.5; **Completion status:** TODO.
- **Scope:** Collect and present approved releases/assets with coverage and accurate units.
- **Dependencies:** R-01.
- **Expected deliverables:** Collector, history projection, UI, exports and tests.
- **Acceptance criteria:** Release/asset identity does not cross repositories; old traffic and development history remain valid.
- **Testing requirements:** Synthetic replay, overlap, partial and migration regression.
- **Security considerations:** Public projection includes approved fields only.
- **Rollback considerations:** Disable release module independently and preserve old state.

## Phase 6 — v0.6 repository health and Actions

### Batch H-A (2 tasks)

**H-01 — Define repository health and Actions signals**
- **Task ID:** H-01; **Priority:** P1; **Target version:** v0.6; **Completion status:** TODO.
- **Scope:** Define meaningful repository health and GitHub Actions measures, denominator, lookback, permission and missing-data policy without inventing numeric thresholds.
- **Dependencies:** R-02.
- **Expected deliverables:** Metric contracts, retention and disclosure review.
- **Acceptance criteria:** Distinguishes unavailable, zero and incomplete runs; no claim that workflow success proves data completeness.
- **Testing requirements:** Synthetic success/failure/cancellation and missing-run fixtures.
- **Security considerations:** Do not expose workflow secrets, logs or private installation details.
- **Rollback considerations:** Reject signals whose safe collection cannot be established.

**H-02 — Implement approved health analytics**
- **Task ID:** H-02; **Priority:** P1; **Target version:** v0.6; **Completion status:** TODO.
- **Scope:** Integrate approved repository health and Actions data into public presentation and operator diagnostics.
- **Dependencies:** H-01.
- **Expected deliverables:** Validated ingestion, UI and troubleshooting documentation.
- **Acceptance criteria:** Accurate health states, provenance and coverage; no unapproved data is published.
- **Testing requirements:** Synthetic status matrix and UI/export regression; hosted verification only after authorization.
- **Security considerations:** Separate read-only collection from state writes.
- **Rollback considerations:** Disable health module while preserving earlier history.

## Phase 7 — v0.7 momentum and composite scores

### Batch A-A (2 tasks)

**A-01 — Approve explainable score definitions**
- **Task ID:** A-01; **Priority:** P1; **Target version:** v0.7; **Completion status:** TODO.
- **Scope:** Propose momentum and composite-score inputs, normalization, time windows, weights, missing-data handling and limitations for owner decision.
- **Dependencies:** H-02.
- **Expected deliverables:** Approved formulas and reproducible examples, or explicit deferral.
- **Acceptance criteria:** No arbitrary formula is shipped; scores are explainable and avoid false precision or period-unique claims.
- **Testing requirements:** Synthetic edge cases and independent statistical/semantic review.
- **Security considerations:** Derive only from approved public metrics.
- **Rollback considerations:** Disable scores without altering source observations.

**A-02 — Implement approved scores**
- **Task ID:** A-02; **Priority:** P1; **Target version:** v0.7; **Completion status:** TODO.
- **Scope:** Calculate and visualize approved momentum/composite scores with transparent inputs and coverage.
- **Dependencies:** A-01.
- **Expected deliverables:** Deterministic calculation, explanatory UI and tests.
- **Acceptance criteria:** Values reproduce documented examples; unknown inputs do not masquerade as zero or certainty.
- **Testing requirements:** Numeric oracle, missing-data cases and cross-browser display checks.
- **Security considerations:** No new collection rights implied by derived scores.
- **Rollback considerations:** Turn off derived display while retaining underlying data.
## Phase 8 — v1 release

### Batch F-A (2 tasks)

**F-01 — Stabilize v1 candidate**
- **Task ID:** F-01; **Priority:** P0; **Target version:** v1; **Completion status:** TODO.
- **Scope:** Freeze supported contracts, migration path, docs and compatibility matrix; review remaining risks.
- **Dependencies:** R-02, H-02; A-02 only if explicitly selected for v1.
- **Expected deliverables:** v1 candidate checklist, release notes and independent review.
- **Acceptance criteria:** Mandatory gates have revision-specific evidence; no unresolved material findings.
- **Testing requirements:** Full supported matrix, migration/rollback rehearsal and security recheck.
- **Security considerations:** Audit public artifacts, credentials and license/provenance.
- **Rollback considerations:** Defer v1 or retain previous stable release.

**F-02 — Authorize and verify v1 distribution**
- **Task ID:** F-02; **Priority:** P0; **Target version:** v1; **Completion status:** TODO.
- **Scope:** Execute only owner-authorized integration, tag, publication and hosted verification steps.
- **Dependencies:** F-01 and separate operation-specific approvals.
- **Expected deliverables:** Approved release record and observed published artifacts.
- **Acceptance criteria:** Intended source revision, artifact hash, visibility and demo are verified after publication; do not claim release beforehand.
- **Testing requirements:** Hosted smoke checks and first unattended-cycle follow-up.
- **Security considerations:** Verify public distribution excludes private data and settings match approval.
- **Rollback considerations:** Document how to pause deployment, restore safe revision and preserve public-history evidence.
