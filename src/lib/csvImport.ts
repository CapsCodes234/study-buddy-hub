/** The spreadsheet boundary. Keep each column by position until the user resolves ambiguity. */
export const fields = {
  mainTopic: ['Main Topic','Chapter','Unit','Module','Topic'],
  subtopic: ['Subtopic','Section','Subsection','Sub-topic'],
  bulletText: ['Learning Outcome','Outcome','Objective','Learning Objective','Description','Bullet','Bullet text','Bullet point','Bullet point text'],
  subject: ['Subject','Course','Course name','Subject name'],
  board: ['Exam Board','Board','Awarding body'],
  qualification: ['Qualification','Qualification type'],
  level: ['Level','Stage','Academic level','Academic stage','Curriculum stage','Study stage','Pathway','Tier'],
  componentName: ['Component Name','Assessment','Examination component','Exam component','Assessment name'],
  paperCode: ['Paper Code','Paper','Component Code'],
  duration: ['Duration (min)','Duration','Time (minutes)','Minutes','Duration minutes'],
  marks: ['Total Marks','Marks','Maximum Marks','Max Marks'],
  weight: ['Weighting (%)','Weight','Weighting','Weighting percent','Percentage Weight','Percentage'],
  topicNumber: ['Topic Number','Chapter Number','Topic code'],
  outcomeNumber: ['Outcome Number','Outcome code','Objective code'],
  syllabusCode: ['Syllabus Code','Subject Code','Qualification Code','Course Code'],
} as const;
export type Field = keyof typeof fields;
export type Mapping = (Field | '')[];
export const keys = Object.keys(fields) as Field[];
export const basic = keys.slice(0,3);
export const metaKeys = ['subject','board','qualification','level','syllabusCode'] as const;
export type Metadata = Record<typeof metaKeys[number], string>;
export const blankMeta = (): Metadata => ({subject:'', board:'', qualification:'', level:'', syllabusCode:''});
export interface SyllabusRow {
  mainTopic: string; subtopic: string; bulletText: string;
  level?: string; topicNumber?: string; outcomeNumber?: string; componentName?: string;
}
export interface ComponentRow {
  componentName: string; paperCode: string; durationMin: number; totalMarks: number; weightingPercent: number;
}
type Origin = { row: number; page?: number; excluded?: boolean };
export type Outcome = SyllabusRow & Origin;
export type Assessment = Pick<ComponentRow,'componentName'|'paperCode'> & Origin & {
  marks: string; duration: string; weight: string;
};
export type Draft = {
  syllabus: Outcome[]; components: Assessment[]; metadata: Metadata;
  warnings: string[]; ignored: string[]; blanks: number; headers: number;
};
export function emptyDraft(): Draft {
  return {syllabus:[], components:[], metadata:blankMeta(), warnings:[], ignored:[], blanks:0, headers:0};
}
// Only undo our own per-cell escape markers. An unmarked apostrophe is student text.
export const guardHeader='Study Buddy protected fields v1';
export const formulaLike=(s:string)=>/^[\s\p{Cc}]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s);

export const csvMax = 5_000_000;
export const maxRecords = 10000;
const key = (s:string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const registry = new Map(keys.flatMap(k => fields[k].map(alias => [key(alias),k] as const)));
const match = (s:string) => registry.get(key(s)) ?? '';
export interface Sheet {
  columns: string[]; examples: string[]; rows: string[][]; mapping: Mapping;
  delimiter: string; first: number; width: number;
}

// Preserve quoted commas, line breaks and doubled quotes. A malformed field never shifts following records.
function read(text:string, delimiter:string) {
  const rows:string[][] = [];
  let row:string[] = [], value = '', quoted = false, closed = false, cells = 0;
  for (let i=0;i<=text.length;i++) {
    const c = text[i] ?? '\n';
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i+1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter || c === '\n') {
      if (row.length >= 100 || ++cells > 350000) throw Error('Use up to 100 columns and 350,000 cells. Remove unused columns or split your sheet.');
      row.push(value.trim());
      value = ''; closed = false;
      if (c === '\n') {
        if (i !== text.length || !text.endsWith('\n')) rows.push(row);
        if (rows.length > maxRecords+1) throw Error('Split this file into groups of up to 10,000 rows plus the header.');
        row = [];
      }
    } else if (c === '"' && !value.trim() && !closed) {
      quoted = true; value = '';
    } else if (c === '"' || (closed && c.trim())) {
      throw Error('Check the quotes and separators in record ' + (rows.length+1) + '. Use two quotes for a quote inside a field.');
    } else value += c;
  }
  if (quoted) throw Error('Close the quoted field in record ' + (rows.length+1) + '.');
  return rows;
}

export function readSheet(text:string, separator?:string):Sheet {
  if (new TextEncoder().encode(text).length > csvMax) throw Error('Use a CSV up to 5 MB. Split larger courses by chapter.');
  if (text.includes('\0')) throw Error('Save the spreadsheet as a UTF-8 CSV first.');
  const clean = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const head = clean.split('\n',200).find(line=>line.trim().replace(/[,;\t|]/g,''));
  if (!head) throw Error('Choose a CSV with a header and at least one record.');
  const counts = new Map([',',';','\t','|'].map(s=>[s,0]));
  let inside = false;
  for (const c of head) {
    if (c === '"') inside = !inside;
    else if (!inside && counts.has(c)) counts.set(c,counts.get(c)!+1);
  }
  const delimiter = separator ?? [...counts].sort((a,b)=>b[1]-a[1])[0][0];
  const rows = read(clean, delimiter);
  const first = rows.findIndex(r=>r.some(Boolean));
  const columns = rows[first] ?? [];
  if (first < 0 || !rows.slice(first+1).some(r=>r.some(Boolean))) throw Error('Add at least one row below the headers.');
  // Reviewed downloads use a final marker column listing only protected header names.
  // No document content is evaluated. Every subsequent export re-applies the guard.
  // The v1.1 guard predates the final Syllabus Code column.
  const protectedKeys = columns.length === keys.length ? keys.slice(0,-1) : keys;
  if (columns[columns.length-1]===guardHeader && columns.length===protectedKeys.length+1 &&
      protectedKeys.every((k,i)=>columns[i]===fields[k][0]) && rows.slice(first+1).every(row=>
        !row.some(Boolean) || (row.length===columns.length && (!row[protectedKeys.length] ||
        /^guard:[a-zA-Z]+(?: [a-zA-Z]+)*$/.test(row[protectedKeys.length]))))) {
    columns.pop();
    for(const row of rows.slice(first+1)){
      const escaped=row.pop()?.slice(6).split(' ') || [];
      protectedKeys.forEach((k,i)=>{
        const value=row[i] || '';
        if(escaped.includes(k) && value.startsWith("'") && formulaLike(value.slice(1))) row[i]=value.slice(1);
      });
    }
  }
  const width = columns.length;
  const longest = rows.reduce((n,r)=>Math.max(n,r.length),width);
  while (columns.length < longest) columns.push('');
  const examples = columns.map((_,c)=>rows.find((r,i)=>i>first && r[c])?.[c] ?? '');
  const mapping = columns.map(match);
  // A component label by itself in a legacy outcomes sheet is a reference, not a new assessment.
  if (mapping.includes('bulletText') && !mapping.some(k=>k==='marks'||k==='paperCode'||k==='weight'||k==='duration')) {
    const index=mapping.indexOf('componentName');
    if (index>=0) mapping[index]='';
  }
  return {columns,rows,mapping,examples,delimiter,first,width};
}

export function mappingIssue(mapping:Mapping) {
  const duplicate = mapping.find((k,i)=>k && mapping.indexOf(k)!==i);
  if (duplicate) return 'Choose just one column for '+fields[duplicate][0]+'. Map the other column or select Ignore.';
  if (!mapping.includes('bulletText') && !mapping.includes('componentName')) return 'Map a Learning Outcome or a Component Name column.';
  if (mapping.includes('bulletText') && !mapping.includes('mainTopic')) return 'Choose a Main Topic column for your outcomes.';
  if (mapping.includes('componentName') && !mapping.includes('marks')) return 'Choose Total Marks for your components.';
  return '';
}

export function extractSheet(sheet: Sheet, mapping:Mapping):Draft {
  const error=mappingIssue(mapping);
  if (error) throw Error(error);
  const result = emptyDraft();
  const meta = new Map<string,Set<string>>(metaKeys.map(k=>[k,new Set()]));
  let levelCells = 0;
  const {columns,rows,first} = sheet;
  result.blanks=first;
  columns.forEach((s,i)=>{
    if (!mapping[i] && sheet.examples[i]) result.ignored.push((s || 'Unnamed')+' (column '+(i+1)+')');
  });
  const indices = new Map(mapping.map((k,i)=>[k,i]));
  for (let i=first+1;i<rows.length;i++) {
    const cells=rows[i], row=i+1;
    const present = cells.filter(Boolean);
    if (!present.length) { result.blanks++; continue; }
    const headerTerms=present.map(match);
    const repeated = present.length >= 2 && cells.every((v,c)=>!v || key(v)===key(columns[c]??'')) && headerTerms.filter(Boolean).length>=2;
    const shifted = headerTerms.length===3 && headerTerms.join(',')===basic.join(',') && cells.slice(0,3).every(v=>!v);
    if (repeated || shifted) {
      result.headers++;
      result.warnings.push('Record '+row+' looks like a '+(shifted?'shifted ':'')+'header and was set aside. Check the source before saving.');
      continue;
    }
    const get = (k:Field) => cells[indices.get(k) ?? -1] || '';
    const [mainTopic,subtopic,bulletText,topicNumber,outcomeNumber,level] = (['mainTopic','subtopic','bulletText','topicNumber','outcomeNumber','level'] as const).map(get);
    const [componentName,paperCode,marks,duration,weight]=(['componentName','paperCode','marks','duration','weight'] as const).map(get);
    if (cells.length !== sheet.width) result.warnings.push('Record '+row+' has '+cells.length+' columns instead of '+sheet.width+'. Check its mapping.');
    for (const k of metaKeys) if (get(k)) meta.get(k)!.add(get(k));
    if (level) levelCells++;
    if (mainTopic||subtopic||bulletText||topicNumber||outcomeNumber) {
      result.syllabus.push({row,mainTopic,subtopic,bulletText,topicNumber,outcomeNumber,level});
    }
    if (componentName||paperCode||marks||duration||weight) result.components.push({row,componentName,paperCode,marks,duration,weight});
    if (headerTerms.filter(Boolean).length>=2 || (headerTerms.some(Boolean)&&present.length===1)) {
      result.warnings.push('Record '+row+' may contain labels. Review it before importing.');
    }
    if (!cells.some((v,c)=>v && mapping[c])) result.warnings.push('Record '+row+' has content only in ignored columns.');
  }
  for (const k of metaKeys) {
    const values=[...meta.get(k)!];
    result.metadata[k]=values.join(' / ');
    if (values.length>1 && k!=='level') result.warnings.push('Multiple values found for '+fields[k][0]+'. Check the destination and source details.');
  }
  // Legacy exports have a sparse, separate course block with one sheet-wide Level.
  // A regular stage column can mix classified and explicitly blank outcomes.
  const levelIndex = indices.get('level');
  const courseBlock = levelIndex !== undefined && key(columns[levelIndex]) === 'level' &&
    ['subject','qualification','board'].every(k => indices.has(k as Field)) &&
    columns.some((name, index) => !name && index < levelIndex && index > indices.get('bulletText'));
  if (courseBlock && levelCells === 1 && result.syllabus.length > 1 && result.syllabus[0].level) {
    for (const item of result.syllabus) item.level ||= result.metadata.level;
    result.warnings.push('One Level in a separate course block was applied across this sheet. Check the proposed stages before saving.');
  }
  return result;
}

export function outcomeIssue(item: SyllabusRow) {
  if (!item.mainTopic.trim() || !item.bulletText.trim()) return 'Enter a main topic and a learning outcome, or exclude this row.';
  if (item.mainTopic.length>250 || item.subtopic.length>250 || item.bulletText.length>2000) return 'Use at most 250 characters per heading and 2,000 per outcome.';
  if (/[\r\n]/.test(item.level ?? '')) return 'Use one line for the stage name.';
  if ([item.topicNumber,item.outcomeNumber,item.level].some(s=>s && s.length>100)) return 'Limit codes and level to 100 characters.';
  return '';
}
const decimal = (s:string) => /^\d+(?:\.\d{1,2})?$/.test(s.trim()) ? Number(s) : NaN;
export const percent = (s:string) => decimal(s.trim().replace(/%$/,''));
export function componentIssue(c:Assessment) {
  if (!c.componentName.trim() || c.componentName.length>160 || c.paperCode.length>80) return 'Enter a name up to 160 characters and an optional code up to 80.';
  if (!(decimal(c.marks)>0 && decimal(c.marks)<=999999.99)) return 'Enter positive marks up to 999999.99 with at most two decimal places.';
  if (c.duration && (!/^\d+$/.test(c.duration.trim()) || +c.duration<1 || +c.duration>1440)) return 'Enter 1 to 1,440 whole minutes or leave duration blank.';
  if (c.weight && !(percent(c.weight)>=0 && percent(c.weight)<=100)) return 'Enter 0 to 100 with up to two decimal places, such as 38.50%.';
  return '';
}

// Compatibility adapter for existing consumers that cannot present a mapping UI.
export function parseCSV(text:string, _subjectId:string) {
  void _subjectId;
  const result = { syllabus:[] as SyllabusRow[], components:[] as ComponentRow[], errors:[] as string[], warnings:[] as string[] };
  try {
    const sheet = readSheet(text);
    if (sheet.width < sheet.columns.length) throw Error('Map the extra columns before importing.');
    const draft = extractSheet(sheet,sheet.mapping);
    result.warnings=draft.warnings;
    for(const r of draft.syllabus) {
      const issue=outcomeIssue(r);
      if (issue) result.errors.push('Record '+r.row+' '+issue);
      else result.syllabus.push(r);
    }
    for(const c of draft.components) {
      const issue=componentIssue(c);
      if (issue) result.errors.push('Record '+c.row+' '+issue);
      else result.components.push({componentName:c.componentName,paperCode:c.paperCode,totalMarks:+c.marks,
        durationMin:Number(c.duration),weightingPercent:c.weight?percent(c.weight):0});
    }
  } catch(e) { result.errors.push((e as Error).message); }
  return result;
}
