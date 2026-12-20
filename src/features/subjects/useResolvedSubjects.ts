import { useMemo } from 'react';
import { useUserSubjects } from './useUserSubjects';
import { mapUserSubjectsToSubjects } from '@/lib/subjects/mapUserSubjects';
import type { ActiveSubject } from '@/features/study/model';

export function useResolvedSubjects() {
  const query = useUserSubjects();
  // An unowned legacy snapshot can belong to the last person on this device.
  // On failure, only reuse an already loaded result for this exact account.
  const subjects = useMemo(() => mapUserSubjectsToSubjects(query.data ?? [])
    .filter((subject): subject is ActiveSubject => !!subject.userSubjectId), [query.data]);
  return { ...query, subjects };
}
