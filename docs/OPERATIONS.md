# Operations

This is the current guide for running Study Buddy Hub. Older release documents stay as they were written and describe their own release. The authorized project references and safety rules are in [AGENTS.md](../AGENTS.md).

## Which checks run where

Every pull request runs these in [GitHub Actions](../.github/workflows/ci.yml). No job has a production credential, and the browser tests use an in-memory backend with made-up records.

| Runs in CI | Command |
| --- | --- |
| Audit of the packages that ship to students, from high severity up | `npm audit --omit=dev --audit-level=high` |
| Catalogue and backup tool | `node --test scripts/*.test.mjs` |
| Lint, types, unit tests, build | `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` |
| Browser: sign-in, passwords, menu, chapters, unsaved work, accessibility and six screen widths | `npm run test:smoke` |
| Reminder function | `deno test supabase/functions/study-reminders` |
| Database rules, on a new local database | `npx supabase test db --local` |
| Reminders with several workers at once, on the same database | `node supabase/tests/reminder-race.mjs supabase_db_study-buddy-hub` |
| Study streaks with several devices at once, on the same database | `node supabase/tests/streak-race.mjs supabase_db_study-buddy-hub` |
| Study days and achievements when devices save in every order, also at random, on the same database | `node supabase/tests/achievement-order.mjs supabase_db_study-buddy-hub` |

These don't run in CI. Run them before a release and record the result.

| Separate check | Why it is separate |
| --- | --- |
| Full audit with development packages: `npm audit` | A problem in a build tool shouldn't block an urgent fix. Review it each release |
| Deployed files with made-up records: `SBH_SMOKE_SITE=<address> npm run test:smoke` | Run it on the exact preview and again on production. It creates no account and never contacts the hosted database |
| Hosted journeys with real sign-in: `npm run test:e2e` against a preview or production | They create marked accounts, read the project's admin key and must confirm the cleanup. The owner approves each use |
| Signed-in saves with the new header `x-time-zone` on the hosted project, once before v1.2.6 is merged: a rating, a marked paper and a finished task, each as the first study save of its own account. See [the signed-in check](releases/v1.2.6/MIGRATION.md#the-signed-in-check) | It creates three made-up accounts there, so the owner approves it separately. An answer to an OPTIONS request doesn't replace it |
| Real reminder delivery | Needs a real browser profile, the push service and the scheduler |
| Update from the previous release: `node scripts/check-pwa-update.mjs <previous build> <new build>` | Needs a build of the previous release |
| Restore rehearsal | See [backup and recovery](BACKUP_AND_RECOVERY.md#rehearsal-with-made-up-records) |
| Phones, tablets and lock screens | Needs the physical devices |

The [local QA setup](qa/V1_OPERATIONS.md) still applies.

## Release

1. Work on a branch and open a pull request. Wait for CI, then try the exact preview.
2. Check the [backup status](BACKUP_AND_RECOVERY.md#routine). A release with a database migration needs a new backup first, an additive design and the owner's approval. For v1.2.6 follow [its steps](releases/v1.2.6/MIGRATION.md#applying-it-to-production), which include a signed-in check with an approval of its own. If it changes records and then alters their table, it has to [finish the waiting triggers](releases/v1.2.6/MIGRATION.md#for-later-migrations) in between.
3. Merge normally. Confirm that main CI passed and that production serves that commit.
4. Repeat the affected workflows on production, remove the test accounts and compare the data totals.
5. Tag that exact commit and publish the release. Never move a tag.

## Rollback

Prefer a small fix forward if students can still work and their records are safe. A rollback changes the app, never the database. Migrations only add things, so older clients keep working with the newer database.

1. **Choose the target.** On the Hobby plan, Vercel's [Instant Rollback](https://vercel.com/docs/instant-rollback) reaches only the previous production deployment. Every merge to `main` makes a new one, so check the commit first. To go further back, revert the changes in a pull request.
2. **Pause reminders first if the target is older than v1.2.0.** Those versions can't show a reminder or offer the switch to stop them, but the server would keep sending. Connected browsers may then display their own generic notice about a background update. v1.2.0 and later support reminders, so nothing needs pausing there.
3. **Roll back** and check sign-in, one subject and saving a change.
4. **Remember what stays.** Vercel stops publishing `main` automatically until you promote a deployment again. Installed apps offer the older version as an update, and open tabs keep the newer one until the student accepts.
5. **After the fix is live,** resume reminders and send yourself a test.

A rollback from v1.2.6 to v1.2.5 needs no database step. Study days are still counted then, but not shown. [The migration page](releases/v1.2.6/MIGRATION.md#undoing-it) explains how to switch off the counting itself.

A rollback from v1.2.5 to v1.2.4, v1.2.3, v1.2.2, v1.2.1 or v1.2.0 needs no database step and no reminder pause. All of them also work with [grouped reminders](REMINDERS.md) in the database.

### Pause reminders

In the production project's SQL editor, find the job and note its ID:

```sql
select jobid, jobname, schedule, active from cron.job where jobname = 'sbh-study-reminders-v1';
```

Use that ID to pause it. `active := true` resumes it. Don't delete the job or touch other jobs.

```sql
select cron.alter_job(job_id := <jobid>, active := false);
```

Reminders that fall due during a pause expire after ten minutes. They aren't sent later.

## Reminders

For a missing reminder, follow the [checks in order](releases/v1.2/V1_2_OPERATIONS.md#when-a-student-reports-a-missing-reminder). For what happens when several are due together, and for putting that live or taking it back, see [Reminders](REMINDERS.md).

## Protecting the main branch

On 25 December 2026, `main` had no branch protection and the repository had no rulesets. Changing this is the owner's decision. For one maintainer on a public repository, these free settings fit:

- **Ruleset for `main`:** require a pull request with **0** approvals, require the CI jobs to pass, and block force pushes and deletion. You can't approve your own pull request, so requiring one would lock you out.
- **Ruleset for tags matching `v*`:** block updates and deletion, so that a published release can't move.
- Keep yourself on the bypass list for emergencies. Leave signed commits and code-owner review off unless you already use them.

## App icons

| File | Used for |
| --- | --- |
| `public/icons/icon-192.png` | Browser tab, reminders and installation. The only icon that the service worker stores |
| `public/icons/icon-310.png` and `public/favicon.png` (1024 px) | Installation |
| `public/icons/apple-icon-180x180.png` | Home Screen on iPhones and iPads |
| `public/favicon.ico` | Programs that ask for this address on their own. No page uses it |

- **Same mark, smaller file:** keep the file names and the `icons` list in `vite.config.ts`. Chrome then [leaves installed apps alone](https://developer.chrome.com/blog/improvements-to-web-app-updates).
- **New mark:** use new file names. Chrome then asks each student to confirm the new icon.
- Compress PNG files before you commit them. `smoke/icons.spec.ts` fails above 70 KB, or above 300 KB for the 1024 px icon.

### Where the icon comes from

According to its Content Credentials, `public/favicon.png` was generated with Azure OpenAI ImageGen on 27 December 2025. The file as it was generated is kept as [app-icon-original.png](assets/app-icon-original.png). It isn't part of the app. Its SHA-256 is `9e4d66126f4ec9d505d76f064fc4bb23a75faf2fba129b9543e4cde9e6346a20`.

- **The original carries Content Credentials (C2PA).** This is a record signed by Microsoft that says how and when the picture was made. The signature covers the exact bytes, so any change to the file ends it.
- **The smaller file has no credentials.** Noise in the 1024 px picture was evened out by at most 2 of 255 brightness levels per channel, and the file was packed again. The record was left out, because it would no longer be valid. This guide says instead that the picture was made with AI.
- **The other icons had no credentials.** They were only packed again and look the same pixel for pixel. Notes from the conversion tool, such as dates, were dropped.
- To check the credentials, open the original with a [Content Credentials viewer](https://contentcredentials.org/verify). To make a new size, start from the original and don't change it.
