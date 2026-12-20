# Engineering decisions

- Preserve the matched Git revision and deployment ID as the code recovery point. Database recovery has its own verification gate.
- Use authenticated Git, GitHub CLI and Vercel CLI where the corresponding connector is read-only or lacks team access. Verify scope before each hosted action.
- Reuse the existing typed Supabase domain tables and owner-checked, version-aware writes. Prefer the simplest compatible design. A second document store would duplicate ownership rules.
- Never infer ownership from the active account on a shared device. Keep legacy data intact and out of the normal read path.
- Target the production Node 24 line for CI. Validate the actual TypeScript projects and keep compiler checks enabled.
- Prefer explicit online writes and deterministic study guidance. Local mocks, example curricula and unverified grade predictions cannot substitute for real student data.
- Catalogue labels identify the qualification and subject. The included development sections are fixtures, so personal outcomes and imported CSV rows populate study progress. Store chapter, subtopic and outcome rows together in a single insert, and use the database RPCs for versioned confidence, notes and soft deletion.
