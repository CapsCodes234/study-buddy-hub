import { CheckCircle2, CircleDot, Circle, GraduationCap, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface OnboardingModalProps {
  open: boolean;
  onComplete: () => Promise<void> | void;
  onSignOut?: () => Promise<void> | void;
  completing?: boolean;
  errorMessage?: string | null;
}

export function OnboardingModal({ open, onComplete, onSignOut, completing, errorMessage }: OnboardingModalProps) {
  return (
    <Dialog open={open}>
      <DialogContent className="max-w-lg [&>button]:hidden" onEscapeKeyDown={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}>
        <DialogHeader className="text-left">
          <GraduationCap className="mb-2 h-8 w-8 text-primary" aria-hidden />
          <DialogTitle className="text-2xl">Welcome to Study Buddy Hub</DialogTitle>
          <DialogDescription>Choose your subjects, then add the learning outcomes you’re working on. Use your own list, or import a CSV or searchable PDF.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 rounded-xl border p-4 text-sm">
          <h2 className="font-semibold">Rate your confidence as you study</h2>
          <p className="flex items-center gap-3"><Circle className="size-4 shrink-0 text-status-red" />Needs revision · Revisit this first</p>
          <p className="flex items-center gap-3"><CircleDot className="size-4 shrink-0 text-status-amber" />In progress · Practise again</p>
          <p className="flex items-center gap-3"><CheckCircle2 className="size-4 shrink-0 text-status-green" />Confident · Ready to move on</p>
        </div>
        <p className="text-sm text-muted-foreground">Record your past-paper marks separately. Saved records follow your account across devices. You’ll need an internet connection to save changes.</p>
        {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
        <DialogFooter>
          {onSignOut && <Button variant="ghost" disabled={completing} onClick={() => void onSignOut()}>Sign out</Button>}
          <Button autoFocus disabled={completing} onClick={() => void onComplete()}>
            {completing && <Loader2 className="size-4 animate-spin" />} {completing ? 'Saving…' : 'Get started'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
