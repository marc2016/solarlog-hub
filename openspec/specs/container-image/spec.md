# container-image Specification

## Purpose

How the Docker image is built, tested and published, and how the container behaves.

## Requirements

### Requirement: Published image
A push to `main` or of a version tag SHALL build the image for linux/amd64, linux/arm64 and linux/arm/v7 with GitHub Actions and publish it to `ghcr.io/marc2016/solarlog-hub`. `main` SHALL publish `latest`, `edge` and the short commit id. A tag `vX.Y.Z` SHALL publish `X.Y.Z` and `X.Y`.

#### Scenario: Merge to main
- **WHEN** a pull request is merged
- **THEN** `ghcr.io/marc2016/solarlog-hub:latest` is the merged state

#### Scenario: Release
- **WHEN** the tag `v1.2.3` is pushed
- **THEN** the image is available as `1.2.3` and `1.2`

### Requirement: Pull requests are checked, not published
A pull request SHALL run lint, unit tests, UI tests, the image build for all platforms, the integration test and the migration test. It SHALL NOT publish an image.

#### Scenario: Failing integration test
- **WHEN** the image built from a pull request does not import the test data
- **THEN** the check fails and nothing is published

### Requirement: Image runtime
The image SHALL run as a non-root user, keep its configuration in the volume `/data`, expose port 8080 and have a health check on `/health`.

#### Scenario: Start
- **WHEN** the container is started with an empty volume
- **THEN** it becomes healthy and serves the web interface on port 8080
