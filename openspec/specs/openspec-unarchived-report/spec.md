# openspec-unarchived-report Specification

## Purpose

Defines how a scheduled check finds OpenSpec changes that are on the default branch but were never archived, and how it reports them to the repo's owner.

## Requirements

### Requirement: Find changes that were not archived

The report SHALL list every folder directly under `openspec/changes/` on the default branch, except `archive/`, whose most recent commit is at least the configured number of days old. The default SHALL be 7 days.

#### Scenario: Old active change

- **Given** an active change last committed 8 days ago
- **When** the report runs with the default setting
- **Then** the change is listed with its last-changed date

#### Scenario: Recent active change

- **Given** an active change last committed 6 days ago
- **When** the report runs with the default setting
- **Then** the change is not listed

#### Scenario: Archived change

- **Given** a change under `openspec/changes/archive/` last committed 90 days ago
- **When** the report runs
- **Then** it is not listed

### Requirement: Keep one issue up to date

The report SHALL keep at most one open report issue per repo. It SHALL create the issue when changes are first listed, update it when the list changes, and close it when the list is empty. It SHALL edit only an issue that it opened.

#### Scenario: First unarchived change

- **Given** no open report issue and one listed change
- **When** the report runs
- **Then** one issue is created that names the change and how to archive it

#### Scenario: List unchanged

- **Given** an open report issue and the same list as the last run
- **When** the report runs
- **Then** the issue is not edited and no comment is added

#### Scenario: List changed

- **Given** an open report issue and a new listed change
- **When** the report runs
- **Then** the same issue is updated and no second issue is created

#### Scenario: All changes archived

- **Given** an open report issue and no listed changes
- **When** the report runs
- **Then** the issue is closed with a comment

#### Scenario: Nothing to report

- **Given** no open report issue and no listed changes
- **When** the report runs
- **Then** it succeeds and creates nothing

#### Scenario: Marker copied by a person

- **Given** an issue opened by a person that contains the report's marker
- **When** the report runs
- **Then** that issue is not edited or closed

### Requirement: Failures are visible

The report SHALL fail its run when it cannot read the changes or write the issue. It SHALL use only `contents: read` and `issues: write`.

#### Scenario: Missing issue permission

- **Given** a caller that does not grant `issues: write`
- **When** the report needs to create an issue
- **Then** the run fails with a message that names the missing permission
