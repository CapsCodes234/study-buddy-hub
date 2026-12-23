import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import snapshot from '@/features/subjects/cambridge.json';
import { CataloguePicker } from '../CataloguePicker';

const rows = snapshot.subjects.map(s => ({...s, id: s.slug}));
function Harness() {
  const [selected, setSelected] = useState(new Set<string>());
  return <CataloguePicker rows={rows} disabled={false} limit={2} selected={selected} onChange={setSelected} />;
}
it('keeps a mixed selection through searches, enforces the limit and allows deselection', () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mathematics' }));
  fireEvent.change(screen.getByLabelText('Qualification'), {target: {value:'IGCSE 9–1'}});
  fireEvent.change(screen.getByLabelText('Search subjects'), {target: {value:'ICT'}});
  fireEvent.click(screen.getByRole('checkbox', {name:/0983/}));
  expect(screen.getByRole('status')).toHaveTextContent('2 / 2 selected');
  fireEvent.click(screen.getByText('Reset filters'));
  expect(screen.getByRole('checkbox', {name:'Physics'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name:/Remove Mathematics 9709/}));
  expect(screen.getByRole('checkbox', {name:'Physics'})).toBeEnabled();
  expect(screen.getByRole('button', {name:/Remove .*0983/})).toBeInTheDocument();
});
