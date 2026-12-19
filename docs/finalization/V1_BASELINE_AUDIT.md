# V1 baseline audit

## Recovery point, 19 December 2026 UTC

GitHub, the fetched origin/main and local main agreed on `b40f0516a5084380932d976e0820197d7a8dc0d4` (PR #4). Git reported zero commits ahead or behind. No open PRs, tags or releases. No history edits or older branches merged. The only pre-existing edit was a pair of protective ignore rules for Vercel and environment files. Keep both and exempt the template. The finalization branch is `codex/v1-finalization`.

Production alias [study-buddy-hub.vercel.app](https://study-buddy-hub.vercel.app/) pointed to READY deployment `dpl_A6RJmtDyyccmCnJmJ54DDfZfMT9W`, built from the same SHA. Verified through the linked Vercel CLI after the connector denied team access. Vite, npm install, npm run build, dist, Node 24.x. GitHub connector read access and authenticated GitHub CLI admin access verified.

The local project link and Study Buddy Supabase connector both resolved to `rrvtqzjzzbidkrezqxbr`. Hosted versions and names matched the 17 local migrations, 20260722000001 through 20260722000017. No hosted Edge Functions. Catalogue counts were three subjects, three versions, three nodes and three components. No hosted syllabus-uploads bucket. No unprotected public/private tables in the catalog check. 37 public policies. See [validation](V1_VALIDATION.md) for follow-up.

## Architecture and risks

- React 18, Vite, React Router, TanStack Query and Supabase. Root session gate, profile onboarding and subject selection precede academic routes. Routes under Index combine server subject IDs with device-wide state. Subject queries can fall back to a previous user's device snapshot. Index can redirect before subject resolution.
- Auth, profiles and selected subjects have database implementations. The SQL schema also has versioned operations for personal outcomes, progress, notes, attempts, components, reflections, deadlines and calendar events. The baseline UI does not use these study tables.
- Browser storage holds progress, notes, papers, components, planning, reminder state, streaks, themes and reflections across logins. The old integrity scan can collapse repeated attempts. Global storage deletion risks unrelated keys. Unknown local ownership rules out automatic import.
- The real AI provider is disabled. Development mocks include sample data. A dangling provider constructor, legacy VITE AI variables and the bare root typecheck require review. History contains a former .env with public Supabase configuration. No secret values belong in the report.
- CI uses Node 22 and the empty TypeScript root. The PWA has multiple manifest sources and lacks a declared 512px icon in the generated manifest. Route bundle size, actual installation, offline behavior and callback URLs require runtime checks.
- Windows PowerShell Core 7.7, Git 2.55, Node 26.13.1, npm 11.6.2, Supabase CLI 2.109.1, Vercel CLI 58.9.1. Docker 29.10.2 reported 8 CPUs, 8,251,891,712 bytes of memory, zero running containers and existing local data. Host free disk 21.9 GB. Compared restored cold archives byte-for-byte with the two offline source volumes in an isolated container. Local recovery volume `study-buddy-hub-v1-preflight-20261219` contains postgres.tar and storage.tar. This protects only local development data.
