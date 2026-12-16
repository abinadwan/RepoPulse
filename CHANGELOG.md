# Changelog

## Unreleased — v0.1.1

- Run collection, encrypted history storage and GitHub Pages deployment in one installation repository. One opt-in workflow on `main` handles manual initialization, manual collection and daily runs.
- Keep encrypted history on `repopulse-state`. Use one read-only target PAT and native job permissions for state writes and deployment. Existing installations must plan their migration before enabling the workflow.
- Pin repository identity with `expectedId`, limit publication with `publishFrom` and recheck public visibility before deployment. Keep the credential-free demo and synthetic CI separate from live publication.
- Link the first README badge to the latest stable GitHub Release. It tracks published releases, not this draft.

See the [draft release notes and migration guidance](docs/RELEASE-v0.1.1.md).

## v0.1.0 development history

- Refresh the dashboard and add localized traffic inspection, per-repository comparison bars with coverage, date reset, and feed retry.
- Add the RepoPulse brand kit, GitHub social preview, and synthetic documentation charts and dashboard captures.

- Align synthetic CI with main-based GitHub Flow.
- Add technology stack badges to the README.
- Establish project requirements, governance, and release gates.
- Add a read-only GitHub collector and validated, revision-checked private history storage. Verify Release Assets against an isolated private test fixture.
- Add a credential-free synthetic dashboard for daily views and clones with English and Arabic, responsive charts, and CSV/JSON exports. The Pages build packages only the synthetic site and license; it does not deploy.
- Rehearse an in-place upgrade without reinitializing history.
- Verify Windows and Linux on Node.js 24.21.0 and 26.14.0 LTS, and test the synthetic dashboard in Chromium, Firefox and WebKit.
- Release limitations: live asset evidence covers an isolated fixture, not all tracked repositories. Public deployment and distribution require separate approval and verified branch protection.
- Reject unsupported collector configuration fields, harden throttling and interrupted-response handling, and withhold ambiguous release asset attribution.
- Add an opt-in public traffic feed for Pages with daily unique counts, freshness and observation coverage.
