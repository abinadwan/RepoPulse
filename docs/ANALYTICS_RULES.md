# Analytics rules

## Traffic counting and coverage

Use UTC half-open intervals `[start,end)`: day begins at midnight, ISO week Monday, month first day, year January 1. Mark coverage against the selected range, including clipped edge buckets; never implicitly compare a partial bucket to a complete one without labeling coverage. Sum accepted daily view/clone counts only; omit missing cells, report observed versus expected days, and do not display a number when no data exists. Current-day partial values are separately labeled, not mixed into finalized totals. Never sum rolling-window totals. Daily unique counts may be shown individually or summed with the label **sum of daily uniques**; a person appearing on two days contributes twice. Never infer period or cross-repository unique people.

## Offline legacy analytics

These rules describe retained private history. The live dashboard, feed and exports do not include these metrics or operation health.

For stars, forks and subscribers show latest observed level within each bucket with its timestamp, never the sum of levels. Compare endpoints as a labeled net change only when both exist; a decrease can be real. Release assets report latest observed cumulative totals by stable ID, and deltas only between available comparable samples without resets. First sightings have no baseline, absent assets do not become zero, and any delta spanning missing days represents an observation interval, not apportioned daily downloads. Do not sum overlapping deltas. Flag decreases as discontinuities rather than turning them into negative downloads. Reject any delta crossing a persisted asset discontinuity, even if later upserts make the latest daily counter look higher than the previous day's. For example, 100 followed by 10 then 120 on the same day cannot yield a delta of 20. Likewise, if yesterday's count was 100 and today the inventory reports 150, omits the asset, then reports 120, the retained 150 baseline detects a discontinuity and suppresses the apparent +20. Exclude generated archives and do not equate downloads to installations.

Referrers and popular paths are captured top-10 rolling snapshots: show the latest available observation within the selected range and its timestamp, not a date-range sum. Not listed does not imply zero. Operation health records the last successful collection separately from date coverage. A 48-hour stale threshold is a proposal, not a dashboard alert.

## Dashboard and exports

The dashboard filters the feed by UTC date, **including both selected dates**. It sums non-null daily views and clones separately and reports the number of observed days for each. The two series use one count axis. Their paths break at unobserved dates or null metrics. An optional comparison shows both repositories' totals and observed days for the same date filters; the observed dates themselves can differ. The chart, table and exports use the primary repository.

The v1 demo CSV contains `date,views,clones`. Live v2 CSV adds `uniqueViews,uniqueClones,viewsState,clonesState`, regardless of the selected chart mode. Null counts produce empty cells. JSON retains the feed version, dataset kind, primary label and filtered daily rows, including nulls. Live JSON also includes `updatedAt` for the feed, not individual collection timestamps. Neither format adds missing dates, filter bounds, coverage summaries or a comparison series. Partial states can appear, but partial counts and private metrics cannot.
