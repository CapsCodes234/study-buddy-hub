import { expect, it } from 'vitest';
import { analyzePages, type Fragment, type SheetPage } from './pdfStructure';
import { reviewedCSV } from './importGuide';
import { parseCSV } from './csvImport';

const page=(parts:Fragment[]):SheetPage=>({parts,width:600,height:800});
const line=(s:string,y:number,x=48,h=11):Fragment=>[s,x,y,h,s.length*5];
it('extracts independent columns, wrapped objectives and a timed exam with page references',()=>{
  const result=analyzePages([page([line('Student copy',780),line('Course: Geometry',730),line('Chapter 1 Shapes',680,48,16),
    line('1.1 Area',650),line('• Calculate πr²',620),line('using a radius.',607,60),
    line('Chapter 2 Solids',680,325,16),line('• Calculate volumes',620,325)]),
    page([line('Student copy',780),line('Assessment overview',700),line('Paper 2',660),
      line('Practical 1 hour 15 minutes',635),line('60 marks',610),line('20%',590)])]);
  expect(result.source[0]).not.toContain('Student copy');
  expect(result.draft.syllabus.map(o=>[o.mainTopic,o.bulletText])).toEqual([
    ['Chapter 1 Shapes','Calculate πr² using a radius.'],['Chapter 2 Solids','Calculate volumes']]);
  expect(result.draft.components[0]).toMatchObject({page:2,paperCode:'Paper 2',marks:'60',duration:'75',weight:'20%'});
  const reimport=parseCSV(reviewedCSV(result.draft,true,true),'s');
  expect(reimport.syllabus).toHaveLength(2);
  expect(reimport.errors).toEqual([]);
});
it('uses numbered headings without interpreting list numbers as a new chapter',()=>{
  const {draft}=analyzePages([page([line('1 Motion',740),line('1.1 Speed',710),line('Candidates should be able to:',680),
    line('1 calculate speed',650),line('1.2 Acceleration',620),line('1 describe acceleration',600)])]);
  expect(draft.syllabus.map(o=>o.mainTopic)).toEqual(['1 Motion','1 Motion']);
  expect(draft.syllabus[1].subtopic).toBe('1.2 Acceleration');
});
it('rejects scans and preserves unstructured page text without pretending to find outcomes',()=>{
  expect(()=>analyzePages([page([])])).toThrow(/OCR/);
  const {draft,source}=analyzePages([page([line('An unstructured paragraph to review',690)])]);
  expect(draft.syllabus).toHaveLength(0);
  expect(source[0]).toContain('paragraph');
});
