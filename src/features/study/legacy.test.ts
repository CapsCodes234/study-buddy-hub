import { describe, expect, it, vi } from 'vitest';
import { parseBackup, selectedRecords } from './legacy';

vi.mock('@/integrations/supabase/client', () => ({supabase:{}}));

const attempt = {id:'a', subjectId:'s',paper:'Paper 1',year:2024,session:'May/June',completed:true,rawScore:0,
  totalMarks:60,createdAt:'2024-03-01T10:12:00Z'};
const legacy = {subjects:[{name:'Maths',id:'s'}],bullets:[{id:'q',subjectId:'s',mainTopic:'Algebra',bulletText:'Expand',status:'Red',comment:'Try again'}],
  pastPapers:[attempt,{...attempt,id:'b'},{...attempt,id:'c',completed:false}]};

describe('previous backup compatibility', () => {
  it('keeps legitimate repeats, zero marks, unmarked plans and personal notes', () => {
    const parsed = parseBackup(JSON.stringify({version:4,app:'study-buddy-hub',data:legacy}));
    const selected = selectedRecords(parsed,'s');
    expect(selected.papers.map(p => p.input.score)).toEqual([0,0,null]);
    expect(selected.bullets[0]).toMatchObject({status:'Red',comment:'Try again'});
  });
  it('refuses unknown versions, broken references, invalid scores and duplicate IDs', () => {
    expect(() => parseBackup(JSON.stringify({version:5,app:'study-buddy-hub',data:legacy}))).toThrow();
    expect(() => parseBackup(JSON.stringify({...legacy,subjects:[]}))).toThrow();
    expect(() => parseBackup(JSON.stringify({...legacy,pastPapers:[attempt,attempt]}))).toThrow();
    const parsed = parseBackup(JSON.stringify({...legacy,pastPapers:[{...attempt,rawScore:61}]}));
    expect(() => selectedRecords(parsed,'s')).toThrow();
  });
  it('removes foreign keys and owner claims from input', () => {
    const parsed = parseBackup(JSON.stringify({...legacy,pastPapers:[{...attempt,user_id:'x',user_subject_id:'y'}]}));
    expect(parsed.pastPapers[0]).not.toHaveProperty('user_id');
    expect(parsed.pastPapers[0]).not.toHaveProperty('user_subject_id');
  });
});
