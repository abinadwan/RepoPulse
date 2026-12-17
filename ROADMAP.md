# Roadmap

## RepoPulse v0.1.1 — Single Repository Architecture

The next planned release brings public traffic collection, readable JSON history and Pages deployment into one repository. Keep the bilingual dashboard, CSV and JSON exports, and credential-free demo. See the [changelog](CHANGELOG.md) and [draft release notes](docs/RELEASE-v0.1.1.md).

### Before release

- Rehearse a new installation and a migration with synthetic history. Check that the saved state contains only approved public traffic and that replaying the same import leaves it unchanged. Verify that rollback preserves newer observations.
- Review both protected environments, branch rules and job permissions independently. Confirm that missing state, invalid data or a conflicting writer cannot silently reset history.
- Check that a change in repository identity or visibility blocks unsafe publication. Inspect the final Pages package for sensitive data.
- Run the supported Node.js and browser checks, review the distribution and verify the private vulnerability-reporting channel.

Hosted verification, production activation, tagging and publication each require separate owner approval. A passing local test suite does not verify a hosted deployment.
