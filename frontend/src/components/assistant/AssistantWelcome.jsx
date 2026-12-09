import React from 'react';
import { WELCOME_CARDS } from './assistantConfig';

/**
 * Empty-state welcome screen with four suggested workflow prompts and live session chips.
 */
export function AssistantWelcome({ loading, suggested, onSelectQuestion }) {
  return (
    <div className="my-auto flex flex-col items-center py-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#101827] shadow-sm">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 28 28"
          fill="none"
          className="h-7 w-7"
          aria-hidden="true"
        >
          <rect width="28" height="28" rx="7" fill="#0D9488" />
          <path
            d="M4 14h3.8l2-4.8 3.2 9.6 2.3-4.8H24"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight text-[#0F172A] sm:text-2xl">
        How can I help you manage your medicine supply today?
      </h2>
      <p className="mt-1.5 max-w-xl text-xs text-[#475569] sm:text-sm">
        Ask about live inventory balances, stockout forecasts, near-expiry FEFO batches,
        redistribution transfers, or 30-day procurement in INR.
      </p>

      <div className="mt-6 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
        {WELCOME_CARDS.map((card) => {
          const CardIcon = card.Icon;
          return (
            <button
              key={card.title}
              type="button"
              disabled={loading}
              onClick={() => onSelectQuestion(card.prompt)}
              className="group flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3.5 text-left transition-all hover:border-[#0D9488] hover:bg-white hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] disabled:opacity-50"
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.accent}`}
              >
                <CardIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0F172A] group-hover:text-[#0F766E]">
                  {card.title}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#475569]">{card.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {suggested.length > 0 && (
        <div className="mt-5 w-full text-left">
          <p className="mb-2 text-[11px] font-medium text-[#475569]">
            Suggested Questions From Current Session Data
          </p>
          <div className="flex flex-wrap gap-1.5">
            {suggested.slice(0, 4).map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => onSelectQuestion(q)}
                className="rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
