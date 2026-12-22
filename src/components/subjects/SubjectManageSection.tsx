/**
 * SubjectManageSection Component
 *
 * Displays current subjects with add/remove/archive/restore functionality.
 * Provides add-subject interface supporting both catalogue and custom subjects for existing users.
 */

import { useState, useMemo } from 'react';
import { useUserSubjects } from '@/features/subjects/useUserSubjects';
import { useArchivedUserSubjects } from '@/features/subjects/useUserSubjects';
import { useSubjectMutations } from '@/features/subjects/useSubjectMutations';
import { useCatalogueSubjects } from '@/features/subjects/useCatalogueSubjects';
import type { Subject } from '@/types';
import type { Row } from '@/features/study/model';
import { studyError } from '@/features/study/model';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Archive, ArchiveRestore, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createInitialCatalogueSelections } from '@/features/subjects/initialSubjectSelection';
import { courseInfo, courseLabel } from '@/features/subjects/catalogue';
import { useQueryClient } from '@tanstack/react-query';
import { CataloguePicker } from './CataloguePicker';
import { CustomSubjectForm, type CustomSubjectFormValues } from './CustomSubjectForm';

export function SubjectManageSection() {
  const [editing, setEditing] = useState<Row<'custom_subjects'> | null>(null);
  const [editError, setEditError] = useState('');
  const { data: userSubjects, isLoading: isLoadingActive } = useUserSubjects();
  const { data: archivedSubjects, isLoading: isLoadingArchived, isError: archiveError, refetch: retryArchive } = useArchivedUserSubjects();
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

  const handleRemoveSubject = async (subject: Subject) => {
    try {
      await removeSubject.mutateAsync(subject);
      toast.success('Subject archived');
    } catch (error) {
      toast.error(studyError(error));
    }
  };

  const handleRestoreSubject = async (subject: Subject) => {
    if (!canAddMore) {
      toast.error('Maximum 7 active subjects allowed');
      return;
    }
    try {
      await restoreSubject.mutateAsync(subject);
      toast.success('Subject restored');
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

  if (isLoadingActive || isLoadingArchived) {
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
      <Card>
        <CardHeader>
          <div className="action-row">
            <div>
              <CardTitle>Active Subjects</CardTitle>
              <CardDescription>
                {activeCount} / 7 selected. Archive a subject to hide it and keep its records.
              </CardDescription>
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
                <Button disabled={!canAddMore}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Subject
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add Subject</DialogTitle>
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
                    <TabsTrigger value="custom">Custom Subject</TabsTrigger>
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
        </CardHeader>
        <CardContent>
          {userSubjects && userSubjects.length > 0 ? (
            <div>
              <div className="space-y-2">
                {userSubjects.map((joined) => {
                  const subject = joined.userSubject;
                  const displayName =
                    joined.catalogueSubject?.name || joined.customSubject?.name || 'Unknown';
                  const isCustom = !!joined.customSubject;

                  return (
                    <div
                      key={subject.id}
                      className="action-row rounded-lg border p-3"
                    >
                      <div className="flex-1">
                        <p className="font-medium">{displayName}</p>
                        {joined.catalogueSubject?.code && (
                          <p className="text-xs text-muted-foreground">
                            {courseLabel(courseInfo(joined.catalogueSubject.slug, joined.catalogueSubject.code))} · {joined.catalogueSubject.code}
                          </p>
                        )}
                        {isCustom && (
                          <p className="text-xs text-muted-foreground">{[joined.customSubject?.qualification_label || 'Custom subject', joined.customSubject?.code].filter(Boolean).join(' · ')}</p>
                        )}
                      </div>
                      {joined.customSubject && <Button variant="outline" size="sm" aria-label={'Edit ' + displayName}
                        onClick={() => {setEditError(''); setEditing(joined.customSubject);}}>Edit</Button>}
                      <Button disabled={removeSubject.isPending}
                        variant="outline"
                        size="icon"
                        aria-label={`Archive ${displayName}`}
                        onClick={() =>
                          handleRemoveSubject({
                            id: subject.id,
                            name: displayName,
                            color: '',
                            userSubjectId: subject.id,
                            version: subject.version,
                          })
                        }
                      >
                        <Archive className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-muted-foreground">
              <p>No active subjects</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Archived Subjects */}
      {archivedSubjects && archivedSubjects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Archived Subjects</CardTitle>
            <CardDescription>
              Previously selected subjects that can be restored
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div>
              <div className="space-y-2">
                {archivedSubjects.map((joined) => {
                  const subject = joined.userSubject;
                  const displayName =
                    joined.catalogueSubject?.name || joined.customSubject?.name || 'Unknown';

                  return (
                    <div
                      key={subject.id}
                      className="action-row rounded-lg border p-3"
                    >
                      <div className="flex-1">
                        <p className="font-medium">{displayName}</p>
                      </div>
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={!canAddMore || restoreSubject.isPending} aria-label={`Restore ${displayName}`}
                        onClick={() =>
                          handleRestoreSubject({
                            id: subject.id,
                            name: displayName,
                            color: '',
                            userSubjectId: subject.id,
                            version: subject.version,
                          })
                        }
                      >
                        <ArchiveRestore className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
