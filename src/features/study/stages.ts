import type { Subject } from '@/types';
import { courseInfo } from '@/features/subjects/catalogue';
import { stageOf, type Topic } from './model';

export const unclassified = 'Unclassified';
const aliases = new Map([
  ['as', 'AS'], ['as level', 'AS'], ['a2', 'A2'], ['a2 level', 'A2'],
  ['shared', 'Shared'], ['as and a2', 'Shared'], ['as & a2', 'Shared'], ['as/a2', 'Shared'],
  ['core', 'Core'], ['extended', 'Extended'], ['unclassified', unclassified],
]);

// Display aliases never rewrite stored values. A Level alone is not evidence of A2.
export function stageName(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? aliases.get(trimmed.toLowerCase().replace(/\s+/g, ' ')) ?? trimmed : unclassified;
}
export function suggestedStages(subject: Subject) {
  const course = courseInfo(subject.catalogueSlug, subject.catalogueCode);
  if (course?.tiered) return ['Core', 'Extended', 'Shared'];
  if (course?.level === 'AS & A Level') return ['AS', 'A2', 'Shared'];
  if (course?.level === 'AS Level') return ['AS'];
  return [];
}

export function stagesIn(list: Topic[]) {
  return [...new Set(list.map(t => stageName(stageOf(t.node))))].sort((a,b) =>
    Number(a === unclassified) - Number(b === unclassified) || a.localeCompare(b));
}

export function filterStage(list: Topic[], stage: string) {
  return stage ? list.filter(t => stageName(stageOf(t.node)) === stage) : list;
}

export function byChapter(rows: Topic[]) {
  const map = new Map<string, Topic[]>();
  for (const row of rows) {
    const group = map.get(row.chapterId);
    if (group) group.push(row);
    else map.set(row.chapterId, [row]);
  }
  return map;
}

export function outcomeWindow(rows: Topic[], target?: string, requested = 0, size = 50) {
  const index = target ? rows.findIndex(row => row.id === target) : -1;
  const page = index < 0 ? Math.max(0, Math.min(requested, Math.ceil(rows.length / size) - 1)) :
    Math.floor(index / size);
  const start = page * size;
  return { page, start, rows: rows.slice(start, start + size) };
}
