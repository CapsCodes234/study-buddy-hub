import { BookOpen, FileText, NotebookPen, Upload } from 'lucide-react';
import type { Workspace } from '@/features/study/model';

export const actions = {
  syllabus:{label:'Syllabus',path:'/syllabus',icon:BookOpen},
  notes:{label:'Notes',path:'/notes',icon:NotebookPen},
  papers:{label:'Papers',path:'/papers',icon:FileText},
  import:{label:'Import',path:'/syllabus?import=1',icon:Upload},
};
export type Action = keyof typeof actions;
export function destination(subjects:Workspace['subjects'],action:Action) {
  return subjects.length===1 ? '/'+subjects[0].id+actions[action].path : '/subjects?open='+action;
}
