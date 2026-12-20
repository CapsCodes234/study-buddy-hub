import { useState, type FormEvent, type ReactNode } from 'react';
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
  submitLabel?: string;
  onRemove?: () => Promise<boolean>;
  removeLabel?: string;
  removeMessage?: string;
};

export function StudyDialog({ title, description, children, busy, error, onClose, onSave,
  submitLabel = 'Save changes', onRemove, removeLabel = 'Delete', removeMessage }: Props) {
  const [confirm, setConfirm] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const success = await (confirm && onRemove ? onRemove() : onSave());
    if (success) onClose();
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent onInteractOutside={event => event.preventDefault()}>
      <DialogHeader className="min-w-0 pr-6 text-left">
        <DialogTitle>{confirm ? removeLabel + '?' : title}</DialogTitle>
        <DialogDescription>{confirm ? removeMessage || 'This removes the record from your workspace.' : description}</DialogDescription>
      </DialogHeader>
      <form className="min-w-0 space-y-4" onSubmit={submit}>
        <fieldset hidden={confirm} disabled={busy || confirm} className="min-w-0 space-y-4">{children}</fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2 sm:flex-wrap sm:gap-y-2 sm:space-x-0">
          {onRemove && !confirm && <Button type="button" className="text-destructive sm:mr-auto"
            variant="ghost" disabled={busy} onClick={() => setConfirm(true)}><Trash2 />{removeLabel}</Button>}
          <Button type="button" variant="outline" disabled={busy} onClick={() => confirm ? setConfirm(false) : onClose()}>
            {confirm ? 'Keep record' : 'Cancel'}
          </Button>
          <Button variant={confirm ? 'destructive' : 'default'} type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}{confirm ? removeLabel : submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
