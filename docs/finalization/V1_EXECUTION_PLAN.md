# V1 execution plan

## Standing usage protocol

The owner's 20 December resumption instruction supersedes the former shutdown policy. Apply it in every session of this assignment. Use **remaining** allowance and the lowest applicable window. Check regularly and before expensive work. Allow for delays in the meter and checkpoint early. If the meter is unavailable or unreliable, say so, use conservative intervals and save frequent resumable checkpoints.

- Above 20% continue normal engineering, committing coherent units and updating these records.
- At roughly 20% through 16%, begin controlled shutdown. Stop new major work and scope expansion. Safely finish or checkpoint the active unit. Avoid lengthy work. Update progress now.
- At 15% through 10%, final checkpointing only. Conclude active operations safely, preserve all work, run essential targeted validation if time permits, commit and push appropriate changes and record anything incomplete. Prepare the handover.
- Finish before 9%. At 9% or below immediately stop implementation and all tool calls, commands, tests, investigations and Git or deployment operations. End the session. Keep this reserve untouched.

Every checkpoint records branch and SHA, changes, tests, unfinished work, blockers, working tree, migration and deployment state, active operations and exact next action. The usage handover also names commits pushed, closest available allowance, verification limits and whether shutdown completed. A handover is separate from the full release report.

## Release sequence

1. Record local, remote and deployment state. Back up existing local volumes and reproduce the startup issue. Establish a clean local test stack and run schema and isolation checks.
2. Reproduce lint, real TypeScript compilation, tests, build and audits. Repair high-impact tooling and dependency failures. Keep local and CI checks reproducible.
3. Complete account lifecycle, owner-scoped data access and subject lifecycle. Exercise data writes and optimistic concurrency against local Supabase.
4. Finish syllabus, notes, papers, planning, analytics, settings and legacy transfer. Review UX, realistic data boundaries, AI fallback, security and PWA behavior.
5. Run browser workflows with synthetic users, narrow and wide screens, keyboard and failure paths. Inspect production bundles and re-run all gates. Update the README, operator guide and QA evidence.
6. Review the full diff, synchronize again, push checkpoints, obtain passing candidate CI and a preview. Any hosted schema operation needs local rehearsal, two-user proof, target verification and a verified hosted recovery path first.
7. Integrate, verify main CI and deployment SHA, smoke-test production with identifiable synthetic data and clean it up. Check release history again before publishing the tag and stable release. Record the final result.
