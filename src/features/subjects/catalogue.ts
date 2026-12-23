import snapshot from './cambridge.json';

export type CatalogueRow = { id: string; slug: string; name: string; code: string };
type Metadata = typeof snapshot.subjects[number];
const bySlug = new Map(snapshot.subjects.map(row => [row.slug, row]));
const aliases: Record<string, string> = {
  '9709': 'math maths', '9231': 'math maths further maths', '9626': 'it',
  '0417': 'ict', '0983': 'ict', '0580': 'math maths', '0980': 'math maths', '0607': 'math maths',
  '0606': 'math maths add maths', 'M800/M900': 'math maths',
  '9618': 'cs', '0478': 'cs', '0984': 'cs', '0265': 'cs',
};

export function courseInfo(slug?: string, code?: string) {
  const entry = bySlug.get(slug);
  return entry && entry.code === code ? entry : undefined;
}

export function courseLabel(info?: Metadata) {
  if (!info) return 'Catalogue';
  if (info.grade) return 'IGCSE ' + info.grade;
  return info.level + (info.level === 'AS & A Level' ? '' : ' only');
}

export interface Filters {
  query: string;
  board: string;
  level: string;
  category: string;
}

export const anyCourse: Filters = { query: '', board: '', level: '', category: '' };
export const levels = ['AS Level', 'A Level', 'IGCSE A*–G', 'IGCSE 9–1'];

function normalise(term: string) {
  return term.toLowerCase().replace(/[-–/&]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasLevel(info: Metadata, level: string) {
  if (info.grade) return courseLabel(info) === level;
  return info.level === level || (info.level === 'AS & A Level' && ['AS Level', 'A Level'].includes(level));
}

// Use the remote catalogue for selectable IDs. The snapshot enriches matching identities only.
export function matchesCourse(row: CatalogueRow, filters: Filters) {
  const info = courseInfo(row.slug, row.code);
  if (info?.status === 'historical') return false;
  if (filters.board && (!info || filters.board !== snapshot.board)) return false;
  if (filters.level && (!info || !hasLevel(info, filters.level))) return false;
  if (filters.category && info?.category !== filters.category) return false;
  const query = normalise(filters.query);
  if (!query) return true;
  const terms = normalise([row.name, row.code, info && 'Cambridge International CAIE',
    info && courseLabel(info), info && aliases[row.code], info?.grade && 'IG'].filter(Boolean).join(' ')).split(' ');
  return query.split(' ').every(word => terms.some(term => word.length <= 2 && !/^\d+$/.test(word)
    ? term === word : term.startsWith(word)));
}

export function catalogueOptions(rows: CatalogueRow[], filters: Filters) {
  const boardRows = rows.filter(row => matchesCourse(row, { ...anyCourse, board: filters.board }));
  const availableLevels = levels.filter(level => boardRows.some(row =>
    matchesCourse(row, { ...anyCourse, level })));
  const categories = new Set<string>();
  for (const row of boardRows) {
    const info = courseInfo(row.slug, row.code);
    if (info && (!filters.level || hasLevel(info, filters.level))) categories.add(info.category);
  }
  return { availableLevels, categories: [...categories].sort() };
}
