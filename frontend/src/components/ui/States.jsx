import React from 'react';
import { AlertCircle, Inbox, Loader2 } from 'lucide-react';
import { Button } from './Button';

export function LoadingState({ message = 'Loading supply intelligence...' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-12 text-sm text-[#475569]"
    >
      <Loader2 className="h-4 w-4 animate-spin text-[#0D9488]" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-lg border border-red-200 bg-red-50/60 px-6 py-10 text-center"
    >
      <AlertCircle className="h-6 w-6 text-[#DC2626]" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-[#0F172A]">Unable to load data</p>
        <p className="mt-1 text-xs text-[#475569]">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title = 'No matching records',
  description = 'Try adjusting your filters or search query.',
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-6 py-10 text-center">
      <Inbox className="h-6 w-6 text-[#64748B]" aria-hidden="true" />
      <p className="text-sm font-medium text-[#0F172A]">{title}</p>
      <p className="text-xs text-[#475569]">{description}</p>
    </div>
  );
}
