import { describe, expect, it } from 'vitest';
import { parseCSV } from '@/lib/csvImport';
import { dateKey, dayDistance, isDateKey, marksPercentage, meanScore, prepareTopics, studyError, studyPriorities, summarize, weekStart, type Deadline, type Node, type Topic } from './model';

describe('syllabus ingestion', () => {
  it('keeps AS and A2 rows with quotes and line breaks and accepts a BOM', () => {
    const csv = '\uFEFFMain Topic,Subtopic,Bullet,Level,ComponentName\r\nGraphs,Functions,"Sketch ""x"", then y",AS,P1\r\nGraphs,, "Compare\ncurves",A2,P3';
    const result = parseCSV(csv, 'math');
    expect(result.errors).toEqual([]);
    expect(result.syllabus.map(r => r.bulletText)).toEqual(['Sketch "x", then y', 'Compare\ncurves']);
    expect(result.components).toHaveLength(0);
  });
  it.each(['MainTopic,Bullet\nA,"b','MainTopic,Bullet\nA,B,C','MainTopic,Bullet,Bullet\nA,B,C',
    'MainTopic,Bullet\n,B', 'ComponentName,TotalMarks\nP1,40oops','ComponentName,TotalMarks,Duration\nP1,40,1.5',
    'ComponentName,TotalMarks,Weighting\nP1,40,110'])('rejects invalid input before any writes (%s)', csv => {
    expect(parseCSV(csv,'math').errors.length).toBeGreaterThan(0);
  });
  it('preserves fractional marks', () => {
    expect(parseCSV('Component Name,Total Marks\nA,10.75','math').components[0].totalMarks).toBe(10.75);
  });
  it('reuses only active parents for the given account and selection', () => {
    const row = { mainTopic: 'Graphs', subtopic:'Curves', bulletText: 'Sketch a graph' };
    const existing = [{id:'first',user_id:'a',user_subject_id:'s',node_type:'topic',parent_id:null,title:'Graphs',sort_order:0},
      {id:'foreign',user_id:'b',user_subject_id:'s',node_type:'topic',parent_id:null,title:'Graphs',sort_order:8}] as Node[];
    let n = 0;
    const batch = prepareTopics('a','s',existing,[row,{...row,bulletText:'  Sketch A  GRAPH '},{...row,bulletText:'Calculate area'}],'csv', () => String(n++));
    expect(batch.rows.map(r => r.parent_id)).toEqual(['first','0','0']);
    expect(batch.skipped).toBe(1);
    expect(batch.outcomes).toEqual(['1','2']);
  });
});

describe('academic calculations', () => {
  it.each([[0,100,0],[1,3,33.33],[2,3,66.67],[1.25,2.5,50],[40,40,100]])('calculates %d of %d', (score,total,percent) => {
    expect(marksPercentage(score,total)).toBe(percent);
  });
  it.each([[0,0],[-1,1],[2,1],[NaN,1],[1,Infinity],[1.001,2],[1,1000000]])('rejects %d of %d',(score,total) => {
    expect(() => marksPercentage(score,total)).toThrow();
  });
  it('returns null for no attempts and counts every repeated attempt, equally weighted', () => {
    expect(meanScore([])).toBeNull();
    expect(meanScore([{score:0,max_marks:20},{score:1,max_marks:1},{score:1,max_marks:1}])).toBe(66.7);
  });
  it('keeps unrated topics in the denominator and orders revision by status then deadline', () => {
    const rows = ['Green',null,'Amber','Red','Red'].map((status,i) => ({status,id:String(i),chapterId:String(i),updatedAt:'2026-01-01'})) as Topic[];
    const deadlines = [{custom_syllabus_node_id:'4',due_at:'2027-01-01'}] as Deadline[];
    expect(summarize(rows,[])).toMatchObject({total:5,rated:4,confident:1,percent:20,average:null});
    expect(studyPriorities(rows,deadlines).map(t => t.id)).toEqual(['4','3','2']);
  });
  it('uses calendar days across leap years and DST, and Monday weeks', () => {
    expect(isDateKey('2027-02-29')).toBe(false);
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(dayDistance('2026-03-09','2026-03-08')).toBe(1);
    expect(dateKey(new Date(2026,0,1))).toBe('2026-01-01');
    expect(weekStart(new Date(2026,0,4))).toBe('2025-12-29');
  });
  it('does not pass backend text to the UI', () => {
    expect(studyError({code:'40001',message:'private'})).toContain('changed elsewhere');
    expect(studyError({message:'private'})).not.toContain('private');
  });
});
