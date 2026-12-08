import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from './Button';

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  busy = false,
  requireComplianceCheck = false,
  complianceLabel = 'Confirm dual-pharmacist authorization and controlled-substance custody verification.',
  onConfirm,
}) {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (open) {
      setChecked(false);
    }
  }, [open, title]);

  const confirmDisabled = busy || (requireComplianceCheck && !checked);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-slate-900/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[70] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-base font-semibold text-[#0F172A]">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                className="rounded p-1 text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-sm text-[#475569]">
            {description}
          </Dialog.Description>
          {requireComplianceCheck && (
            <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-[#92400E]">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-amber-400 text-[#0F766E]"
              />
              <span>{complianceLabel}</span>
            </label>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="secondary" size="sm" disabled={busy}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button
              variant={confirmVariant}
              size="sm"
              disabled={confirmDisabled}
              onClick={() => onConfirm(requireComplianceCheck ? checked : false)}
            >
              {busy ? 'Processing...' : confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
