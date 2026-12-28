import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreakAnswer } from '@/features/streaks/useStreaks';
import { emptyStudy, type ActiveSubject, type Attempt, type StudyData, type Topic, type Workspace } from '@/features/study/model';
import { noteSave, ownSaves } from './saves';
import { useCelebrations, useCelebrationsOf } from './useCelebrations';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(() => 7), { dismiss: vi.fn() }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
const shown = () => vi.mocked(toast).mock.calls.map(([title]) => title);
const details = (call = 0) => vi.mocked(toast).mock.calls[call][1].description;

/** Times of saves, in order. Those from `old` were made before this visit. */
const at = (second: number) => '2027-03-01T12:00:' + String(second).padStart(2, '0') + '.123456+00:00';
const old = '2026-01-05T08:00:00+00:00';
// Each test has its own accounts, because a list is kept for the whole visit.
let n = 0;
let user = '';
const subject = { id: 'math', name: 'Mathematics', userSubjectId: 'us' } as ActiveSubject;
const topic = (id: string, status: Topic['status'], time = old, chapterId = 'c', mainTopic = 'Vectors') => ({
  id, status, chapterId, subjectId: 'math', mainTopic, node: { user_subject_id: 'us' }, progress: { last_reviewed_at: time, created_at: old },
}) as Topic;
const attempt = (time: string) => ({ id: time, score: 5, created_at: time }) as Attempt;
const work = (topics: Topic[], data: Partial<StudyData> = {}, owner = user): Workspace =>
  ({ user: owner, subjects: [subject], topics, data: { ...emptyStudy, ...data } });
const key = (owner = user) => 'study-buddy-hub:achievements:' + owner;
const stored = (owner = user) => JSON.parse(localStorage.getItem(key(owner)));
const save = (time: string) => act(async () => { await noteSave(Promise.resolve(time), saved => saved); });

/** What the server answers now to a question of this tab. Without a list it is a server that keeps none. */
const answer = (milestones: Record<string, string> | null, current = 0): StreakAnswer => ({ saves: ownSaves(),
  streaks: milestones && { today: '2027-03-01', current, best: current, total: current, days: [], milestones } });
type Props = { records: Workspace; answer?: StreakAnswer; ready?: boolean };
const open = (records: Workspace, first?: StreakAnswer, ready = true) =>
  renderHook(({ records, answer, ready = true }: Props) => useCelebrations(ready, records, answer), { initialProps: { records, answer: first, ready } });

beforeEach(() => { user = 'student-' + ++n; localStorage.clear(); vi.mocked(toast).mockClear(); vi.mocked(toast.dismiss).mockClear(); });
afterEach(() => { vi.restoreAllMocks(); renderHook(() => useCelebrationsOf('nobody')).unmount(); });

/** The same records, worked out by the server or, where it keeps no list, by the app. */
const everything = (time: string) => ({ 'outcomes:1': time, 'chapter:c': time, 'subject:us': time });
describe.each([['with the list of the account', true], ['without one', false]])('celebrations %s', (_, listed) => {
  const given = (milestones: Record<string, string>) => answer(listed ? milestones : null);

  it('are silent about earlier achievements, then show a new one once', async () => {
    const { rerender, unmount } = open(work([topic('1', 'Green'), topic('2', 'Amber')]), given({ 'outcomes:1': old }));
    expect(shown()).toEqual([]);
    expect(stored()).toEqual({ version: 1, codes: ['outcomes:1'], times: { 'outcomes:1': old } });
    await save(at(1));
    const records = work([topic('1', 'Green'), topic('2', 'Green', at(1))]);
    const after = given({ 'outcomes:1': old, 'chapter:c': at(1), 'subject:us': at(1) });
    rerender({ records, answer: after });
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(details()).toBe('Also: Vectors completed');
    rerender({ records: { ...records, topics: [...records.topics] }, answer: { ...after } });
    unmount();
    open(records, { ...after });
    expect(shown()).toHaveLength(1);
  });

  it('wait for the records and the answer: a load that isn’t finished is not an empty history', async () => {
    const records = work([topic('1', 'Green')]);
    const { rerender } = open(records, given(everything(old)), false);
    expect(stored()).toBeNull();
    rerender({ records, answer: undefined });
    expect(stored()).toBeNull();
    rerender({ records, answer: given(everything(old)) });
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('outcomes:1');
  });

  it('let a new student earn the first achievement, also if the save was faster than the first answer', async () => {
    const { rerender } = open(work([]));
    await save(at(1));
    rerender({ records: work([], { attempts: [attempt(at(1))] }), answer: given({ 'papers:1': at(1) }) });
    expect(shown()).toEqual(['First past paper marked!']);
  });

  it('are not shown for a save that failed, even if the change turns up later', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    await act(async () => { await noteSave(Promise.reject(Error('lost')), String).catch(() => undefined); });
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    expect(shown()).toEqual([]);
    expect(stored().codes).toContain('chapter:c');
  });

  it('are not shown for work from another device', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    rerender({ records: work([topic('1', 'Green', at(1))], { attempts: [attempt(at(2))] }), answer: given({ ...everything(at(1)), 'papers:1': at(2) }) });
    expect(shown()).toEqual([]);
  });

  it('separate the own save from what arrived with it', async () => {
    const { rerender } = open(work([topic('1', 'Amber'), topic('2', 'Amber'), topic('9', 'Red', old, 'd', 'Series')]), given({}));
    await save(at(1));
    rerender({ records: work([topic('1', 'Green', at(1)), topic('2', 'Amber'), topic('9', 'Green', at(2), 'd', 'Series')], { attempts: [attempt(at(3))] }),
      answer: given({ 'outcomes:1': at(1), 'chapter:d': at(2), 'papers:1': at(3) }) });
    expect(shown()).toEqual(['Your first confident outcome!']);
    expect(stored().codes).toEqual(expect.arrayContaining(['chapter:d', 'papers:1']));
  });

  it('are never repeated when something was lost and reached again', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    await save(at(1));
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    expect(shown()).toHaveLength(1);
    await save(at(2));
    rerender({ records: work([topic('1', 'Red', at(2))]), answer: given(everything(at(1))) });
    await save(at(3));
    rerender({ records: work([topic('1', 'Green', at(3))]), answer: given(everything(at(1))) });
    expect(shown()).toHaveLength(1);
  });

  it('are shown although the new records arrived before the answer to the save', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    let arrive: (time: string) => void;
    let saving: Promise<unknown>;
    act(() => { saving = noteSave(new Promise<string>(done => { arrive = done; }), time => time); });
    const records = work([topic('1', 'Green', at(1))]);
    rerender({ records, answer: given(everything(at(1))) });
    expect(shown()).toEqual([]);
    await act(async () => { arrive(at(1)); await saving; });
    rerender({ records, answer: given(everything(at(1))) }); // Asked for again after every save.
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });

  it('survive an answer from before the save', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    const early = given({});
    await save(at(1));
    rerender({ records: work([topic('1', 'Amber')]), answer: early });
    expect(shown()).toEqual([]);
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });

  it('are not shown when a chapter becomes complete later, because the last open outcome was removed', async () => {
    const before = { 'outcomes:1': old, 'chapter:z': old };
    const done = topic('0', 'Green', old, 'z', 'Series');
    const { rerender } = open(work([done, topic('1', 'Amber'), topic('2', 'Red')]), given(before));
    await save(at(1));
    rerender({ records: work([done, topic('1', 'Green', at(1)), topic('2', 'Red')]), answer: given(before) });
    rerender({ records: work([done, topic('1', 'Green', at(1))]), answer: given({ ...everything(at(1)), ...before }) });
    expect(stored().times['chapter:c']).toBe(at(1));
    expect(shown()).toEqual([]);
  });

  it('are not silenced by a tab of this browser that only looked on', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    await save(at(1));
    localStorage.setItem(key(), JSON.stringify({ version: 1, codes: Object.keys(everything('')), times: everything(at(1)) }));
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    expect(shown()).toEqual(['Mathematics Mastered!']);
  });

  it('are silent about what version 1.2.5 celebrated in this browser', async () => {
    localStorage.setItem(key(), JSON.stringify({ version: 1, codes: Object.keys(everything('')) }));
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    await save(at(1));
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    expect(shown()).toEqual([]);
  });

  it('are shown once when storage is blocked or unreadable', async () => {
    localStorage.setItem(key(), '{"version":99');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    const { rerender } = open(work([topic('1', 'Amber')]), given({}));
    for (const time of [at(1), at(3)]) {
      await save(time);
      rerender({ records: work([topic('1', 'Green', time)]), answer: given(everything(at(1))) });
      await save(at(2));
      rerender({ records: work([topic('1', 'Amber', at(2))]), answer: given(everything(at(1))) });
    }
    expect(shown()).toHaveLength(1);
  });

  it('keep accounts apart, and clear the last one from the screen', async () => {
    const first = user;
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const screen = open(work([topic('1', 'Amber')]), given({}));
    await save(at(1));
    screen.rerender({ records: work([topic('1', 'Green', at(1))]), answer: given(everything(at(1))) });
    screen.unmount();
    expect(toast.dismiss).not.toHaveBeenCalled(); // Another page of the same account.
    user = 'other-' + n;
    account.rerender({ id: user });
    expect(toast.dismiss).toHaveBeenCalledWith(7);
    const second = open(work([topic('1', 'Amber')]), given({}));
    await save(at(2));
    second.rerender({ records: work([topic('1', 'Green', at(2))]), answer: given(everything(at(2))) });
    expect(shown()).toHaveLength(2);
    expect(stored(first).times['chapter:c']).toBe(at(1));
    expect(stored().times['chapter:c']).toBe(at(2));
  });

  it.each([['are shown on the next page', false, 1], ['are dropped with the account', true, 0]])('%s', async (_, leaves, times) => {
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const page = open(work([topic('1', 'Amber')]), given({}));
    await save(at(1));
    page.unmount();
    // Out and in again, without loading the page again.
    if (leaves) for (const id of [undefined, user]) account.rerender({ id });
    open(work([topic('1', 'Green', at(1))]), given(everything(at(1))));
    expect(shown()).toHaveLength(times);
  });

  it('belong to the visit in which the save began', async () => {
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    let arrive: (time: string) => void;
    const saving = noteSave(new Promise<string>(done => { arrive = done; }), time => time);
    for (const id of [undefined, user]) account.rerender({ id });
    await act(async () => { arrive(at(1)); await saving; });
    expect(ownSaves()).toEqual([]);
    const { rerender } = open(work([topic('1', 'Green', at(1)), topic('2', 'Amber')]), given({ 'outcomes:1': at(1) }));
    expect(shown()).toEqual([]);
    await save(at(2));
    rerender({ records: work([topic('1', 'Green', at(1)), topic('2', 'Green', at(2))]), answer: given({ 'outcomes:1': at(1), 'chapter:c': at(2), 'subject:us': at(2) }) });
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(details()).not.toMatch(/first confident/i);
  });

  it('compare a deadline with the day on which the chapter was finished', async () => {
    const deadlines = [{ custom_syllabus_node_id: 'c', due_at: '2027-03-01T12:00:00Z', status: 'planned' }] as StudyData['deadlines'];
    vi.useFakeTimers({ now: Date.parse('2027-03-04T12:00:00Z') }); // The answer took days.
    try {
      const { rerender } = open(work([topic('1', 'Amber'), topic('2', 'Red', old, 'd')], { deadlines }), given({}));
      await save(at(1));
      rerender({ records: work([topic('1', 'Green', at(1)), topic('2', 'Red', old, 'd')], { deadlines }), answer: given({ 'chapter:c': at(1) }) });
      expect(shown()).toEqual(['You completed Vectors on time!']);
    } finally { vi.useRealTimers(); }
  });
});

describe('streaks', () => {
  it('share the message with what else the save earned', async () => {
    const { rerender } = open(work([topic('1', 'Amber')]), answer({}, 6));
    await save(at(1));
    rerender({ records: work([topic('1', 'Green', at(1))]), answer: answer({ ...everything(at(1)), 'streak:7': at(1) }, 7) });
    expect(shown()).toEqual(['Mathematics Mastered!']);
    expect(details()).toContain('a 7-day streak');
  });
  it('can come from a save that changes no record on the page, such as a finished task', async () => {
    const { rerender } = open(work([]), answer({ 'streak:7': old }, 13));
    await save(at(1));
    rerender({ records: work([]), answer: answer({ 'streak:7': old, 'streak:14': at(1) }, 14) });
    expect(shown()).toEqual(['14-day study streak!']);
  });
  it('that another device completed are its own, whoever asks first', async () => {
    const { rerender } = open(work([]), answer({}, 6));
    await save(at(2));
    rerender({ records: work([]), answer: answer({ 'streak:7': at(1) }, 7) });
    expect(shown()).toEqual([]);
  });
  it.each([['recorded only now', { 'streak:7': old }], ['that ended while no answer came', { 'streak:7': at(1) }]])('%s are no news', async (_, milestones) => {
    const { rerender } = open(work([]));
    await save(at(1));
    rerender({ records: work([]), answer: answer(milestones, 1) });
    expect(shown()).toEqual([]);
    expect(stored().codes).toEqual(['streak:7']);
  });
  it('are not repeated after signing out and in, with the next achievement of the account', async () => {
    const account = renderHook(({ id }) => useCelebrationsOf(id), { initialProps: { id: user } });
    const first = open(work([]), answer({}, 6));
    await save(at(1));
    first.rerender({ records: work([]), answer: answer({ 'streak:7': at(1) }, 7) });
    first.unmount();
    for (const id of [undefined, user]) account.rerender({ id });
    const second = open(work([topic('1', 'Amber'), topic('2', 'Red')]), answer({ 'streak:7': at(1) }, 7));
    await save(at(2));
    second.rerender({ records: work([topic('1', 'Green', at(2)), topic('2', 'Red')]), answer: answer({ 'streak:7': at(1), 'outcomes:1': at(2) }, 7) });
    expect(shown()).toEqual(['7-day study streak!', 'Your first confident outcome!']);
    expect(details(1)).not.toMatch(/streak/);
  });
  it('are left alone by a server that stops keeping the list', async () => {
    localStorage.setItem(key(), JSON.stringify({ version: 1, codes: ['streak:7'], times: { 'streak:7': at(1) } }));
    await save(at(1));
    open(work([]), answer(null));
    expect(shown()).toEqual([]);
  });
});

describe('two saves at almost the same time', () => {
  it('get a message each, and an answer that already knows the second one doesn’t show it twice', async () => {
    const both = (first: Topic['status'], second: Topic['status']) => work([topic('1', first, at(1)), topic('2', second, at(2), 'd', 'Series'), topic('3', 'Red')]);
    const { rerender } = open(both('Amber', 'Amber'), answer({}));
    await save(at(1));
    const early = { ...answer({ 'chapter:c': at(1), 'chapter:d': at(2) }), saves: [at(1)] };
    await save(at(2));
    rerender({ records: both('Green', 'Green'), answer: early });
    expect(shown()).toHaveLength(1);
    expect(details()).toBe('Also: Series completed');
    rerender({ records: both('Green', 'Green'), answer: answer({ 'chapter:c': at(1), 'chapter:d': at(2) }) });
    expect(shown()).toHaveLength(1);
  });
});
