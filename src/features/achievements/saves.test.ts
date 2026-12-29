import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, Topic } from '@/features/study/model';
import { savePaper, type PaperInput } from '@/features/study/papers';
import { completeEvent } from '@/features/study/planning';
import { rateTopic } from '@/features/study/syllabus';
import { endVisit, isOwn, noteSave, ownSaves, settle } from './saves';

/** Every request with its name, its headers and what comes back. */
const { sent, result } = vi.hoisted(() => ({ sent: [] as { name: string; headers: Record<string, string>; select?: string }[], result: { data: null as unknown, error: null as unknown } }));
vi.mock('@/integrations/supabase/client', () => {
  const request = (name: string) => {
    const call: typeof sent[number] = { name, headers: {} };
    sent.push(call);
    const builder = {
      setHeader: (key: string, value: string) => { call.headers[key] = value; return builder; },
      insert: () => builder, select: (columns: string) => { call.select = columns; return builder; }, single: () => builder,
      then: (done: (value: unknown) => unknown) => Promise.resolve({ ...result }).then(done),
    };
    return builder;
  };
  return { supabase: { rpc: request, from: request } };
});

const time = '2027-03-01T12:00:01.123456+00:00';
const zone = { 'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone };
const topic = { id: 'o', node: { user_subject_id: 'us' }, progress: { version: 3 } } as Topic;
const task = { id: 'e', version: 1, source_entity_type: 'task', event_type: 'other' } as CalendarEvent;
const paper: PaperInput = { name: 'Paper 1', componentId: null, year: 2026, session: 'may_jun', variant: '', date: '2026-01-05', maximum: 75, score: 0, duration: null, notes: '' };

beforeEach(() => { sent.length = 0; Object.assign(result, { data: { last_reviewed_at: time, completed_at: time, created_at: time }, error: null }); endVisit(); });

describe('saves that count as study', () => {
  it.each([
    ['a rating', () => rateTopic(topic, 'confident'), true], ['a rating that isn’t confident', () => rateTopic(topic, 'needs_revision'), true],
    ['a rating that is taken back', () => rateTopic(topic, 'not_started'), false],
    ['a finished task', () => completeEvent(task, true), true], ['a reopened task', () => completeEvent(task, false), false],
  ])('%s brings the time zone and is remembered by its time: %#', async (_, save, own) => {
    await expect(save()).resolves.toMatchObject({ last_reviewed_at: time });
    expect(sent.map(call => call.headers)).toEqual([zone]);
    expect(ownSaves()).toEqual(own ? [time] : []);
  });
  it('a marked paper brings the time zone and asks for its time, but isn’t remembered by itself: it can be an import', async () => {
    await expect(savePaper('a', 'us', paper, 'op')).resolves.toEqual(expect.objectContaining({ created_at: time }));
    expect(sent).toEqual([{ name: 'paper_attempts', headers: zone, select: 'created_at' }]);
    expect(ownSaves()).toEqual([]);
  });
  it('a planned paper is sent as before', async () => {
    await savePaper('a', 'us', { ...paper, score: null }, 'op');
    expect(sent).toEqual([{ name: 'calendar_events', headers: {} }]);
  });
  it.each([['nothing', null], ['no time', { last_reviewed_at: null, completed_at: null }]])('a save stays a success when %s comes back, and is only not remembered', async (_, data) => {
    result.data = data;
    await expect(rateTopic(topic, 'confident')).resolves.toBe(data);
    await expect(completeEvent(task, true)).resolves.toBe(data);
    expect(ownSaves()).toEqual([]);
  });
  it('a failed save is reported and not remembered', async () => {
    result.error = { message: 'lost' };
    await expect(rateTopic(topic, 'confident')).rejects.toEqual(result.error);
    await expect(completeEvent(task, true)).rejects.toEqual(result.error);
    expect(ownSaves()).toEqual([]);
  });
});

describe('own saves', () => {
  it('stay until they are settled', async () => {
    await noteSave(Promise.resolve('1'), String);
    await noteSave(Promise.resolve('2'), String);
    settle(['1', 'unknown']);
    expect([ownSaves(), isOwn('1'), isOwn('2')]).toEqual([['2'], false, true]);
  });
  it('go with the visit in which they began', async () => {
    let arrive: (time: string) => void;
    const late = noteSave(new Promise<string>(done => { arrive = done; }), String);
    await noteSave(Promise.resolve('1'), String);
    endVisit();
    await noteSave(Promise.resolve('2'), String);
    arrive('3');
    await late;
    expect(ownSaves()).toEqual(['2']);
  });
});
