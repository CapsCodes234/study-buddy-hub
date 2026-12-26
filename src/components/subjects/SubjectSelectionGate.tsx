/**
 * SubjectSelectionGate Component
 * 
 * Shown when an authenticated user has zero selected subjects.
 * Provides a generic, catalogue-driven subject selection interface.
 * Pre-checks subjects that have local study data once catalogue data arrives.
 */

import { useState, useMemo, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCatalogueSubjects } from '@/features/subjects/useCatalogueSubjects';
import { useSubjectMutations } from '@/features/subjects/useSubjectMutations';
import { createInitialCatalogueSelections } from '@/features/subjects/initialSubjectSelection';
import { getPreSelectedSubjectIds } from '@/lib/subjects/legacySubjectUsage';
import { catalogueSlugToUiId } from '@/lib/subjects/catalogueUiIds';
import type { Bullet, PastPaper } from '@/types';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { CataloguePicker } from './CataloguePicker';
import { CustomSubjectForm, type CustomSubjectFormValues } from './CustomSubjectForm';

interface SubjectSelectionGateProps {
  bullets: Bullet[];
  pastPapers: PastPaper[];
  onComplete: () => void;
}

export function SubjectSelectionGate({
  bullets,
  pastPapers,
  onComplete,
}: SubjectSelectionGateProps) {
  const {
    data: catalogueSubjects,
    isLoading: isLoadingCatalogue,
    isError: isCatalogueError,
    refetch: refetchCatalogue,
  } = useCatalogueSubjects();
  const { addCatalogueSubject, addCustomSubject } = useSubjectMutations();
  const queryClient = useQueryClient();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'catalogue' | 'custom'>('catalogue');
  const [selectedCatalogueIds, setSelectedCatalogueIds] = useState<Set<string>>(new Set());

  const hasInitializedPreselectionRef = useRef(false);
  const hasUserInteractedRef = useRef(false);

  // Get pre-selected local UI IDs (e.g., "math", "physics", "it")
  const preSelectedLocalIds = useMemo(() => {
    return new Set(getPreSelectedSubjectIds(bullets, pastPapers));
  }, [bullets, pastPapers]);

  // Asynchronous pre-selection initialization: run exactly once when catalogue data arrives
  useEffect(() => {
    if (
      catalogueSubjects &&
      catalogueSubjects.length > 0 &&
      !hasInitializedPreselectionRef.current &&
      !hasUserInteractedRef.current
    ) {
      hasInitializedPreselectionRef.current = true;
      const initialSet = new Set<string>();
      catalogueSubjects.forEach((subject) => {
        const uiId = catalogueSlugToUiId(subject.slug);
        if (preSelectedLocalIds.has(uiId)) {
          initialSet.add(subject.id);
        }
      });
      setSelectedCatalogueIds(initialSet);
    }
  }, [catalogueSubjects, preSelectedLocalIds]);

  const handleConfirmSelection = async () => {
    if (selectedCatalogueIds.size === 0) {
      toast.error('Choose at least one subject.');
      return;
    }

    if (selectedCatalogueIds.size > 7) {
      toast.error('You can have up to 7 active subjects.');
      return;
    }

    setIsSubmitting(true);
    const selectedArray = (catalogueSubjects || [])
      .filter((subject) => selectedCatalogueIds.has(subject.id))
      .map((subject) => subject.id);
    const { successfulIds, failedId: failedSubjectId } =
      await createInitialCatalogueSelections(
        selectedArray,
        (catalogueSubjectId, sortOrder) => addCatalogueSubject.mutateAsync({
          catalogueSubjectId,
          sortOrder,
          batch: true,
        }),
      );
    const successCount = successfulIds.length;

    if (successCount > 0) {
      await queryClient.refetchQueries({ queryKey: ['subjects', 'user'] });
    }
    setIsSubmitting(false);

    if (successCount > 0 && !failedSubjectId) {
      toast.success(
        `${successCount} subject${successCount > 1 ? 's' : ''} added`
      );
      onComplete();
    } else if (successCount > 0) {
      toast.warning(
        `${successCount} subject${successCount > 1 ? 's' : ''} added. The others weren’t saved. Add them from Subjects.`
      );
      onComplete();
    } else {
      toast.error('Your subjects weren’t saved. Check your connection and try again.');
    }
  };

  const handleAddCustomSubject = async (values: CustomSubjectFormValues) => {
    setIsSubmitting(true);

    try {
      await addCustomSubject.mutateAsync({
        ...values,
        sortOrder: 0,
      });
      toast.success('Subject added');
      onComplete();
    } catch {
      toast.error('Your subject wasn’t saved. Check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryCatalogue = () => void refetchCatalogue();

  if (isLoadingCatalogue) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isCatalogueError) {
    return (
      <section role="alert" className="panel mx-auto max-w-3xl space-y-3">
        <h1 className="section-title">We couldn’t load the subject catalogue</h1>
        <p className="text-sm text-muted-foreground">Check your internet connection and try again.</p>
        <Button onClick={handleRetryCatalogue} variant="outline"><RefreshCw />Retry</Button>
      </section>
    );
  }

  return (
    <section className="panel mx-auto max-w-3xl space-y-5">
        <div>
          <h1 className="page-title">Select your subjects</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Choose up to 7 subjects from the catalogue or create custom subjects.
            Each subject starts with your own syllabus. You can change these later.
          </p>
        </div>
          <Tabs
            value={activeTab}
            onValueChange={(val) => setActiveTab(val as 'catalogue' | 'custom')}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="catalogue">Catalogue</TabsTrigger>
              <TabsTrigger value="custom">Custom subject</TabsTrigger>
            </TabsList>

            <TabsContent value="catalogue" className="mt-4">
              <div className="space-y-4">
                <CataloguePicker rows={catalogueSubjects ?? []} selected={selectedCatalogueIds}
                  disabled={isSubmitting} limit={7} onChange={selection => {
                    hasUserInteractedRef.current = true;
                    setSelectedCatalogueIds(selection);
                  }} />
                <Button
                  onClick={handleConfirmSelection}
                  disabled={
                    selectedCatalogueIds.size === 0 ||
                    selectedCatalogueIds.size > 7 ||
                    isSubmitting
                  }
                  className="w-full"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Adding subjects…
                    </>
                  ) : (
                    'Confirm selection'
                  )}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="custom" className="mt-4">
              <CustomSubjectForm
                onSubmit={handleAddCustomSubject}
                isSubmitting={isSubmitting}
                onCancel={() => setActiveTab('catalogue')}
              />
            </TabsContent>
          </Tabs>
    </section>
  );
}
