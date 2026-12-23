import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { emptyStudy, type SubjectWorkspace, type Topic } from '@/features/study/model';
import SubjectSyllabus from './SubjectSyllabus';

// The navigator renders a supplied workspace and must never start a live client.
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/features/study/useStudy', () => ({ useSave: () => ({ busy: false }) }));
vi.mock('@/components/study/CsvDialog', () => ({ CsvDialog: () => null }));
vi.mock('@/features/study/syllabus', () => ({}));

const topics = Array.from({length: 1200}, (_,i) => ({
  id: 'row-' + i, subjectId: 'math', mainTopic: 'Chapter ' + Math.floor(i/100), chapterId: 'c' + Math.floor(i/100),
  subtopic: 'Group ' + Math.floor(i/10), bulletText: 'Outcome ' + i, status: null,
  node: { user_id:'u', parent_id:'g' + Math.floor(i/10), description: i < 300 ? 'Stage: AS' : 'Stage: A2' },
} as Topic));
const props: SubjectWorkspace = { subject: { id:'math', name:'Maths', userSubjectId:'s', color:'blue' },
  user:'u', subjects:[], topics, data:emptyStudy };

it('focuses the requested late outcome with bounded DOM and changes stage without losing other rows', async () => {
  const view = render(<MemoryRouter initialEntries={['/math/syllabus?highlight=row-1199']}>
    <SubjectSyllabus {...props} />
  </MemoryRouter>);
  await waitFor(() => expect(document.getElementById('row-1199')).toHaveFocus());
  expect(view.container.querySelectorAll('li[id]')).toHaveLength(50);
  expect(screen.getByLabelText('Academic stage')).toHaveValue('A2');
  fireEvent.change(screen.getByLabelText('Academic stage'), {target:{value:'AS'}});
  expect(screen.getByText('Outcome 0')).toBeVisible();
  expect(screen.queryByText('Outcome 1199')).toBeNull();
  fireEvent.change(screen.getByLabelText('Jump to topic'), {target:{value:'c2'}});
  expect(screen.getByText('Outcome 200')).toBeVisible();
  expect(screen.queryByText('Outcome 0')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name:/^Chapter 2/, expanded:true}));
  expect(screen.queryByText('Outcome 200')).toBeNull();
  fireEvent.change(screen.getByLabelText('Search syllabus'), {target:{value:'Outcome 149'}});
  expect(screen.getByText('Outcome 149')).toBeVisible();
  fireEvent.click(screen.getByText('Clear filters'));
  expect(screen.getByText('Outcome 0')).toBeVisible();
});
