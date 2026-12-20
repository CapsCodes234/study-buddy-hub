# Study Buddy Hub v1.0 release evidence

[Pull request and validation history](https://github.com/CapsCodes234/study-buddy-hub/pull/5) · [Stable release record when published](https://github.com/CapsCodes234/study-buddy-hub/releases/tag/v1.0.0) · [Live application](https://study-buddy-hub.vercel.app/)

This file records the engineering scope and pre-integration evidence. The authoritative final disposition depends on the merged SHA, main CI, the production alias and the published GitHub release. A preview alone does not establish production readiness.

## Changes

- Replaced active device-wide academic reads and writes with owner-scoped queries, typed database operations and explicit error handling. Session and route changes isolate accounts.
- Added password recovery, profile controls, custom subject editing, verified archive/restore, personal CSV outcomes, chapter dates, notes and confidence.
- Separated unmarked plans from scored attempts, preserved repeats and zero marks, and added component comparisons, reminders, study sessions and weekly reflections.
- Documented data portability, previous JSON backup transfer and the account deletion procedure. Preserved the original browser data.
- Repaired TypeScript and dependency checks, standardized CI on Node 24 and consolidated installation metadata, service worker behavior and deployment policy.

## Evidence and release conditions

The [baseline](V1_BASELINE_AUDIT.md), [scope](V1_RELEASE_SCOPE.md), [verification log](V1_VALIDATION.md), [decisions](V1_DECISIONS.md) and [progress](V1_PROGRESS.md) identify the original SHA, recovered infrastructure, tests and remaining gates. The release uses the existing 17 migrations, with no new database, storage, AI or function dependency. The [operator guide](../qa/V1_OPERATIONS.md) gives the rollout and recovery sequence. For a final decision compare the main build SHA with the deployment and release target.

## Limits

Study guidance is rule-based. Syllabus content is personal. The archive is plaintext, file import targets pre-v1 backups, and multi-step import can require a reload and retry. Network access is required to save. Local mailbox delivery and production redirect settings were tested separately. Real inbox deliverability, push notifications, full offline editing, licensed course coverage and live generative AI are outside the verified scope.
