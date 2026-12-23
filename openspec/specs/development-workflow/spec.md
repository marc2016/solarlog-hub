# development-workflow Specification

## Purpose

How a request becomes an issue, a specification, a pull request and a release.

## Requirements

### Requirement: Issue, specification, pull request
Every requested change SHALL have a GitHub issue. When work on it starts, an OpenSpec change with proposal, specification and tasks SHALL be written before the code. The pull request SHALL link the issue so that merging closes it.

#### Scenario: New feature
- **WHEN** a feature is requested
- **THEN** an issue exists, `openspec/changes/` holds the change that names the issue, and a pull request with `Closes #<n>` carries both specification and code

### Requirement: Specifications stay valid
The pull request checks SHALL validate all OpenSpec specifications and changes.

#### Scenario: Broken specification
- **WHEN** a specification has a requirement without a scenario
- **THEN** the pull request check fails
