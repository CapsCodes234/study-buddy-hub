import { describe, expect, it } from 'vitest';
import { blankMeta, extractSheet, readSheet, type Outcome } from '@/lib/csvImport';
import { reviewedCSV } from '@/lib/importGuide';
import { analyzePages, type Fragment } from '@/lib/pdfStructure';
import { reviewGroups, sourceConflicts, updateSelection } from './importReview';

const parse=(text:string)=>{
  const sheet=readSheet(text);
  return extractSheet(sheet,sheet.mapping);
};

describe('document evidence and selection',()=>{
  it('distinguishes a sparse Level block from individual optional stages',()=>{
    const mixed=parse('Topic,Outcome,Academic Stage,Syllabus Code\nA,one,AS,0580\nB,two,,');
    expect(mixed.metadata.syllabusCode).toBe('0580');
    expect(mixed.syllabus.map(row=>row.level)).toEqual(['AS','']);
    const again=parse(reviewedCSV(mixed,true,false));
    expect(again.metadata.syllabusCode).toBe('0580');
    expect(again.syllabus.map(row=>row.level)).toEqual(['AS','']);
    const legacy=parse('Topic,Outcome,,Subject,Exam Board,Qualification,Level\nA,one,,Physics,CAIE,A Level,A2\nA,two,,,,,');
    expect(legacy.syllabus.map(row=>row.level)).toEqual(['A2','A2']);
    expect(legacy.warnings.join(' ')).toContain('course block');
  });
  it('reads protected version 1.1 formula fields that predate the code column',()=>{
    const fresh=reviewedCSV(parse('Topic,Outcome\nSymbols,=x²'),true,false);
    const old=fresh.replace(',Syllabus Code,',',').replace(',,guard:',',guard:');
    expect(parse(old).syllabus[0].bulletText).toBe('=x²');
  });
  it('checks destination codes, board and qualification while permitting uncoded custom sources',()=>{
    const subject={id:'ig',name:'Mathematics',color:'red',catalogueSlug:'caie-igcse-0580',catalogueCode:'0580'};
    const correct={...blankMeta(),board:'CAIE',qualification:'IGCSE',syllabusCode:'0580'};
    expect(sourceConflicts(correct,subject)).toEqual([]);
    expect(sourceConflicts({...correct,syllabusCode:'9709',qualification:'A Level',board:'Pearson'},subject))
      .toEqual(['Syllabus code 9709','Board Pearson','Qualification A Level']);
    expect(sourceConflicts(blankMeta(),{id:'local',name:'Music',color:'blue'})).toEqual([]);
  });
  it('limits stage and subtopic toggles to matching source rows, across pages',()=>{
    const rows:Outcome[]=Array.from({length:1000},(_,i)=>({row:i+2,mainTopic:'Energy',subtopic:'Work',
      bulletText:String(i),level:i%2?'AS':'A2'}));
    const groups=reviewGroups(rows.slice(50));
    const subset=groups.get(JSON.stringify(['AS',JSON.stringify(['','Energy']),'Work']))!;
    expect(subset.length).toBe(475);
    const next=updateSelection(rows,subset,false);
    expect(next.filter(r=>r.excluded)).toHaveLength(475);
    expect(next[1]).toBe(rows[1]);
    expect(updateSelection(next,subset,true).some(r=>r.excluded)).toBe(false);
  });
  it('retains source pages and proposes stages only with heading evidence',()=>{
    const pdf=(lines:string[])=>({width:600,height:800,
      parts:lines.map((s,i)=>[s,40,730-i*24,14,s.length*5] as Fragment)});
    const result=analyzePages([pdf(['Cambridge International AS & A Level Physics 9702',
      'AS Level subject content','Chapter 1 Forces','• First']),
      pdf(['A Level subject content','Chapter 2 Work','• Second'])]);
    expect(result.draft.metadata.syllabusCode).toBe('9702');
    expect(result.draft.syllabus.map(r=>[r.page,r.level])).toEqual([[1,'AS'],[2,'A2']]);
    expect(result.draft.warnings.join(' ')).toContain('proposed A2');
    const lone=analyzePages([pdf(['Cambridge IGCSE™ Mathematics 0580','A Level topics','Chapter 7 Algebra','• Solve'])]);
    expect(lone.draft.metadata.syllabusCode).toBe('0580');
    expect(lone.draft.syllabus[0].level).toBe('');
  });
});
