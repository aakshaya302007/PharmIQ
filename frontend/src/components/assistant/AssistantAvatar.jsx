import React from 'react';

/**
 * Branded compact avatar icon shown beside AI Decision Intelligence messages.
 */
export function AssistantAvatar() {
  return (
    <div
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#101827] text-[#2DD4BF] shadow-xs"
      aria-hidden="true"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <rect width="24" height="24" rx="6" fill="#0D9488" />
        <path
          d="M3.5 12h3.1l1.7-4 2.8 8 2-4h7.4"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
