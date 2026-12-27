# Configuration, history and dashboard contracts

## Configuration and history

The private [configuration](CONFIGURATION.md) is `{schemaVersion:1,repositories:[{owner,repo,expectedId,enabled,publishFrom}],selfMonitoring?:boolean}`. Pin each repository by its positive safe integer REST ID, supplied as a decimal string without leading zeros. IDs and case-insensitive names must be distinct across at most 100 entries. Enable at least one public target. Every target needs an inclusive UTC `publishFrom` date. The installation cannot monitor itself by default; `selfMonitoring: true` requires a separately approved exact installation slug and numeric ID, effective read-only target credential, visibility and disclosure cutoff. This optional private configuration field is not part of public history schema v1 and publishing support does not authorize activation.

## Public traffic history

The [state store](../src/automation/state.mjs) keeps one canonical UTF-8 `history.json` on `repopulse-state`, separate from `main`. Initialization creates an empty `repositories` object. The following synthetic example shows the [allowed fields](../src/automation/public-history.mjs), formatted for readability:

```json
{
  "schemaVersion": 1,
  "datasetKind": "public-traffic",
  "repositories": {
    "42": {
      "label": "Example/App",
      "series": {
        "views": {
          "2026-01-02": {"observedAt":"2026-01-03T10:00:00.000Z","state":"available","value":{"count":0,"uniques":0}},
          "2026-01-03": {"observedAt":"2026-01-03T10:00:00.000Z","state":"partial","value":{"count":2,"uniques":1}}
        },
        "clones": {
          "2026-01-02": {"observedAt":"2026-01-03T10:00:00.000Z","state":"unavailable","value":null}
        }
      }
    }
  }
}
```

- Each numeric ID maps to a verified public `owner/repo` label and exactly two series. The ID is stable across an approved rename. A reused name does not transfer history.
- Date keys are UTC traffic days, not collection days. A date cannot follow its observation day. An observation made on the traffic day cannot be finalized as `available`.
- `available` and `partial` store nonnegative safe integer counts with `uniques <= count`. `unavailable` stores `null`. An absent date is missing. Neither is a measured zero. In the example, January 2 has zero views but no usable clone count.
- Merge by ID, series and day. Prefer available over partial over unavailable, then the newer observation at equal quality. Reject conflicting claims for the same observation instant. Never add repeated observations together. Omission does not delete earlier records.
- `publishFrom` limits new records, including backfill and migration. Earlier approved records survive later restrictions. **Git exposes the numeric ID, label, timestamps and partial values even when Pages omits them.**

The history limit is 48 MiB. Monitor encoded size, Git growth and the separate feed limit. Before reaching capacity, plan and test a separately reviewed migration to annual shards. Automatic sharding and pruning are not part of this format.

## Retained private history and offline migration

The [migration tool](../src/automation/migrate.mjs) reads a protected `schemaVersion: 1`, `datasetKind: "private"` snapshot. This is not the live storage format. It projects only approved public traffic using stable IDs and the inclusive cutoff. Repositories marked private in the snapshot are excluded. The apply step also verifies current public metadata. Never place the private source on the state branch.

No node IDs, private labels, operation health, errors, stars, forks, subscribers, referrers, paths, releases, asset evidence, configuration or raw API payloads belong in public history. Keep the complete source separately under private retention controls. Follow [offline migration](INSTALLATION.md#offline-migration) rather than initializing a blank replacement.

## Dashboard feeds

### Live v2

The [live feed](../src/history/live-feed-schema.mjs) is `{schemaVersion:2,datasetKind:"approved-public",updatedAt,repositories:[{label,eligibleStart?,daily}]}`. It contains at most 100 currently approved public labels and the most recent 3,660 UTC dates through the update date, subject to each current cutoff. Its size limit is 16 MiB. `updatedAt` is the feed time, not a guarantee of complete observations.

The optional public `health` object retains `overall`, `freshness`, `lastSuccessfulCollectionAt`, `lastSuccessfulDeploymentAt`, `latest:{collection,deployment,pipeline}`, and `rates:{collection,deployment,pipeline}`. The approved additive time-qualified contract adds `statusObservedAt` (a UTC instant or `null`), `rateWindow` (`null` or `{start,end,calculatedAt}` with UTC instants), and `lastVerified` (`null` or `{collection,deployment,pipeline,observedAt}` for a separately authenticated completed predecessor). `latest` describes the latest eligible verified execution observation bound internally to its authenticated attempt; it is never copied unqualified from an older attempt into an active feed-producing attempt. `statusObservedAt` identifies the observation time, not completion time, and is `null` for an unknown current attempt. Last-success timestamps remain separate historical stage facts. A non-null rate requires the same verified 30-day half-open `[start,end)` window for all three rates, anchored to inventory cutoff `end`; `calculatedAt` is the original calculation time, never the time the old record was consumed or published. `rateWindow:null` means every rate is `null`; individual rates may remain `null` when stage proof is insufficient even if the window is known. Public rate age is bounded by the approved 30-hour horizon measured from the original `end`; expiry removes rates and provenance, not the underlying collection freshness or historical last-success timestamps. `lastVerified` is a separate historical completed-attempt summary: it is never the current feed-producing attempt's `latest`, is derived only from accepted matched collection and independent publication facts for the same completed attempt, and expires after 30 hours measured from its original observation. The feed's current `overall` remains Unknown while its producing pipeline is active. These time fields reveal no workflow, run, attempt, job, artifact, repository ID, or raw evidence. Older live v2 feeds without these fields remain valid, with rates lacking time provenance rendered as unavailable rather than implicitly current. The synthetic v1 demo remains readable without them.

Rows contain `date`, `views`, `uniqueViews`, `viewsState`, `clones`, `uniqueClones` and `clonesState`. Each group has counts only when `available`. `partial` and `missing` have null counts. The current UTC day cannot be `available`. Dates missing both groups are omitted. A v0.1.3-compatible producer may add per-repository `eligibleStart`, the later of the approved publication date and rolling retention start, solely to bound full-range coverage. Legacy v2 feeds lacking it remain readable, but coverage is unknown rather than guessed. No private configuration, repository IDs or per-observation timestamps belong in the feed. Its narrower projection is not a confidentiality boundary.

### Synthetic demo and manual v1 projection

The separate v1 feed is `{schemaVersion:1,datasetKind,repositories:[{label,daily:[{date,views,clones}]}]}`. Its kind is `synthetic` or `approved-public`. The [projection](../src/history/public-feed.mjs) selects UTC dates in `[start,end)` and includes only available counts. A missing, partial or unavailable metric is `null`; a date with neither count available is omitted. An explicit zero stays zero. This feed is not a backup of workflow state.

## vNext evolution proposal (not implemented)

P01 should extend enrollment to the installation repository only after reviewing destination exclusion and write authority; existing v1 IDs, dates, approval cutoffs and records must survive unchanged. No destructive initialization or automatic migration. Keep a validated prior copy and test old histories and feeds before any schema change. Version subsequent schemas explicitly; reject unknown future versions safely. Additional metric snapshots need source and observation timestamp, metric-specific coverage and permission state, with missing distinct from observed zero. Daily traffic rows are per UTC day; referrers and popular paths are *rolling-window aggregates* and must never be stored or summed as independent daily traffic. Cumulative asset downloads need stable asset IDs, reset/discontinuity evidence and interval coverage; a difference between observations is not a guaranteed daily total. Define storage limits, non-destructive migration and rollback against synthetic history before enabling new public fields. Every proposed public field requires separate disclosure approval because state Git history and artifacts cannot be recalled.
