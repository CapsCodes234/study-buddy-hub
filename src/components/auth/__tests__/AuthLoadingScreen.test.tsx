import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthLoadingScreen } from '../AuthLoadingScreen';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const message = () => screen.getByRole('status').textContent;

it('counts the wait across the loading screens of one start, and anew for the next', () => {
  const view = render(<AuthLoadingScreen key="code" />);
  pass(6_000);
  expect(message()).toBe('Opening Study Buddy Hub…');
  view.rerender(<AuthLoadingScreen key="sign-in" />);
  pass(4_000);
  expect(message()).toBe('This is taking longer than usual. Check your connection.');
  view.rerender(<AuthLoadingScreen key="records" />);
  expect(message()).toBe('This is taking longer than usual. Check your connection.');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();

  view.rerender(<h1>Dashboard</h1>);
  pass(5_000);
  view.rerender(<AuthLoadingScreen key="another page" />);
  expect(message()).toBe('Opening Study Buddy Hub…');
  expect(screen.queryByRole('button')).toBeNull();
});
