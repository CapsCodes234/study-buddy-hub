import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyStudy, type ActiveSubject, type Attempt, type Topic, type Workspace } from '@/features/study/model';
import { claimPaper, claimRating } from './claims';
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
  renderHook(({ ready, records }) => useCelebrations(ready, records, null, async () => []), { initialProps: { ready, records } });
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
    expect(shown()).toEqual(['Mathematics Mastered!']);
    rerender({ ready: true, records: { ...done, topics: [...done.topics] } });
    unmount();
    open(done);
    expect(shown()).toHaveLength(1);
  });

  it('waits for the records: an unfinished or failed load is not an empty history', () => {
    const { rerender } = open(work([]), false);
    expect(stored()).toBeNull();
    rerender({ ready: true, records: work([topic('1', 'Green')]) });
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('outcomes:1');
  });

  it('lets a new student earn the first achievement', async () => {
    const { rerender } = open(work([]));
    expect(stored().codes).toEqual([]);
    await act(() => claimPaper(user, 'op', async () => undefined));
    rerender({ ready: true, records: work([], [attempt('op')]) });
    expect(shown()).toEqual(['First past paper marked!']);
  });

  it('does not celebrate a failed save, even if the change turns up later', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    await act(async () => { await claimRating(user, '1', async () => { throw Error('lost'); }).catch(() => undefined); });
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('chapter:c');
  });

  it('does not celebrate work from another device', () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    rerender({ ready: true, records: work([topic('1', 'Green', 2)], [attempt('elsewhere')]) });
    expect(shown()).toEqual([]);
  });

  it('separates its own rating from what arrived with it', async () => {
    const other = (status: Topic['status']) => ({ ...topic('9', status, 5), chapterId: 'd', mainTopic: 'Series' });
    const { rerender } = open(work([topic('1', 'Amber'), topic('2', 'Amber'), other('Red')]));
    await rate('1', 2);
    rerender({ ready: true, records: work([topic('1', 'Green', 2), topic('2', 'Amber'), other('Green')], [attempt('elsewhere')]) });
    expect(shown()).toEqual(['Your first confident outcome!']);
    expect(stored().codes).toEqual(expect.arrayContaining(['chapter:d', 'papers:1']));
  });

  it('never repeats an achievement that was lost and reached again', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    expect(shown()).toHaveLength(1);
    rerender({ ready: true, records: work([topic('1', 'Red', 3)]) });
    await rate('1', 4);
    rerender({ ready: true, records: work([topic('1', 'Green', 4)]) });
    rerender({ ready: true, records: work([topic('1', 'Green', 4), topic('new', null)]) });
    await rate('new', 1);
    rerender({ ready: true, records: work([topic('1', 'Green', 4), topic('new', 'Green')]) });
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
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });

  it('keeps accounts apart and clears the last one from the screen', async () => {
    const first = user;
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const screen = open(work([topic('1', 'Amber')]));
    await rate('1', 2);
    screen.rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
    screen.unmount();
    expect(toast.dismiss).not.toHaveBeenCalled(); // Another page of the same account.
    user = 'other-' + n;
    account.rerender({ id: user });
    expect(toast.dismiss).toHaveBeenCalledWith(7);
    const second = open(work([topic('1', 'Amber')]));
    expect(stored().codes).toEqual([]);
    await rate('1', 2);
    second.rerender({ ready: true, records: work([topic('1', 'Green', 2)]) });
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
    expect(shown()).toHaveLength(1);
  });

  it('does not mistake the past for news when a rating beats the first note', async () => {
    const turns: (() => void)[] = [];
    const request = (_name: string, work: () => unknown) => new Promise(done => turns.push(() => done(work())));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const { rerender } = open(work([topic('1', 'Green'), topic('2', 'Amber')]));
    await rate('2', 2);
    rerender({ ready: true, records: work([topic('1', 'Green'), topic('2', 'Green', 2)]) });
    await act(async () => turns.forEach(turn => turn()));
    expect(stored().codes).toContain('outcomes:1');
    expect(shown()).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('keeps to its turn when tabs share a lock', async () => {
    const request = vi.fn(async (_name: string, work: () => unknown) => { await Promise.resolve(); return work(); });
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    const { rerender } = open(work([topic('1', 'Amber')]));
    await act(async () => undefined);
    await rate('1', 2);
    // Another tab noted it first.
    localStorage.setItem('study-buddy-hub:achievements:' + user, JSON.stringify({ version: 1, codes: ['outcomes:1', 'chapter:c', 'subject:us'] }));
    await act(async () => rerender({ ready: true, records: work([topic('1', 'Green', 2)]) }));
    expect(request).toHaveBeenCalled();
    expect(shown()).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('celebrations that belong to the account', () => {
  type Account = Parameters<typeof useCelebrations>[2];
  type Props = { records: Workspace; account: Account };
  const list = (milestones: string[] = [], more = {}): Account => ({ started: true, waiting: false, milestones, ...more });
  const signIn = (records: Workspace, account: Account, take: (codes: string[]) => Promise<string[]>) =>
    renderHook(({ records, account }: Props) => useCelebrations(true, records, account, take), { initialProps: { records, account } });
  const settle = () => act(async () => { await new Promise(done => setTimeout(done)); });

  it('waits until the list of the account is known', async () => {
    const take = vi.fn(async () => ['chapter:c', 'outcomes:1', 'subject:us']);
    const { rerender } = signIn(work([topic('1', 'Amber')]), undefined, take);
    await rate('1', 2);
    const records = work([topic('1', 'Green', 2)]);
    rerender({ records, account: undefined });
    await settle();
    expect(take).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    rerender({ records, account: list() });
    await settle();
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });
  it('asks for nothing when there is nothing new', async () => {
    const take = vi.fn(async () => []);
    signIn(work([topic('1', 'Green')]), list(['chapter:c', 'outcomes:1', 'subject:us']), take);
    await settle();
    expect(take).not.toHaveBeenCalled();
    expect(stored().codes).toContain('chapter:c');
  });
  it('is silent about history: the first call and an existing student', async () => {
    const take = vi.fn(async () => []);
    signIn(work([topic('1', 'Green')]), list([], { started: false }), take);
    await settle();
    expect(take).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual([]);
  });
  it('is silent if another device was given the achievement', async () => {
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), async () => []);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
    await settle();
    expect(shown()).toEqual([]);
  });
  it('is silent about what this browser celebrated before the account had a list', async () => {
    localStorage.setItem('study-buddy-hub:achievements:' + user, JSON.stringify({ version: 1, codes: ['outcomes:1', 'chapter:c', 'subject:us'] }));
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), async codes => codes);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list() });
    await settle();
    expect(shown()).toEqual([]);
  });
  it('announces a streak once, together with what else the save earned', async () => {
    const take = vi.fn(async () => ['chapter:c', 'outcomes:1', 'streak:7', 'subject:us']);
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
    await rate('1', 2);
    rerender({ records: work([topic('1', 'Green', 2)]), account: list([], { waiting: true }) });
    await settle();
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(vi.mocked(toast).mock.calls[0][1].description).toContain('a 7-day streak');
  });
  it('announces a streak from a planner task, which no rating or paper claims', async () => {
    signIn(work([]), list([], { waiting: true }), async () => ['streak:14']);
    await settle();
    expect(shown()).toEqual(['14-day study streak!']);
  });
  it('keeps the request behind the save first when two overlap', async () => {
    const answers: ((codes: string[]) => void)[] = [];
    const take = vi.fn(() => new Promise<string[]>(done => { answers.push(done); }));
    const { rerender } = signIn(work([topic('1', 'Amber')]), list(), take);
    await rate('1', 2);
    const records = work([topic('1', 'Green', 2)]);
    rerender({ records, account: list() });
    rerender({ records, account: list([], { waiting: true }) });
    await settle();
    expect(take).toHaveBeenCalledTimes(1);
    await act(async () => { answers[0](['outcomes:1']); });
    await settle();
    await act(async () => { answers[1]([]); });
    expect(shown()).toEqual(['Your first confident outcome!']);
  });
  it('shows nothing after a failure, and nothing to the next account', async () => {
    let answer: (codes: string[]) => void;
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const failing = signIn(work([]), list([], { waiting: true }), async () => { throw Error('offline'); });
    await settle();
    failing.unmount();
    signIn(work([]), list([], { waiting: true }), () => new Promise(done => { answer = done; }));
    await settle();
    account.rerender({ id: 'someone-else' });
    await act(async () => { answer(['streak:7']); });
    expect(shown()).toEqual([]);
  });
});
