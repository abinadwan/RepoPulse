# Test suite and CI optimization audit

## Executive summary and comparison points

Draft PR #25 targets protected `main` at `9eb4bc8cb5204a0445872f7880043d753bb5f734`. A is the encrypted baseline (`0d4b79a62bc1e291e7d4f57398be5d113314f133`); B is the completed JSON implementation before CI optimization (`9fd8ca6187e46b2cd6057f182d6e5d15fc328158`); C is the measured optimized implementation (`dc62f12d58da7e9d17de47b341fe060c068d45ae`). The subsequent documentation commit records C's measurements without changing executable code. Option B repaired the 20 failures below; CI optimization did not remove tests. See the [test inventory](TEST_INVENTORY.md) for dispositions.

## Baseline measurements

| Snapshot | Node tests | Source line coverage | Source branch coverage |
| --- | --- | --- | --- |
| Clean committed PR head, Node 24.22.3 | 98 passed | 95.87% | 91.72% |
| Local in-progress Option B, Node 26.10.0 | 105: 85 passed, 20 failed | 87.52% | 90.68% |
| B, Node 24.22.3 and 26.10.0 | 107 passed on each | 96.23% | 92.00% |
| C, Node 26.10.0 | 107 passed | 96.23% | 92.00% |

Node's built-in test reporter measured lines and branches for `src/**/*.mjs`. It did not report statements separately. The local results are diagnostic only, not an equivalent before/after comparison.

## Original 20 local failures

The initial diagnostic suite ran ahead of the implementation. The failures below describe that snapshot, not the latest working tree. None justifies deleting a test to make CI pass.

| # | Expected behavior under test | Cause at the diagnostic snapshot |
| --- | --- | --- |
| 1 | Reject writes from obsolete `main` or after a default-branch change | Old store rejected keyless configuration before the revision check. |
| 2 | Explicit orphan initialization and canonical readable JSON round trip | Same key guard; no JSON initialization exercised. |
| 3 | Reject invalid settings, private history and nonpublic fields before requests | Same key guard prevented the public-schema rejection cases from running. |
| 4 | Use generic no-reply commit identities | Same key guard; no commit request reached. |
| 5 | Bound blob reads, reject byte mismatch and cancel oversized streams | Same key guard; no blob read reached. |
| 6 | Reject corrupt Git objects, wrong repository and unexpected state trees | Same key guard; no Git object verification reached. |
| 7 | Reject malformed, lossy, duplicate, noncanonical or private JSON even with matching Git hashes | Same key guard; no JSON validation reached. |
| 8 | Preserve observed zeros and permit valid later traffic corrections | Same key guard; no retention comparison reached. |
| 9 | Verify the exact new revision and contents by readback | Same key guard; no write or readback reached. |
| 10 | Refuse changed/deleted refs, mismatched response SHAs and non-fast-forward writes | Same key guard; no ref operation reached. |
| 11 | Reject racing initialization and a ref change before publication | Same key guard; no concurrency path reached. |
| 12 | Bound reads and reject wrong identity, redirects, error bodies and ambiguous missing state | Same key guard; no storage transport reached. |
| 13 | Validate offline and emit only a sanitized comparison | The private importer reported its old contract instead of the approved public projection and comparison. |
| 14 | Create once with only approved traffic, zeros, gaps and states | The private importer still targeted the full private history/keyed store contract. |
| 15 | Honor the inclusive cutoff and exclude earlier, private, future and unrelated data | The old importer did not filter the persisted records to that public scope. |
| 16 | Reject empty approved public selections without metadata or storage requests | The old selection logic could accept private records not eligible for public output. |
| 17 | Reverify public identity on every apply and fail closed without sensitive diagnostics | The previous private import path lacked the required authenticated current-public metadata check. |
| 18 | Treat exact approved-history replay as a verified no-op | The previous replay check used the old private history/storage contract. |
| 19 | Align the release-note heading and planned stable tag with the approved title | The heading still used “draft release notes.” |
| 20 | Document permanent Git disclosure and the two-secret installation | Active documentation still described the encrypted model. |

## Verification plan

- **A — Reconcile Option B.** Finish the public JSON schema, bounded Git persistence and readback, validated migration, and release/documentation alignment. Require the entire local suite plus permanent synthetic install and migration rehearsals to pass. Preserve identity, disclosure, integrity, concurrency and credential-isolation tests; replace only encryption-specific or retired cross-repository behavior.
- **B — Audit and simplify verification.** Compare each baseline test with the candidate assertion or record why the behavior no longer exists. Consolidate only equivalent assertions. Retain the Node/OS and browser matrices, scanner jobs and required check contexts. Review trigger and concurrency changes separately from the storage implementation so regressions can be attributed to the right change.
- **C — Measure the reviewed draft head.** Re-run equivalent clean-source coverage with the same Node version and source scope; distinguish line/branch coverage from unavailable statement coverage. Once an authorized push triggers checks, verify every required context on the exact SHA. Report check and runner-job counts, summed runner seconds and workflow execution spans using the baseline method, and list remaining hosted behavior gaps. Do not infer billed usage or production readiness from synthetic results.

| Hosted workflow and event | Jobs | Summed runner seconds | First job start to last job end (seconds) |
| --- | ---: | ---: | ---: |
| [Synthetic Pages PR](https://github.com/abinadwan/RepoPulse/actions/runs/49913370121) | 1 | 11 | 11 |
| [Security PR](https://github.com/abinadwan/RepoPulse/actions/runs/49913370229) | 4 | 66 | 24 |
| [Node PR](https://github.com/abinadwan/RepoPulse/actions/runs/49913370356) | 4 | 70 | 34 |
| [Browser PR](https://github.com/abinadwan/RepoPulse/actions/runs/49913370132) | 3 | 152 | 79 |
| [Browser push](https://github.com/abinadwan/RepoPulse/actions/runs/49913364588) | 3 | 153 | 59 |
| [Node push](https://github.com/abinadwan/RepoPulse/actions/runs/49913364739) | 4 | 71 | 25 |
| [Security push](https://github.com/abinadwan/RepoPulse/actions/runs/49913364471) | 4 | 68 | 27 |
| [CodeQL](https://github.com/abinadwan/RepoPulse/actions/runs/49913365866) | 2 | 80 | 44 |

Baseline: 26 successful checks (25 runner jobs and one CodeQL summary), 671 runner seconds (11.18 minutes) across push, PR and CodeQL. Job times are from the Actions jobs API, not billed minutes. Per-workflow spans exclude time before the first job starts. This is one measured comparable revision, not a historical average or cost estimate.

## Required checks and proposed CI comparison

GitHub reports only `main` as a protected branch and no remote `develop` branch. Effective `main` rules require strict status checks: `Gitleaks history scan`, `Semgrep static analysis`, `npm dependency audit`, `zizmor workflow audit`, `verify` for Ubuntu and Windows × Node 24.21.0 and 26.14.0, and `browser` for Chromium, Firefox and WebKit. One Ubuntu Node 26 context appears twice in the rule; no rules were changed.

The verification workflows keep those job names and matrices, run on PRs to main and pushes to main, and remove duplicate feature/fix/release push execution. Branches without a PR no longer get automatic checks. Weekly and manual security triggers remain. No change to dependencies, caches, job parallelism, or cancellation: the measured duplication is removed at the trigger, while pinned installs and full-history scans retain their existing trust boundaries. Live workflow concurrency and credentials are unchanged by C.

## Hosted measurements after integration and optimization

Columns are summed runner seconds / first job start to last job completion in seconds. Links identify the measured run.

| Workflow | B | C |
| --- | --- | --- |
| Node PR, four parallel Linux/Windows Node jobs | [63 / 36](https://github.com/abinadwan/RepoPulse/actions/runs/50047880155) | [73 / 25](https://github.com/abinadwan/RepoPulse/actions/runs/50048214412) |
| Browser PR, Chromium/Firefox/WebKit | [150 / 63](https://github.com/abinadwan/RepoPulse/actions/runs/50047880138) | [160 / 90](https://github.com/abinadwan/RepoPulse/actions/runs/50048214517) |
| Synthetic Pages PR, one build | [10 / 10](https://github.com/abinadwan/RepoPulse/actions/runs/50047880143) | [11 / 11](https://github.com/abinadwan/RepoPulse/actions/runs/50048214436) |
| Security PR, four parallel scanners | [72 / 47](https://github.com/abinadwan/RepoPulse/actions/runs/50047880242) | [68 / 27](https://github.com/abinadwan/RepoPulse/actions/runs/50048214364) |
| CodeQL, Actions and JavaScript/TypeScript | [86 / 55](https://github.com/abinadwan/RepoPulse/actions/runs/50047877186) | [77 / 45](https://github.com/abinadwan/RepoPulse/actions/runs/50048207485) |
| Node push | [69 / 21](https://github.com/abinadwan/RepoPulse/actions/runs/50047877676) | Not triggered |
| Browser push | [125 / 58](https://github.com/abinadwan/RepoPulse/actions/runs/50047877635) | Not triggered |
| Security push | [65 / 28](https://github.com/abinadwan/RepoPulse/actions/runs/50047877612) | Not triggered |

B passed 26 checks and used 640 runner seconds (10.67 minutes). C passed 15 checks including all 11 unique required checks and used 389 runner seconds (6.48 minutes): 251 fewer runner seconds (4.18 minutes, 39.2%) for this sampled cycle. The PR browser run took longer, so this does not establish lower PR latency or billed cost. C still ran Semgrep, Gitleaks, zizmor, npm audit and managed CodeQL. Verification jobs retain `contents: read`; live initialization/collection and Pages deployment are separately gated and were not run. Synthetic rehearsal does not validate hosted live tokens, scheduler behavior, real data, or publication. No production operations, release or settings changes were performed.
