# Planner

The active planner reuses calendar events, chapter deadlines, planned papers and reflections. Tasks use the existing other type, assignments use deadline, and source metadata distinguishes the two from older records. The new fields support priority, completion, optional learning outcome and reminder selection. The composite foreign key requires a matching user, subject and outcome. Version checks prevent lost updates. Existing paper plans retain their own review action and earlier clients can still use the original RPC.

Today and Next 7 days use local calendar dates, including today. All-day dates retain their stored calendar day across zones. Overdue means unfinished tasks, assignments and sessions from earlier days. Dated exams stay in history. Reopening a task returns it to the appropriate dated view. The planner permits editing, rescheduling, completing, reopening and soft deletion. A chapter deadline can be marked complete or reopened. Daily and overdue notifications are separate opt-in summaries. Recurring academic tasks are outside this first planner implementation.

## Validation

The local schema backup and transaction rollback preceded QA migration 20261222012036. Ninety assertions passed across nine database suites including planner ownership, expiry of stale versions and completion rules. The generated types were refreshed from the local schema.

Edge browser scenario `e2e/student.spec.ts` passed on 22 December 2026, using an 820×1180 viewport and an independent 375×812 session. Verified multi-qualification setup, cross-qualification import warning and correction, 180 outcomes, navigation across the render boundary, a revision-linked task, reminder lead and priority, persistence after reload, completion and reopening across sessions, rescheduling to overdue, return-link focus, soft deletion and a custom subject after reload. The run exposed a competing workspace focus handler. The route now defers to explicit highlight targets. Synthetic account cleanup was confirmed. This checks browser interaction, not physical hardware delivery.
