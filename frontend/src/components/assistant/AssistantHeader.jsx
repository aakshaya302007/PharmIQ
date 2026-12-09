import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, History, MessageSquarePlus } from 'lucide-react';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';

/**
 * Expandable tray showing live supply-chain insight alerts above the chat stream.
 */
export function ProactiveInsightsTray({ alerts, onAskPrompt }) {
  if (!alerts.length) return null;

  return (
    <section
      aria-label="Proactive supply-chain insights"
      className="shrink-0 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3"
    >
      <div className="mx-auto grid max-w-4xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {alerts.map((al) => (
          <div
            key={al.id}
            className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-xs"
          >
            <div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate font-semibold text-[#0F172A]">{al.title}</span>
                <StatusBadge status={al.severity} />
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#475569]">{al.summary}</p>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onAskPrompt(al.ask_prompt)}
                className="rounded border border-[#0F766E] bg-white px-2 py-0.5 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
              >
                Ask AI
              </button>
              <Link
                to={al.to}
                className="rounded border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#0F172A] hover:bg-slate-50"
              >
                {al.action_label}
              </Link>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Top control bar for conversation history, active scenario badge, facility scope, language, and new chat.
 */
export function AssistantHeader({
  historyOpen,
  onToggleHistory,
  conversationCount,
  activeScenarioType,
  alertsCount,
  insightsOpen,
  onToggleInsights,
  localFacility,
  onFacilityChange,
  facilities,
  language,
  onLanguageChange,
  onNewConversation,
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleHistory}
          aria-expanded={historyOpen}
          aria-label="Toggle conversation history"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
        >
          <History className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
          <span className="hidden sm:inline">History</span>
          {conversationCount > 0 && (
            <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] tabular-nums text-[#475569]">
              {conversationCount}
            </span>
          )}
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-[#0F172A]">
            AI Decision Intelligence Assistant
          </h1>
        </div>
        {activeScenarioType ? (
          <span className="hidden rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-[#B45309] ring-1 ring-amber-200 md:inline-flex">
            Simulation: {activeScenarioType.replace(/_/g, ' ')}
          </span>
        ) : (
          <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-[#475569] md:inline-flex">
            Baseline Network
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {alertsCount > 0 && (
          <button
            type="button"
            aria-expanded={insightsOpen}
            onClick={onToggleInsights}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F766E] transition-colors hover:bg-teal-50/50"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Live Proactive Supply Insights</span>
            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#0F766E]">
              {alertsCount}
            </span>
          </button>
        )}

        <label htmlFor="ai-facility-filter" className="sr-only">
          Assistant facility scope
        </label>
        <select
          id="ai-facility-filter"
          value={localFacility}
          onChange={(e) => onFacilityChange(e.target.value)}
          className="h-8 max-w-[155px] rounded-lg border border-[#E2E8F0] bg-white px-2 text-xs text-[#0F172A]"
        >
          <option value="all">All Facilities</option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>

        <label htmlFor="ai-lang-select" className="sr-only">
          Response language
        </label>
        <select
          id="ai-lang-select"
          value={language}
          onChange={(e) => onLanguageChange(e.target.value)}
          className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-2 text-xs text-[#0F172A]"
        >
          <option value="en">English</option>
          <option value="hi">Hindi (Gemini)</option>
          <option value="ta">Tamil (Gemini)</option>
        </select>

        <Button variant="secondary" size="sm" onClick={onNewConversation}>
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">New Conversation</span>
        </Button>
      </div>
    </header>
  );
}
