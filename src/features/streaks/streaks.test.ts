import { describe, expect, it } from 'vitest';
import { describeStreak, lastDays, streakGoals, studiedToday, type Streaks } from './streaks';

const streaks = (values: Partial<Streaks> = {}): Streaks =>
  ({ today: '2027-03-01', current: 0, best: 0, total: 0, days: [], milestones: {}, ...values });

describe('the last days', () => {
  it.each([
    ['a month end', '2027-03-01', ['2027-02-27', '2027-02-28', '2027-03-01']],
    ['a leap year', '2028-03-01', ['2028-02-28', '2028-02-29', '2028-03-01']],
    ['a new year', '2027-01-01', ['2026-12-30', '2026-12-31', '2027-01-01']],
    ['clocks going forward', '2027-03-29', ['2027-03-27', '2027-03-28', '2027-03-29']],
    ['clocks going back', '2027-11-01', ['2027-10-30', '2027-10-31', '2027-11-01']],
  ])('cross %s without a gap', (_, today, expected) => {
    expect(lastDays(streaks({ today }), 3).map(day => day.date)).toEqual(expected);
  });
  it('mark exactly the study days', () => {
    const month = lastDays(streaks({ days: ['2027-01-31', '2027-02-28', '2027-03-01'] }), 30);
    expect(month).toHaveLength(30);
    expect(month[0]).toEqual({ date: '2027-01-31', studied: true });
    expect(month.filter(day => day.studied)).toHaveLength(3);
  });
  it.each([[7, '2027-02-23', '2027-02-22'], [30, '2027-01-31', '2027-01-30']])('are exactly %i, up to today, also when a later date is recorded after travelling west', (length, first, earlier) => {
    const window = lastDays(streaks({ days: [earlier, first, '2027-03-01', '2027-03-02'] }), length);
    expect(window).toHaveLength(length);
    expect(window[0]).toEqual({ date: first, studied: true });
    expect(window[length - 1]).toEqual({ date: '2027-03-01', studied: true });
    expect(window.filter(day => day.studied)).toHaveLength(2);
  });
});

describe('the streak in words', () => {
  it.each([
    ['nobody has studied yet', {}, false, /first streak/, /Rate an outcome/],
    ['the first day', { current: 1, best: 1, total: 1, days: ['2027-03-01'] }, true, /^1-day/, /Day one/],
    ['a restart', { current: 1, best: 9, total: 20, days: ['2027-03-01'] }, true, /^1-day/, /back/],
    ['a few days', { current: 3, best: 3, total: 3, days: ['2027-03-01'] }, true, /^3-day/, /Today is done/],
    ['a habit', { current: 7, best: 7, total: 7, days: ['2027-03-01'] }, true, /^7-day/, /consistent study habit/],
    ['a streak at risk', { current: 7, best: 7, total: 7, days: ['2027-02-28'] }, false, /^7-day/, /A little study today/],
    ['a broken streak', { best: 7, total: 7, days: ['2027-02-20'] }, false, /new streak/, /Today can be yours/],
    ['a date ahead after travelling west, today still open', { current: 1, best: 1, total: 1, days: ['2027-03-02'] }, false, /^1-day/, /A little study today.*2027 already counts too/],
    ['a date ahead after travelling west, today done', { current: 3, best: 3, total: 3, days: ['2027-02-28', '2027-03-01', '2027-03-02'] }, true, /^3-day/, /Today is done.*2027 already counts too/],
  ])('%s', (_, values, done, title, message) => {
    const state = streaks(values);
    expect(studiedToday(state)).toBe(done);
    expect(describeStreak(state).title).toMatch(title);
    expect(describeStreak(state).message).toMatch(message);
  });
  it('never blames', () => {
    for (const current of [0, 1, 7]) for (const total of [0, 9]) for (const days of [[], ['2027-03-01']]) {
      const { title, message } = describeStreak(streaks({ current, total, best: 9, days }));
      expect(title + message).not.toMatch(/lost|lose|broke|fail|miss|don’t/i);
    }
  });
  it('lists the lengths that were reached', () => {
    expect(streakGoals(streaks({ milestones: { 'outcomes:10': '', 'streak:100': '', 'streak:14': '', 'streak:7': '' } }))).toEqual([7, 14, 100]);
  });
});
