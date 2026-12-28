import { describe, expect, it } from 'vitest';
import type { ActiveSubject, Attempt, Deadline, StudyData, Topic } from '@/features/study/model';
import { emptyStudy } from '@/features/study/model';
import { achieved, deadlineResult, describe as named, type Achievement } from './achievements';
import { celebrate } from './messages';

const subject = (id: string, name = id) => ({ id, name, userSubjectId: 'us-' + id }) as ActiveSubject;
const topic = (id: string, chapterId: string, status: Topic['status'], subjectId = 'math', stage?: string) => ({
  id, chapterId, status, subjectId, mainTopic: 'Chapter ' + chapterId,
  node: { user_subject_id: 'us-' + subjectId, description: stage ? 'Stage: ' + stage : null }, progress: { last_reviewed_at: at(id), created_at: at('0') },
}) as Topic;
/** Later for a longer or greater ID. */
const at = (id: string) => '2027-01-01T' + id.padStart(6, '0');
const attempts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'a' + i, score: i ? 40 : 0, created_at: at(String(i)) }) as Attempt);
const records = (topics: Topic[], data: Partial<StudyData> = {}, subjects = [subject('math', 'Mathematics')]) =>
  ({ subjects, topics, data: { ...emptyStudy, ...data } });
const codes = (...args: Parameters<typeof records>) => Object.keys(achieved(records(...args)));
const many = (n: number) => [...Array.from({ length: n }, (_, i) => topic('t' + i, 'c', 'Green')), topic('open', 'c', 'Amber')];

describe('achievements', () => {
  it.each([[0, []], [1, [1]], [9, [1]], [10, [1, 10]], [24, [1, 10]], [25, [1, 10, 25]], [49, [1, 10, 25]], [50, [1, 10, 25, 50]],
    [99, [1, 10, 25, 50]], [100, [1, 10, 25, 50, 100]], [140, [1, 10, 25, 50, 100]]])('%i confident outcomes', (n, expected) => {
    expect(codes(many(n))).toEqual(expected.map(count => 'outcomes:' + count));
  });
  it.each([[0, []], [1, [1]], [4, [1]], [5, [1, 5]], [9, [1, 5]], [10, [1, 5, 10]], [24, [1, 5, 10]], [25, [1, 5, 10, 25]], [30, [1, 5, 10, 25]]])(
    '%i marked papers, a zero included', (n, expected) => {
      expect(codes([], { attempts: attempts(n) })).toEqual(expected.map(count => 'papers:' + count));
    });
  it('counts nothing in empty records, and no planned paper or task', () => {
    expect(codes([])).toEqual([]);
    expect(codes([], { events: [{ source_entity_type: 'paper_plan', completed_at: '2026-01-01' }] as StudyData['events'],
      attempts: [{ id: 'x', score: null }] as Attempt[] })).toEqual([]);
  });
  it.each([null, 'Red', 'Amber'] as const)('a chapter with one outcome rated %s is incomplete', status => {
    expect(codes([topic('1', 'c', 'Green'), topic('2', 'c', status)])).toEqual(['outcomes:1']);
  });
  it('completes a chapter with every outcome in it, whatever the stage', () => {
    const rows = [topic('1', 'c', 'Green', 'math', 'AS'), topic('2', 'c', 'Amber', 'math', 'A2'), topic('3', 'd', 'Green')];
    expect(codes(rows)).toEqual(['outcomes:1', 'chapter:d']);
    expect(codes([rows[0], topic('2', 'c', 'Green', 'math', 'A2'), rows[2]])).toEqual(['outcomes:1', 'chapter:c', 'chapter:d', 'subject:us-math']);
  });
  it('keeps chapters of the same name apart, and an outcome without a chapter is none', () => {
    const rows = [topic('1', 'c', 'Green'), { ...topic('2', 'd', 'Red', 'physics'), mainTopic: 'Chapter c' }, topic('3', '3', 'Green')];
    expect(codes(rows, {}, [subject('math'), subject('physics')])).toEqual(['outcomes:1', 'chapter:c', 'subject:us-math']);
  });
  it('does not master a subject without outcomes', () => {
    expect(codes([topic('1', 'c', 'Green')], {}, [subject('math'), subject('physics')])).not.toContain('subject:us-physics');
  });
  it('gives each the time of the save that earned it, whatever the order of the records', () => {
    const rows = [topic('3', 'c', 'Green'), topic('1', 'c', 'Green'), topic('5', 'd', 'Green'), topic('2', 'c', 'Green'), topic('4', 'd', 'Green')];
    expect(achieved(records(rows, { attempts: attempts(6).reverse() }))).toEqual({ 'outcomes:1': at('1'), 'chapter:c': at('3'), 'chapter:d': at('5'),
      'subject:us-math': at('5'), 'papers:1': at('0'), 'papers:5': at('4') });
    const more = [...Array.from({ length: 11 }, (_, i) => topic(String(i + 10), 'c', 'Green')), topic('9', 'c', 'Amber')].reverse();
    expect(achieved(records(more))).toEqual({ 'outcomes:1': at('10'), 'outcomes:10': at('19') });
  });
  it('counts a rating without a time of its own from the day it was added', () => {
    expect(achieved(records([{ ...topic('1', '1', 'Green'), progress: { last_reviewed_at: null, created_at: at('7') } as Topic['progress'] }])))
      .toEqual({ 'outcomes:1': at('7'), 'subject:us-math': at('7') });
  });
  it('finds the names behind the codes', () => {
    const from = records([topic('1', 'c', 'Green')]);
    expect(['subject:us-math', 'chapter:c', 'outcomes:10', 'streak:7'].map(code => named(code, from))).toEqual([
      { code: 'subject:us-math', kind: 'subject', id: 'us-math', name: 'Mathematics' }, { code: 'chapter:c', kind: 'chapter', id: 'c', name: 'Chapter c' },
      { code: 'outcomes:10', kind: 'outcomes', count: 10 }, { code: 'streak:7', kind: 'streak', count: 7 }]);
    expect(['subject:gone', 'chapter:gone', 'start', 'something:new'].map(code => named(code, from))).toEqual([null, null, null, null]);
  });
  it('puts no name into a code', () => {
    expect(JSON.stringify(achieved(records([topic('1', 'c', 'Green')])))).not.toMatch(/Chapter|Mathematics/);
  });
});

describe('deadlines', () => {
  const due = (status = 'planned') => ({ deadlines: [{ custom_syllabus_node_id: 'c', due_at: '2027-01-01T12:00:00Z', status } as Deadline] });
  it.each([['2026-12-31', 'early'], ['2027-01-01', 'on time'], ['2027-01-02', 'late']])('finished on %s is %s', (today, result) => {
    expect(deadlineResult('c', due(), today)).toBe(result);
  });
  it('says nothing about a chapter without a deadline, or one already ticked off', () => {
    expect(deadlineResult('other', due(), '2026-12-31')).toBe('none');
    expect(deadlineResult('c', due('completed'), '2027-05-01')).toBe('none');
  });
});

describe('messages', () => {
  const chapter: Achievement = { code: 'chapter:c', kind: 'chapter', id: 'c', name: 'Vectors' };
  const count = (kind: 'outcomes' | 'papers', n: number): Achievement => ({ code: kind + ':' + n, kind, count: n });
  it('says nothing about nothing', () => expect(celebrate([], () => 'none')).toBeNull());
  it('names the chapter in every variant', () => {
    const titles = Array.from({ length: 6 }, (_, i) => celebrate([chapter], () => 'none', () => i / 6).title);
    expect(new Set(titles).size).toBe(6);
    titles.forEach(title => expect(title).toContain('Vectors'));
  });
  it('supports a student who finishes late without blaming', () => {
    const { title, description } = celebrate([chapter], () => 'late');
    expect(title).toBe('You did it! Vectors is complete.');
    expect(description).toBe('Progress still counts, even when plans change.');
    expect(celebrate([chapter], () => 'early').title).toContain('ahead of schedule');
    expect(celebrate([chapter], () => 'on time').title).toContain('on time');
  });
  it('combines what was earned together, with only the highest of several counts', () => {
    expect(celebrate([count('outcomes', 1), count('outcomes', 10), chapter, { code: 'subject:s', kind: 'subject', id: 's', name: 'Physics' }], () => 'early'))
      .toEqual({ icon: '🏆', title: 'Physics Mastered!', description: 'Also: Vectors completed ahead of schedule · 10 confident outcomes' });
  });
  it('shortens a very long name', () => {
    expect(celebrate([{ ...chapter, name: 'x'.repeat(250) }], () => 'late').title.length).toBeLessThan(90);
  });
  it.each([1, 10, 25, 50, 100])('has a note for %i outcomes', n => expect(celebrate([count('outcomes', n)], () => 'none').description).toBeTruthy());
  it.each([1, 5, 10, 25])('has a note for %i papers', n => expect(celebrate([count('papers', n)], () => 'none').description).toBeTruthy());
});
