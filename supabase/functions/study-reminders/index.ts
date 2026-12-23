import { createHandler } from './handler.ts';

function secret(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error('Reminder configuration incomplete');
  return value;
}

Deno.serve(createHandler({
  url: secret('SUPABASE_URL'),
  anon: secret('SUPABASE_ANON_KEY'),
  service: secret('SUPABASE_SERVICE_ROLE_KEY'),
  secret: secret('SBH_DISPATCH_SECRET'),
  encryption: secret('SBH_DEVICE_ENCRYPTION_KEY'),
  publicKey: secret('SBH_VAPID_PUBLIC_KEY'),
  privateKey: secret('SBH_VAPID_PRIVATE_KEY'),
}));
