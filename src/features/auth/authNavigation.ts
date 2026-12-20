// Accept only paths the application itself could have remembered.
export function privateDestination(state: unknown): string {
  if (!state || typeof state !== 'object' || !('from' in state)) return '/';
  const { from } = state;
  if (typeof from !== 'string' || !/^\/(?!\/)/.test(from) || /[\\\s]/.test(from)) return '/';
  try {
    const url = new URL(from, window.location.origin);
    if (url.origin !== window.location.origin ||
        /^\/(?:login|signup|auth|reset-password)\/*$/i.test(decodeURIComponent(url.pathname))) return '/';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/';
  }
}

export function authFailure(error: unknown, fallback: string) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
  switch (code) {
    case 'invalid_credentials': return 'Check your email and password and try again.';
    case 'email_not_confirmed': return 'Confirm your email before signing in. Check your inbox and spam folder.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'Too many requests. Wait a few minutes and try again.';
    case 'weak_password': return 'Choose a stronger password with at least eight characters.';
    case 'same_password': return 'Choose a password you haven’t used for this account.';
    case 'user_already_exists': return 'Try signing in or use the password reset link.';
    default: return navigator.onLine ? fallback : 'You’re offline. Reconnect and try again.';
  }
}
