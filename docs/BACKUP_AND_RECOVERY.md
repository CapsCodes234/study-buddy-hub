# Backup and recovery

Supabase's Free plan [makes no automatic backups](https://supabase.com/docs/guides/platform/backups) and recommends regular exports kept somewhere else. The [backup tool](../scripts/backup.mjs) does this at no cost. It needs this repository, Node 24, Docker Desktop and a signed-in Supabase CLI.

A backup you have never opened isn't a backup yet. The steps marked **Owner** can't be done by an assistant or by CI, because they need your passphrase or your storage.

## Set up once

**Owner.** Choose a passphrase of four or five random words, at least 16 characters. Write it on paper and keep it away from this computer. Without it nobody can open the backups, including you.

Connect the drive or synced folder for the second copy, then run:

```powershell
npm run backup -- setup --copy-to "E:\Study Buddy Hub backups"
```

Backups go to `Study Buddy Hub backups` in your user folder, outside the repository. The files are encrypted, so a cloud folder is an acceptable second location. Don't share them.

## Routine

| When | Command | What it does |
| --- | --- | --- |
| Every week during the pilot | `npm run backup -- create` | Exports production, encrypts it, reads the file back and copies it. It needs no passphrase |
| Before any hosted migration, account repair or data change | `npm run backup -- create` | Same. Don't continue unless it succeeds |
| **Owner,** after every `create` | `npm run backup -- verify` | Opens the new backup with your passphrase and checks every table |
| Then, and any time | `npm run backup -- status` | Shows what needs attention: older than 7 days, damaged, no second copy, or the newest backup not yet opened |

Status checks the newest backup by its exact content. That an earlier one opened says nothing about it, so status names both and asks you to verify the new one. Opening the second copy counts too: `npm run backup -- verify "E:\Study Buddy Hub backups\<file>"`. Before a migration, continue only when status lists nothing to do.

An app update without database changes doesn't need a fresh backup. Put the weekly run in your calendar. An automatic task would fail without telling you whenever Docker is closed or the CLI is signed out.

Keep 90 days, which is about 12 weekly backups. The tool tells you which files are older but never deletes one. Old backups still hold the records of students who have since deleted their accounts, so do remove them, in both places.

The export signs in through your Supabase CLI login and a temporary database role. It only reads.

## What a backup covers

| Included | Not included |
| --- | --- |
| Accounts with their IDs, emails and password hashes | Open sessions and sign-in logs. Everyone signs in again |
| Every study record, preference and the subject catalogue | Uploaded files. The app doesn't store any today, and the tool warns if that changes |
| Reminder settings and device records | Edge Function, scheduler, Vault secret and notification keys. Students connect their devices again |
| Table definitions, access rules and migration history | Supabase Auth settings, email templates and Vercel settings |

This isn't complete disaster recovery. Work saved after the last backup is lost, and a new project needs the manual steps below. No recovery of the hosted project has been carried out.

## If something goes wrong

**Never restore over production.** First pause the reminder job (see [operations](OPERATIONS.md#pause-reminders)) and make a fresh backup if the database still answers.

### A student's records look wrong or missing

Most removals only hide a record, so look for the row with a `deleted_at` date first. If the record is really gone, restore the backup into a new, private project. Compare the affected rows by ID, owner and version. Then repair only those, in a reviewed transaction. Don't load real records into the development or QA databases.

### The project is lost

A paused project can be [restored from the dashboard for a year](https://supabase.com/docs/guides/platform/free-project-pausing). Try that first. Otherwise:

1. Create a **new, empty** project on PostgreSQL 17. Keep the old one.
2. Clone this repository into a **separate folder** at the release that matches the backup. Run `npm ci` there and link that folder to the new project, so your usual folder stays linked to production.
3. Run [before-restore.sql](../supabase/ops/before-restore.sql) in the new project's SQL editor. Without it, signed-in users get direct write access that the app never gives them.
4. In the separate folder, check `npx supabase db push --dry-run`, then run `npx supabase db push`. Don't run `seed.sql`.
5. Load the records. The command refuses production, a project with accounts, and a different set of migrations. If anything fails, nothing is changed.

   ```powershell
   $env:SBH_RESTORE_URL = Read-Host "Connection string of the NEW project"
   ```

   ```powershell
   npm run backup -- restore "C:\path\to\the.sbhbackup"
   ```

6. Set up Auth again: site address, `/reset-password` redirect, email confirmation and templates.
7. Point the app at the new project: the two `VITE_SUPABASE_` values in Vercel and the `connect-src` address in [vercel.json](../vercel.json). Try it on a preview with your own account before you change production.
8. Reminders come last. Deploy the function with new keys, then review [enable-study-reminders.sql](../supabase/ops/enable-study-reminders.sql), which accepts only the known projects.

## Rehearsal with made-up records

After a change to the tool or the schema, rehearse on an isolated local stack. A backup of production is refused here.

```powershell
npm run backup -- create --local .qa/rehearsal
```

```powershell
npm run backup -- rehearse "C:\path\to\study-buddy-hub-local-….sbhbackup"
```

The tool starts a database without network, ports or storage, builds the schema from the migrations, loads the backup, compares everything and stops it. Three stopped containers named `sbh-rehearsal-…` stay for the next run. They hold no records.

On 25 December 2026, with two made-up students, 290 rows in 35 tables came back identical, 386 definitions and all permissions matched, and a second restore was refused. All 134 database tests then passed on the restored copy, once the migration history table and upload bucket that the Supabase CLI normally creates had been added. The first rehearsal exposed the write access described in step 3.

## File format

This is enough to open a backup without the tool.

- The first line is readable JSON with the date, source, wrapped data key and sealed recovery key. The rest is encrypted.
- The passphrase (Unicode NFC) goes through scrypt with the listed `N`, `r`, `p` and `salt`. The 32-byte result opens `sealed` with AES-256-GCM, using `study-buddy-hub recovery key v1` as additional data. That gives an RSA-4096 private key in PKCS #8 form.
- This key opens `dataKey` with RSA-OAEP and SHA-256. The data key opens the rest of the file with AES-256-GCM, using the whole first line and its line break as additional data.
- Each encrypted part is a 12-byte nonce, the ciphertext and a 16-byte tag. The contents are gzipped JSON with the SQL and a fingerprint of each table.

Every file carries the sealed recovery key, so one file and the passphrase are enough on any computer. This shows damage and wrong passphrases. It doesn't prove who made a file, so compare its SHA-256 with `history.jsonl` in the backup folder if you doubt its origin.
