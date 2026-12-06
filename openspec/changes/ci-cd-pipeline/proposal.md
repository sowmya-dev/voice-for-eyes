# Proposal: ci-cd-pipeline

## Why
Nothing checks a pull request or builds a release. Tests, vulnerability checks and the Docker build are run by hand.

## What Changes
- GitHub Actions checks on every pull request and push to `main`: tests, vulnerability checks (CodeQL, dependency review), Docker builds.
- Dependabot updates for vulnerable or old dependencies.
- After a merge to `main`: push both images to GitHub's container registry and publish a GitHub Release with the Docker Compose file that runs them.

Only GitHub's own features and actions are used.

## Capabilities

### New Capabilities
- `ci-cd-pipeline`: see [`specs/ci-cd-pipeline/spec.md`](specs/ci-cd-pipeline/spec.md).

### Modified Capabilities
None.

## Impact
New files under `.github/`. No change to the app. See [`openspec/traceability.md`](../../traceability.md).
