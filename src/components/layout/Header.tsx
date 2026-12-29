import { useLayoutEffect, useRef } from 'react';
import { useLocation, Link, NavLink } from 'react-router-dom';
import { BookOpen, CalendarDays, ChevronDown, GraduationCap, LayoutDashboard, Settings } from 'lucide-react';
import { UserAccountMenu } from '@/components/auth/UserAccountMenu';
import { StreakCounter } from '@/components/streaks/StreakCounter';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Subject } from '@/types';
import { cn } from '@/lib/utils';

/**
 * Focus and jumps stop just below the header, which wraps to two rows on phones and grows with zoom or larger text.
 * The observer reports its height after the browser's own layout, so nothing is laid out twice while the page loads.
 */
function useScrollPadding() {
  const header = useRef<HTMLElement>(null);
  // A layout effect, so that watching ends in the same moment the header leaves the page.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const element = header.current;
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => { style.scrollPaddingTop = `calc(${element.offsetHeight}px + 1rem)`; });
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.scrollPaddingTop = '';
    };
  }, []);
  return header;
}

export function Header({ user, subjects }: { user: string; subjects: Subject[] }) {
  const header = useScrollPadding();
  const { pathname } = useLocation();
  const selected = subjects.find(subject => subject.id === pathname.split('/')[1]);
  const linkStyle = ({ isActive }: { isActive: boolean }) => cn(
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-2 text-sm font-medium sm:px-3',
    isActive ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  );
  return (
    <header ref={header} className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] border-b bg-background/95 backdrop-blur">
      <a href="#workspace" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:p-3">Skip to content</a>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2 sm:px-6 lg:px-8">
        {/* The name gives way, so that the streak and the buttons stay in this row with any font. */}
        <div className="flex min-w-0 flex-1">
          <Link to="/" className="flex min-w-0 items-center gap-2 text-sm font-bold tracking-tight sm:text-base">
            <GraduationCap aria-hidden className="size-6 shrink-0 text-accent" />
            <span className="truncate max-[349px]:sr-only">Study Buddy<span className="max-[374px]:sr-only"> Hub</span></span>
          </Link>
        </div>
        <nav className="order-last flex w-full items-center justify-between gap-0.5 md:order-none md:w-auto md:gap-1" aria-label="Study">
          <NavLink to="/" end className={linkStyle}><LayoutDashboard className="hidden size-4 sm:block" aria-hidden />Dashboard</NavLink>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant={selected || pathname === '/subjects' ? 'secondary' : 'ghost'} className="min-w-0 gap-1 px-2 sm:px-3">
                <BookOpen className="hidden size-4 sm:block" aria-hidden />Subjects <ChevronDown aria-hidden className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-60 max-w-[90vw]">
              <DropdownMenuItem asChild><Link to="/subjects" className="font-semibold">All subjects</Link></DropdownMenuItem>
              {subjects.map(subject => <DropdownMenuItem asChild key={subject.id}>
                <Link to={'/' + subject.id} className="gap-2">
                  <span className="size-2 shrink-0 rounded-full dark:brightness-150" style={{ backgroundColor: subject.color }} />
                  <span className="min-w-0 break-words">{subject.name}</span>
                </Link>
              </DropdownMenuItem>)}
              <DropdownMenuItem asChild><Link to="/subjects#manage" className="font-medium">Manage subjects</Link></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <NavLink to="/exams" className={linkStyle}><CalendarDays className="hidden size-4 sm:block" aria-hidden />Planner</NavLink>
        </nav>
        <div className="flex shrink-0 items-center justify-end gap-0.5 md:flex-1">
          <StreakCounter user={user} />
          <Button variant="ghost" size="icon" asChild><Link to="/settings" aria-label="Settings"><Settings className="size-4" /></Link></Button>
          <ThemeToggle />
          <UserAccountMenu />
        </div>
      </div>
    </header>
  );
}

export default Header;
