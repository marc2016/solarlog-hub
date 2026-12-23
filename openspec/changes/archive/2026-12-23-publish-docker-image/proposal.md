# Proposal

## Why

Issue #3. Solarlog Hub is meant to run as a container, so every merged state should be available as an image.

## What Changes

- GitHub Actions build the image and publish it to the GitHub Container Registry
- Pull requests build and test the image without publishing it

## Capabilities

### New Capabilities
- `container-image`: image contents, tags and checks

### Modified Capabilities

None.

## Impact

`Dockerfile`, `.github/workflows/`. The workflow uses the `GITHUB_TOKEN` of the repository, so no extra secret is needed.
