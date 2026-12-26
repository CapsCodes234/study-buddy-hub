import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Trash2 } from 'lucide-react';

type Props = {
  title: string;
  description: string;
  children?: ReactNode;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: () => Promise<boolean>;
  /** Saves and keeps the dialog open. Mark the field to continue in with data-next. */
  onSaveAnother?: () => Promise<boolean>;
  submitLabel?: string;
  onRemove?: () => Promise<boolean>;
  removeLabel?: string;
  removeMessage?: string;
};

export function StudyDialog({ title, description, children, busy, error, onClose, onSave, onSaveAnother,
  submitLabel = 'Save changes', onRemove, removeLabel = 'Delete', removeMessage }: Props) {
  const [step, setStep] = useState<'edit' | 'remove' | 'discard'>('edit');
  const [changed, setChanged] = useState(false);
  const [added, setAdded] = useState(0);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (added) form.current?.querySelector<HTMLElement>('[data-next]')?.focus();
  }, [added]);

  // Escape, the close button and Cancel all end here. None of them may throw away typed work.
  function close() {
    if (busy) return;
    if (step !== 'edit') setStep('edit');
    else if (changed) setStep('discard');
    else onClose();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === 'discard') return onClose();
    if (await (step === 'remove' && onRemove ? onRemove() : onSave())) onClose();
  }
  async function saveAnother() {
    if (busy || !form.current.reportValidity()) return;
    if (await onSaveAnother()) {
      setChanged(false);
      setAdded(count => count + 1);
    }
  }

  const heading = { edit: title, remove: removeLabel + '?', discard: 'Discard your changes?' }[step];
  const detail = { edit: description, remove: removeMessage || 'This removes the record from your workspace.',
    discard: 'What you changed here hasn’t been saved.' }[step];
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent onInteractOutside={event => event.preventDefault()}>
      <DialogHeader className="min-w-0 pr-8 text-left">
        <DialogTitle>{heading}</DialogTitle>
        <DialogDescription>{detail}</DialogDescription>
      </DialogHeader>
      <form ref={form} className="min-w-0 space-y-4" onSubmit={submit} onInput={() => setChanged(true)}>
        <fieldset hidden={step !== 'edit'} disabled={busy || step !== 'edit'} className="min-w-0 space-y-4">{children}</fieldset>
        {error && step !== 'discard' && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {added > 0 && step === 'edit' && <p role="status" className="text-sm font-medium text-primary">
          {changed ? added + ' added' : added + ' added. Enter the next one, or close this window.'}</p>}
        <DialogFooter className="sm:flex-wrap">
          {onRemove && step === 'edit' && <Button type="button" className="text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
            variant="ghost" disabled={busy} onClick={() => setStep('remove')}><Trash2 />{removeLabel}</Button>}
          {/* A new key moves focus to the safe choice when a question replaces the form. */}
          <Button key={step} autoFocus={step !== 'edit'} type="button" variant="outline" disabled={busy} onClick={close}>
            {step === 'edit' ? (added && !changed ? 'Done' : 'Cancel') : step === 'remove' ? 'Keep record' : 'Keep editing'}
          </Button>
          {onSaveAnother && step === 'edit' &&
            <Button type="button" variant="outline" disabled={busy} onClick={() => void saveAnother()}>Save and add another</Button>}
          <Button variant={step === 'edit' ? 'default' : 'destructive'} type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}{step === 'edit' ? submitLabel : step === 'remove' ? removeLabel : 'Discard changes'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
