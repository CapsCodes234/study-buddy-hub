import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

/**
 * How the app recovers when a read it needs for opening fails.
 *
 * A failure that can pass by itself gets one more attempt after a short wait. A refusal is an answer
 * and isn't repeated. After that the student decides, or the device comes back online.
 */

/** A read without a result. The status is 0 if no answer arrived. */
export class ReadError extends Error {
  constructor(message: string, readonly status = 0, readonly code = '') { super(message); }
}

/** The saved sign-in isn't the one this read is for, so it wasn't sent. */
class SignInChangedError extends ReadError {
  constructor() { super('The sign-in changed.', 401); }
}

/** The read worked, but the account has no profile. */
export class MissingProfileError extends Error {}

export function isRetryableRead(error: unknown) {
  if (!(error instanceof ReadError)) return false;
  // After a quiet spell the data service can refuse a fresh sign-in because its own clock lags behind.
  // It accepts the next request. https://github.com/PostgREST/postgrest/issues/5196
  if (error.status === 401) return error.code === 'PGRST303' && error.message === 'JWT issued at future';
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

/** Query options for reads made with `read`. */
export const oneRetry = {
  networkMode: 'always',
  // Another tab can announce a new sign-in a moment before this one can read it. If it still differs then, it's a refusal.
  retry: (failures: number, error: Error) => failures < 1 && navigator.onLine
    && (isRetryableRead(error) || error instanceof SignInChangedError),
  retryDelay: 1_500,
  // Keep refreshing stale data on focus, but don't start another attempt after a final error.
  refetchOnWindowFocus: (query: { state: { error: Error | null } }) => !query.state.error,
} as const;

type Answer<T> = { data: T | null; error: { message: string; code?: string } | null; status: number };
export type Query<T> = { retry: (enabled: boolean) => PromiseLike<Answer<T>> };

/** Runs a query for the signed-in student. With an owner, it runs only while that account is signed in. */
export async function read<T>(query: Query<T>, owner?: string): Promise<T> {
  // If the sign-in can't be renewed, the client would ask as a guest and report a missing permission.
  const { data: { session }, error: signIn } = await supabase.auth.getSession();
  if (signIn) throw new ReadError(signIn.message, isAuthRetryableFetchError(signIn) ? 0 : 401);
  if (!session || (owner && session.user.id !== owner)) throw new SignInChangedError();
  // The client repeats some failures by itself. Off, so its attempts don't multiply with the one above.
  const { data, error, status } = await query.retry(false);
  if (error) throw new ReadError(error.message, status, error.code);
  return data;
}

const timeLimit = 15_000;

/**
 * Ends a small read that gets no answer. Pages of study records and the catalogue have no limit,
 * because a slow connection may need longer for them.
 */
export function withTimeLimit<T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  // AbortSignal.any would join both signals, but Safari has it only since 17.4.
  const request = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const stop = (reason: string) => { request.abort(); reject(new ReadError(reason)); };
    const cancel = () => stop('Cancelled.');
    const timer = setTimeout(() => stop('No answer in time.'), timeLimit);
    signal.addEventListener('abort', cancel, { once: true });
    void work(request.signal).then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    });
  });
}

export type Failure = 'connection' | 'sign-in' | 'access' | 'profile';

/** What to tell the student. A refusal says more than a lost connection, so it comes first. */
export function describeFailure(errors: Error[]): Failure {
  const kinds = errors.map((error): Failure => {
    if (error instanceof MissingProfileError) return 'profile';
    if (!(error instanceof ReadError) || isRetryableRead(error)) return 'connection';
    return error.status === 401 ? 'sign-in' : error.status === 403 ? 'access' : 'connection';
  });
  return kinds.find(kind => kind !== 'connection') ?? 'connection';
}
