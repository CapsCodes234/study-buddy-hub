import { describe, expect, it } from 'vitest';
import { byChapter, filterStage, outcomeWindow, stageName, stagesIn, suggestedStages } from './stages';
import { prepareTopics, stageOf, withStage, type Node, type Topic } from './model';
import type { Subject } from '@/types';

const course = (catalogueSlug: string, catalogueCode: string) => ({ catalogueSlug, catalogueCode }) as Subject;

describe('stage metadata and bounded topic navigation', () => {
  it('uses only verified suggestions, never equating a qualification to a particular year', () => {
    expect(suggestedStages(course('mathematics','9709'))).toEqual(['AS','A2','Shared']);
    expect(suggestedStages(course('caie-al-8680','8680'))).toEqual(['AS']);
    expect(suggestedStages(course('caie-al-9680','9680'))).toEqual([]);
    expect(suggestedStages(course('caie-igcse-0580','0580'))).toEqual(['Core','Extended','Shared']);
    expect(suggestedStages(course('caie-igcse-0478','0478'))).toEqual([]);
    expect(stageName('A Level')).toBe('A Level');
    expect(stageName('Semester 2')).toBe('Semester 2');
  });

  it('preserves other descriptions across edits and reuses chapters across stages', () => {
    const original = 'An existing description\nwith line breaks';
    const changed = withStage(original, 'A2');
    expect(stageOf({ description: changed } as Node)).toBe('A2');
    expect(withStage(changed, '')).toBe(original);
    expect(withStage(changed, 'AS')).toBe('Stage: AS\n' + original);
    const prepared = prepareTopics('owner','s',[],['A2','AS','A2',''].map(level =>
      ({ mainTopic: 'Energy', subtopic: '', bulletText: 'Recall', level })), 'manual');
    expect(prepared.outcomes).toHaveLength(3);
    expect(prepared.rows).toHaveLength(4);
    expect(prepared.skipped).toBe(1);
  });

  it('retains unknown and shared rows once, with all chapters reachable before pagination', () => {
    const rows = Array.from({length: 1200}, (_,i) => ({ id: String(i), chapterId: String(Math.floor(i/120)),
      node: {description: ['Stage: AS','Stage: A2','Stage: Shared',null][i%4]} } as Topic));
    expect(stagesIn(rows)).toEqual(['A2','AS','Shared','Unclassified']);
    expect(filterStage(rows,'Shared')).toHaveLength(300);
    expect(filterStage(rows,'Unclassified')).toHaveLength(300);
    expect(filterStage(rows,'')).toHaveLength(1200);
    const chapters = byChapter(rows);
    expect(chapters.size).toBe(10);
    const last = outcomeWindow(chapters.get('9')!, '1199');
    expect(last.page).toBe(2);
    expect(last.rows).toHaveLength(20);
    expect(last.rows[19].id).toBe('1199');
    expect(outcomeWindow(rows, undefined, 999).page).toBe(23);
  });
});
