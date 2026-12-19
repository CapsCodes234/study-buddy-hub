# Validation evidence

## Baseline

- GitHub inventory, fetched Git refs, linked project deployment metadata and Supabase migration history agree with the [audit](V1_BASELINE_AUDIT.md). The Vercel connector returned 403. CLI inspection succeeded.
- Local cold restore comparison passed using read-only source volumes. The database archive occupied 78.7 MiB. Docker reported 942.8 GiB free inside its virtual filesystem. Host free space is the tighter limit.
- Hosted read-only advisors flagged six intentionally policy-free private tables, one anonymous and 29 authenticated definer grants, leaked password protection, 31 unindexed foreign keys and 30 unused indexes. Check intended grants and function bodies before interpreting these as defects.
- Baseline production npm audit reported ten issues (one critical, four high, five moderate). Remediation and retest pending.
