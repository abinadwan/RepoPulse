# Configuration, history and dashboard contracts

## Configuration and history

The private [workflow configuration](CONFIGURATION.md) is `{schemaVersion:1,repositories:[{owner,repo,expectedId,enabled,publishFrom}]}`. Each target requires an explicit `publishFrom` UTC date (`YYYY-MM-DD`). This inclusive publication boundary also applies to imported observations. It does not limit private retention. The workflow strips this field before passing targets to the read-only collector.

Require distinct case-insensitive slugs and distinct pinned IDs. The operator must verify and supply the ID before collection. The collector checks it against metadata; there is no slug-only enrollment or automatic pin change. Configure at most 100 targets, with at least one enabled for a private run. `expectedId` is the canonical decimal string form of GitHub's positive integer repository ID. Reject unsafe numeric IDs rather than rounding. The collector never reads credentials from JSON. Reject unknown schema versions and unsupported configuration keys.

History is a single private JSON document `{schemaVersion:1,datasetKind,repositories}` with `datasetKind` either `private` or `synthetic`. Repositories are keyed by stable repository ID; each stores `identity:{id,nodeId,slug,private,lastSeenAt}`, named `series` below, and operation health records. `nodeId` is opaque; the numeric ID is canonical and the node ID is corroborating metadata. Repository names and release tags are display labels, not keys. All timestamps are canonical UTC ISO strings and date keys are real Gregorian dates. Counters are nonnegative safe integers.

| Series | Key inside repository | Value when available |
| --- | --- | --- |
| views / clones | UTC date | `{count,uniques}`; source timestamp starts at midnight UTC |
| metrics | observation UTC date | `{stars,forks,subscribers}` |
| releases | observation UTC date | `{releases:[{id,nodeId,tag,name,prerelease,publishedAt,assets:[{id,nodeId,name,downloads}]}]}` |
| referrers | observation UTC date | `{windowDays:14,items:[{label,count,uniques}]}` |
| paths | observation UTC date | `{windowDays:14,items:[{path,count,uniques}]}` |

Records use `{observedAt,state,value}`; `state` is `available`, `partial`, or `unavailable`. `available` includes an explicit zero or an empty authoritative list. `partial` has only validated evidence; unavailable has `null` value. Missing is absence of a dated record, never zero. A traffic row for the current UTC day is partial. An omitted traffic date does not reclassify existing evidence. Health is separate: one latest `{attemptedAt,lastSuccessAt,outcome,error}` per operation, with last success nullable and advanced only on valid complete results. Error is `null` or `{kind,httpStatus,retryable}`, with `authentication`, `forbidden`, `inaccessible`, `throttled`, `transient`, `invalid_response`, `identity_mismatch`, or `incomplete` and no upstream message. Freshness derives from each operation's success and from data date coverage, not file modification time.

```mermaid
erDiagram
  DATASET ||--o{ REPOSITORY : stores
  REPOSITORY ||--o{ DATED_RECORD : owns
  REPOSITORY ||--o{ OPERATION_HEALTH : tracks
  DATED_RECORD ||--o{ RELEASE : describes
  RELEASE ||--o{ ASSET : contains
```

Upsert by repository, series and date. Prefer newer complete observations, never replace complete data with partial/unavailable, and make an identical replay a no-op. Reject conflicting same-timestamp values. No record for a failed operation overwrites good data. Accept confirmed rename only after stable ID match, halt automatic attribution on slug reuse, and require explicit replacement configuration. Preserve missing repositories and historical entities; complete visible release inventories may mark previously visible IDs as absent from that observation, but not prove deletion. Detect drops per stable asset ID using a durable `lastAssetSamples` map keyed by asset ID, with `{observedAt,downloads}` independent of daily snapshots. An omission never changes that map. Only a strictly newer validated sample advances it; equal timestamps with conflicting values are rejected. A decrement records a discontinuity before advancing the map. Store durable `assetDiscontinuities` per asset ID as sorted unique UTC observation timestamps, independent of daily upserts; late or replayed input cannot erase them. Do not assume an unobserved asset was deleted or reset its baseline. Recreated assets get new IDs. Current-day data is revisitable within the traffic window. The owner-approved optional `assetEvidence` map stores per-asset `{observedAt,downloads}` samples in strictly increasing canonical UTC order, including validated intra-day samples not retained as daily snapshots. Identical asset samples are no-ops and conflicting equal-time counts are rejected. The latest evidence agrees with `lastAssetSamples`; confirmed discontinuities are retained even if later evidence narrows the interval in which the decrease occurred. Older v1 histories without `assetEvidence` remain readable; retained daily samples and the durable baseline seed evidence on the next asset update. Already discarded observations cannot be recovered.

The v1 store caps encoded history at 16 MiB and per-asset evidence and discontinuities at 10,000 entries each. An update exceeding a cap fails without pruning or replacing the last valid dataset; other series in the same update are not committed separately. Keep the validated primary and recovery copy, stop collection, and review an explicit archive or capacity plan before resuming. Aggregation accepts UTC ranges up to 3,660 days.

Synthetic shape examples (one series, not a full dataset):

```json
{
  "2026-01-01": {"observedAt":"2026-01-03T01:00:00Z","state":"available","value":{"count":0,"uniques":0}},
  "2026-01-02": {"observedAt":"2026-01-03T01:00:00Z","state":"available","value":{"count":5,"uniques":3}},
  "2026-01-03": {"observedAt":"2026-01-03T01:00:00Z","state":"partial","value":{"count":2,"uniques":1}},
  "2026-01-04": {"observedAt":"2026-01-04T01:00:00Z","state":"unavailable","value":null}
}
```

January 5 is missing, not zero. Exact replay keeps these four keys, and a newer complete January 3 observation replaces its partial value rather than adding to it.

Migration is an explicit local operation: validate v1 on read, reject future versions without modifying them, and require future migrations to preserve IDs, counts, gaps and timestamps. Validate converted output before replace, with a retained validated prior copy. `migrateHistory` rewrites an existing validated v1 document; it does not convert other versions.

## Encrypted workflow state

The [state store](../src/automation/state.mjs) encrypts the validated private v1 history with AES-256-GCM. Each revision on the installation repository's dedicated `repopulse-state` branch contains only `history.enc`. Authentication binds the snapshot to the repository ID and parent revision (or root). Keep the key separate. Never commit plaintext history. For an existing installation, follow [migration and rollback](RELEASE-v0.1.1.md#migration-and-rollback) rather than initializing empty state.

## Dashboard feeds

### Live v2

The [live feed](../src/history/live-feed-schema.mjs) is `{schemaVersion:2,datasetKind:"approved-public",updatedAt,repositories:[{label,daily}]}`. `updatedAt` is the feed's UTC timestamp, not a guarantee of complete observations. Labels are verified public `owner/repo` names. The feed covers at most 100 repositories and the most recent 3,660 UTC dates through the update date, subject to each target's `publishFrom`.

Each row contains `date`, `views`, `uniqueViews`, `viewsState`, `clones`, `uniqueClones` and `clonesState`. Each metric group has a count and daily unique count when `available`, or two nulls when `partial` or `missing`. The current UTC day cannot be `available`. Omit dates missing both groups. Do not publish private IDs, per-observation timestamps, health or other series.

### Synthetic demo and manual v1 projection

The feed is a separate v1 document: `{schemaVersion:1,datasetKind,repositories:[{label,daily:[{date,views,clones}]}]}`. `datasetKind` is `synthetic` or `approved-public`, never `private`. The dashboard accepts up to 16 MiB, 100 distinct repository labels and 3,660 strictly ascending daily rows per label.

The [projection](../src/history/public-feed.mjs) selects UTC dates in `[start,end)` and includes only available counts. If one metric is absent, partial or unavailable, its value is `null`; if neither is available, the date is omitted. An explicit zero stays zero. No IDs, uniques, health records or observation timestamps are included.
