import type { Achievement, DeadlineResult } from './achievements';

export type Celebration = { icon: string; title: string; description?: string };

const chapterMessages: [icon: string, text: (chapter: string) => string][] = [
  ['🔥', name => `Nice! You completed ${name}!`],
  ['🏆', name => `Victory! You’ve mastered ${name}!`],
  ['🎉', name => `Great work! ${name} is complete.`],
  ['🚀', name => `Momentum! ${name} is done.`],
  ['🎯', name => `Bullseye! ${name} is in the bag.`],
  ['📚', name => `One more down: ${name} is complete!`],
];
const outcomeNotes: Record<number, string> = {
  1: 'Every syllabus starts with one. Keep going!',
  10: 'Double figures. Your revision is adding up.',
  25: 'That’s steady, real progress.',
  50: 'Fifty things you couldn’t say that about before.',
  100: 'A hundred outcomes, one at a time. Outstanding work.',
};
const paperNotes: Record<number, string> = {
  1: 'Marking your own work is one of the best ways to learn.',
  5: 'Exam practice is becoming a habit.',
  10: 'You’re getting to know how these papers work.',
  25: 'That’s serious exam practice. Well done.',
};

const streakNotes: Record<number, string> = {
  7: 'You’re building a consistent study habit!',
  14: 'Two weeks of steady work.',
  30: 'A whole month. Regular study is part of your routine now.',
  60: 'Two months of showing up for yourself.',
  100: 'A hundred days in a row. Remarkable dedication.',
};

const short = (name: string) => name.length > 60 ? name.slice(0, 59).trimEnd() + '…' : name;

function chapter(name: string, deadline: DeadlineResult, random: () => number): Celebration {
  if (deadline === 'early') return { icon: '🌟', title: `You finished ${name} ahead of schedule!`, description: 'Your deadline is still to come.' };
  if (deadline === 'on time') return { icon: '🎉', title: `You completed ${name} on time!`, description: 'Right on your deadline.' };
  if (deadline === 'late') return { icon: '💪', title: `You did it! ${name} is complete.`, description: 'Progress still counts, even when plans change.' };
  const [icon, text] = chapterMessages[Math.floor(random() * chapterMessages.length)];
  return { icon, title: text(name) };
}

function full(item: Achievement, deadline: DeadlineResult, random: () => number): Celebration {
  if (item.kind === 'subject') return { icon: '🏆', title: short(item.name) + ' Mastered!', description: 'You rated every outcome in this subject confident.' };
  if (item.kind === 'chapter') return chapter(short(item.name), deadline, random);
  if (item.kind === 'papers') return { icon: '📝', title: item.count === 1 ? 'First past paper marked!' : item.count + ' past papers marked!', description: paperNotes[item.count] };
  if (item.kind === 'streak') return { icon: '🔥', title: item.count + '-day study streak!', description: streakNotes[item.count] };
  return { icon: '⭐', title: item.count === 1 ? 'Your first confident outcome!' : item.count + ' confident outcomes!', description: outcomeNotes[item.count] };
}

function brief(item: Achievement, deadline: DeadlineResult) {
  if (item.kind === 'subject') return short(item.name) + ' mastered';
  if (item.kind === 'chapter') return short(item.name) + ' completed' + (deadline === 'early' ? ' ahead of schedule' : deadline === 'on time' ? ' on time' : '');
  if (item.kind === 'streak') return 'a ' + item.count + '-day streak';
  const thing = item.kind === 'papers' ? 'past paper' : 'confident outcome';
  return item.count === 1 ? 'your first ' + thing : item.count + ' ' + thing + 's';
}

const order: Achievement['kind'][] = ['subject', 'chapter', 'streak', 'papers', 'outcomes'];

/** One message for everything that was earned together. Of several counts, only the highest is worth saying. */
export function celebrate(items: Achievement[], deadlineOf: (chapter: string) => DeadlineResult, random = Math.random): Celebration | null {
  const highest = (item: Achievement) => !('count' in item) ||
    !items.some(other => 'count' in other && other.kind === item.kind && other.count > item.count);
  const [first, ...rest] = items.filter(highest).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  if (!first) return null;
  const deadline = (item: Achievement) => item.kind === 'chapter' ? deadlineOf(item.id) : 'none';
  const main = full(first, deadline(first), random);
  if (!rest.length) return main;
  return { ...main, description: 'Also: ' + rest.map(item => brief(item, deadline(item))).join(' · ') };
}
