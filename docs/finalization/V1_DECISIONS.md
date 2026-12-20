# Engineering decisions

- Preserve the matched Git revision and deployment ID as the code recovery point. Database recovery has its own verification gate.
- Use authenticated Git, GitHub CLI and Vercel CLI where the corresponding connector is read-only or lacks team access. Verify scope before each hosted action.
- Reuse the existing typed Supabase domain tables and owner-checked, version-aware writes. Prefer the simplest compatible design. A second document store would duplicate ownership rules.
- Never infer ownership from the active account on a shared device. Keep legacy data intact and out of the normal read path.
- Target the production Node 24 line for CI. Validate the actual TypeScript projects and keep compiler checks enabled.
- Prefer explicit online writes and deterministic study guidance. Local mocks, example curricula and unverified grade predictions cannot substitute for real student data.
- Catalogue labels identify the qualification and subject. The included development sections are fixtures, so personal outcomes and imported CSV rows populate study progress. Store chapter, subtopic and outcome rows together in a single insert, and use the database RPCs for versioned confidence, notes and soft deletion.
- A blank score is a dated paper plan in the calendar. A score of zero is a result and participates in the equal-attempt mean. Converting a plan uses its ID as the attempt operation key. Database changes are unnecessary. Scheduled minutes describe the calendar only.
- Legacy JSON is file-only with explicit subject mapping and an ownership checkbox. Original IDs are inputs to stable operation keys scoped by user, target subject, source subject and record kind. Existing outcomes with conflicting names block import. The multi-step import can resume with the same file after a reload. Profile, settings, unrelated keys, components and old reminders stay out of the transfer. The v1 active-records JSON export is an archival copy.
- Keep the CLI version pinned for reproducible local migrations. The normal full-stack startup can exceed health deadlines under memory pressure. Use the reduced service set without Studio, Realtime, Edge Runtime, image transformations or Postgres Meta for everyday V1 development.
