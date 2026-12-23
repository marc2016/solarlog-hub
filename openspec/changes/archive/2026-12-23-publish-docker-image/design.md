# Design

## Context

The exporter already publishes for amd64, arm64 and arm/v7, and it often runs on a Raspberry Pi.

## Decisions

- **Build once on the runner's platform, copy into each image.** The app is plain JavaScript, so only the last stage differs per platform.
- **Two workflows:** `ci.yml` for pull requests, `publish.yml` for `main` and version tags. Only the second one may write packages.

## Risks / Trade-offs

- The first published package may be private. It then has to be made public once in the package settings on GitHub.
