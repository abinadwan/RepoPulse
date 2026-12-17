# Contributing to RepoPulse

External contributions are not open at this stage. These guidelines apply to current collaborators. Follow the [Code of Conduct](CODE_OF_CONDUCT.md) in all project spaces.

## Reporting a problem or suggesting a change

For a suspected vulnerability or data exposure, follow the [security policy](SECURITY.md) instead of opening an issue or pull request.

Search existing issues first. Use the bug report form for unexpected behavior or the feature request form to describe a problem and the outcome you want. Use only synthetic examples, including in screenshots. Never share credentials, real metrics, private configuration, logs or private imports.

## Preparing a pull request

1. Check the [security model](docs/SECURITY_MODEL.md) for data-handling rules. Start a focused branch from `main` and target `main` with your pull request. Never force-push or overwrite history.
2. Write in English. For behavior changes, add a test that demonstrates the problem before changing the code when practical. Run `node --test` with synthetic fixtures. For documentation, check the affected links and examples.
3. For storage, migration or publication changes, verify before the first Git write that the data contains only allowed public fields and records. Checking the rendered dashboard alone is not enough. Use synthetic data to test the inclusive cutoff and confirm that nonpublic or mismatched targets are rejected. Never include an installation's state branch in distributed source.
4. Explain the change and list the revision, runtime, cases checked, results and any limitations. Identify the sources and licenses of reused assets or dependencies. Request independent review for material changes.
