# P03-01 — System health and coverage contract

Status: **OWNER-APPROVED DESIGN; P03-03 coverage correction closed; P03-02 implemented and reviewed on development, operational acceptance TODO**. Target: **RepoPulse v0.1.3 — System Health (not released)**. The owner approved the coverage, 30/48-hour freshness, 30-day rate window and limited public disclosure decisions on December 20, 2026. The minimal public per-repository `eligibleStart` date was approved, implemented and independently reviewed for schema/privacy compatibility in P03-03. The health feed and operational indicators are implemented on development at `150733fb382f7cdc84eac92a1a531bcc01ab947f` with all 12 post-merge CI jobs passed, but have not been operationally accepted or published on production `main`. P03-02 remains TODO until authorized live evidence and owner closure. The prior scheduled production acceptance and separate P03-03 verification are recorded in [PROGRESS.md](PROGRESS.md).

## Existing boundaries and sources

- The public v1 history records traffic by pinned numeric repository ID, metric and UTC date: `available` or `partial` with a numeric value, `unavailable` with `null`, or no entry. The live v2 feed publishes counts **only** for `available`; `partial` and `missing` publish `null`, with their states retained. A day missing both groups is omitted. Thus a public `null` is not a zero, and a partial private/state value is **not** a published measured count. See [DATA_MODEL.md](DATA_MODEL.md) and [ANALYTICS_RULES.md](ANALYTICS_RULES.md).
- The feed's `updatedAt` is the projection/update time. It does not assert a successful collection for every target, complete traffic for every UTC day, successful Pages delivery, or the time of an individual observation. Public rows omit per-observation timestamps and repository IDs. Do not infer these from their order or the deployment clock.
- The source workflow run event/conclusion, collection and deployment job conclusions/timestamps, state branch revision, feed artifact digest, Pages deployment conclusion, and HTTP-served feed are distinct evidence sources. A successful collection followed by failed deployment is **not** a healthy pipeline or newly published feed. A Pages HTTP 200 without matching revision/artifact evidence is not proof of current deployment. A missing or inaccessible signal is `unknown`, never success.
- The owner approves only limited public health metadata (listed below), subject to security/privacy verification; this does not authorize new API permissions, production settings, a workflow schedule, targets, repository IDs, history migration or live activation. The operator may inspect authorized Actions and state evidence. Do not expose target configuration, credentials, API error bodies, raw logs, private operational identifiers or exact private permission details.

## Coverage semantics for the existing dashboard

For a selected repository and valid inclusive UTC date filters, count a metric's **observed days** as the number of selected daily rows whose corresponding count is a non-null, nonnegative integer. Zero is observed. In live v2, this means `state === available`; a `partial` or `missing` group has null public counts and contributes no measured day. Views and clones each get their own numerator; unique-view coverage follows the views group and unique-clone coverage follows the clones group. Never infer one metric from the other or add daily uniques to infer distinct people. A row with both groups null contributes zero measured days, even if it remains a valid v2 row with partial state. Comparison repositories use the same filters but independent numerators.

**Approved denominator:** every eligible UTC day in the full selected inclusive filter range, not just the first-to-last filtered *row* or plotted points. A repository's effective eligible start is the maximum of its approved `publishFrom`, the rolling 3,660-UTC-day retention start calculated from feed `updatedAt`, and any separately approved later publication boundary; expose only this effective date as `eligibleStart`, not the private configuration. The eligible end is the feed update UTC date; include the current UTC day as an eligible but potentially partial/missing day, never convert its partial state into `available`. For an open start or end, use the corresponding eligible boundary; clamp explicit dates to this window. Legacy v2 feeds without `eligibleStart` do **not** carry the cutoff or eligible start; their earliest row is not reliable proof. The P03-03 producer now supplies a validated backward-compatible `eligibleStart`; coverage for legacy feeds without it remains **unknown**, not silently substituted with the first row. The current chart may draw only observed points, so note text must name the **selected eligible UTC range**, not the drawn axis. For one eligible day the denominator is one. A valid selected range with no rows has `0/N` measured days and a dash (not zero) for totals when N is known; no eligible days or unknown bounds yield an unavailable coverage fraction. An invalid reversed range is an input error. A nonempty v2 range with no measured count for a metric yields `0/N` and a dash total. KPI indicators and chart notes use the same numerator and denominator per metric. Do not represent a row count as observed-day coverage.

The existing CSV and JSON remain row-based: inclusive filters, null CSV cells, null JSON values and v2 state labels; no synthesized dates, coverage summary, extra health fields or historical changes. Coverage is a presentation calculation, not a state migration. English and Arabic terms must identify **measured views days**, **measured clones days**, **selected eligible UTC days**, and partial/missing versus genuine zero without implying both metrics exist on every dated row.

## Health evidence and state model

**Approved collection trust boundary (owner decision, 2026-12-24):** For internal
operational freshness, the authorized collection workflow's validated
producer-origin persistence/readback record may be trusted after the isolated
consumer checks exact repository/workflow/run/attempt/job identity against
authenticated Actions metadata, exact evidence-artifact ID/bytes/digest,
matching state revision, and producer timestamps within the authenticated job
interval. This is *not* an independently attested historical readback: Actions
timestamps bound the job, not each internal state read. A successful unchanged
state readback has `wrote:false`, `persistedAt:null` and a readback timestamp;
it can count as successful collection without inventing a write. A partial
collection can preserve evidence but must not refresh last successful
collection. Revalidating an old record retains its original job completion
time, not the verification time. Current ref alone, job success alone, or an
artifact digest alone does not establish freshness. The trust assumption
requires controlling the trusted workflow and avoiding untrusted producer code;
artifact retention is temporary and not immutable historical custody. This
decision does not authorize public health publication or a complete 30-day
inventory.

**Approved reconciled observation model (owner decision, 2026-12-24):** A
bounded two-pass Actions observation is accepted as the operational inventory
consistency boundary when both passes agree on repository/workflow/ref and
half-open UTC window, complete pagination, logical-run identities, latest
attempts, relevant job identities/outcomes/times, and authenticated manual
`collect` versus `initialize` mode evidence. `reconciledListing:true` means
the required observations agreed; it does not mean GitHub supplied an atomic
snapshot. The model retains `observationStartedAt` and `observationEndedAt`
and explicitly retains `atomicSnapshot:false` and never reclassifies it as an as-of snapshot. Incomplete pagination,
contradictory passes, ambiguous manual mode, missing job timestamps or missing
historical proof leave the affected indicator `unknown`; they are not silently
converted to success. Inventory completeness and historical collection or
publication evidence completeness are separate facts. Rates and latest
statuses may be calculated only from a complete reconciled observation whose
interval is valid; accepted producer collection freshness and independently
verified served age remain usable even when historical publication artifacts
are absent.

| Signal | Trustworthy evidence, timestamp | Interpretation and unknown/stale handling | Operator action |
| --- | --- | --- | --- |
| Data freshness | Verified last successful collection timestamp from Actions collection job and matching persisted state evidence; public feed `updatedAt` is not a substitute | Age since that collection is fresh at ≤30 hours, stale at >30 and ≤48 hours, critical at >48 hours, unknown without trustworthy evidence. Negative/future ages are unknown. Per-target/day completeness is separate. Current dashboard's feed-update 48-hour wording is inherited and must not be mistaken for this policy. | Inspect run, state revision and target observations before retrying; do not substitute a fresh feed timestamp for missing measurements. |
| Coverage and completeness | Validated public rows and states over an approved UTC window; state records for operator diagnostics | `available` has measured count (including zero); `partial` has incomplete observation but no published count; `missing`/absent/unavailable has no published measurement. Coverage is per metric and repository. Operational success does not change these states. | Identify exact metric/date gaps through authorized evidence; preserve prior good state. |
| Collection health | Actions run event, collection job conclusion/times, validated state revision and persistence readback | `success` requires observed job success; a successful job alone does not prove complete targets. An observed failure is `failed`; cancellation or timeout is interrupted/not successful, not silently treated as a successful measurement. A skipped collection or workflow failure before collection is `not run` with its observed cause where available; no run or inaccessible API is `unknown`. Schedule delay is elapsed actual-versus-nominal time, not an outage claim. | Inspect bounded/redacted job diagnostics, permissions and rate limits; never emit raw responses publicly. |
| Deployment and pipeline health | Dependent deployment job, artifact/revision verification, Pages deployment status and served artifact | Deployment success is separate from collection. If collection succeeds and deployment fails, persisted data can be newer than Pages; show failure or unknown, never healthy. If a later deployment is unverified, do not attribute a 200 response to it. | Compare state/feed/artifact digest and deployment ID, restore verified publication via approved workflow; never reset history. |
| Success rates and last success | Enumerated Actions workflow runs and jobs on approved production ref in rolling 30 days ending at evaluation time | Use the eligibility and denominator rules below; missing pages or outcomes make the rate unknown, not a success. Last verified successful collection and last successful deployment are separate. No uptime or SLO follows from one run. | Inspect rate evidence and stage diagnostics without revealing raw logs. |

### Rolling 30-day rate eligibility

Use actual workflow-run `created_at` in `[evaluation time − 30×24 hours, evaluation time)` on the approved production ref and the designated live collection-and-Pages workflow, with `schedule` and authorized `workflow_dispatch` runs separately labeled but both included. Exclude other workflows, PR/push runs and attempts not initiated in the window; include reruns as **one logical run** using its latest attempt at the as-of time. If that latest attempt is queued/in progress, exclude the logical run from the completed denominator and report it as active, even if an earlier attempt failed; never count the prior attempt as final while a rerun is active. If the API is incomplete or a run's terminal status/jobs cannot be determined, report rate `unknown`. A completed eligible workflow run contributes **one denominator** to each of collection, deployment and pipeline rates, including cancelled, timed-out, skipped and failed stages: they are never successes. A stage numerator requires verified stage success; a skipped stage because an upstream stage failed is still a nonsuccess in the deployment denominator, labeled `not run` in operator explanations and `skipped` in a bounded public status. Pipeline numerator requires both successful collection and successful verified deployment for the same run. Zero completed eligible runs means no rate (`unknown`), never 100%. Rates are per eligible run, not per repository, day, Actions job attempt or estimated cron occurrence; schedule delays without an actual run are a separately reported unknown/missed-cadence issue. Completed run with missing stage evidence cannot be counted as healthy; mark the affected rate unknown until reconciled. Store percentages only with explicit numerator, denominator, window and as-of timestamp.

### Public disclosure allowlist

Subject to independent security/privacy validation, public output may include **overall system health status**, **last successful collection timestamp**, **last successful deployment timestamp**, **data freshness status**, **coverage indicators**, **collection success rate**, **deployment success rate**, **overall pipeline success rate**, **published repository count**, and **sanitized latest operation status**. Publish no raw errors, logs, credentials, permission details, private configuration, unapproved identities or metadata. Prefer bounded status enums (`success`, `failed`, `cancelled`, `timed_out`, `skipped`, `unknown`) and timestamps; never present missing evidence as success. Public metadata schema, producer evidence access and exact disclosure review belong to P03-02; no permission or live publication change is authorized here.

`unknown` = evidence absent, inaccessible or inconclusive; `failed` = observed failed stage; `interrupted` = observed cancellation/timeout without completed success; `not run` = observed skip or upstream failure before that stage; `stale` = measured age exceeding an approved threshold, not merely a late cron; `partial` = a known incomplete traffic observation; `available` = a validated published numeric observation. These labels are not interchangeable. The exact public display of interrupted/not-run states is subject to disclosure review; neither can be collapsed into success or invented data. Avoid claiming a collection result is healthy if only workflow conclusion is known. Preserve history on all failures. Operator-facing bounded categories may identify stage and next action, but not credentials, target configuration, raw API payloads or sensitive metadata.

## Deterministic synthetic acceptance matrix (to implement in subsequent tasks)

| Case | Synthetic inputs | Expected assertion |
| --- | --- | --- |
| Complete, zero and partial | Three consecutive eligible UTC dates: `(views,clones)=(10,5),(0,0),(null,null)` with the third row carrying a partial live state and explicit full-range filters | Both metric numerators are 2, denominator 3 for the selected eligible range; zero is measured, third day is not. Totals remain 10 and 5; no state rewrite. |
| One metric missing | `(4,null)` and `(null,7)` in two days | Views 1/2, clones 1/2; chart/KPI labels do not imply both on either day. |
| Sparse range | Available dates on day 1 and day 3, no day-2 row; select day 0 through day 4 with approved cutoff before day 0 | Per-metric numerator 2, denominator 5; no invented export rows. |
| Single and empty | One available zero row, then zero filtered rows in a known eligible three-day selected range | Single day 1/1 and numeric zero; empty is 0/3 measured days and dash total, not `0/0`. |
| Nonempty all-null | One or more v2 rows with both count groups null and valid partial/missing states | Per-metric numerator 0, denominator N for the eligible selected range, total dash rather than numeric zero; explain no measured values. |
| Unknown publication boundary | Open start or explicit start before an unexposed cutoff in v2 feed | Do not infer cutoff from earliest row; coverage fraction unknown until trustworthy boundary evidence exists. |
| Filter and compare | Two synthetic repositories with distinct missing dates; inclusive UTC start/end and metric-mode changes | Each repository/metric uses its own observed numerator for the same selected filters; CSV/JSON reflect only primary actual rows, including nulls. |
| Collection/deployment divergence | Collection success and persisted new state, followed by failed Pages job or stale served feed | Pipeline/deployment failed or unknown; never label published feed current or silently discard persisted history. |
| Interrupted or not run | Cancelled/timed-out collection, skipped collection, then workflow failure before job start | Interrupted or not-run stage with recorded cause where available; deployment does not claim success and no observation is fabricated. |
| Freshness boundaries | Missing Actions evidence; verified last collection at exactly 30 hours, just over 30, exactly 48, just over 48; future timestamp | Unknown, fresh, stale, stale, critical, unknown respectively. Feed timestamp cannot replace last collection. |
| Rolling rates | Complete synthetic run list with success, failed, cancelled, timed-out and skipped stages, rerun and queued attempt | Each completed eligible logical run counted once in all three denominators; only verified successful stage/pipeline counts in its numerator; queued excluded and reported; missing pagination yields unknown. |
| Preservation and localization | Existing state plus new synthetic observations, EN/AR chart/KPI rendering at desktop and mobile sizes | Prior numeric/state cells remain unchanged; new cells are additive, bilingual terms match per-metric fractions, keyboard/accessibility status is understandable. |

P03-03 tests first failed against the original `current.length` chart note and passed after correction; the reviewed coverage implementation and its separate exact-tree integrated CI evidence are recorded in [PROGRESS.md](PROGRESS.md). P03-02 synthetic health and browser checks have passed on development; the health-only cases remain **operational** acceptance targets for the production candidate, not claims of live collection, publication or historical handoff. Collection, deployment and publication failures remain distinct.

## Remaining operational boundary

P03-03 added and validated the owner-approved minimal `eligibleStart` representation without exposing raw target configuration. Its independent schema/privacy review found no remaining material finding; legacy v2 feeds remain readable with unknown coverage, and existing row/CSV/JSON export semantics and historical state are unchanged. The field does not authorize earlier dates. The earlier P03-03-only development verification at `c728b809fd8ad020d33d4dfb765407e3b5500a99` does not establish later P03-02 operational acceptance. Full P03 implementation is now on development, but production activation, successful live health evidence, P03-02 closure and v0.1.3 publication remain separate gates.
