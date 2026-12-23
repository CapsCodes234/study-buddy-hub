import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { emptyDraft, type Draft } from '@/lib/csvImport';
import { operationIds, planImport } from '@/features/study/importPlan';
import { ImportRows } from './ImportRows';

function Review() {
  const [draft,update]=useState<Draft>({...emptyDraft(),syllabus:Array.from({length:14},(_,i)=>({
    row:i+1, mainTopic:'Algebra', subtopic:'Graphs', bulletText:'Solve '+i, level:i<10?'AS':'A2',
  }))});
  const plan=planImport('u','s',[],[],draft,{syllabus:true,components:true},operationIds());
  return <ImportRows draft={draft} plan={plan} update={update} kind="syllabus"/>;
}

it('shows partial selection, changes whole groups and keeps filtered-out rows',()=>{
  render(<Review/>);
  const checkbox=(name:string)=>screen.getByRole('checkbox',{name});
  fireEvent.click(checkbox('Include outcome 1'));
  expect(checkbox('Stage · AS')).toBePartiallyChecked();
  expect(checkbox('Subtopic · Graphs')).toBePartiallyChecked();
  fireEvent.click(checkbox('Topic · Algebra'));
  expect(checkbox('Stage · AS')).toBeChecked();
  fireEvent.click(checkbox('Stage · AS'));
  expect(screen.getByText(/4 of 14 selected overall/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Filter preview by stage'),{target:{value:'A2'}});
  expect(checkbox('Include all matching outcomes')).toBeChecked();
  fireEvent.click(screen.getByText('Change stage for selected matches'));
  fireEvent.change(screen.getByLabelText('New stage'),{target:{value:'Shared'}});
  fireEvent.click(screen.getByText('Apply to 4'));
  fireEvent.change(screen.getByLabelText('Filter preview by stage'),{target:{value:'Shared'}});
  expect(checkbox('Stage · Shared')).toBeChecked();
  expect(screen.getByText(/4 of 14 selected overall/)).toBeVisible();
});
