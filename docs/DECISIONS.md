# vNext architectural decisions

Historical accepted decisions remain in [ADR.md](ADR.md); this register records **proposals**, not approvals or implementation.

| ID | Status | Decision and rationale | Alternatives and consequences |
| --- | --- | --- | --- |
| VN-01 | Proposed | Keep P01 self-monitoring behind explicit enrollment and existing public identity/approval gates; review exclusion and write boundary first. | Removing the exclusion alone is unsafe; omitting self-monitoring fails the first vNext objective. |
| VN-02 | Proposed | Preserve v1 history and introduce versioned, non-destructive extensions only when required; keep metric-level coverage. | Resetting/reinitializing loses evidence; new formats increase migration/test burden. |
| VN-03 | Deferred | Select chart rendering technology in the dashboard implementation batch using bundle size, accessibility, performance, license and chart capability evidence. | Existing native SVG/Canvas may suffice; a library adds dependency and bundle cost. Do not install one in P00. |
| VN-04 | Proposed | Separate source-read, state-write and deployment authorities; review actual branch protections and effective grants before production activation. | Code restrictions cannot scope a Contents token to one branch; operational controls and review are necessary. |

Owner approval is required before material proposed decisions change runtime behavior. No production branch or `repopulse-state` change follows from this register.
