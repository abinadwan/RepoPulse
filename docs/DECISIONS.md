# vNext architectural decisions

Historical accepted decisions remain in [ADR.md](ADR.md); this register distinguishes proposals from locally implemented decisions. Local implementation does not authorize production activation.

| ID | Status | Decision and rationale | Alternatives and consequences |
| --- | --- | --- | --- |
| VN-01 | Implemented locally; not activated | Keep default destination rejection; optional root-level `selfMonitoring: true` admits exactly one enabled own target only when both slug and pinned numeric ID match verified runtime installation identity. Preserve public visibility, cutoff and publication gates. | Removing the exclusion alone is unsafe; disabling opt-in retains previously public history. Synthetic verification and independent review are recorded in [PROGRESS.md](PROGRESS.md). |
| VN-02 | Proposed | Preserve v1 history and introduce versioned, non-destructive extensions only when required; keep metric-level coverage. | Resetting/reinitializing loses evidence; new formats increase migration/test burden. |
| VN-03 | Deferred | Select chart rendering technology in the dashboard implementation batch using bundle size, accessibility, performance, license and chart capability evidence. | Existing native SVG/Canvas may suffice; a library adds dependency and bundle cost. Do not install one in P00. |
| VN-04 | Implemented in code; operational verification pending | Separate read-only collector PAT, native state writer and deployment authorities; require effective branch/ruleset and environment review before production activation. | Code restrictions cannot scope a Contents token to one branch; operational controls and review are necessary. Automation-related traffic effects remain unverified and must not be estimated away. |

Owner approval is required before material proposed decisions change runtime behavior. No production branch or `repopulse-state` change follows from this register.
