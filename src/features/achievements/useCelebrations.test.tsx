import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyStudy, type ActiveSubject, type Attempt, type Topic, type Workspace } from '@/features/study/model';
import { claimPaper, claimRating, claimStudy } from './claims';
import { useCelebrations, useCelebrationsOf } from './useCelebrations';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(() => 7), { dismiss: vi.fn() }) }));
const shown = () => vi.mocked(toast).mock.calls.map(([title]) => title);

// Each test has its own accounts, because a list is kept for the whole visit.
let n = 0;
let user = '';
const subject = { id: 'math', name: 'Mathematics', userSubjectId: 'us' } as ActiveSubject;
const topic = (id: string, status: Topic['status'], version = 1) => ({
  id, status, chapterId: 'c', subjectId: 'math', mainTopic: 'Vectors', node: { user_subject_id: 'us' }, progress: { version },
}) as Topic;
const attempt = (operation: string) => ({ id: operation, client_operation_id: operation, score: 5 }) as Attempt;
const work = (topics: Topic[], attempts: Attempt[] = [], owner = user): Workspace =>
  ({ user: owner, subjects: [subject], topics, data: { ...emptyStudy, attempts } });
const open = (records: Workspace, ready = true) =>
  renderHook(({ ready, records }) => useCelebrations({ loaded: ready, ready }, records, null, async () => []), { initialProps: { ready, records } });
const settled = () => act(async () => { await new Promise(done => setTimeout(done)); });
const rate = (outcome: string, version: number) => act(async () => { await claimRating(user, outcome, async () => ({ version })); });
const stored = (owner = user) => JSON.parse(localStorage.getItem('study-buddy-hub:achievements:' + owner));

beforeEach(() => { user = 'student-' + ++n; localStorage.clear(); vi.mocked(toast).mockClear(); });
afterEach(() => vi.restoreAllMocks());

describe('celebrations', () => {
  it('notes earlier achievements silently, then celebrates a new one once', async () => {
    const { rerender, unmount } = open(work([topic('1', 'Green'), topic('2', 'Amber')]));
    expect(shown()).toEqual([]);
    expect(stored().codes).toEqual(['outcomes:1']);
    await rate('2', 2);
    expect(shown()).toEqual([]); // Saved, but the records with it haven't been read yet.
    const done = work([topic('1', 'Green'), topic('2', 'Green', 2)]);
    rerender({ ready: true, records: done });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
    rerender({ ready: true, records: { ...done, topics: [...done.topics] } });
    unmount();
    open(done);
    expect(shown()).toHaveLength(1);
  });

  it('waits for the records: an unfinished or failed load is not an empty history', async () => {
    const { rerender } = open(work([]), false);
    expect(stored()).toBeNull();
    rerender({ ready: true, records: work([topic('1', 'Green')]) });
    await settled();
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('outcomes:1');
  });

  it('lets a new student earn the first achievement', async () => {
    const { rerender } = open(work([]));
    expect(stored().codes).toEqual([]);
    await act(() => claimPaper(user, 'op', async () => undefined));
    rerender({ ready: true, records: work([], [attempt('op')]) });
    await settled();
    expect(shown()).toEqual(['First past paper marked!']);
  });

  it('does not celebrate a failed save, even if the change turns up later', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    await act(async () => { await claimRating(user, '1', async () => { throw Error('lost'); }).catch(() => undefined); });
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    await settled();
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('chapter:c');
  });

  it('does not celebrate work from another device', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    rerender({ ready: true, records: work([topic('1', 'Green', 2)], [attempt('elsewhere')]) });
    await settled();
    expect(shown()).toEqual([]);
  });

  it('separates its own rating from what arrived with it', async () => {
    const other = (status: Topic['status']) => ({ ...topic('9', status, 5), chapterId: 'd', mainTopic: 'Series' });
    const { rerender } = open(work([topic('1', 'Amber'), topic('2', 'Amber'), other('Red')]));
    await rate('1', 2);
    rerender({ ready: true, records: work([topic('1', 'Green', 2), topic('2', 'Amber'), other('Green')], [attempt('elsewhere')]) });
    await settled();
    expect(shown()).toEqual(['Your first confident outcome!']);
    expect(stored().codes).toEqual(expect.arrayContaining(['chapter:d', 'papers:1']));
  });

  it('never repeats an achievement that was lost and reached again', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    await settled();
    expect(shown()).toHaveLength(1);
    rerender({ ready: true, records: work([topic('1', 'Red', 3)]) });
    await rate('1', 4);
    rerender({ ready: true, records: work([topic('1', 'Green', 4)]) });
    rerender({ ready: true, records: work([topic('1', 'Green', 4), topic('new', null)]) });
    await rate('new', 1);
    rerender({ ready: true, records: work([topic('1', 'Green', 4), topic('new', 'Green')]) });
    await settled();
    expect(shown()).toHaveLength(1);
  });

  it('waits while another save is still open, so nothing is noted as already known', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    let answer: (row: { version: number }) => void;
    let saving: Promise<unknown>;
    act(() => { saving = claimRating(user, '1', () => new Promise<{ version: number }>(done => { answer = done; })); });
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) }); // A refresh was faster than the answer.
    expect(stored().codes).toEqual([]);
    await act(async () => { answer({ version: 2 }); await saving; });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });

  it('keeps accounts apart and clears the last one from the screen', async () => {
    const first = user;
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const screen = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    screen.rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    await settled();
    screen.unmount();
    expect(toast.dismiss).not.toHaveBeenCalled(); // Another page of the same account.
    user = 'other-' + n;
    account.rerender({ id: user });
    expect(toast.dismiss).toHaveBeenCalledWith(7);
    const second = open(work([topic('1', 'Amber')]));
    expect(stored().codes).toEqual([]);
    await rate('1', 2);
    second.rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    await settled();
    expect(shown()).toHaveLength(2);
    expect(stored(first).codes).toContain('chapter:c');
  });

  it.each([['celebrates on the next page', false, 1], ['drops what an account that left had saved', true, 0]])('%s', async (_, leaves, times) => {
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const page = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    page.unmount();
    if (leaves) account.rerender({ id: 'someone-else' });
    open(work([topic('1', 'Green', 2)]));
    await settled();
    expect(shown()).toHaveLength(times);
  });

  it('still celebrates only once when storage is blocked or unreadable', async () => {
    localStorage.setItem('study-buddy-hub:achievements:' + user, '{"version":99');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    const { rerender } = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    const done = work([topic('1', 'Green', 2)]);
    rerender({ ready: true, records: done });
    rerender({ ready: true, records: { ...done, topics: [...done.topics] } });
    await settled();
    expect(shown()).toHaveLength(1);
  });

  it('celebrates a rating that beats the first look at the lists, and still no history', async () => {
    const turns: (() => void)[] = [];
    const request = (_name: string, work: () => unknown) => new Promise(done => turns.push(() => done(work())));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const { rerender } = renderHook(({ ready, records }) => useCelebrations({ loaded: true, ready }, records, null, async () => []),
      { initialProps: { ready: false, records: work([topic('1', 'Green'), topic('2', 'Amber')]) } });
    await rate('2', 2); // While the records are being read again.
    rerender({ ready: true, records: work([topic('1', 'Green'), topic('2', 'Green', 2)]) });
    await act(async () => turns.forEach(turn => turn()));
    expect(stored().codes).toContain('outcomes:1');
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(vi.mocked(toast).mock.calls[0][1].description).not.toMatch(/first confident/i);
    vi.unstubAllGlobals();
  });

  it('keeps to its turn when tabs share a lock', async () => {
    const request = vi.fn(async (_name: string, work: () => unknown) => { await Promise.resolve(); return work(); });
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const { rerender } = open(work([topic('1', 'Amber')]));
    await act(async () => undefined);
    await rate('1', 2);
    // Another tab showed it first.
    localStorage.setItem('study-buddy-hub:achievements:' + user, JSON.stringify({ version: 1, codes: [], shown: ['outcomes:1', 'chapter:c', 'subject:us'] }));
    await act(async () => rerender({ ready: true, records: work([topic('1', 'Green', 2)]) }));
    expect(request).toHaveBeenCalled();
    expect(shown()).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('is not silenced by a tab that only looked on', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    // The other tab read the new records first and noted them, without a message.
    localStorage.setItem('study-buddy-hub:achievements:' + user, JSON.stringify({ version: 1, codes: ['outcomes:1', 'chapter:c', 'subject:us'] }));
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });
});

describe('celebrations that belong to the account', () => {
  type Props = { records: Workspace; account: Parameters<typeof useCelebrations>[2] };
  const list = (milestones: string[] = [], more = {}) => ({ started: true, waiting: [], milestones, best: 0, saves: 0, ...more });
  const everything = ['chapter:c', 'outcomes:1', 'subject:us'];
  const streaks = ['streak:7', 'streak:14', 'streak:30', 'streak:60', 'streak:100'];
  const signIn = (records: Workspace, account: Props['account'], take: (show: string[], known: string[], signal: AbortSignal) => Promise<string[]>) =>
    renderHook(({ records, account }: Props) => useCelebrations({ loaded: true, ready: true }, records, account, take), { initialProps: { records, account } });
  const study = () => act(() => claimStudy(user, async () => undefined));
  const grant = async (show: string[]) => show.filter(code => !code.startsWith('streak:'));

  it('keeps what was earned until the list of the account is known', async () => {
    const take = vi.fn(grant);
    const { rerender } = signIn(work([topic('1', 'Amber')]), undefined, take);
    await rate('1', 2);
    const records = work([topic('1', 'Green', 2)]);
    rerender({ records, account: undefined });
    await settled();
    expect(take).not.toHaveBeenCalled();
    rerender({ records, account: list() });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });
  it.each([['before', false], ['after', true]])('celebrates the first achievement of a new account whose list starts %s the save', async (_, started) => {
    const { rerender } = signIn(work([topic('1', 'Amber')]), list([], { started }), grant);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list([], { started: true, saves: 1 }) });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });
  it('asks for nothing when there is nothing new', async () => {
    const take = vi.fn(async () => []);
    signIn(work([topic('1', 'Green')]), list(everything), take);
    await settled();
    expect(take).not.toHaveBeenCalled();
    expect(stored().codes).toContain('chapter:c');
  });
  it('is silent about history: the first call and an existing student', async () => {
    const take = vi.fn(async () => []);
    signIn(work([topic('1', 'Green')]), list([], { started: false }), take);
    await settled();
    expect(take.mock.calls).toEqual([[[], expect.arrayContaining(everything), expect.any(AbortSignal)]]);
    expect(shown()).toEqual([]);
  });
  it('has work from another device recorded, without asking for its message', async () => {
    const take = vi.fn(async (show: string[]) => show);
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list([], { waiting: ['streak:7'], best: 7 }) });
    await settled();
    expect(take.mock.calls.map(([show]) => show)).toEqual([[]]);
    expect(shown()).toEqual([]);
  });
  it('is silent if another device was given the achievement', async () => {
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), async () => []);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
    await settled();
    expect(shown()).toEqual([]);
  });
  it('asks for its own achievement although another device had it recorded first', async () => {
    const take = vi.fn(grant);
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list(everything, { waiting: everything, saves: 1 }) });
    await settled();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });
  it('is silent about what this browser celebrated before the account had a list', async () => {
    localStorage.setItem('study-buddy-hub:achievements:' + user, JSON.stringify({ version: 1, codes: everything }));
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), async codes => codes.filter(code => everything.includes(code)));
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
    await settled();
    expect(shown()).toEqual([]);
  });
  it('announces a streak once, together with what else the save earned', async () => {
    const take = vi.fn(async (show: string[]) => show.filter(code => everything.includes(code) || code === 'streak:7'));
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
    await rate('1', 2);
    const records = work([topic('1', 'Green', 2)]);
    rerender({ records, account: list() }); // The summary from before the save.
    await settled();
    rerender({ records, account: list([...everything, 'streak:7'], { best: 7, saves: 1 }) });
    await settled();
    expect(take).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(vi.mocked(toast).mock.calls[0][1].description).toContain('a 7-day streak');
  });
  it('announces a streak from a planner task, once a summary from after the save shows it', async () => {
    const take = vi.fn(async () => ['streak:14']);
    const { rerender } = signIn(work([]), list(), take);
    await study();
    // Requested before the save, answered after it. It says nothing about the save.
    rerender({ records: work([]), account: list() });
    await settled();
    expect(take).not.toHaveBeenCalled();
    rerender({ records: work([]), account: list(['streak:7', 'streak:14'], { waiting: ['streak:14'], best: 14, saves: 1 }) });
    await settled();
    expect(take.mock.calls).toEqual([[streaks, [], expect.any(AbortSignal)]]);
    expect(shown()).toEqual(['14-day study streak!']);
  });
  it('has a streak added that the server could not record with the study day', async () => {
    const take = vi.fn(async () => ['streak:7']);
    const { rerender } = signIn(work([]), list(), take);
    await study();
    rerender({ records: work([]), account: list([], { best: 7, saves: 1 }) });
    await settled();
    expect(shown()).toEqual(['7-day study streak!']);
  });
  it('keeps two that overlap apart', async () => {
    const answers: ((codes: string[]) => void)[] = [];
    const take = vi.fn((_: string[]) => new Promise<string[]>(done => { answers.push(done); }));
    const second = (status: Topic['status'], version = 1) => ({ ...topic('2', status, version), chapterId: 'd', mainTopic: 'Series' });
    const { rerender } = signIn(work([topic('1', 'Amber'), second('Amber')]), list(), take);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2), second('Amber')]), account: list() });
    await rate('2', 2);
    rerender({ records: work([topic('1', 'Green', 2), second('Green', 2)]), account: list() });
    await settled();
    expect(take).toHaveBeenCalledTimes(1);
    await act(async () => { answers[0](['chapter:c', 'outcomes:1']); });
    await settled();
    expect(take.mock.calls[1][0]).toEqual(expect.arrayContaining(['chapter:d', 'subject:us']));
    expect(take.mock.calls[1][0]).not.toContain('chapter:c');
    await act(async () => { answers[1](['chapter:d', 'subject:us']); });
    expect(shown()).toHaveLength(2);
  });
  it('shows it after a short interruption, and gives up after a few attempts', async () => {
    vi.useFakeTimers();
    try {
      const wait = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
      let offline = true;
      const take = vi.fn(async (show: string[]) => { if (offline) throw Error('offline'); return grant(show); });
      const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
      await rate('1', 2);
      rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
      await wait(0);
      expect(shown()).toEqual([]);
      offline = false;
      await wait(5_000);
      expect(shown()).toEqual(['Mathematics Mastered!']);

      offline = true;
      take.mockClear();
      await act(() => claimPaper(user, 'op', async () => undefined));
      rerender({ records: work([topic('1', 'Green', 2)], [attempt('op')]), account: list() });
      for (let i = 0; i < 24; i++) await wait(5_000); // React renders between the steps.
      const attempts = take.mock.calls.length;
      expect(attempts).toBeGreaterThan(2);
      expect(attempts).toBeLessThan(7);
      for (let i = 0; i < 24; i++) await wait(5_000);
      expect(take).toHaveBeenCalledTimes(attempts);
    } finally { vi.useRealTimers(); }
  });
  it('shows nothing to the next account, and gives up the request', async () => {
    let answer: (codes: string[]) => void;
    let left: AbortSignal;
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), (_, __, signal) => { left = signal; return new Promise(done => { answer = done; }); });
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
    await settled();
    account.rerender({ id: 'someone-else' });
    expect(left.aborted).toBe(true);
    await act(async () => { answer(everything); });
    expect(shown()).toEqual([]);
  });
});
