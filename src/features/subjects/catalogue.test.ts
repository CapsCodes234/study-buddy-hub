import { describe, expect, it } from 'vitest';
import { anyCourse, catalogueOptions, courseInfo, courseLabel, matchesCourse, type Filters } from './catalogue';
import snapshot from './cambridge.json';

const rows = snapshot.subjects.map(row => ({ ...row, id: row.slug }));
const find = (query: string, filters: Partial<Filters> = {}) =>
  rows.filter(row => matchesCourse(row, { ...anyCourse, query, ...filters })).map(row => row.code);
const info = (code: string) => rows.find(row => row.code === code)!;

describe('Cambridge snapshot and discovery', () => {
  it('retains natural identities, exact strings and legacy routes', () => {
    expect(new Set(rows.map(row => row.slug)).size).toBe(165);
    expect(new Set(rows.map(row => [row.qualification, row.code].join('/'))).size).toBe(rows.length);
    expect(courseInfo('mathematics', '9709')?.name).toBe('Mathematics');
    expect(courseInfo('mathematics', '0580')).toBeUndefined();
    expect(find('0580')).toEqual(['0580']);
    expect(find('580')).toEqual([]);
    expect(find('', { board: 'CAIE' })).toHaveLength(158);
    expect(find('', { board: 'unverified' })).toEqual([]);
    expect(info('9686').status).toBe('historical');
    expect(find('9686')).toEqual([]);
    expect(info('9866')).toMatchObject({ status: 'upcoming', first: 2027 });
    expect(info('8689').note).toContain('Mauritius');
  });
  it('filters by the qualification offered, separately from a content stage', () => {
    expect(find('AS', { level: 'A Level' })).toContain('9709');
    expect(find('A-Level')).not.toContain('8680');
    expect(find('AS')).not.toContain('9866');
    expect(courseLabel(info('8680'))).toBe('AS Level only');
    expect(courseLabel(info('9866'))).toBe('A Level only');
    expect(find('maths', { level: 'IGCSE 9–1' })).toEqual(['0980']);
    expect(find('maths', { level: 'IGCSE A*–G' })).toContain('0580');
    expect(find('IG', { category: 'Computing and IT' })).toContain('0417');
    expect(find('IGCSE 9709')).toEqual([]);
    expect(catalogueOptions([info('8680')], anyCourse).availableLevels).toEqual(['AS Level']);
  });
  it('supports aliases and preserves variants, including future routes', () => {
    expect(find('IT')).toEqual(['9626']);
    expect(find('ICT')).toEqual(['0417', '0983']);
    expect(find('Further Maths')).toEqual(['9231']);
    expect(find('Computer Science')).toEqual(find('CS'));
    expect(find('CS')).toEqual(expect.arrayContaining(['9618', '0265', '0984', '0478']));
    expect(info('0970').tiered).toBe(true);
    expect(info('0478').tiered).toBe(false);
  });
});
