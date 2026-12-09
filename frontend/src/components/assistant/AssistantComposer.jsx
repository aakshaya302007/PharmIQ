import React from 'react';
import { Send, Sparkles, Square, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { WELCOME_CARDS } from './assistantConfig';

/**
 * Anchored bottom chat input composer and compact collapsible suggested prompts bar.
 */
export function AssistantComposer({
  hasMessages,
  showPromptsBar,
  onTogglePromptsBar,
  suggested,
  loading,
  question,
  onQuestionChange,
  onSelectSuggestion,
  onSubmit,
  onStop,
}) {
  const promptChips =
    suggested.length > 0 ? suggested.slice(0, 4) : WELCOME_CARDS.map((c) => c.prompt);

  return (
    <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-4 py-3 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-2">
        {hasMessages && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePromptsBar}
              className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#475569] hover:border-[#0D9488] hover:text-[#0F766E]"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>{showPromptsBar ? 'Hide suggestions' : 'Suggestions'}</span>
            </button>
            {showPromptsBar &&
              promptChips.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => onSelectSuggestion(q)}
                  className="rounded-full border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[11px] text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
          </div>
        )}

        <form
          onSubmit={onSubmit}
          className="flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 shadow-xs transition-colors focus-within:border-[#0D9488] focus-within:ring-1 focus-within:ring-[#0D9488]"
        >
          <label htmlFor="assistant-input" className="sr-only">
            Ask a supply-chain question
          </label>
          <input
            id="assistant-input"
            type="text"
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            placeholder="Ask PharmIQ about shortages, near-expiry FEFO batches, transfers, or INR procurement..."
            className="h-9 min-w-0 flex-1 bg-transparent text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none sm:text-[13px]"
          />
          {question && !loading && (
            <button
              type="button"
              onClick={() => onQuestionChange('')}
              aria-label="Clear question"
              className="rounded-md p-1 text-[#475569] hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {loading ? (
            <Button type="button" variant="secondary" size="sm" onClick={onStop}>
              <Square className="h-3 w-3" aria-hidden="true" />
              Stop
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!question.trim()}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Ask
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}
