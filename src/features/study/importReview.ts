import type { Assessment, Metadata, Outcome } from '@/lib/csvImport';
import type { Subject } from '@/types';
import { courseInfo, courseLabel } from '@/features/subjects/catalogue';
import { normalize } from './model';
import { stageName } from './stages';

export type ReviewRow = Outcome | Assessment;

export function destinationLabel(subject: Subject) {
  const info = courseInfo(subject.catalogueSlug, subject.catalogueCode);
  return [subject.sourceName ?? subject.name, info ? 'Cambridge ' + courseLabel(info) : subject.qualificationLabel,
    subject.catalogueCode ?? subject.customCode].filter(Boolean).join(' · ');
}

export function sourceConflicts(source: Metadata, subject: Subject): string[] {
  const info = courseInfo(subject.catalogueSlug, subject.catalogueCode);
  const warnings: string[] = [];
  const code = subject.catalogueCode ?? subject.customCode;
  if (source.subject && normalize(source.subject) !== normalize(subject.sourceName ?? subject.name)) warnings.push('Subject ' + source.subject);
  if (source.syllabusCode && code && normalize(source.syllabusCode) !== normalize(code))
    warnings.push('Syllabus code ' + source.syllabusCode);
  if (info && source.board && !/^(?:cambridge(?: international| assessment international education)?|caie|cie)$/i.test(source.board.trim()))
    warnings.push('Board ' + source.board);
  if (source.qualification) {
    const value = normalize(source.qualification).replace(/[-–]/g, ' ').replace(/^cambridge (international )?/, '');
    const compatible = info?.grade
      ? /^(igcse|international gcse)\b/.test(value) &&
        (!/9\s*1/.test(value) || info.grade === '9–1') && (!/a\*\s*g/.test(value) || info.grade === 'A*–G')
      : info ? (value === 'as level' || value === 'as') ? info.level !== 'A Level' :
        /^(a level|a2|as (?:&|and|\/) a level|as\/a level)$/.test(value) && info.level !== 'AS Level'
        : !subject.qualificationLabel || normalize(source.qualification) === normalize(subject.qualificationLabel);
    if (!compatible) warnings.push('Qualification ' + source.qualification);
  }
  return warnings;
}

export function reviewPath(row: Outcome) {
  return [stageName(row.level), JSON.stringify([row.topicNumber ?? '', row.mainTopic]), row.subtopic];
}

// Index the filtered rows once. Parent selection spans every matching page,
// while rows outside a search keep their original state and source order.
export function reviewGroups(rows: ReviewRow[]) {
  const groups = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    if (!('bulletText' in row)) continue;
    const path = reviewPath(row);
    for (let depth = 1; depth <= path.length; depth++) {
      if (!path[depth - 1]) continue;
      const key = JSON.stringify(path.slice(0, depth));
      const items = groups.get(key);
      if (items) items.push(row);
      else groups.set(key, [row]);
    }
  }
  return groups;
}

export function updateSelection<T extends ReviewRow>(rows: T[], subset: ReviewRow[], include: boolean): T[] {
  const ids = new Set(subset.map(r => r.row));
  return rows.map(row => ids.has(row.row) ? { ...row, excluded: !include } : row);
}
