# Architecture decision record

DEC-01 through DEC-12 were accepted for foundation planning. New material decisions need a rationale, alternatives, consequences, and owner approval before affected implementation.

| ID | Decision | Rationale and consequence |
| --- | --- | --- |
| DEC-01 | Vanilla JavaScript and Node.js LTS | Native Fetch and test runner avoid framework/runtime dependencies. |
| DEC-02 | Single-file HTML interface | Simple local distribution; application CSS and JS are inline, and JSON remains separate. |
| DEC-03 | JSON history | Portable, inspectable records; schema and write coordination are required. |
| DEC-04 | Arabic and English, RTL and LTR | Both directions require explicit UI verification. |
| DEC-05 | No runtime CDN | Offline use and fewer third-party requests; use native assets and SVG or Canvas. |
| DEC-06 | GitHub Template compatibility | Each consumer owns an independent instance. |
| DEC-07 | Separate public source and private data | A public source repository is not an analytics deployment. |
| DEC-08 | MIT | Preserve the original repository license verbatim. |
| DEC-09 | SemVer 2.0.0 | Compatibility is reported through version changes; initial target v0.1.0. |
| DEC-10 | Zero-footprint monitoring | Use read-only target APIs; no target-side files, workflows or settings. |
| DEC-11 | Protect main and develop before public release | Protection must be verified; this ADR does not authorize changing remote settings. |
| DEC-12 | DevOrch lifecycle | Use evidence-based phase gates, recovery checkpoints, and independent review where required. |

Baseline toolchain recommendation: Node.js 24 LTS, latest supported patched 24.x release available at provisioning time. Confirm against the official Node.js release schedule and actual `process.release.lts` before using it as verification evidence. No installation or system changes are included in P00.
