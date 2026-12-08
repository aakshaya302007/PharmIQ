import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export function DetailModal({
  open,
  onOpenChange,
  title,
  subtitle,
  headerBadge = null,
  footer = null,
  closeLabel = 'Close modal',
  children,
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content
          aria-describedby={subtitle ? 'detail-modal-subtitle' : undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[94vw] max-w-[900px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-2xl focus:outline-none"
        >
          {/* Stationary Modal Header */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-800/80 bg-[#101827] px-5 py-4 text-white">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-base font-semibold text-white">
                {title}
              </Dialog.Title>
              {subtitle && (
                <Dialog.Description
                  id="detail-modal-subtitle"
                  className="mt-0.5 truncate text-xs text-slate-300"
                >
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {headerBadge}
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={closeLabel}
                  className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Internally Vertically Scrollable Body (Zero Horizontal Scroll) */}
          <div className="panel-scroll min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
            {children}
          </div>

          {/* Stationary Action Footer */}
          {footer && (
            <div className="shrink-0 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
