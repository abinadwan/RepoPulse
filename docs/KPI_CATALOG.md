# KPI catalog — proposed vNext contract

**Status:** Proposal for P00 planning, not an implemented feature or a claim of verified data. The current v0.1.1 live product exposes only approved public daily views, clones and their daily uniques, with coverage and freshness context; see [analytics rules](ANALYTICS_RULES.md), [data model](DATA_MODEL.md) and [design](DESIGN.md). The broader legacy metrics described below remain private/offline. Adding any metric to collection, public history, feed, export or Pages requires separate design, disclosure authorization, implementation and verification. No source data is collected by this document.

## Catalog fields and common semantics

Each entry specifies definition/formula, unit and grain, source, required dimensions, time/coverage, null/zero handling, aggregation, comparison, integrity checks, and publication status. Repository identity is the verified numeric GitHub repository ID; `owner/repo` is a display label subject to rename. All dates use UTC and half-open `[start,end)` aggregation buckets (ISO weeks start Monday). The dashboard's inclusive date-picker end maps to the following day's exclusive endpoint. A day is **observed** only for a valid usable value of that particular metric; count each metric's observed/expected days separately. Never transform an absent, unavailable or rejected value into zero. `0` is valid only as an explicit observed count. Current-day partial values are separate from finalized totals. Avoid denominators of zero and suppress derived values unless all required inputs are comparable and their coverage is stated. Do not infer people, organizations, installations or causality from traffic counters.

### Seven-category vNext inventory

The seven categories below form a **candidate inventory**, not a promise of API access or public publication. Every listed entry has a stable ID and EN/AR display names, definition, unit/grain, source and permission gate, dimensions, availability/coverage, null and zero-denominator policy, aggregation/comparison, recommended visualization, target phase and synthetic acceptance check. For entries K01–K09, the detailed contracts below additionally constrain these rows. `Offline` means no live collection and no public dashboard/feed/export. `P01+` means separately approved post-P00 work, **not** authorization to implement in P01. GitHub API availability, credential scopes, rate limits and disclosure must be verified before promoting any candidate.

| Category / ID · names (EN / AR) | Definition; unit and grain | Source; permission/privacy | Dimensions; availability, null and zero denominator | Aggregation and comparison | Visualization; phase; synthetic acceptance |
| --- | --- | --- | --- | --- | --- |
| Reach K01 · Views / المشاهدات | Sum finalized daily view events; events/repository-day | GitHub traffic views; read-only traffic credential, approved public repository/cutoff | ID, UTC day, state; `available` only, gaps null; no denominator | Sum daily counts, not rolling totals; compare with coverage | Daily line + table; **implemented v0.1.1**; zero remains plotted, gap breaks line |
| Reach K02 · Clones / النسخ | Sum finalized daily clone events; events/repository-day | GitHub traffic clones; same approval | ID, UTC day, state; `available` only, gaps null; no denominator | Sum days, compare with per-side coverage; not installs | Daily line + table; **implemented v0.1.1**; overlapping replay unchanged |
| Reach K03 · Sum of daily unique views / مجموع المشاهدين الفريدين يوميًا | Sum daily unique-view counts; person-days/repository-day | Views daily uniques; same approval | ID, UTC day, state; unavailable null, no denominator | Sum days only; never period-distinct people | Explicitly labeled table/summary; daily data **implemented**, aggregate label required; repeat user on two days counts twice |
| Reach K04 · Sum of daily unique clones / مجموع الناسخين الفريدين يوميًا | Sum daily unique-clone counts; person-days/repository-day | Clones daily uniques; same approval | ID, UTC day, state; unavailable null, no denominator | Sum days only; never period-distinct cloners | Explicitly labeled table/summary; daily data **implemented**, aggregate label required; unique count ≤ clones |
| RepoPulse System Health K05 · Coverage / تغطية البيانات | Finalized observed days / eligible days; ratio/repository-metric-range | Derived from approved feed and cutoff; no new grant | ID, metric, UTC bounds; partial/null unobserved; denominator 0 → N/A | Recompute per bucket, never sum percentages; compare same eligibility | Numerator/denominator + optional ratio; observed-day context **implemented**, standardized rate **Phase 2+ proposal**; zero count still observed |
| RepoPulse System Health K06 · Feed age / عمر التحديث | `now − updatedAt`; elapsed hours/feed | Live v2 feed timestamp; approved public metadata | Feed, UTC timestamp; invalid/future time unknown; no denominator | Never sum/average as success proxy; compare against same clock | Timestamp/text; timestamp **implemented**, badge/threshold **Phase 2+ proposal**; stale feed may still have full coverage |
| Popularity K07 · Stars / النجوم | Latest observed star level; count/repository-snapshot | Private legacy snapshot; future metadata permission/disclosure assessment | ID, observedAt; missing unknown; zero level valid; growth % at zero baseline → N/A | Latest level, endpoint net change only; never sum levels | Timestamped point/endpoint pair; **offline, P01+ candidate**; decrease retained |
| Popularity K10 · Forks / التفرعات | Latest observed fork level; count/repository-snapshot | Private legacy snapshot; future metadata permission/disclosure assessment | ID, observedAt; missing unknown; zero baseline → growth % N/A | Latest level, signed endpoint net change | Timestamped point/table; **offline, P01+ candidate**; missing endpoint suppresses change |
| Popularity K11 · Subscribers / المشتركون | Latest observed subscriber level; count/repository-snapshot | Private legacy snapshot; future metadata permission/disclosure assessment | ID, observedAt; missing unknown; zero baseline → growth % N/A | Latest level, signed endpoint net change, not audience reach | Timestamped point/table; **offline, P01+ candidate**; no level summation |
| Releases K08 · Asset download interval change / تغير تنزيلات الأصل خلال فترة الرصد | Comparable cumulative endpoint difference; downloads/asset-observation interval | Private legacy release samples; future releases read permission and consent | ID, asset ID, interval; first sighting/absence/reset null; no denominator | Only nonoverlapping comparable intervals; never installations | Interval bar + dates; **offline, P01+ candidate**; reset crossing suppresses delta |
| Reach K09 · Referrer top-10 snapshot / لقطة أهم عشرة مصادر إحالة | Latest rolling top-10 snapshot; reported counts/rank/snapshot | Private legacy traffic referrers; traffic credential and explicit privacy review before any use | ID, item, observedAt; omitted item unknown, no denominator | One latest snapshot, never sum snapshots | Timestamped ranked table; **offline, P01+ candidate**; omitted rank not zero |
| Reach K12 · Popular paths top-10 snapshot / لقطة أهم عشرة مسارات | Latest rolling top-10 snapshot; reported counts/rank/snapshot | Private legacy popular-path traffic; explicit privacy/path-leak review | ID, path, observedAt; omitted item unknown, no denominator | One latest snapshot; never sum snapshots | Timestamped ranked table; **offline, P01+ candidate**; private URL never published |
| RepoPulse System Health K13 · Last successful collection / آخر جمع ناجح | Latest verified successful collection instant; timestamp/installation-run | Private operation-health record; Actions metadata permission assessment, **not public traffic feed** | Run ID, UTC time; absent unknown, no denominator | Latest event only; not proof every target/day complete | Status text + timestamp; **offline, P01+ candidate**; partial run not labeled full success |
| RepoPulse System Health K14 · Collection success rate / معدل نجاح الجمع | Successful eligible runs / completed eligible runs; ratio/installation-period | Private operation-health run records; Actions metadata permission assessment | Run IDs, UTC bounds, outcome; unknown/in-progress excluded and counted separately; denominator 0 → N/A | Count distinct runs; compare same schedules/window and definitions | Ratio with `n/N`; **offline, P01+ candidate**; retry not double-counted |
| Repository Health K15 · Approval compliance / الالتزام بالموافقة | Publicly projected eligible rows / all projected rows; ratio/deployment | Verified approval configuration, visibility checks and synthetic audit output; secret config never exposed | Repo ID, cutoff, deployment; missing proof blocks publish; denominator 0 → N/A (not success) | Per deployment gate, not an averaged score; compare only equivalent rule versions | Pass/block checklist; **P01+ security proposal**, no public telemetry; unauthorized row blocks deployment |
| Repository Health K16 · Identity verification / التحقق من هوية المستودع | Verified current ID/visibility match; boolean/target-deployment | GitHub repository metadata read + pinned private approval; read-only permission | ID, label, UTC verification time; unavailable/ambiguous → block, no denominator | No summing into traffic; evaluate every target before publish | Pass/block checklist; **existing security gate, P01+ reporting proposal**; reused name cannot inherit history |

The exact categories are **Reach**, **Adoption**, **Popularity**, **Development**, **Releases**, **Repository Health** and **RepoPulse System Health**. Suggested Arabic labels require native-language review. Repository Health entries K15–K16 are privacy/security gates, not performance scores; do not expose approval configuration or operational logs. Other proposed KPIs require every catalog field and synthetic acceptance fixture before implementation.

| Category / ID · names (EN / AR) | Definition; unit and grain | Source; permission/privacy | Dimensions; availability, null and zero denominator | Aggregation and comparison | Visualization; phase; synthetic acceptance |
| --- | --- | --- | --- | --- | --- |
| Adoption K17 · Clone-to-view event ratio / نسبة النسخ إلى المشاهدات | Clones / views on matched observed days; dimensionless ratio/repository-range, **not a conversion rate** | Derived from approved traffic; no new grant | ID, UTC range, both states; unmatched dates excluded and disclosed; zero views → N/A | Sum matched-day counts before dividing; compare matched coverage | Numerator/denominator text or bullet; **Phase 2+ proposal**; zero denominator yields N/A |
| Development K18 · Commit activity / نشاط الإيداعات | Count distinct eligible commits; commits/repository-day | Future GitHub commits or Git history; verify read grants, pagination and author privacy | ID, UTC interval, branch/ref; incomplete pagination unknown; no denominator | Count stable SHAs once; compare same ref, window and coverage | Daily bar/calendar heatmap; **P01+ proposal, no live data**; duplicate SHA counted once |
| Development K19 · Pull-request cycle time / زمن دورة طلب الدمج | Median hours creation-to-merge for merged PR cohort; hours/merged PR | Future GitHub PR metadata; verify read grants and contributor privacy | ID, PR number, UTC endpoints; open PR excluded; no merged PR → N/A | Median raw durations, not median of medians; compare matched cohorts | Distribution or bullet; **P01+ proposal, no live data**; open synthetic PR excluded |

### K01 — Views (implemented live)

- **Definition/formula:** Sum of accepted daily GitHub traffic view counts in the selected UTC range; never sum rolling-window API totals.
- **Unit/grain/source:** View events; repository × UTC traffic day; GitHub traffic views endpoint via the approved read-only target credential and validated public-traffic history.
- **Dimensions/time:** Verified repository ID (display label), date, observation state; daily rows and covered week/month/year buckets. Include only `available` daily values in live totals. Current UTC day may be `partial`, never finalized.
- **Null/zero/aggregation:** Missing/unavailable/partial daily values are null in the public feed; explicit available zero remains zero. Sum available counts and report observed/expected days; if none are observed, display no total, not zero. Do not interpolate gaps.
- **Comparison:** Compare repositories or periods only with each side's observed/expected coverage and matched selected bounds; label partial coverage, never present a raw difference as like-for-like without it.
- **Integrity:** Nonnegative safe integer, unique views ≤ views; stable ID and approved public visibility/cutoff; deterministic ID/series/day merge with available preferred over partial and unavailable, newer observation at equal quality, and conflicting equal-instant claims rejected.
- **Publication:** Implemented in approved public live history/feed/dashboard; approval still applies per target and date.

### K02 — Clones (implemented live)

- **Definition/formula:** Sum of accepted daily GitHub traffic clone counts over the selected UTC range, not rolling-window totals.
- **Unit/grain/source:** Clone events; repository × UTC traffic day; GitHub traffic clones endpoint and validated public-traffic history.
- **Dimensions/time:** Verified repository ID, date and observation state; UTC buckets and `available` daily values only for live totals.
- **Null/zero/aggregation:** Null for missing/unavailable/partial in the public feed; observed zero is zero. Sum available counts and give clone-specific observed/expected days; suppress numeric total when no days observed.
- **Comparison:** Same range and explicit coverage for each side; clones are events, not unique users or installations.
- **Integrity:** Nonnegative safe integer, unique clones ≤ clones, approved visibility/cutoff, stable identity and conflict-aware merge as K01.
- **Publication:** Implemented in approved public live history/feed/dashboard.

### K03 — Sum of daily unique views (implemented live)

- **Definition/formula:** Sum of each accepted day's `uniqueViews` counter. The same person on two days contributes twice; this is **not period-unique people**.
- **Unit/grain/source:** Daily unique-view counts summed as person-days, repository × UTC day; GitHub traffic views response and validated history.
- **Dimensions/time:** Repository ID, date and state; only available days in the selected UTC range.
- **Null/zero/aggregation:** Null when the daily view group is missing/unavailable/partial; observed zero is valid. Sum only available daily uniques, with metric-specific coverage and no total if no days observed.
- **Comparison:** Label the metric exactly “sum of daily unique views” on every period or repository comparison; show coverage on both sides and never call the result distinct visitors.
- **Integrity:** Nonnegative safe integer ≤ same-day views; dates, identity, approval and merge rules of K01.
- **Publication:** Daily uniques are implemented in the approved public live feed/export; any aggregate presentation must retain this explicit label.

### K04 — Sum of daily unique clones (implemented live)

- **Definition/formula:** Sum of each accepted day's `uniqueClones`; repeated people across days count repeatedly, not as period-unique cloners.
- **Unit/grain/source:** Daily unique-clone counts summed as person-days, repository × UTC day; GitHub traffic clones response and validated history.
- **Dimensions/time:** Repository ID, date and state; only available days in the selected UTC range.
- **Null/zero/aggregation:** Null for missing/unavailable/partial clone group, explicit observed zero valid; show observed/expected days and suppress a total without observations.
- **Comparison:** Label “sum of daily unique clones,” show both sides' coverage, never call it installations or cross-day unique users.
- **Integrity:** Nonnegative safe integer ≤ same-day clones; dates, approval, identity and merge rules of K02.
- **Publication:** Daily uniques are implemented in approved public live feed/export; aggregate labeling remains mandatory.

### K05 — Traffic coverage (implemented context; proposed standardized KPI)

- **Definition/formula:** `observedDays / expectedDays` for a named metric over the selected UTC range; report numerator and denominator alongside any percentage. Expected days are calendar days intersecting the selected bucket and approved publish window, with clipped edge buckets identified. A proposed period-wide coverage badge is not a claim that the existing UI implements this formula everywhere.
- **Unit/grain/source:** Days and optional percent; repository × metric × selected UTC bucket; derived from validated daily state, approval cutoff and selected bounds.
- **Dimensions/time:** Repository ID, metric (views, clones or corresponding daily unique), start/end and bucket coverage; exclude dates outside the approved cutoff. Current day is partial and not finalized.
- **Null/zero/aggregation:** `0/N` is measured lack of finalized coverage, not zero traffic; `N=0` yields not applicable, never 0% or 100%. Calculate from the union of eligible calendar dates, not a sum of percentages. Keep metric-specific coverage separate.
- **Comparison:** Pair each total with its own coverage; only compare percentages with the same eligibility convention and labeled range.
- **Integrity:** `0 ≤ observedDays ≤ expectedDays`; a valid zero count is observed, a null/partial count is not finalized; prevent duplicate-day inflation and validate UTC bounds.
- **Publication:** Observed-day counts are implemented dashboard context; normalized coverage rate/badges are proposed presentation, derived only from approved public traffic.

### K06 — Feed freshness (implemented timestamp; proposed standardized KPI)

- **Definition/formula:** `nowUTC − feed.updatedAt` in elapsed time, with the actual feed timestamp shown. This measures feed generation, **not** collection success or completeness.
- **Unit/grain/source:** Timestamp and elapsed hours; feed generation instant; validated live v2 feed `updatedAt`.
- **Dimensions/time:** Feed/installation, UTC timestamp; do not attach a fictitious per-repository observation timestamp because the live feed omits it.
- **Null/zero/aggregation:** Missing/invalid/future timestamp is an error or unknown, not fresh; no summing or averaging. A zero age only means generated now.
- **Comparison:** Compare timestamps only to the same clock reference; keep freshness distinct from K05 coverage. Any stale threshold or alert, including 48 hours, requires separate approval and implementation.
- **Integrity:** Valid UTC instant, bounded by feed schema, clock skew handled explicitly; no substitution from deployment time or private operation-health records.
- **Publication:** `updatedAt` is implemented in live feed/dashboard context; standardized age badge and threshold are proposed.

### K07 — Star/fork/subscriber levels (private legacy; not approved live)

- **Definition/formula:** For each distinct counter, latest observed level within a bucket at its observation timestamp; endpoint net change is `end level − start level` only if both comparable samples exist. Never sum levels.
- **Unit/grain/source:** Counts (and signed count change), repository × counter × observation instant; retained private legacy snapshots, not current live collection.
- **Dimensions/time:** Verified repository identity, counter type and snapshot timestamp; UTC bucket with latest-observation selection.
- **Null/zero/aggregation:** Missing sample is unknown, not zero; explicit observed zero is valid. No interpolation. Net change may be negative.
- **Comparison:** Show both endpoint dates and coverage; no growth rate when baseline is zero or missing. Do not equate subscribers with people reached.
- **Integrity:** Nonnegative safe-integer levels, monotonic observation timestamps per identity, validated provenance; preserve decreases instead of coercing them upward.
- **Publication:** Offline/private historical analysis only; **not collected, stored or exported by the live public workflow**. Future public inclusion needs fresh consent and a new contract.

### K08 — Release asset download change (private legacy; not approved live)

- **Definition/formula:** Difference of comparable cumulative download samples for a stable asset ID across an observation interval. No daily apportionment and no sum of overlapping intervals; first sighting has no baseline.
- **Unit/grain/source:** Downloads per interval (not installations); repository × release asset ID × pair of observation instants; retained private legacy release snapshots.
- **Dimensions/time:** Verified repository, stable asset ID, release/asset metadata and interval bounds; exclude generated archives.
- **Null/zero/aggregation:** Absent asset or baseline is unknown, not zero; explicit zero cumulative count is valid. Discontinuity suppresses a delta, rather than generating negative downloads.
- **Comparison:** Compare only nonoverlapping comparable intervals with matching asset identity and disclosed durations; never claim daily downloads from irregular sampling.
- **Integrity:** Preserve high-water and discontinuity evidence through later upserts; reject deltas crossing reset/decrease or omission discontinuities, even when a later counter rises. Nonnegative safe-integer samples.
- **Publication:** Offline/private historical analysis only; no live collection or publication proposed by this document.

### K09 — Top referrers and popular paths (private legacy; not approved live)

- **Definition/formula:** Latest captured top-10 rolling snapshot within the selected range for each category, labeled with capture timestamp; **not** a sum across snapshots or an exhaustive ranking.
- **Unit/grain/source:** GitHub-reported rolling-window view/unique counts and rank, repository × snapshot × referrer/path; retained private legacy traffic snapshots.
- **Dimensions/time:** Verified repository, category, item and captured-at time; distinguish observation time from traffic interval.
- **Null/zero/aggregation:** An item not listed is unknown, not zero. No additive cross-snapshot aggregation; show no snapshot if none available.
- **Comparison:** Rankings are only comparable with matching endpoint semantics and snapshot windows; do not infer changes for omitted items.
- **Integrity:** At most ten distinct entries per category/snapshot, safe counts, uniqueness ≤ total where supplied; sanitize labels/paths and avoid disclosure of private URLs.
- **Publication:** Offline/private only; prohibited from current public history/feed/dashboard/export. Any future publication requires separate privacy assessment and explicit approval.

## Cross-metric integrity and release gates

1. Source API responses and persisted history must be schema-validated before derivation. Pin numeric repository identity and recheck public visibility before state write and deployment; enforce the inclusive `publishFrom` cutoff. No writable access to tracked targets.
2. Public history accepts only views/clones and their daily uniques with state and observation metadata; live feed projects only currently approved `available` counts. Its `partial` and `missing` rows have null counts. Do not expose IDs or private operational evidence in the feed, or assume feed omission erases Git history.
3. A valid observation is idempotent by repository ID, metric and traffic day. Never add overlapping API windows or replayed observations. Reject contradictory equal-time claims; preserve previous good data when a later read is missing or lower-quality.
4. Derived values must record source version, bounds, units, state and coverage. Chart, table, totals, comparisons and exports must use one consistent selected dataset and filtering convention; exports must not silently include additional metrics.
5. Test with synthetic fixtures for zero versus missing, partial current day, date cutoff, leap/ISO-week boundaries, identity rename/reuse, overlapping replay, conflict, irregular samples and reset evidence. Private history is never a public fixture.
