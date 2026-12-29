import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareSchemas, lock, newRecoveryKey, noteOpened, prepare, readHeader, restoreScript, sameMigrations, status, unlock, unlockWith } from './backup.mjs';

// Every person, record and passphrase here is made up.
const passphrase = 'made up words for tests';
const key = newRecoveryKey(passphrase);
const end = '\n--\n-- PostgreSQL database dump complete\n--\n';
const copy = (name, columns, ...rows) => {
  const [schema, table] = name.split('.');
  return `COPY "${schema}"."${table}" (${columns}) FROM stdin;\n${rows.map(row => row + '\n').join('')}\\.\n\n`;
};
const part = (name, type, schema, sql, owner = 'postgres') => `--\n-- Name: ${name}; Type: ${type}; Schema: ${schema}; Owner: ${owner}\n--\n\n${sql}\n\n`;
const schema = part('profiles', 'TABLE', 'public', 'CREATE TABLE IF NOT EXISTS "public"."profiles" (\n    "user_id" "uuid"\n);') +
  part('push_devices', 'TABLE', 'private', 'CREATE TABLE IF NOT EXISTS "private"."push_devices" (\n    "id" "uuid"\n);') + end;
const data = 'SET session_replication_role = replica;\n\n' +
  copy('auth.audit_log_entries', '"id", "ip_address"', '1\t203.0.113.7') +
  copy('auth.sessions', '"id"', 'a-live-session') +
  copy('auth.users', '"id", "email"', 'u1\tama@example.test', 'u2\tkofi@example.test') +
  copy('auth.identities', '"id"', 'i1', 'i2') +
  copy('public.profiles', '"user_id", "display_name"', 'u1\tTwo\\nlines, a \\\\. and a tab\\t', 'u2\tÑandú x² ≤ √2') +
  copy('private.push_devices', '"id"') +
  copy('storage.objects', '"id"', 'file') +
  copy('supabase_migrations.schema_migrations', '"version", "statements"', '20260102000000\tb', '20260101000000\ta') +
  'SELECT pg_catalog.setval(\'"auth"."refresh_tokens_id_seq"\', 131, true);\n' + end + '\nRESET ALL;\n';
const contents = prepare(schema, data);
const about = { created: '2026-12-26T00:00:00.000Z', source: 'production', project: 'test' };

test('a backup keeps accounts and study records, and drops sessions and sign-in logs', () => {
  assert.deepEqual(Object.keys(contents.tables), ['auth.users', 'auth.identities', 'public.profiles', 'private.push_devices', 'supabase_migrations.schema_migrations']);
  assert.equal(contents.tables['public.profiles'].rows, 2);
  assert.equal(contents.tables['private.push_devices'].rows, 0);
  assert.equal(contents.files, 1);
  assert.deepEqual(contents.migrations, ['20260101000000', '20260102000000']);
  assert.doesNotMatch(contents.data, /203\.0\.113\.7|a-live-session|refresh_tokens|storage/);
});

test('an export that stopped early or lacks a table is never saved', () => {
  assert.throws(() => prepare(schema, data.replace('dump complete', '')), /stopped early/);
  assert.throws(() => prepare(schema.replace(end, ''), data), /stopped early/);
  assert.throws(() => prepare(schema, data.replace('"private"."push_devices"', '"private"."other"')), /private\.push_devices/);
  assert.throws(() => prepare(schema, data.replace('"auth"."users"', '"auth"."other"')), /auth\.users/);
});

test('only the right passphrase opens a backup, and any change is noticed', () => {
  const { file, dataKey } = lock(contents, key, about);
  assert.deepEqual(unlock(file, dataKey), contents);
  const opened = unlockWith(file, passphrase);
  assert.deepEqual(opened.contents, contents);
  assert.equal(opened.header.source, 'production');
  assert.throws(() => unlockWith(file, passphrase + '!'), /does not open/);
  const readable = file.toString('latin1');
  for (const secret of ['ama@example.test', 'profiles', passphrase]) assert.ok(!readable.includes(secret));

  const bodyStart = file.indexOf(10) + 1;
  for (const position of [bodyStart, bodyStart + 40, file.length - 1]) {
    const changed = Buffer.from(file);
    changed[position] ^= 1;
    assert.throws(() => unlockWith(changed, passphrase), /damaged or was changed/);
  }
  const relabelled = Buffer.from(readable.replace('"source":"production"', '"source":"local"'), 'latin1');
  assert.throws(() => unlockWith(relabelled, passphrase), /damaged or was changed/);
  assert.throws(() => unlockWith(file.subarray(0, -20), passphrase), /damaged or was changed/);
  assert.throws(() => readHeader(Buffer.from('something else\n')), /not a Study Buddy Hub backup/);
  assert.notDeepEqual(lock(contents, key, about).file, file);
});

test('a short passphrase is refused', () => {
  assert.throws(() => newRecoveryKey('too short'), /at least 16/);
});

test('a restore refuses a database in use and loads everything or nothing', () => {
  const script = restoreScript(contents);
  assert.match(script, /^\\set ON_ERROR_STOP on\nbegin;\ndo \$guard\$/);
  assert.match(script, /already has accounts/);
  assert.match(script, /truncate table public\.profiles, private\.push_devices;/);
  assert.match(script, /\ncommit;\n\\echo restored\n$/);
  assert.doesNotMatch(script, /schema_migrations/);
  assert.ok(script.indexOf('already has accounts') < script.indexOf('truncate table'));
});

test('a restore needs exactly the migrations the backup was made with', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sbh-migrations-'));
  writeFileSync(join(folder, '20260101000000_a.sql'), '');
  assert.throws(() => sameMigrations(contents, folder), /up to 20260102000000/);
  writeFileSync(join(folder, '20260102000000_b.sql'), '');
  sameMigrations(contents, folder);
});

test('a restore refuses production before it opens anything', () => {
  const run = address => spawnSync(process.execPath, [fileURLToPath(new URL('./backup.mjs', import.meta.url)), 'restore', 'any.sbhbackup'],
    { input: '', encoding: 'utf8', env: { ...process.env, SBH_RESTORE_URL: address } });
  assert.match(run('').stderr, /Set SBH_RESTORE_URL/);
  for (const address of ['postgresql://postgres:x@db.rrvtqzjzzbidkrezqxbr.supabase.co:5432/postgres', 'postgresql://postgres.rrvtqzjzzbidkrezqxbr:x@pooler.supabase.com/postgres']) {
    assert.match(run(address).stderr, /That is the production project/);
  }
});

test('a real backup can never be rehearsed in a test database', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sbh-backup-'));
  const path = join(folder, 'real.sbhbackup');
  writeFileSync(path, lock(contents, key, about).file);
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./backup.mjs', import.meta.url)), 'rehearse', path],
    { input: passphrase + '\n', encoding: 'utf8', env: { ...process.env, SBH_BACKUP_FOLDER: folder } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Real student records never go into a test database/);
  assert.equal(run.stdout, '');
});

test('wider rights in a restored database are reported by name', () => {
  const grant = text => part('TABLE "profiles"', 'ACL', 'public', text);
  const run = text => part('save()', 'FUNCTION', 'public', 'CREATE OR REPLACE FUNCTION "public"."save"() AS $$ begin; end $$;') + (text ? part('FUNCTION "save"()', 'ACL', 'public', text) : '');
  const original = schema + grant('GRANT SELECT,INSERT ON TABLE "public"."profiles" TO "authenticated";') + run('REVOKE ALL ON FUNCTION "public"."save"() FROM PUBLIC;');
  assert.deepEqual(compareSchemas(original, original.replaceAll('\n', '\r\n')), { same: 3, missing: [], changed: [], added: [], wider: [], narrower: [] });
  const open = compareSchemas(original, schema + grant('GRANT ALL ON TABLE "public"."profiles" TO "authenticated";') + run(''));
  assert.ok(open.wider.includes('ACL public TABLE "profiles": authenticated DELETE'));
  assert.ok(open.wider.includes('ACL public FUNCTION "save"(): everyone EXECUTE'));
  assert.deepEqual(open.narrower, []);
  assert.deepEqual(compareSchemas(original, schema).missing, ['FUNCTION public.save()']);
});

test('status asks for a new and a second copy, and for the newest one to be opened', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sbh-status-')), second = join(folder, 'second');
  mkdirSync(second);
  const now = Date.parse('2026-12-26T00:00:00Z'), days = n => new Date(now - n * 86400000).toISOString();
  const write = (...entries) => writeFileSync(join(folder, 'history.jsonl'), entries.map(entry => JSON.stringify(entry)).join('\n') + '\n');
  assert.match(status(folder, now).attention.join(), /no production backup yet/);
  const made = { event: 'created', source: 'production', file: 'a.sbhbackup', sha256: createHash('sha256').update('backup').digest('hex') };
  writeFileSync(join(folder, made.file), 'backup');
  write({ ...made, at: days(8) });
  assert.match(status(folder, now).attention.join('\n'), /8 days ago[\s\S]*no second copy[\s\S]*has not been verified: a\.sbhbackup/);

  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ copyTo: second }));
  writeFileSync(join(second, made.file), 'backup');
  write({ ...made, at: days(2) }, { event: 'created', source: 'local', file: 'b', at: days(0) }, { event: 'opened', file: made.file, sha256: made.sha256, at: days(1) });
  assert.deepEqual(status(folder, now).attention, []);
  writeFileSync(join(second, made.file), 'bitten');
  assert.match(status(folder, now).attention.join(), /second copy is missing or damaged/);
  assert.equal(readFileSync(join(folder, made.file), 'utf8'), 'backup');
});

test('only opening the newest backup itself verifies it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sbh-verify-')), second = join(folder, 'second');
  mkdirSync(second);
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ copyTo: second }));
  const history = () => readFileSync(join(folder, 'history.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const create = name => {
    const { file } = lock(contents, key, about);
    writeFileSync(join(folder, name), file);
    writeFileSync(join(second, name), file);
    writeFileSync(join(folder, 'history.jsonl'), JSON.stringify({ event: 'created', at: new Date().toISOString(), source: 'production', file: name,
      sha256: createHash('sha256').update(file).digest('hex') }) + '\n', { flag: 'a' });
  };
  const open = path => { unlockWith(readFileSync(path), passphrase); noteOpened(folder, readFileSync(path)); };
  const todo = () => status(folder).attention.join('\n');

  create('old.sbhbackup');
  open(join(folder, 'old.sbhbackup'));
  assert.equal(todo(), '');
  // Backups contain the same records, but each is a file of its own.
  create('new.sbhbackup');
  assert.match(todo(), /has not been verified: new\.sbhbackup[\s\S]*an earlier backup, today \(old\.sbhbackup\)/);
  assert.doesNotMatch(status(folder).good.join('\n'), /opened/);
  open(join(folder, 'old.sbhbackup'));
  assert.match(todo(), /has not been verified: new/);
  // The version before this one noted the name only.
  writeFileSync(join(folder, 'history.jsonl'), JSON.stringify({ event: 'opened', at: new Date().toISOString(), file: 'new.sbhbackup' }) + '\n', { flag: 'a' });
  assert.match(todo(), /has not been verified: new/);
  // Another file under the same name, then the real second copy from its own folder.
  const elsewhere = mkdtempSync(join(tmpdir(), 'sbh-elsewhere-'));
  copyFileSync(join(folder, 'old.sbhbackup'), join(elsewhere, 'new.sbhbackup'));
  open(join(elsewhere, 'new.sbhbackup'));
  assert.equal(history().at(-1).file, 'old.sbhbackup');
  assert.match(todo(), /has not been verified: new/);
  open(join(second, 'new.sbhbackup'));
  assert.equal(todo(), '');
  assert.match(status(folder).good.join('\n'), /Newest backup opened with your passphrase: today \(new\.sbhbackup\)/);
});
