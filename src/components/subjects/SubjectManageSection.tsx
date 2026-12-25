/**
 * SubjectManageSection Component
 *
 * Displays current subjects with add/remove/archive/restore functionality.
 * Provides add-subject interface supporting both catalogue and custom subjects for existing users.
 */

import { useState, useMemo } from 'react';
import { useArchivedUserSubjects, useUserSubjects } from '@/features/subjects/useUserSubjects';
import { useSubjectMutations } from '@/features/subjects/useSubjectMutations';
import { useCatalogueSubjects } from '@/features/subjects/useCatalogueSubjects';
import type { JoinedUserSubject } from '@/lib/subjects/mapUserSubjects';
import type { Subject } from '@/types';
import type { Row } from '@/features/study/model';
import { studyError } from '@/features/study/model';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Archive, ArchiveRestore, Loader2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { createInitialCatalogueSelections } from '@/features/subjects/initialSubjectSelection';
import { courseInfo, courseLabel } from '@/features/subjects/catalogue';
import { useQueryClient } from '@tanstack/react-query';
import { CataloguePicker } from './CataloguePicker';
import { CustomSubjectForm, type CustomSubjectFormValues } from './CustomSubjectForm';

function subjectOf({ userSubject, catalogueSubject, customSubject }: JoinedUserSubject): Subject {
  return { id: userSubject.id, userSubjectId: userSubject.id, version: userSubject.version, color: '',
    name: catalogueSubject?.name || customSubject?.name || 'Unknown' };
}

export function SubjectManageSection() {
  const [editing, setEditing] = useState<Row<'custom_subjects'> | null>(null);
  const [editError, setEditError] = useState('');
  const { data: userSubjects, isLoading: isLoadingActive } = useUserSubjects();
  const { data: archivedSubjects, isError: archiveError, refetch: retryArchive } = useArchivedUserSubjects();
  const { removeSubject, restoreSubject, addCatalogueSubject, addCustomSubject, updateCustomSubject } = useSubjectMutations();
  const {
    data: catalogueSubjects,
    isLoading: isLoadingCatalogue,
    isError: isCatalogueError,
    refetch: refetchCatalogue,
  } = useCatalogueSubjects();

  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [activeTab, setActiveTab] = useState<'catalogue' | 'custom'>('catalogue');

  // Compute next sort order (append after highest active sort order)
  const nextSortOrder = useMemo(() => {
    if (!userSubjects || userSubjects.length === 0) return 0;
    const maxSortOrder = userSubjects.reduce(
      (max, item) => Math.max(max, item.userSubject.sort_order ?? 0),
      -1
    );
    return maxSortOrder + 1;
  }, [userSubjects]);

  // Get active catalogue subject IDs to exclude from add dialog
  const activeCatalogueIds = useMemo(() => {
    return new Set(
      userSubjects
        ?.filter((joined) => joined.catalogueSubject)
        .map((joined) => joined.catalogueSubject!.id) || []
    );
  }, [userSubjects]);

  // Filter available catalogue subjects (exclude already active)
  const availableCatalogueSubjects = useMemo(() => {
    if (!catalogueSubjects) return [];
    return catalogueSubjects.filter((subject) => !activeCatalogueIds.has(subject.id));
  }, [catalogueSubjects, activeCatalogueIds]);

  // Calculate remaining slots
  const activeCount = userSubjects?.length || 0;
  const remainingSlots = 7 - activeCount;
  const canAddMore = remainingSlots > 0;

  const handleRestoreSubject = async (subject: Subject) => {
    try {
      await restoreSubject.mutateAsync(subject);
      toast.success(subject.name + ' restored');
    } catch (error) {
      toast.error(studyError(error));
    }
  };

  const handleRemoveSubject = async (subject: Subject) => {
    try {
      const { version } = await removeSubject.mutateAsync(subject);
      toast.success(subject.name + ' archived', {
        duration: 8000,
        action: { label: 'Undo', onClick: () => void handleRestoreSubject({ ...subject, version }) },
      });
    } catch (error) {
      toast.error(studyError(error));
    }
  };

  const addSelection = async () => {
    const ids = availableCatalogueSubjects.filter(row => selected.has(row.id)).map(row => row.id);
    if (isAdding || !ids.length || ids.length > remainingSlots) return;
    setIsAdding(true);
    try {
      const result = await createInitialCatalogueSelections(ids, (catalogueSubjectId, offset) =>
        addCatalogueSubject.mutateAsync({ catalogueSubjectId, sortOrder: nextSortOrder + offset, batch: true }));
      if (result.successfulIds.length) {
        setSelected(new Set(ids.slice(result.successfulIds.length)));
        await queryClient.invalidateQueries({ queryKey: ['subjects', 'user'] });
      }
      if (result.failedId) {
        toast.error((result.successfulIds.length ? result.successfulIds.length + ' saved. ' : '') +
          'The remaining subjects are still selected. ' + studyError(result.error));
      } else {
        toast.success(ids.length === 1 ? 'Subject added successfully' : 'Subjects added successfully');
        setShowAddDialog(false);
      }
    } finally {
      setIsAdding(false);
    }
  };

  const handleAddCustomSubject = async (values: CustomSubjectFormValues) => {
    if (!canAddMore) {
      toast.error('Maximum 7 subjects allowed');
      return;
    }

    setIsAdding(true);
    try {
      await addCustomSubject.mutateAsync({
        ...values,
        sortOrder: nextSortOrder,
      });
      toast.success('Custom subject added successfully');
      setShowAddDialog(false);
    } catch (error) {
      toast.error(studyError(error));
    } finally {
      setIsAdding(false);
    }
  };

  if (isLoadingActive) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {editing && <Dialog open onOpenChange={open => { if (!open && !updateCustomSubject.isPending) setEditing(null); }}>
        <DialogContent onInteractOutside={e => e.preventDefault()}>
          <DialogHeader><DialogTitle>Edit subject</DialogTitle>
            <DialogDescription>Changing the name keeps your existing study records.</DialogDescription>
          </DialogHeader>
          <CustomSubjectForm initial={{ name: editing.name, code: editing.code, qualificationLabel: editing.qualification_label, description: editing.description }}
            submitButtonText="Save changes" isSubmitting={updateCustomSubject.isPending} onCancel={() => setEditing(null)}
            onSubmit={async values => {
              setEditError('');
              try {
                await updateCustomSubject.mutateAsync({ ...values, customSubjectId: editing.id, baseVersion: editing.version });
                setEditing(null);
                toast.success('Subject updated');
              } catch (error) { setEditError(studyError(error)); }
            }} />
          {editError && <p role="alert">{editError}</p>}
        </DialogContent>
      </Dialog>}
      {archiveError && <p role="alert">Archived subjects unavailable. <Button variant="link" onClick={() => void retryArchive()}>Retry</Button></p>}
      <section className="panel space-y-4">
        <div className="action-row">
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="section-title">Active subjects</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {activeCount} of 7 selected. Archive a subject to hide it and keep its records.
            </p>
          </div>
          <Dialog open={showAddDialog} onOpenChange={open => {
            if (isAdding) return;
            if (open) {
              setSelected(new Set());
              setActiveTab('catalogue');
            }
            setShowAddDialog(open);
          }}>
            <DialogTrigger asChild>
              <Button disabled={!canAddMore}><Plus />Add subject</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Add a subject</DialogTitle>
                <DialogDescription>
                  {canAddMore
                    ? `You can add ${remainingSlots} more subject${remainingSlots > 1 ? 's' : ''}`
                    : 'Maximum 7 subjects allowed'}
                </DialogDescription>
              </DialogHeader>

              <Tabs
                value={activeTab}
                onValueChange={(val) => setActiveTab(val as 'catalogue' | 'custom')}
                className="w-full"
              >
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="catalogue">Catalogue</TabsTrigger>
                  <TabsTrigger value="custom">Custom subject</TabsTrigger>
                </TabsList>

                <TabsContent value="catalogue" className="mt-4 space-y-4">
                  {isLoadingCatalogue ? (
                    <p role="status">Loading subjects…</p>
                  ) : isCatalogueError ? (
                    <div className="space-y-2 text-sm">
                      <p>Unable to load the subject catalogue.</p>
                      <Button type="button" variant="outline" onClick={() => void refetchCatalogue()}>Retry</Button>
                    </div>
                  ) : (
                    <>
                      <CataloguePicker rows={availableCatalogueSubjects} selected={selected} onChange={setSelected}
                        disabled={isAdding} limit={remainingSlots} searchLabel="Find a catalogue subject" />
                      <Button type="button" className="w-full" disabled={isAdding || !selected.size || selected.size > remainingSlots}
                        onClick={addSelection}>{isAdding ? 'Adding…' : 'Add selected subjects'}</Button>
                    </>
                  )}
                </TabsContent>

                <TabsContent value="custom" className="mt-4">
                  <CustomSubjectForm
                    onSubmit={handleAddCustomSubject}
                    isSubmitting={isAdding}
                    onCancel={() => setShowAddDialog(false)}
                  />
                </TabsContent>
              </Tabs>
            </DialogContent>
          </Dialog>
        </div>
        {activeCount > 0 ? <ul className="space-y-2">
          {userSubjects.map(joined => {
            const { catalogueSubject, customSubject } = joined;
            const subject = subjectOf(joined);
            return <li key={subject.id} className="action-row rounded-lg border p-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-medium">{subject.name}</p>
                <p className="text-xs text-muted-foreground">{customSubject
                  ? [customSubject.qualification_label || 'Custom subject', customSubject.code].filter(Boolean).join(' · ')
                  : catalogueSubject?.code && courseLabel(courseInfo(catalogueSubject.slug, catalogueSubject.code)) + ' · ' + catalogueSubject.code}</p>
              </div>
              <div className="flex gap-2">
                {customSubject && <Button variant="outline" size="sm" aria-label={'Edit ' + subject.name}
                  onClick={() => { setEditError(''); setEditing(customSubject); }}><Pencil />Edit</Button>}
                <Button variant="outline" size="sm" aria-label={'Archive ' + subject.name} disabled={removeSubject.isPending}
                  onClick={() => handleRemoveSubject(subject)}><Archive />Archive</Button>
              </div>
            </li>;
          })}
        </ul> : <p className="py-6 text-center text-sm text-muted-foreground">No active subjects</p>}
      </section>

      {archivedSubjects?.length > 0 && <section className="panel space-y-4">
        <div>
          <h2 className="section-title">Archived subjects</h2>
          <p className="mt-1 text-sm text-muted-foreground">{canAddMore
            ? 'Their records are kept. Restore a subject to use it again.'
            : 'You have 7 active subjects. Archive one of them before restoring another.'}</p>
        </div>
        <ul className="space-y-2">
          {archivedSubjects.map(joined => {
            const subject = subjectOf(joined);
            return <li key={subject.id} className="action-row rounded-lg border p-3">
              <p className="min-w-0 flex-1 basis-40 font-medium">{subject.name}</p>
              <Button variant="outline" size="sm" aria-label={'Restore ' + subject.name} disabled={!canAddMore || restoreSubject.isPending}
                onClick={() => handleRestoreSubject(subject)}><ArchiveRestore />Restore</Button>
            </li>;
          })}
        </ul>
      </section>}
    </div>
  );
}
