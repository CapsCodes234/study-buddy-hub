# Security notes for v1

See the [ownership matrix](../architecture/V1.md) and [operator procedures](../qa/V1_OPERATIONS.md). The previous migration plan is superseded by the authenticated workspace. The production boundary consists of the Vercel SPA, the approved Supabase Auth and database project, and the configured transactional mail provider. No V1 study feature needs an inference API, upload bucket or Edge Function.

## Credentials

Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are required for the browser. The local mock selector is optional. Browser keys are public identifiers and authorization relies on the authenticated session and database policies. Never put private keys, service role, AI secrets or long-lived access tokens into frontend configuration. The Vite exposure list excludes the historical AI key. Treat any provider credential previously used with a VITE prefix as potentially exposed. The credential owner should review usage, revoke or rotate it at the provider and remove obsolete configuration. No rotation is performed by the app.

Do not send a security report containing credentials, authentication links, screenshots of private records or personal data to a public issue. Request a private maintainer channel. Confirm the project and affected accounts privately. Preserve necessary evidence with access controls and coordinate revocation with the owner.

## Review findings and residual risks

- Owner checks exist in the database and client. Test with synthetic identities and inspect privileges whenever changing relationships. Admin tools bypass row policies and belong only in controlled server-side maintenance and test processes.
- The hosted review found default-deny private tables and callable definer functions. Review their role grants and SQL bodies when adding mutations. The RLS event-trigger function is not a general client mutation. No policy relaxation is needed for v1.
- Leaked-password protection was flagged by the hosted advisor. Review availability, cost and account policy before enabling it. Monitor unused indexes and unindexed foreign keys against real query patterns. No paid option was enabled.
- Browser study data is pulled from account-filtered queries and is not persisted in the service worker. A signed-in browser, its session storage and plaintext downloads still require normal device protections. Old local data may remain on devices. A user should verify their backup before clearing old site data.
- The active application displays student content as text. Its deployment policy restricts script origins, network destinations, framing, forms and browser capabilities. Do not weaken these settings to load third-party content.
- Hosted backups and local Docker archives serve different purposes. Confirm an appropriate hosted recovery capability before changing the schema. The frontend reuses the existing migration history.
- CI, dependency scanning, privilege review, pgTAP and authenticated browser tests give specific evidence. They do not establish immunity to every vulnerability. No penetration-test certification is implied.
