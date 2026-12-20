export interface SyllabusRow {
  mainTopic: string;
  subtopic: string;
  bulletText: string;
  level?: string;
  topicNumber?: string;
  outcomeNumber?: string;
  componentName?: string;
}

export interface ComponentRow {
  componentName: string;
  paperCode: string;
  durationMin: number;
  totalMarks: number;
  weightingPercent: number;
}

export interface CSVImportResult {
  syllabus: SyllabusRow[];
  components: ComponentRow[];
  errors: string[];
  warnings: string[];
}

const normalizeHeader = (value: string): string => {
  return value
    .replace(/^"|"$/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
};

/** Preserve quoted commas, line breaks and escaped quotes. Reject ambiguous quoting. */
function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? '\n';
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === ',' || char === '\n') {
      row.push(field.trim());
      field = '';
      closed = false;
      if (char === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field.trim() && !closed) {
      quoted = true;
      field = '';
    } else if (char === '"' || (closed && char.trim())) {
      throw new Error('Invalid CSV quoting.');
    } else field += char;
  }
  if (quoted) throw new Error('Unclosed quote.');
  return rows;
}

const buildHeaderIndex = (headers: string[]): Record<string, number> => {
  const index: Record<string, number> = Object.create(null);
  headers.forEach((h, i) => {
    const normalized = normalizeHeader(h);
    if (normalized) index[normalized] = i;
  });
  return index;
};

const getCellByHeader = (
  cells: string[],
  headerIndex: Record<string, number>,
  possibleHeaders: string[]
): string => {
  for (const header of possibleHeaders) {
    const idx = headerIndex[normalizeHeader(header)];
    if (idx !== undefined && idx < cells.length) {
      return (cells[idx] ?? '').trim();
    }
  }
  return '';
};

function decimal(value: string) {
  return /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
}

export function parseCSV(csvText: string, subjectId: string): CSVImportResult {
  void subjectId;
  const failure = (message: string) => ({ syllabus: [], components: [], errors: [message], warnings: [] });
  if (csvText.length > 2_000_000) return failure('Use a CSV smaller than 2 MB.');
  let lines: string[][];
  try { lines = parseRows(csvText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')); }
  catch { return failure('Check quotes and commas in your CSV.'); }
  if (lines.length > 1001) return failure('Import up to 1,000 rows at a time.');
  if (lines.length === 0) {
    return { syllabus: [], components: [], errors: ['CSV is empty'], warnings: [] };
  }

  const headerCells = lines[0];
  const headers = headerCells.map((h) => normalizeHeader(h));
  if (new Set(headers).size !== headers.length) return failure('Remove duplicate headers.');
  if (lines.length < 2) return failure('Add at least one row below the headers.');
  const uneven = lines.findIndex(row => row.length !== headerCells.length);
  if (uneven !== -1) return failure('Check the number of columns in row ' + (uneven + 1) + '.');
  const headerIndex = buildHeaderIndex(headerCells);

  const result: CSVImportResult = {
    syllabus: [],
    components: [],
    errors: [],
    warnings: [],
  };

  const isSyllabus = headers.some((h) =>
    h.includes('main_topic') || h === 'maintopic' || h.includes('subtopic')
  );
  const isComponents = !isSyllabus && headers.some((h) =>
    h.includes('component_name') || h === 'componentname' || h.includes('total_marks')
  );

  if (!isSyllabus && !isComponents) {
    result.errors.push(
      'CSV format not recognized. Must include either syllabus headers (Main Topic, Subtopic) or component headers (Component Name, Total Marks)'
    );
    return result;
  }

  if (isSyllabus) {


    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i];
      if (cells.length === 0) continue;

      const level = getCellByHeader(cells, headerIndex, ['level']);
      const mainTopic = getCellByHeader(cells, headerIndex, ['main_topic', 'main topic', 'maintopic']);
      const subtopic = getCellByHeader(cells, headerIndex, ['subtopic', 'sub topic', 'sub_topic']);
      const bulletText = getCellByHeader(cells, headerIndex, [
        'bullet', 'bullettext', 'bullet_text',
        'bullet_point',
        'bullet point text',
        'learning_outcome',
        'learning outcome',
        'outcome',
      ]);

      if (!mainTopic || !bulletText) {
        result.errors.push(`Row ${i + 1} needs a main topic and learning outcome.`);
        continue;
      }

      result.syllabus.push({
        mainTopic,
        subtopic,
        bulletText,
        level: level || undefined,
        topicNumber: getCellByHeader(cells, headerIndex, ['topic_number', 'topic number', 'topicnumber']) || undefined,
        outcomeNumber: getCellByHeader(cells, headerIndex, ['outcome_number', 'outcome number', 'outcomenumber']) || undefined,
        componentName: getCellByHeader(cells, headerIndex, ['component', 'component_mapping', 'component mapping']) || undefined,
      });
    }
  }

  if (isComponents) {
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i];
      if (cells.length === 0) continue;

      const componentName = getCellByHeader(cells, headerIndex, ['component_name', 'component name', 'componentname']);
      const totalMarks = decimal(
        getCellByHeader(cells, headerIndex, ['total_marks', 'total marks', 'totalmarks'])
      );

      const minutes = getCellByHeader(cells, headerIndex, ['duration', 'duration_min', 'durationmin']);
      const weight = getCellByHeader(cells, headerIndex, ['weighting', 'weighting_percent', 'weightingpercent', 'weight']);
      const durationMin = minutes ? decimal(minutes) : 0;
      const weightingPercent = weight ? decimal(weight) : 0;
      if (!componentName || componentName.length > 160 || !(totalMarks > 0 && totalMarks <= 999999.99)
          || (minutes && (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 1440))
          || !(weightingPercent >= 0 && weightingPercent <= 100)) {
        result.errors.push(`Check the component, marks, duration and weighting on row ${i + 1}.`);
        continue;
      }
      result.components.push({
        componentName, totalMarks, durationMin, weightingPercent,
        paperCode: getCellByHeader(cells, headerIndex, ['paper_code', 'papercode']),
      });
    }
  }

  return result;
}

export function generatePreview(result: CSVImportResult): {
  bulletCount: number;
  componentCount: number;
  sampleRows: Array<SyllabusRow | ComponentRow>;
} {
  return {
    bulletCount: result.syllabus.length,
    componentCount: result.components.length,
    sampleRows: [...result.syllabus.slice(0, 2), ...result.components.slice(0, 1)],
  };
}
