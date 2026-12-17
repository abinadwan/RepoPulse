# Changelog

## Unreleased — v0.1.1

- Run public traffic collection, JSON history storage and GitHub Pages deployment in one installation repository. One opt-in workflow on `main` handles manual initialization, manual collection and daily runs.
- Save only approved traffic in readable `history.json` on `repopulse-state`. Approving a target authorizes permanent disclosure of its eligible traffic in Git. Migration excludes private data and unrelated analytics; keep the original backup separate.
- Use two environment secrets: a read-only personal access token (PAT) for target repositories and the target approvals. Native job permissions handle state writes and deployment.
- Pin repository identity with `expectedId`, set the first eligible date with the inclusive `publishFrom` cutoff, and recheck public visibility before deployment. Keep the credential-free demo and synthetic CI separate from live publication.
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
