import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  anyCourse, catalogueOptions, courseInfo, courseLabel, matchesCourse,
  type CatalogueRow, type Filters,
} from '@/features/subjects/catalogue';

interface PickerProps {
  rows: CatalogueRow[];
  selected: Set<string>;
  disabled: boolean;
  onChange: (selection: Set<string>) => void;
  limit: number;
  searchLabel?: string;
}

const field = 'h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm';
const favourites = ['mathematics', 'physics', 'information-technology'];
const pageSize = 16;

export function CataloguePicker({ rows, selected, disabled, onChange, limit, searchLabel = 'Search subjects' }: PickerProps) {
  const [filters, setFilters] = useState(anyCourse);
  const [size, setSize] = useState(pageSize);
  const { availableLevels, categories } = useMemo(() => catalogueOptions(rows, filters), [rows, filters]);
  const results = useMemo(() => rows.filter(row => matchesCourse(row, filters)).sort((a, b) =>
    Number(favourites.includes(b.slug)) - Number(favourites.includes(a.slug)) ||
    a.name.localeCompare(b.name) || a.code.localeCompare(b.code)), [rows, filters]);
  const chosen = rows.filter(row => selected.has(row.id));

  function refine(change: Partial<Filters>) {
    setFilters(current => ({ ...current, ...change }));
    setSize(pageSize);
  }
  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) {
      if (next.size >= limit) return;
      next.add(id);
    }
    onChange(next);
  }

  return <div className="min-w-0 space-y-3">
    <div className="relative">
      <Search aria-hidden className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={searchLabel} placeholder="Name, code or abbreviation"
        value={filters.query} onChange={e => refine({ query: e.target.value })} className="h-11 pl-10" />
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <select className={field} aria-label="Exam board" value={filters.board}
        onChange={e => refine({ board: e.target.value, level: '', category: '' })}>
        <option value="">All boards</option>
        {rows.some(row => courseInfo(row.slug, row.code)) && <option value="CAIE">Cambridge International</option>}
      </select>
      <select className={field} aria-label="Qualification" value={filters.level}
        onChange={e => refine({ level: e.target.value, category: '' })}>
        <option value="">All qualifications</option>
        {availableLevels.map(level => <option key={level}>{level}</option>)}
      </select>
      <select className={field + ' col-span-2 sm:col-span-1'} aria-label="Subject category" value={filters.category}
        onChange={e => refine({ category: e.target.value })}>
        <option value="">All categories</option>
        {categories.map(category => <option key={category}>{category}</option>)}
      </select>
    </div>
    <div className="flex items-center justify-between gap-2 text-sm">
      <span role="status" className="text-muted-foreground">{results.length} {results.length === 1 ? 'match' : 'matches'} · {selected.size} / {limit} selected</span>
      {Object.values(filters).some(Boolean) &&
        <Button variant="link" type="button" className="px-1" onClick={() => refine(anyCourse)}>Reset filters</Button>}
    </div>
    {chosen.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Selected subjects">
      {chosen.map(row => <button type="button" key={row.id} disabled={disabled} onClick={() => toggle(row.id)}
        aria-label={'Remove ' + row.name + ' ' + row.code}
        className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-md bg-primary/10 px-3 py-1 text-left text-sm font-medium text-primary hover:bg-primary/15">
        <span className="break-words">{row.name} · {row.code}</span><X className="size-4 shrink-0" aria-hidden />
      </button>)}
      {chosen.length > 1 && <Button variant="ghost" type="button" disabled={disabled} onClick={() => onChange(new Set())}>Clear all</Button>}
    </div>}
    <div key={JSON.stringify(filters)} className="max-h-[min(42dvh,24rem)] divide-y overflow-y-auto overscroll-contain rounded-lg border">
      {results.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">
        No subjects found. Try a different code, reset filters or use the Custom subject tab.
      </p>}
      {results.slice(0, size).map(row => {
        const info = courseInfo(row.slug, row.code);
        const checked = selected.has(row.id);
        const label = !info || favourites.includes(row.slug) ? row.name : row.name + ' ' + row.code;
        return <div key={row.id} className={checked ? 'bg-primary/5' : 'hover:bg-muted/50'}>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
            <input type="checkbox" className="size-5 shrink-0 accent-primary" aria-label={label}
              aria-describedby={'course-' + row.id} disabled={disabled || (!checked && selected.size >= limit)}
              checked={checked} onChange={() => toggle(row.id)} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{row.name}</span>
              <span id={'course-' + row.id} className="block text-xs leading-5 text-muted-foreground">
                {courseLabel(info)} · <span className="tabular-nums">{row.code}</span>
                {info?.status === 'upcoming' && ' · Exams from ' + info.first}
                {info?.status === 'phasing out' && ' · Final series approaching'}
                {info?.status === 'review' && ' · Confirm with centre'}
              </span>
            </span>
          </label>
          {info && <details className="pb-1 pl-11 pr-3 text-xs leading-5 text-muted-foreground">
            <summary className="w-fit cursor-pointer py-1 font-medium text-foreground">{info.note ? 'Availability and syllabus' : 'Syllabus details'}</summary>
            <p>Cambridge International · {info.category}{info.tiered && ' · Core and Extended'}</p>
            {info.note && <p>{info.note}</p>}
            <a className="inline-flex min-h-10 items-center underline underline-offset-4" href={info.url} target="_blank" rel="noreferrer">
              Official syllabus (opens in a new tab)
            </a>
          </details>}
        </div>;
      })}
      {results.length > size && <Button className="w-full" type="button" variant="ghost" onClick={() => setSize(n => n + pageSize)}>
        Show {Math.min(results.length - size, pageSize)} more
      </Button>}
    </div>
  </div>;
}
