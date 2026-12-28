/**
 * Study days and streaks. The database counts them, in one place for every device: see docs/MOTIVATION.md.
 * This file only puts its answer into words and squares, for the header and the dashboard alike.
 */
export type Streaks = {
  /** The student's date according to the server's clock, so a wrong device clock doesn't matter. */
  today: string;
  current: number;
  best: number;
  total: number;
  /** Study days among the last 30, oldest first. After travelling west the last one can be tomorrow. */
  days: string[];
  /** Achievements have been recorded for this account at least once. */
  started: boolean;
  /** An achievement hasn't been shown on any device yet. */
  waiting: boolean;
  milestones: string[];
};

export const studiedToday = ({ days, today }: Streaks) => days.length > 0 && days[days.length - 1] >= today;

export const plural = (count: number, thing: string) => count + ' ' + thing + (count === 1 ? '' : 's');

/** The dates of the last days up to today, oldest first. Dates only, so clock changes can't skip or repeat one. */
export function lastDays({ today, days }: Streaks, length: number) {
  const studied = new Set(days);
  return Array.from({ length }, (_, i) => {
    const date = new Date(Date.parse(today) - (length - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { date, studied: studied.has(date) };
  });
}

export function describeStreak(streaks: Streaks) {
  const { current, best, total } = streaks;
  if (!total) return { title: 'Your first streak starts here', message: 'Rate an outcome, mark a past paper or finish a planner task.' };
  if (!current) return { title: 'Ready for a new streak', message: 'Every streak starts with one day. Today can be yours.' };
  const title = current + '-day streak';
  if (!studiedToday(streaks)) return { title, message: 'A little study today will keep your streak going.' };
  if (current >= 7) return { title, message: 'You’re building a consistent study habit!' };
  if (current > 1) return { title, message: 'Today is done. See you tomorrow!' };
  return { title, message: best > 1 ? 'Good to have you back. A new streak has begun.' : 'Day one is done. Come back tomorrow to build on it.' };
}

/** Streak lengths this account has reached, shortest first. */
export const streakGoals = ({ milestones }: Streaks) => milestones.filter(code => code.startsWith('streak:'))
  .map(code => Number(code.slice(7))).sort((a, b) => a - b);
