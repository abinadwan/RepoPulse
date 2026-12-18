# GitHub REST contracts

Design for GitHub.com; use bearer authentication, JSON Accept header `application/vnd.github+json`, and explicit API version `2026-03-10` (verify live before release). All target requests are GET. Define `R = /repos/{owner}/{repo}`. Validate/encode segments; request only `https://api.github.com`. Persist an allowlisted projection, never the raw response (repository responses can include a temporary clone token).

## Live workflow endpoints

| GET path | Consumed response | Minimum fine-grained repository permission | Pagination | History and cadence |
| --- | --- | --- | --- | --- |
| `R/traffic/views?per=day` | `count`, `uniques`, `views[]` with `timestamp`, `count`, `uniques` | Administration: read | None documented | Last 14 days, UTC, visitor graph hourly |
| `R/traffic/clones?per=day` | Same envelope with `clones[]` | Administration: read | None documented | Last 14 days, UTC, full clones (not fetches), graph hourly |
| `R` | `id`, `full_name`, `private`, `visibility` | Metadata: read | No | Current identity and visibility, no documented refresh SLA |

## Legacy collector reference

These endpoints and additional fields document the original collector. They are not part of the live request or permission set.

| GET path | Consumed response | Minimum fine-grained repository permission | Pagination | History and cadence |
| --- | --- | --- | --- | --- |
| `R/traffic/popular/referrers` | Array of `{referrer,count,uniques}` | Administration: read | None documented | Top 10 over last 14 days; graph daily |
| `R/traffic/popular/paths` | Array of `{path,title,count,uniques}` | Administration: read | None documented | Top 10 over last 14 days; graph daily |
| `R` | Live metadata fields plus `node_id`, `stargazers_count`, `forks_count`, `subscribers_count` | Metadata: read | No | Current snapshot, no history or documented refresh SLA |
| `R/releases?per_page=100` | Array of `id`, `node_id`, `tag_name`, `name`, `draft`, `prerelease`, `published_at` | Contents: read | Link next; default page size 30, max 100 | Current visible releases only; tags alone excluded; no history or documented refresh SLA |
| `R/releases/{release_id}/assets?per_page=100` | Array of `id`, `node_id`, `name`, `state`, `download_count` | Contents: read | Link next; default page size 30, max 100 | Current visible assets only; only uploaded assets included in metrics; no history or documented refresh SLA |

Legacy collection uses authentication for consistent quotas and private support, even where public metadata and published release data are anonymously available. Exclude draft releases even if visible; include published prereleases and label them. `subscribers_count`, not `watchers_count`, gives watchers; reject absence instead of substituting a star count. Asset counts exclude archive URLs, clones and installations.

## Request safety and live authorization

Traffic docs require repository write/push access for the underlying actor; this is distinct from the read-only token grant. Verify credentials with an authorized live run; do not request token write access as a workaround. Graph refresh is not an API availability SLA.

Accept next-page links and redirects only after checking HTTPS, exact host, exact operation and resource (including release ID for asset pages), only approved pagination query changes, and no embedded credentials; detect loops and cap pages. For renamed repositories verify stable identity before attributing data. Bracket each staged series (all pages included) with metadata checks on its effective slug against the pinned ID. Any redirect changing the effective slug aborts the series and requires fresh identity resolution, never mixing old and new pages. On identity mismatch or failed final verification discard staged samples. These slug endpoints provide no transactional identity binding; a swap and restoration between checks remains undetectable. Duplicate or conflicting IDs mark the traversal partial. Even a successful traversal is not an authoritative point-in-time inventory; unseen items are unobserved, not deleted.

Primary limits depend on credentials: unauthenticated 60/hour per IP, personal authenticated generally 5,000/hour, GitHub App installation at least 5,000/hour with documented scaling and Enterprise Cloud differences; Actions `GITHUB_TOKEN` normally 1,000/hour/repository, not the selected-target token. Published secondary thresholds include 100 concurrent requests and 900 REST points/minute; limits can change and are not throughput targets. Process requests sequentially. Use `Retry-After` and `X-RateLimit-Remaining`/`X-RateLimit-Reset`; when both specify a wait, honor the later one. For a throttled response without usable hints, wait at least one minute or defer if over budget. Allow up to 3 total attempts per request, bounded timeout/backoff with jitter and a run deadline; do not retry ordinary permission, schema or not-found errors. Classify 401 as authentication, 429 as throttled by status (use the conservative fallback when no timing is supplied), 403 as throttled only when supported by headers or recognized rate-limit response, 403 otherwise as forbidden, 404 as inaccessible or absent (not proof of deletion), and transient network/5xx as retryable. Store only allowlisted error categories and status; preserve prior data on failure.

The live workflow uses one fine-grained read-only PAT for metadata and daily traffic (views and clones) only. Live persistence and projection require a matching pinned ID and name, `visibility: "public"` and `private: false`. Recheck identity and visibility before deployment. The installation repository's `GITHUB_TOKEN` writes approved normalized JSON to `repopulse-state`; it is not the collection credential.

## vNext proposal (not implemented)

P01 must review the installation-repository exclusion in `src/automation/targets.mjs` before changing it. The exclusion currently prevents an enabled target whose slug or pinned ID matches the state-writing installation destination; this guards the trust boundary, not merely a dashboard choice. The collection PAT remains read-only for approved target metadata/traffic; the native state writer must be confined by workflow/ref validation and independently verified effective permissions. A Contents grant is not branch-scoped, so code-level destination checks alone cannot prove unauthorized writes impossible. Retain public visibility, stable numeric identity, approval cutoff and publication checks; evaluate whether Pages verification or collector requests create measured self-traffic. No live traffic call or credential change is authorized by this document.

Phase 2 (v0.2.x, distinct from P02 collection reliability) may add snapshot metadata (stars, forks, `subscribers_count`), rolling 14-day top referrers/paths and rate-limit observations under explicit capability gates. These do not supply retrospective daily history. Phase 4 (v0.4.x) issue, PR, commit and language endpoints and Phase 6 (v0.6.x) Actions endpoints need separate endpoint, pagination, permission and quota reviews before implementation; public metadata availability does not authorize private data publication. P05/v0.5.x release-asset download counts are cumulative observed counters, not clone counts or direct daily downloads. Consult the linked official references above and verify current grants/API behavior when each batch begins.

## P02 resource budgets

Per collection: at most 400 HTTP attempts and 180 seconds, with sequential requests, a 10-second timeout per attempt and a 60-second maximum retry wait. Longer required waits defer collection rather than retrying early. Per paged operation: at most 20 pages of up to 100 entries. Per response: at most 2 MiB of decoded HTTP body bytes, JSON depth 24 and 1,000 entries per array; stored free-text fields are capped at 1,024 characters. These caps bound run time and memory for small self-hosted instances; exceeding a cap does not imply that a repository or asset was deleted.

Official sources (reviewed 2026-12-09, Asia/Riyadh): [Traffic endpoints](https://docs.github.com/en/rest/metrics/traffic), [traffic graph](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-traffic-to-a-repository), [repository metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository), [watching terminology](https://docs.github.com/en/rest/activity/watching), [releases](https://docs.github.com/en/rest/releases/releases#list-releases), [assets](https://docs.github.com/en/rest/releases/assets#list-release-assets), [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), [pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api). No live metrics were requested in P01.
