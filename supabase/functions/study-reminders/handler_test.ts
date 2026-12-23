import { createHmac } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { generateVAPIDKeys } from 'npm:web-push@4.0.0';
import { createHandler, validSubscription } from './handler.ts';

const url = 'http://kong:8000';
const owner = crypto.randomUUID();
const device = crypto.randomUUID();
const keys = generateVAPIDKeys();
const config = {
  url,
  anon: 'anonymous',
  service: 'server',
  secret: 's'.repeat(48),
  encryption: btoa('x'.repeat(32)),
  ...keys,
};
function signature(at = Math.floor(Date.now() / 1000)) {
  const mac = createHmac('sha256', config.secret).update('sbh-dispatch-v1:' + at).digest('hex');
  return 'v1:' + at + ':' + mac;
}
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/fake-test-device',
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: 'x'.repeat(22) },
};
function request(body: unknown, headers: Record<string, string> = { authorization: 'Bearer test' }) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

Deno.test('strict endpoint validation excludes private addresses, alternate ports, credentials and lookalikes', () => {
  assert(validSubscription(subscription));
  for (
    const endpoint of [
      'http://127.0.0.1/',
      'https://localhost/',
      'https://web.push.apple.com.evil.test/send',
      'https://example.com@fcm.googleapis.com/fcm/send/token',
      'https://fcm.googleapis.com:4000/fcm/send/token',
      'https://fcm.googleapis.com/other',
      'https://example.test/redirect',
    ]
  ) {
    assert(!validSubscription({ ...subscription, endpoint }));
  }
  assert(!validSubscription({ ...subscription, keys: {} }));
});

Deno.test('blocks unsigned calls and forged scheduler or browser origins without any upstream request', async () => {
  let calls = 0;
  const handle = createHandler(config, () => {
    calls++;
    throw new Error('not expected');
  });
  assert.equal((await handle(request({}, {}))).status, 401);
  assert.equal((await handle(request({}, { 'x-sbh-dispatch': 'incorrect' }))).status, 401);
  assert.equal(
    (await handle(request({}, { 'x-sbh-dispatch': config.secret, origin: 'https://example.org' }))).status,
    403,
  );
  for (const value of [config.secret, signature(1700000000), signature(2100000000)]) {
    assert.equal((await handle(request({}, { 'x-sbh-dispatch': value }))).status, 401);
  }
  assert.equal(calls, 0);
});

Deno.test('owner comes from verified session, only encrypted token is stored, provider acceptance is distinct from display', async () => {
  let token = '', status = 201, revoked = 0, requests = 0, acked = '';
  let verifiedOwner = false, encrypted = false, authenticated = false;
  const send: typeof fetch = async (resource, options) => {
    const target = String(resource);
    if (target === subscription.endpoint) {
      const headers = new Headers(options?.headers);
      authenticated = !!headers.get('authorization')?.startsWith('vapid ') &&
        headers.get('content-encoding') === 'aes128gcm' && options?.redirect === 'error';
      encrypted = !new TextDecoder().decode(options?.body as Uint8Array).includes(device);
      requests++;
      return new Response(null, { status });
    }
    if (target === url + '/auth/v1/user') return Response.json({ id: owner });
    const body = JSON.parse(String(options?.body));
    if (target.endsWith('/claim_push_deliveries')) {
      return Response.json([
        {
          delivery_id: crypto.randomUUID(),
          device,
          encrypted_token: token,
          lease: crypto.randomUUID(),
          seconds_left: 90,
        },
      ]);
    }
    if (target.endsWith('/finish_push_delivery')) {
      acked = body.p_result;
      return Response.json(true);
    }
    verifiedOwner = body.p_owner === owner;
    if (body.p_action === 'register') {
      token = body.p_token;
      return Response.json({ id: device });
    }
    if (body.p_action === 'test') return Response.json({ id: device, token });
    if (body.p_action === 'revoke') {
      revoked++;
      return Response.json({});
    }
    return Response.json([]);
  };
  const handle = createHandler(config, send);
  const registered = await handle(request({ action: 'register', owner: 'forged', subscription }));
  assert.deepEqual(await registered.json(), { id: device });
  assert(
    verifiedOwner && token.length > 60 && !token.includes(subscription.endpoint) &&
      !token.includes(subscription.keys.auth),
  );
  const test = () => handle(request({ action: 'test', id: device }));
  assert.deepEqual(await (await test()).json(), { result: 'accepted' });
  assert(authenticated && encrypted);
  status = 429;
  const tick = () => handle(request({}, { 'x-sbh-dispatch': signature() }));
  assert.deepEqual(await (await tick()).json(), { attempted: 1, accepted: 0 });
  assert.equal(acked, 'retry');
  status = 410;
  assert.deepEqual(await (await test()).json(), { result: 'expired' });
  assert.equal(revoked, 1);
  assert.equal(requests, 3);
  const invalid = await handle(
    request({ action: 'register', subscription: { ...subscription, endpoint: 'https://example.org/' } }),
  );
  assert.equal(invalid.status, 400);
  const over = await handle(request({ action: 'info', extra: 'X'.repeat(8192) }));
  assert.equal(over.status, 400);
});
