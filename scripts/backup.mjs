/**
 * Encrypted backups of the study records. Guide: docs/BACKUP_AND_RECOVERY.md
 *
 * Nothing here writes to production or deletes a backup. A backup needs only the public half of the
 * recovery key, so a weekly run asks for nothing. Opening one needs the recovery passphrase.
 */
import { spawn } from 'node:child_process';
import {
  createCipheriv, createDecipheriv, createHash, createPrivateKey, generateKeyPairSync, privateDecrypt, publicEncrypt,
  randomBytes, scryptSync,
} from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const production = 'rrvtqzjzzbidkrezqxbr';
const accounts = ['auth.users', 'auth.identities'];
const day = 24 * 60 * 60 * 1000;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const plural = (n, word) => n.toLocaleString('en') + ' ' + word + (n === 1 ? '' : 's');

// ---------- Encryption: AES-256-GCM for the contents, RSA-OAEP for its key, scrypt for the passphrase ----------

function seal(key, plain, label) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 }).setAAD(label);
  return Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function unseal(key, box, label) {
  const cipher = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12), { authTagLength: 16 })
    .setAAD(label).setAuthTag(box.subarray(-16));
  return Buffer.concat([cipher.update(box.subarray(12, -16)), cipher.final()]);
}

const stretch = (passphrase, { N, r, p, salt }) =>
  scryptSync(passphrase.normalize('NFC'), Buffer.from(salt, 'base64'), 32, { N, r, p, maxmem: 256 * N * r });
const keyLabel = Buffer.from('study-buddy-hub recovery key v1');

export function newRecoveryKey(passphrase) {
  if (passphrase.length < 16) throw new Error('Use at least 16 characters. Four or five random words work well.');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 4096 });
  const kdf = { N: 2 ** 17, r: 8, p: 1, salt: randomBytes(16).toString('base64') };
  const sealed = seal(stretch(passphrase, kdf), privateKey.export({ type: 'pkcs8', format: 'der' }), keyLabel);
  return { publicKey: publicKey.export({ type: 'spki', format: 'pem' }), kdf, sealed: sealed.toString('base64') };
}

export function openRecoveryKey({ kdf, sealed }, passphrase) {
  try {
    const der = unseal(stretch(passphrase, kdf), Buffer.from(sealed, 'base64'), keyLabel);
    return createPrivateKey({ key: der, type: 'pkcs8', format: 'der' });
  } catch {
    throw new Error('That passphrase does not open this recovery key.');
  }
}

/** One readable line about the backup, then the encrypted contents. The line is protected from changes too. */
export function lock(contents, recoveryKey, about) {
  const dataKey = randomBytes(32);
  const wrapped = publicEncrypt({ key: recoveryKey.publicKey, oaepHash: 'sha256' }, dataKey).toString('base64');
  const header = Buffer.from(JSON.stringify({ format: 'study-buddy-hub-backup', version: 1, ...about, recoveryKey, dataKey: wrapped }) + '\n');
  return { dataKey, file: Buffer.concat([header, seal(dataKey, gzipSync(JSON.stringify(contents)), header)]) };
}

export function readHeader(file) {
  try {
    const header = JSON.parse(file.subarray(0, file.indexOf(10)).toString());
    if (header.format === 'study-buddy-hub-backup' && header.version === 1) return header;
  } catch { /* Not one of our files. */ }
  throw new Error('This is not a Study Buddy Hub backup.');
}

export function unlock(file, dataKey) {
  const end = file.indexOf(10) + 1;
  let contents;
  try {
    contents = JSON.parse(gunzipSync(unseal(dataKey, file.subarray(end), file.subarray(0, end))));
  } catch {
    throw new Error('This backup is damaged or was changed. Use another copy.');
  }
  const again = readTables(contents.data).tables;
  if (JSON.stringify(again) !== JSON.stringify(contents.tables)) throw new Error('The records do not match their own summary.');
  return contents;
}

export function unlockWith(file, passphrase) {
  const header = readHeader(file);
  const key = openRecoveryKey(header.recoveryKey, passphrase);
  let dataKey;
  try {
    dataKey = privateDecrypt({ key, oaepHash: 'sha256' }, Buffer.from(header.dataKey, 'base64'));
  } catch {
    throw new Error('This backup is damaged or was changed. Use another copy.');
  }
  return { header, contents: unlock(file, dataKey) };
}

// ---------- What an export contains ----------

const copies = /^COPY "(\w+)"\."(\w+)" \((.*)\) FROM stdin;\n([\s\S]*?)^\\\.$/gm;

/** Counts and fingerprints every table, and drops what a recovery doesn't need (sessions, sign-in logs). */
export function readTables(data) {
  const tables = {};
  let files = 0;
  let migrations = [];
  const kept = data.replace(copies, (block, schema, table, columns, rows) => {
    const name = schema + '.' + table;
    const lines = rows ? rows.slice(0, -1).split('\n') : [];
    if (name === 'storage.objects') files = lines.length;
    if (name === 'supabase_migrations.schema_migrations') migrations = lines.map(line => line.split('\t')[0]).sort();
    if (schema === 'storage' || (schema === 'auth' && !accounts.includes(name))) return '';
    tables[name] = { rows: lines.length, sha256: sha256(columns + '\n' + rows) };
    return block;
  }).replace(/^SELECT pg_catalog\.setval\('"(?:auth|storage)".*$/gm, '');
  return { data: kept, tables, files, migrations };
}

export function prepare(schema, data) {
  for (const part of [schema, data]) {
    if (!part.includes('-- PostgreSQL database dump complete')) throw new Error('The export stopped early. Nothing was saved.');
  }
  const contents = { schema, ...readTables(data) };
  const expected = [...schema.matchAll(/^CREATE TABLE (?:IF NOT EXISTS )?"(\w+)"\."(\w+)"/gm)].map(m => m[1] + '.' + m[2]);
  const missing = [...accounts, 'public.profiles', ...expected].filter(name => !contents.tables[name]);
  if (missing.length) throw new Error('The export has no records section for ' + missing.join(', ') + '. Nothing was saved.');
  if (!contents.migrations.length) throw new Error('The export has no migration history. Nothing was saved.');
  return contents;
}

export const describe = ({ tables, files, migrations }) => [
  plural(tables['auth.users'].rows, 'account'),
  plural(Object.values(tables).reduce((sum, t) => sum + t.rows, 0), 'row') + ' in ' + plural(Object.keys(tables).length, 'table'),
  plural(migrations.length, 'migration'),
  ...(files ? [plural(files, 'uploaded file') + ' NOT included'] : []),
].join(', ');

/** SQL that refuses a database with accounts, and changes nothing unless every record loads. */
export function restoreScript({ data, tables }) {
  const own = Object.keys(tables).filter(name => /^(?:public|private)\./.test(name));
  const records = data.replace(copies, (block, schema) => schema === 'supabase_migrations' ? '' : block);
  return `\\set ON_ERROR_STOP on
begin;
do $guard$ begin
  if exists (select from auth.users) or exists (select from public.profiles) then
    raise exception 'This database already has accounts. Restore only into a new, empty project.';
  end if;
end $guard$;
truncate table ${own.join(', ')};
${records}
commit;
\\echo restored
`;
}

// ---------- Where backups live ----------

const place = {
  folder: () => resolve(process.env.SBH_BACKUP_FOLDER || join(homedir(), 'Study Buddy Hub backups')),
  json: (folder, name) => existsSync(join(folder, name)) ? JSON.parse(readFileSync(join(folder, name), 'utf8')) : null,
  history: folder => existsSync(join(folder, 'history.jsonl'))
    ? readFileSync(join(folder, 'history.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [],
  record: (folder, entry) => appendFileSync(join(folder, 'history.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n'),
};
const list = folder => existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith('.sbhbackup')).sort() : [];

/** Notes which backup was opened, by its content. A copy in another folder counts as the same backup, a changed file doesn't. */
export function noteOpened(folder, file) {
  const hash = sha256(file);
  const made = place.history(folder).find(entry => entry.event === 'created' && entry.sha256 === hash);
  if (made) place.record(folder, { event: 'opened', file: made.file, sha256: hash });
}

/** Works without the passphrase. Returns what is fine and what needs attention. */
export function status(folder, now = Date.now()) {
  const history = place.history(folder);
  const age = at => Math.floor((now - new Date(at)) / day);
  const days = at => age(at) < 1 ? 'today' : plural(age(at), 'day') + ' ago';
  const known = history.filter(entry => entry.event === 'created' && entry.source === 'production');
  const intact = (where, entry) => existsSync(join(where, entry.file)) && sha256(readFileSync(join(where, entry.file))) === entry.sha256;
  const good = [], attention = [];
  const newest = known.at(-1);
  if (!newest) return { good, attention: ['There is no production backup yet. Run: npm run backup -- create'] };
  (age(newest.at) < 7 ? good : attention).push('Newest production backup: ' + days(newest.at) + ' (' + newest.file + ').');
  if (!intact(folder, newest)) attention.push('The newest backup is missing or damaged. Make another one now.');
  const second = place.json(folder, 'settings.json')?.copyTo;
  if (!second) attention.push('There is no second copy. One lost or broken computer would take every backup with it.');
  else if (!intact(second, newest)) attention.push('The second copy is missing or damaged: ' + second);
  else good.push('Second copy: intact in ' + second);
  // Only this exact file counts. That an earlier backup opened says nothing about the newest.
  const opened = history.filter(entry => entry.event === 'opened');
  const checked = opened.filter(entry => entry.sha256 === newest.sha256).at(-1);
  const earlier = opened.filter(entry => entry.file !== newest.file).at(-1);
  if (checked) good.push('Newest backup opened with your passphrase: ' + days(checked.at) + ' (' + newest.file + ').');
  else attention.push('The newest backup has not been verified: ' + newest.file + '. Run: npm run backup -- verify' + (earlier
    ? '\n      The last one opened was an earlier backup, ' + days(earlier.at) + ' (' + earlier.file + ').' : ''));
  const old = known.filter(entry => age(entry.at) > 90 && existsSync(join(folder, entry.file)));
  if (old.length) good.push(plural(old.length, 'backup') + ' older than 90 days. Delete them yourself, in both places, after a newer one opens.');
  return { good, attention };
}

// ---------- Commands ----------

function run(command, args, { input, trouble, env = process.env } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd: root, env, windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const out = [], problems = [];
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => problems.push(chunk));
    child.on('error', () => fail(new Error('Could not start ' + command + '.')));
    child.on('close', code => code === 0 ? done(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(out)))
      : fail(new Error(trouble?.(Buffer.concat(problems).toString()) ?? command + ' ' + args[0] + ' failed.')));
    if (input !== undefined) child.stdin.on('error', () => {}).end(input);
  });
}

let piped;
/** Never echoes, never accepts the passphrase as an argument. */
async function askPassphrase(question) {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) {
    if (!piped) { const all = []; for await (const chunk of stdin) all.push(chunk); piped = Buffer.concat(all).toString().split(/\r?\n/); }
    return piped.shift() ?? '';
  }
  stderr.write(question + ' ');
  stdin.setRawMode(true).setEncoding('utf8').resume();
  let value = '';
  try {
    for (;;) {
      for (const char of (await once(stdin, 'data'))[0]) {
        if (char === '\u0003') throw new Error('Stopped.');
        if (char === '\r' || char === '\n') return value;
        value = char === '\u007f' || char === '\b' ? value.slice(0, -1) : value + char;
      }
    }
  } finally {
    stdin.setRawMode(false).pause();
    stderr.write('\n');
  }
}

const stackName = workdir => /^project_id\s*=\s*"([\w-]+)"/m.exec(readFileSync(resolve(root, workdir, 'supabase/config.toml'), 'utf8'))[1];

function exportFrom(local, args) {
  const target = local ? ['--workdir', local, 'db', 'dump', '--local'] : ['db', 'dump', '--linked'];
  // Only a known cause is repeated. The raw message could contain connection details.
  const trouble = text => /docker/i.test(text) ? 'The export needs Docker. Start Docker Desktop, then try again.'
    : /access token|login/i.test(text) ? 'Sign in to the Supabase CLI first: npx supabase login'
    : 'The export failed. Check your connection and that the project is active, then try again. Nothing was saved.';
  return run(process.execPath, [join(root, 'node_modules/supabase/dist/supabase.js'), ...target, ...args], { trouble });
}

async function setup({ folder, 'copy-to': copyTo }) {
  mkdirSync(folder, { recursive: true });
  if (existsSync(join(folder, 'recovery-key.json'))) console.log('Your recovery key already exists, so it was kept.');
  else {
    console.log('Choose a recovery passphrase. Without it no backup can be opened, by anyone. Write it on paper and keep it away from this computer.');
    const passphrase = await askPassphrase('Recovery passphrase:');
    if (await askPassphrase('The same passphrase again:') !== passphrase) throw new Error('The two passphrases differ. Nothing was saved.');
    const key = newRecoveryKey(passphrase);
    openRecoveryKey(key, passphrase);
    writeFileSync(join(folder, 'recovery-key.json'), JSON.stringify(key, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log('Recovery key created in ' + folder);
  }
  if (copyTo) {
    mkdirSync(resolve(copyTo), { recursive: true });
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ copyTo: resolve(copyTo) }, null, 2) + '\n');
    console.log('Each new backup is also copied to ' + resolve(copyTo));
  }
}

async function create({ folder, local }) {
  const recoveryKey = place.json(folder, 'recovery-key.json');
  if (!recoveryKey) throw new Error('Set up your recovery passphrase first: npm run backup -- setup');
  if (!local && readFileSync(join(root, 'supabase/.temp/project-ref'), 'utf8').trim() !== production) {
    throw new Error('The Supabase CLI is not linked to the Study Buddy Hub project.');
  }
  const schema = await exportFrom(local, ['--keep-comments', '--schema', 'public,private,supabase_migrations']);
  const data = await exportFrom(local, ['--data-only', '--use-copy', '--schema', 'public,private,supabase_migrations,auth,storage']);
  const contents = prepare(schema, data);
  const created = new Date().toISOString();
  const about = { created, source: local ? 'local' : 'production', project: local ? stackName(local) : production };
  const { file, dataKey } = lock(contents, recoveryKey, about);
  const name = `study-buddy-hub-${about.source}-${created.replace(/[-:]|\.\d+/g, '')}.sbhbackup`;
  const path = join(folder, name);
  writeFileSync(path + '.part', file, { flag: 'wx', mode: 0o600 });
  unlock(readFileSync(path + '.part'), dataKey);
  renameSync(path + '.part', path);
  place.record(folder, { event: 'created', file: name, source: about.source, bytes: file.length, sha256: sha256(file) });
  console.log('Saved and read back: ' + path + '\n' + describe(contents) + '\nNot verified yet. Open it with your passphrase now: npm run backup -- verify');
  const second = place.json(folder, 'settings.json')?.copyTo;
  if (!second) return;
  try {
    copyFileSync(path, join(second, name));
    if (sha256(readFileSync(join(second, name))) !== sha256(file)) throw new Error();
    console.log('Second copy checked: ' + second);
  } catch {
    throw new Error('The backup is safe, but the second copy failed. Connect ' + second + ' and copy the file there yourself.');
  }
}

async function openBackup(folder, path) {
  const newest = place.history(folder).filter(entry => entry.event === 'created' && entry.source === 'production').at(-1);
  if (!path && !newest) throw new Error('Name the backup file to open.');
  const file = resolve(path ?? join(folder, newest.file));
  const stored = readFileSync(file);
  const opened = unlockWith(stored, await askPassphrase('Recovery passphrase:'));
  noteOpened(folder, stored);
  return { file, ...opened };
}

async function verify({ folder }, path) {
  const { file, header, contents } = await openBackup(folder, path);
  console.log(`${basename(file)} opens and is complete.\nMade ${header.created} from ${header.source}: ${describe(contents)}`);
}

export function sameMigrations({ migrations }, folder = join(root, 'supabase/migrations')) {
  const here = readdirSync(folder).filter(name => name.endsWith('.sql')).map(name => name.split('_')[0]).sort();
  if (here.join() !== migrations.join()) {
    throw new Error(`This backup needs the ${plural(migrations.length, 'migration')} up to ${migrations.at(-1)}. Check out the matching release first.`);
  }
}

/** Decrypted records go straight into psql. They are never printed or written to disk. */
async function restore({ folder }, path) {
  const address = process.env.SBH_RESTORE_URL;
  if (!address) throw new Error('Set SBH_RESTORE_URL to the NEW project first. The steps are in docs/BACKUP_AND_RECOVERY.md.');
  if (address.includes(production)) throw new Error('That is the production project. Restore only into a new, empty project.');
  const { hostname, port, username, password, pathname } = new URL(address);
  const { contents } = await openBackup(folder, path);
  sameMigrations(contents);
  const env = { ...process.env, PGHOST: hostname, PGPORT: port || '5432', PGUSER: decodeURIComponent(username), PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: pathname.slice(1) || 'postgres', PGSSLMODE: hostname === '127.0.0.1' ? 'prefer' : 'require', PGCLIENTENCODING: 'UTF8' };
  // The raw message could quote a student's record.
  const trouble = text => /This database already has accounts.*/.exec(text)?.[0] ?? (/connection|could not translate/i.test(text)
    ? 'Could not connect to the new project. Check SBH_RESTORE_URL.' : 'The records did not load, so nothing was changed. Did you run before-restore.sql and every migration first?');
  const answer = await run('psql', ['-qX', '-f', '-'], { input: restoreScript(contents), env, trouble });
  if (!answer.includes('restored')) throw new Error('The restore did not finish, so nothing was changed.');
  console.log('Restored: ' + describe(contents));
}

const everyRight = { TABLE: 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN', SEQUENCE: 'USAGE,SELECT,UPDATE', FUNCTION: 'EXECUTE', SCHEMA: 'USAGE,CREATE' };

function rights(kind, text) {
  const found = new Set();
  // PostgreSQL lets everyone run a new function until that is taken away.
  if (kind === 'FUNCTION' && !/^REVOKE ALL ON FUNCTION .* FROM PUBLIC;$/m.test(text)) found.add('everyone EXECUTE');
  for (const [, granted, on, role] of text.matchAll(/GRANT (.+?) ON (TABLE|SEQUENCE|FUNCTION|SCHEMA)S? .*?TO "?(\w+)"?;$/gm)) {
    const names = granted === 'ALL' ? everyRight[on] : granted;
    for (const right of names.split(/,(?![^(]*\))/)) found.add(role + ' ' + right);
  }
  return found;
}

/** Splits a schema export into named parts, so a difference can be reported by name and by right. */
export function readSchema(sql) {
  const parts = new Map(), access = new Map();
  const pieces = sql.replaceAll('\r\n', '\n').split(/^-- Name: (.+?); Type: (.+?); Schema: (.+?); Owner: (.*)$/m).slice(1);
  for (let i = 0; i < pieces.length; i += 5) {
    const [name, type, schema, owner, body] = pieces.slice(i, i + 5);
    // Supabase manages its own administrator's defaults.
    if (owner === 'supabase_admin' || [name, schema].includes('supabase_migrations')) continue;
    const text = body.replace(/^(?:--.*|SET \w+ = .*;)$/gm, '').replace(/ (?:IF NOT EXISTS|OR REPLACE)\b/g, '').trim();
    if (type.endsWith('ACL')) access.set(type + ' ' + schema + ' ' + name, rights(/^(?:DEFAULT PRIVILEGES FOR )?(\w+?)S?\b/.exec(name)[1], text));
    else parts.set(type + ' ' + schema + '.' + name, text);
  }
  return { parts, access };
}

export function compareSchemas(original, restored) {
  const a = readSchema(original), b = readSchema(restored);
  const same = [...a.parts].filter(([name, text]) => b.parts.get(name) === text).map(([name]) => name);
  const unset = name => new Set(/^ACL \w+ FUNCTION/.test(name) ? ['everyone EXECUTE'] : []);
  const missing = [...a.parts.keys()].filter(name => !b.parts.has(name));
  const missingFunctions = missing.map(name => /^FUNCTION \w+\.(\w+)/.exec(name)?.[1]).filter(Boolean);
  const rightsOf = (from, other) => [...new Set([...a.access.keys(), ...b.access.keys()])]
    .filter(name => !missingFunctions.includes(/ FUNCTION "?(\w+)/.exec(name)?.[1]))
    .flatMap(name => [...(from.access.get(name) ?? unset(name))].filter(right => !(other.access.get(name) ?? unset(name)).has(right)).map(right => name + ': ' + right));
  return {
    same: same.length,
    missing,
    changed: [...a.parts.keys()].filter(name => b.parts.has(name) && b.parts.get(name) !== a.parts.get(name)),
    added: [...b.parts.keys()].filter(name => !a.parts.has(name)),
    wider: rightsOf(b, a),
    narrower: rightsOf(a, b),
  };
}

async function rehearse({ folder, stack }, path) {
  const { header, contents } = await openBackup(folder, path);
  // Checked before any container starts.
  if (header.source !== 'local') throw new Error('Rehearse with a backup of the local stack. Real student records never go into a test database.');
  sameMigrations(contents);
  const database = 'sbh-rehearsal-db';
  const docker = (args, options) => run('docker', args, { trouble: text => /ERROR: .*/.exec(text)?.[0] ?? 'docker ' + args[0] + ': ' + text.trim().split('\n').at(-1), ...options });
  const image = async service => (await docker(['inspect', '-f', '{{.Config.Image}}', `supabase_${service}_${stack ?? header.project}`])).trim();
  const container = async (name, options, ...command) => {
    const exists = (await docker(['ps', '-aq', '--filter', `name=^${name}$`])).trim();
    const attached = name !== database;
    return exists ? docker(['start', ...(attached ? ['-a'] : []), name]) : docker(['run', ...(attached ? [] : ['-d']), '--name', name, ...options, ...command]);
  };
  const psql = (input, ...flags) => docker(['exec', '-i', database, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-qX', '-v', 'ON_ERROR_STOP=1', ...flags, '-f', '-'], { input });
  const dump = (...flags) => docker(['exec', database, 'pg_dump', '-h', '127.0.0.1', '-U', 'postgres', '--quote-all-identifier', '--role', 'postgres', ...flags]);
  try {
    // No network, no ports and no disk: everything restored here disappears when the container stops.
    await container(database, ['--network', 'none', '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_PASSWORD=postgres'], await image('db'));
    for (let tries = 0; ; tries++) {
      try { await psql('select 1'); break; } catch (error) { if (tries > 60) throw error; await new Promise(next => setTimeout(next, 1000)); }
    }
    const connection = role => `postgresql://${role}:postgres@127.0.0.1:5432/postgres`;
    const inside = values => ['--network', 'container:' + database, ...Object.entries(values).flatMap(([name, value]) => ['-e', name + '=' + value])];
    const secret = 'rehearsal-only-rehearsal-only-rehearsal';
    await container('sbh-rehearsal-auth', inside({ GOTRUE_DB_DRIVER: 'postgres', GOTRUE_DB_DATABASE_URL: connection('supabase_auth_admin'),
      API_EXTERNAL_URL: 'http://127.0.0.1', GOTRUE_SITE_URL: 'http://127.0.0.1', GOTRUE_JWT_SECRET: secret }), await image('auth'), 'auth', 'migrate');
    await container('sbh-rehearsal-storage', [...inside({ DATABASE_URL: connection('supabase_storage_admin'), DB_INSTALL_ROLES: 'false', ANON_KEY: 'x',
      SERVICE_KEY: 'x', AUTH_JWT_SECRET: secret, TENANT_ID: 'x', REGION: 'x', GLOBAL_S3_BUCKET: 'x', STORAGE_BACKEND: 'file',
      FILE_STORAGE_BACKEND_PATH: '/tmp/none' }), '--entrypoint', 'node'], await image('storage'), 'dist/scripts/migrate-call.js');
    // Windows checkouts can have other line endings than the ones that were applied.
    const apply = path => psql(readFileSync(join(root, 'supabase', path), 'utf8').replaceAll('\r\n', '\n'), '-1');
    await apply('ops/before-restore.sql');
    for (const name of readdirSync(join(root, 'supabase/migrations')).sort()) await apply('migrations/' + name);
    console.log('A new, isolated database has the schema from supabase/migrations.');
    if (!(await psql(restoreScript(contents))).includes('restored')) throw new Error('The restore did not finish.');
    const refused = await psql(restoreScript(contents)).then(() => false, error => /already has accounts/.test(error.message));
    if (!refused) throw new Error('A second restore was not refused.');

    const { tables } = readTables(await dump('--data-only', '--schema', 'public|private|auth'));
    const wanted = Object.entries(contents.tables).filter(([name]) => !name.startsWith('supabase_migrations.'));
    const different = wanted.filter(([name, { rows, sha256 }]) => tables[name]?.rows !== rows || tables[name]?.sha256 !== sha256).map(([name]) => name);
    if (different.length) throw new Error('Restored records differ in ' + different.join(', '));
    console.log(`Every record matches: ${plural(wanted.reduce((sum, [, t]) => sum + t.rows, 0), 'row')} in ${plural(wanted.length, 'table')}. A second restore was refused.`);

    const found = compareSchemas(contents.schema, await dump('--schema-only', '--schema', 'public|private'));
    const problems = [...found.changed, ...found.added, ...found.wider, ...found.narrower];
    if (problems.length) throw new Error('The restored rules or permissions differ:\n  ' + problems.join('\n  '));
    console.log(plural(found.same, 'table, rule, index and function definition') + ' match, with the same permissions.');
    if (found.missing.length) console.log('Not part of the migrations, so set up separately: ' + found.missing.join(', '));
  } finally {
    await docker(['stop', database]).then(() => console.log('Stopped. The restored records were only in memory and are gone.'), () => {});
  }
}

const help = `Encrypted backups of the study records. Guide: docs/BACKUP_AND_RECOVERY.md

  npm run backup -- setup [--copy-to <folder>]   Choose the recovery passphrase and the second location. Once.
  npm run backup -- create                       Back up production. Weekly, and before any risky change.
  npm run backup -- status                       Is the newest backup recent, intact, copied and verified?
  npm run backup -- verify [file]                Open a backup with your passphrase. After every create.
  npm run backup -- restore <file>               For a real recovery, into a new and empty project only.
  npm run backup -- create --local <workdir>     Back up a local stack with made-up records.
  npm run backup -- rehearse <file>              Restore that local backup in isolation and compare it.

Backups go to "${place.folder()}". Set SBH_BACKUP_FOLDER to use another folder.`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  const options = { folder: place.folder() }, files = [];
  while (rest.length) {
    const word = rest.shift();
    if (['--copy-to', '--local', '--stack'].includes(word)) options[word.slice(2)] = rest.shift(); else files.push(word);
  }
  try {
    if (command === 'status') {
      const { good, attention } = status(options.folder);
      console.log([...good.map(line => 'OK    ' + line), ...attention.map(line => 'TO DO ' + line)].join('\n'));
      if (attention.length) process.exitCode = 1;
    } else {
      const action = { setup, create, verify, restore, rehearse }[command];
      if (action) await action(options, files[0]); else console.log(help);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
