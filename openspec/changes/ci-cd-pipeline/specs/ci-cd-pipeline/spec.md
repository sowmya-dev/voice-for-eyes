# Spec Delta

## Purpose
Every change is tested, scanned and built before it merges, and a merge to `main` is released.

## ADDED Requirements

### Requirement: Checks on every change
The system SHALL run, on every pull request and every push to `main`, the backend tests, the web tests, the ground-rule check, a code and dependency vulnerability check, and a build of both Docker images without pushing them.

#### Scenario: Tests run
- **WHEN** a pull request is opened or updated
- **THEN** the backend tests, the web tests and the ground-rule check run

#### Scenario: Vulnerabilities checked
- **WHEN** a pull request is opened or updated
- **THEN** CodeQL scans the code, and a dependency review fails the check on a newly added dependency with a known high-severity vulnerability

#### Scenario: Images build
- **WHEN** a pull request is opened or updated
- **THEN** both Docker images are built, and the compose file is checked, with nothing pushed

#### Scenario: Failing check
- **WHEN** any of these fails
- **THEN** the pull request shows the failure

### Requirement: Dependency updates
The system SHALL open update pull requests for the Python, npm, Docker and GitHub Actions dependencies each week.

#### Scenario: Weekly updates
- **WHEN** a week has passed
- **THEN** Dependabot opens pull requests for outdated or vulnerable dependencies

### Requirement: Release after merge to main
The system SHALL, after a merge to `main` whose checks pass, push both images to GitHub's container registry tagged with the commit and `latest`, and publish a GitHub Release holding a Docker Compose file that runs those images, and `.env.example`.

#### Scenario: Images pushed
- **WHEN** a commit lands on `main` and its checks pass
- **THEN** the web and backend images are in the registry with the commit tag and `latest`

#### Scenario: Release published
- **WHEN** the images are pushed
- **THEN** a GitHub Release carries a compose file that names those images at that commit, and `.env.example`

#### Scenario: Not on pull requests
- **WHEN** a pull request runs
- **THEN** nothing is pushed and no release is made
