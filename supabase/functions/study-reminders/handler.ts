import { generateRequestDetails } from 'npm:web-push@4.0.0';
import { createHmac, timingSafeEqual } from 'node:crypto';

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
type Delivery = {
  delivery_id: string;
  lease: string;
  device: string;
  encrypted_token: string;
  seconds_left: number;
};
type Outcome = 'accepted' | 'expired' | 'retry' | 'rejected';
type Config = {
  url: string;
  anon: string;
  service: string;
  secret: string;
  encryption: string;
  publicKey: string;
  privateKey: string;
};
const utf8 = new TextEncoder();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const allowedOrigin = /^https:\/\/study-buddy(?:-hub)?-[a-z0-9-]+-capscodes234s-projects\.vercel\.app$/;

export function validSubscription(input: unknown): input is Subscription {
  try {
    const s = input as Subscription;
    if (typeof s?.endpoint !== 'string' || s.endpoint.length > 3072 || !s.keys) return false;
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || u.href !== s.endpoint) {
      return false;
    }
    // Endpoints are untrusted, even when the request carries a valid session.
    const known = (u.hostname === 'fcm.googleapis.com' && /^\/(?:fcm\/send|wp)\/[^/]+/.test(u.pathname)) ||
      (u.hostname === 'updates.push.services.mozilla.com' && u.pathname.startsWith('/wpush/')) ||
      (u.hostname === 'web.push.apple.com' && u.pathname.length > 8) ||
      (/^(?:[a-z0-9-]+\.)+notify\.windows\.com$/.test(u.hostname) && u.pathname.startsWith('/w/'));
    return known && /^[\w-]{87}=?$/.test(s.keys.p256dh) && /^[\w-]{22}(?:==)?$/.test(s.keys.auth) &&
      decode(s.keys.p256dh).length === 65 && decode(s.keys.p256dh)[0] === 4 &&
      decode(s.keys.auth).length === 16;
  } catch {
    return false;
  }
}

export async function seal(key: CryptoKey, subscription: Subscription) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = utf8.encode(
    JSON.stringify({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    }),
  );
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return base64(iv) + '.' + base64(new Uint8Array(ciphertext));
}

async function open(key: CryptoKey, token: string): Promise<Subscription> {
  const [iv, value] = token.split('.');
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, key, decode(value));
  const subscription = JSON.parse(new TextDecoder().decode(bytes));
  if (!validSubscription(subscription)) throw new Error('Invalid device');
  return subscription;
}

// pg_net queues only a short-lived signature. The shared secret remains in Vault and Edge secrets.
function authorized(value: string | null, secret: string) {
  if (!value || !secret || secret.length < 40) return false;
  const match = /^v1:(\d{10}):([0-9a-f]{64})$/.exec(value);
  if (!match || Math.abs(Date.now() / 1000 - Number(match[1])) > 45) return false;
  const expected = createHmac('sha256', secret).update('sbh-dispatch-v1:' + match[1]).digest('hex');
  return timingSafeEqual(utf8.encode(match[2]), utf8.encode(expected));
}

async function readBody(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(8192);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch {
    return null;
  }
}

export function createHandler(config: Config, send: typeof fetch = fetch) {
  const key = crypto.subtle.importKey('raw', decode(config.encryption), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  async function rpc(name: string, body: Record<string, unknown>) {
    const response = await send(config.url + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: config.service,
        Authorization: 'Bearer ' + config.service,
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      const code = (await response.json().catch(() => ({}))).code;
      throw new Error(code === 'P0001' ? 'limited' : code === '23505' ? 'refresh' : 'unavailable');
    }
    return response.json();
  }

  async function deliver(
    token: string,
    device: string,
    tag: string,
    ttl: number,
    test = false,
  ): Promise<Outcome> {
    let request;
    try {
      const subscription = await open(await key, token);
      request = generateRequestDetails(subscription, JSON.stringify({ device, tag, test }), {
        TTL: ttl,
        urgency: 'normal',
        topic: tag,
        contentEncoding: 'aes128gcm',
        vapidDetails: {
          publicKey: config.publicKey,
          privateKey: config.privateKey,
          subject: 'https://study-buddy-hub.vercel.app',
        },
      });
    } catch {
      return 'rejected';
    }
    try {
      const response = await send(request.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });
      await response.body?.cancel();
      if (response.ok) return 'accepted';
      if (response.status === 404 || response.status === 410) return 'expired';
      return response.status === 408 || response.status === 429 || response.status >= 500
        ? 'retry'
        : 'rejected';
    } catch {
      return 'retry';
    }
  }

  return async (request: Request) => {
    const origin = request.headers.get('origin') ?? '';
    const local = /^http:\/\/(?:kong|127\.0\.0\.1|localhost|supabase_kong_[a-z0-9-]+)(:\d+)?$/.test(
      config.url,
    );
    const okOrigin = origin === 'https://study-buddy-hub.vercel.app' || allowedOrigin.test(origin) ||
      (local && /^http:\/\/127\.0\.0\.1:(?:4173|8080)$/.test(origin));
    const headers = {
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
      ...(okOrigin
        ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        }
        : {}),
    };
    const reply = (data: unknown, status = 200) => Response.json(data, { status, headers });
    if (origin && !okOrigin) return reply({ error: 'origin' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply({ error: 'method' }, 405);
    try {
      if (request.headers.has('x-sbh-dispatch')) {
        if (origin || !authorized(request.headers.get('x-sbh-dispatch'), config.secret)) {
          return reply({ error: 'unauthorized' }, 401);
        }
        const batch: Delivery[] = await rpc('claim_push_deliveries', {});
        let accepted = 0;
        for (let i = 0; i < batch.length; i += 5) {
          await Promise.all(
            batch.slice(i, i + 5).map(async (job) => {
              const result = await deliver(
                job.encrypted_token,
                job.device,
                job.delivery_id.replaceAll('-', ''),
                job.seconds_left,
              );
              if (result === 'accepted') accepted++;
              await rpc('finish_push_delivery', {
                p_delivery: job.delivery_id,
                p_lease: job.lease,
                p_result: result,
              });
            }),
          );
        }
        return reply({ attempted: batch.length, accepted });
      }

      const authorization = request.headers.get('authorization');
      if (!authorization?.startsWith('Bearer ')) return reply({ error: 'sign_in' }, 401);
      const response = await send(config.url + '/auth/v1/user', {
        headers: { apikey: config.anon, authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return reply({ error: 'sign_in' }, 401);
      const owner = (await response.json()).id;
      if (!uuid.test(owner)) return reply({ error: 'sign_in' }, 401);
      const body = await readBody(request);
      const call = (action: string, args: Record<string, unknown> = {}) =>
        rpc('manage_push_device', { p_action: action, p_owner: owner, ...args });
      if (body?.action === 'info') return reply({ publicKey: config.publicKey, devices: await call('list') });
      if (body?.action === 'register' && validSubscription(body.subscription)) {
        const hash = await crypto.subtle.digest('SHA-256', utf8.encode(body.subscription.endpoint));
        const label = typeof body.label === 'string' ? body.label.trim().slice(0, 48) : '';
        const result = await call('register', {
          p_hash: [...new Uint8Array(hash)].map((n) => n.toString(16).padStart(2, '0')).join(''),
          p_token: await seal(await key, body.subscription),
          p_label: label || 'Browser',
        });
        return reply({ id: result.id });
      }
      if (uuid.test(body?.id) && body.action === 'revoke') {
        await call('revoke', { p_device: body.id });
        return reply({ revoked: true });
      }
      if (uuid.test(body?.id) && body.action === 'test') {
        const device = await call('test', { p_device: body.id });
        const result = await deliver(device.token, device.id, 'study-buddy-test', 60, true);
        if (result === 'expired') await call('revoke', { p_device: device.id });
        return reply({ result });
      }
      return reply({ error: 'invalid' }, 400);
    } catch (e) {
      const reason = e instanceof Error ? e.message : '';
      if (reason === 'limited') return reply({ error: 'limited' }, 429);
      if (reason === 'refresh') return reply({ error: 'refresh' }, 409);
      return reply({ error: 'unavailable' }, 503);
    }
  };
}
