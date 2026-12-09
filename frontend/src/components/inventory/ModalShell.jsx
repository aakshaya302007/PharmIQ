import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

/**
 * Shared accessible centered modal container used by inventory entry and audit dialogs.
 */
export function ModalShell({ open, onOpenChange, title, subtitle, children, wide = false }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content
          className={`fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[94vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-2xl ${
            wide ? 'max-w-[880px]' : 'max-w-lg'
          }`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-3.5">
            <div>
              <Dialog.Title className="text-sm font-semibold text-[#0F172A]">{title}</Dialog.Title>
              {subtitle && (
                <Dialog.Description className="mt-0.5 text-xs text-[#475569]">
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close modal"
                className="rounded p-1 text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="panel-scroll flex-1 overflow-y-auto p-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
