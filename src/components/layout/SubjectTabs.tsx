import { NavLink } from 'react-router-dom';
import { BookOpen, FileText, NotebookPen, Target } from 'lucide-react';
import { cn } from '@/lib/utils';

const tabs = [
  { label: 'Overview', path: '', icon: BookOpen },
  { label: 'Syllabus', path: '/syllabus', icon: Target },
  { label: 'Notes', path: '/notes', icon: NotebookPen },
  { label: 'Papers', path: '/papers', icon: FileText },
];

export function SubjectTabs({ subjectId, className }: {subjectId: string; className?: string}) {
  return (
    <nav aria-label="Subject" className={cn('flex gap-1 border-b sm:gap-4', className)}>
      {tabs.map(({ label, path, icon: Icon }) =>
        <NavLink end key={label} to={'/' + subjectId + path} className={({isActive}) => cn(
          'inline-flex min-h-11 flex-1 items-center justify-center gap-2 border-b-2 px-0.5 text-xs min-[365px]:text-sm font-medium sm:flex-none sm:px-3',
          isActive ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
        )}><Icon aria-hidden className="hidden size-4 sm:block" />{label}</NavLink>
      )}
    </nav>
  );
}

export default SubjectTabs;
