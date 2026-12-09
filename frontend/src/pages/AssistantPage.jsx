import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  RotateCcw,
  Send,
  ShoppingCart,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  api,
  clearStoredActiveConversation,
  getStoredActiveConversation,
  setStoredActiveConversation,
} from '../services/api';
import { useSession } from '../hooks/useSession';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

const WELCOME_CARDS = [
  {
    title: 'Identify critical medicine shortages',
    subtitle: 'Inspect SKUs at risk within 14 days and predicted stock coverage',
    prompt: 'Identify critical medicine shortages across the network.',
    Icon: AlertTriangle,
    accent: 'text-[#DC2626] bg-red-50',
  },
  {
    title: 'Find safe redistribution opportunities',
    subtitle: 'View validated inter-facility transfers with safety checks and ETA',
    prompt: 'Find safe redistribution opportunities that prevent the largest shortages.',
    Icon: ArrowRight,
    accent: 'text-[#0F766E] bg-teal-50',
  },
  {
    title: 'Analyze medicines approaching expiry',
    subtitle: 'Track near-expiry wastage in INR and eligible FEFO surplus',
    prompt: 'Analyze medicines approaching expiry and eligible redistribution value in INR.',
    Icon: CalendarClock,
    accent: 'text-[#B45309] bg-amber-50',
  },
  {
    title: 'Optimize procurement requirements',
    subtitle: 'Review 30-day purchase recommendations after redistribution offsets',
    prompt: 'Optimize procurement requirements and summarize urgent INR order costs.',
    Icon: ShoppingCart,
    accent: 'text-[#1D4ED8] bg-blue-50',
  },
];

function AssistantAvatar() {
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

function getSourceBadgeMeta(payload) {
  if (payload?.is_gemini) {
    return {
      label: payload.provider_label || 'Gemini-powered intelligence',
      dotCls: 'bg-[#0D9488]',
      pillCls: 'border-teal-200/80 bg-teal-50/70 text-[#0F766E]',
    };
  }
  if (payload?.temporary_unavailable || payload?.service_status === 'temporary_unavailable') {
    return {
      label: 'Temporary service unavailability · Rule-based intelligence',
      dotCls: 'bg-[#D97706]',
      pillCls: 'border-amber-200 bg-amber-50 text-[#B45309]',
    };
  }
  return {
    label: payload?.provider_label || 'Rule-based intelligence',
    dotCls: 'bg-slate-400',
    pillCls: 'border-[#E2E8F0] bg-slate-50 text-[#475569]',
  };
}

export function AssistantPage() {
  const {
    session,
    facilities,
    selectedFacility,
    refreshTick,
    loading: sessionLoading,
  } = useSession();

  const activeSessionId = session?.session_id || '';
  const [conversationId, setConversationId] = useState(
    () => getStoredActiveConversation(activeSessionId) || 'default'
  );
  const [conversations, setConversations] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );
  const [editingConvId, setEditingConvId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const [localFacility, setLocalFacility] = useState(selectedFacility);
  const [language, setLanguage] = useState('en');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [insights, setInsights] = useState(null);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [showPromptsBar, setShowPromptsBar] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastQuestion, setLastQuestion] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [openDetails, setOpenDetails] = useState({});
  const [showJumpLatest, setShowJumpLatest] = useState(false);

  const abortRef = useRef(null);
  const scrollPaneRef = useRef(null);
  const threadEndRef = useRef(null);
  const stickToBottomRef = useRef(true);
  const explicitNewConvIdRef = useRef('');
  const lastSessionIdRef = useRef(activeSessionId);
  const isSendingRef = useRef(false);

  useEffect(() => {
    setLocalFacility(selectedFacility);
  }, [selectedFacility]);

  useEffect(() => {
    if (!activeSessionId) return;
    if (lastSessionIdRef.current !== activeSessionId) {
      lastSessionIdRef.current = activeSessionId;
      const saved = getStoredActiveConversation(activeSessionId) || 'default';
      explicitNewConvIdRef.current = '';
      setConversationId(saved);
    }
  }, [activeSessionId]);

  const refreshConversationsList = useCallback(async () => {
    try {
      const res = await api.getAssistantConversations();
      setConversations(res?.conversations || []);
    } catch {
      // Non-blocking metadata refresh
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !activeSessionId) return;
    let cancelled = false;
    api
      .getAssistantInsights(localFacility)
      .then((insRes) => {
        if (!cancelled) setInsights(insRes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, localFacility, refreshTick, sessionLoading]);

  const loadConversationState = useCallback(async () => {
    if (!activeSessionId) return;
    const savedConvId = getStoredActiveConversation(activeSessionId);
    const targetConvId = savedConvId || conversationId || 'default';
    if (explicitNewConvIdRef.current && explicitNewConvIdRef.current === targetConvId) {
      refreshConversationsList();
      return;
    }

    const [histSettled, convSettled] = await Promise.allSettled([
      api.getAssistantHistory(targetConvId),
      api.getAssistantConversations(),
    ]);

    const convList =
      convSettled.status === 'fulfilled' ? convSettled.value?.conversations || [] : null;
    if (convList !== null) {
      setConversations(convList);
    }

    let nextMessages =
      histSettled.status === 'fulfilled' ? histSettled.value?.messages || [] : null;

    // If active thread has no messages yet (e.g., returned after navigating/reopening with non-'default' thread),
    // automatically restore the most recent saved conversation in this session.
    if (
      (!nextMessages || nextMessages.length === 0) &&
      convList &&
      convList.length > 0 &&
      targetConvId === 'default'
    ) {
      const latestCid = convList[0].conversation_id;
      try {
        const latestHist = await api.getAssistantHistory(latestCid);
        nextMessages = latestHist?.messages || [];
        setStoredActiveConversation(activeSessionId, latestCid);
        setConversationId(latestCid);
      } catch {
        // Keep current view if history lookup fails transiently
      }
    }

    if (nextMessages !== null && !isSendingRef.current) {
      setMessages(nextMessages);
    } else if (histSettled.status === 'rejected' && !isSendingRef.current) {
      setError((prev) => prev || 'Unable to load conversation history.');
    }
  }, [activeSessionId, conversationId, refreshConversationsList]);

  useEffect(() => {
    if (!sessionLoading && activeSessionId) {
      loadConversationState();
    }
  }, [loadConversationState, refreshTick, sessionLoading, activeSessionId]);

  const handleScroll = () => {
    const el = scrollPaneRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 80;
    stickToBottomRef.current = isNearBottom;
    setShowJumpLatest(!isNearBottom && messages.length > 0);
  };

  useEffect(() => {
    if (stickToBottomRef.current && messages.length > 0 && threadEndRef.current?.scrollIntoView) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading]);

  const scrollToLatest = () => {
    stickToBottomRef.current = true;
    setShowJumpLatest(false);
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  const sendQuestion = async (text, { regenerate = false } = {}) => {
    const q = text.trim();
    if (!q || loading) return;
    setError('');
    setLastQuestion(q);
    setInsightsOpen(false);
    setShowPromptsBar(false);
    stickToBottomRef.current = true;

    const tempUserId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (regenerate) {
      setMessages((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].role === 'assistant') {
          return prev.slice(0, -1);
        }
        return prev;
      });
    } else {
      setMessages((prev) => [...prev, { id: tempUserId, role: 'user', text: q }]);
      setQuestion('');
    }
    setLoading(true);
    isSendingRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await api.queryAssistant(
        {
          question: q,
          facility_id: localFacility === 'all' ? null : localFacility,
          conversation_id: conversationId,
          language,
          regenerate,
        },
        controller.signal
      );
      const savedAsstId = res?.message_id || `a-${Date.now()}`;
      const savedUserId = res?.user_message_id || tempUserId;
      explicitNewConvIdRef.current = '';
      if (activeSessionId && res?.user_message_id) {
        setStoredActiveConversation(activeSessionId, res.conversation_id || conversationId);
      }
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === tempUserId ? { ...m, id: savedUserId } : m));
        if (next.some((m) => m.id === savedAsstId)) {
          return next;
        }
        return [...next, { id: savedAsstId, role: 'assistant', payload: res }];
      });
      refreshConversationsList();
      api
        .getAssistantInsights(localFacility)
        .then(setInsights)
        .catch(() => {});
    } catch (err) {
      if (err.name === 'AbortError') {
        setError('Generation stopped.');
      } else {
        setError(err.message || 'Unable to reach AI intelligence service.');
      }
    } finally {
      abortRef.current = null;
      isSendingRef.current = false;
      setLoading(false);
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setLoading(false);
    }
  };

  const handleNewConversation = async () => {
    if (abortRef.current) abortRef.current.abort();
    const nextId = `conv-${Date.now().toString(36)}`;
    explicitNewConvIdRef.current = nextId;
    clearStoredActiveConversation(activeSessionId);
    setConversationId(nextId);
    setMessages([]);
    setError('');
    setLastQuestion('');
    setInsightsOpen(false);
    setShowPromptsBar(false);
    setEditingConvId(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
  };

  const handleSelectConversation = async (cid) => {
    if (abortRef.current) abortRef.current.abort();
    explicitNewConvIdRef.current = '';
    setStoredActiveConversation(activeSessionId, cid);
    setConversationId(cid);
    setError('');
    setEditingConvId(null);
    stickToBottomRef.current = true;
    try {
      const histRes = await api.getAssistantHistory(cid);
      setMessages(histRes?.messages || []);
    } catch {
      setError('Unable to load selected conversation history.');
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
  };

  const handleStartRename = (e, conv) => {
    e.stopPropagation();
    setEditingConvId(conv.conversation_id);
    setEditingTitle(conv.title);
  };

  const handleSaveRename = async (e, cid) => {
    e.preventDefault();
    e.stopPropagation();
    const clean = editingTitle.trim();
    if (!clean) return;
    try {
      await api.renameAssistantConversation(cid, clean);
      setConversations((prev) =>
        prev.map((c) => (c.conversation_id === cid ? { ...c, title: clean } : c))
      );
      setEditingConvId(null);
    } catch {
      // Preserve current edit state if network fails
    }
  };

  const handleDeleteConversation = async (e, cid) => {
    e.stopPropagation();
    try {
      await api.deleteAssistantConversation(cid);
      const remaining = conversations.filter((c) => c.conversation_id !== cid);
      setConversations(remaining);
      if (cid === conversationId) {
        if (remaining.length > 0) {
          handleSelectConversation(remaining[0].conversation_id);
        } else {
          handleNewConversation();
        }
      }
    } catch {
      // Ignore transient delete errors cleanly
    }
  };

  const handleCopy = async (id, payload) => {
    const lines = [
      payload.heading,
      payload.direct_answer || payload.summary,
      payload.recommended_action ? `Recommended Action: ${payload.recommended_action}` : '',
      payload.cost_summary_inr ? `Cost Summary: ${payload.cost_summary_inr}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard API fallback ignored cleanly
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendQuestion(question);
  };

  const findPrecedingUserQuestion = (index) => {
    for (let i = index - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user' && messages[i]?.text) {
        return messages[i].text;
      }
    }
    return lastQuestion;
  };

  const activeScenarioType = session?.active_scenario?.scenario_type;
  const alerts = insights?.alerts || [];
  const suggested = insights?.suggested_questions || [];

  return (
    <div className="relative flex h-[calc(100vh-88px)] min-h-[520px] w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
      {/* Collapsible Conversation History Rail */}
      {historyOpen && (
        <aside
          aria-label="Conversation history"
          className="absolute inset-y-0 left-0 z-20 flex w-64 shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F8FAFC] shadow-lg lg:static lg:shadow-none"
        >
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-3 py-2.5">
            <span className="text-xs font-semibold text-[#0F172A]">Conversations</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewConversation}
                aria-label="New chat conversation"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#0D9488] hover:text-[#0F766E]"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close conversation history"
                className="rounded-md p-1 text-[#475569] hover:bg-slate-200/60 lg:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="panel-scroll flex-1 space-y-1 overflow-y-auto p-2">
            {conversations.length === 0 ? (
              <p className="px-2 py-4 text-[11px] text-[#475569]">
                Your session conversations will appear here for easy switching, renaming, or
                cleanup.
              </p>
            ) : (
              conversations.map((conv) => {
                const isActive = conv.conversation_id === conversationId;
                const isEditing = editingConvId === conv.conversation_id;
                return (
                  <div
                    key={conv.conversation_id}
                    className={`group rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      isActive
                        ? 'bg-teal-50/90 text-[#0F766E] ring-1 ring-[#0D9488]/25'
                        : 'text-[#0F172A] hover:bg-slate-200/50'
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSaveRename(e, conv.conversation_id)}
                        className="flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          aria-label="Conversation title"
                          autoFocus
                          className="h-7 min-w-0 flex-1 rounded border border-[#0D9488] bg-white px-2 text-xs text-[#0F172A] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save conversation name"
                          className="rounded p-1 text-[#047857] hover:bg-emerald-100"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingConvId(null)}
                          aria-label="Cancel rename"
                          className="rounded p-1 text-[#475569] hover:bg-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSelectConversation(conv.conversation_id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate font-medium">{conv.title}</p>
                          <p className="mt-0.5 truncate text-[10px] text-[#475569]">
                            {Math.max(1, Math.floor(conv.message_count / 2))} turn
                            {Math.floor(conv.message_count / 2) === 1 ? '' : 's'}
                          </p>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => handleStartRename(e, conv)}
                            aria-label={`Rename conversation ${conv.title}`}
                            className="rounded p-1 text-[#475569] hover:bg-white hover:text-[#0F172A]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteConversation(e, conv.conversation_id)}
                            aria-label={`Delete conversation ${conv.title}`}
                            className="rounded p-1 text-[#475569] hover:bg-red-50 hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Primary Chat Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {/* Clean Minimal Chat Control Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              aria-label="Toggle conversation history"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              <span className="hidden sm:inline">History</span>
              {conversations.length > 0 && (
                <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] tabular-nums text-[#475569]">
                  {conversations.length}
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
            {alerts.length > 0 && (
              <button
                type="button"
                aria-expanded={insightsOpen}
                onClick={() => setInsightsOpen((o) => !o)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F766E] transition-colors hover:bg-teal-50/50"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Live Proactive Supply Insights</span>
                <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#0F766E]">
                  {alerts.length}
                </span>
              </button>
            )}

            <label htmlFor="ai-facility-filter" className="sr-only">
              Assistant facility scope
            </label>
            <select
              id="ai-facility-filter"
              value={localFacility}
              onChange={(e) => setLocalFacility(e.target.value)}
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
              onChange={(e) => setLanguage(e.target.value)}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-2 text-xs text-[#0F172A]"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (Gemini)</option>
              <option value="ta">Tamil (Gemini)</option>
            </select>

            <Button variant="secondary" size="sm" onClick={handleNewConversation}>
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">New Conversation</span>
            </Button>
          </div>
        </header>

        {/* Expandable Proactive Insights Tray (Collapsed by default to maximize chat space) */}
        {insightsOpen && alerts.length > 0 && (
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
                      onClick={() => sendQuestion(al.ask_prompt)}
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
        )}

        {/* Single Clean Scrollable Conversation Stream */}
        <div
          ref={scrollPaneRef}
          onScroll={handleScroll}
          className="panel-scroll relative flex-1 overflow-y-auto overflow-x-hidden"
        >
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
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

                {/* 4 Compact Welcome Suggested Question Cards */}
                <div className="mt-6 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
                  {WELCOME_CARDS.map((card) => {
                    const CardIcon = card.Icon;
                    return (
                      <button
                        key={card.title}
                        type="button"
                        disabled={loading}
                        onClick={() => sendQuestion(card.prompt)}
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
                          <p className="mt-0.5 text-[11px] leading-snug text-[#475569]">
                            {card.subtitle}
                          </p>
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
                          onClick={() => sendQuestion(q)}
                          className="rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {messages.map((msg, idx) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-[#101827] px-4 py-2.5 text-xs leading-relaxed text-white shadow-xs sm:text-[13px]">
                        {msg.text}
                      </div>
                    </div>
                  ) : (
                    <article key={msg.id} className="flex items-start gap-3">
                      <AssistantAvatar />
                      <div className="min-w-0 flex-1 space-y-3 pt-0.5">
                        {/* Subtle Source Provenance + Optional Risk Tag */}
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const meta = getSourceBadgeMeta(msg.payload);
                            return (
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.pillCls}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`}
                                  aria-hidden="true"
                                />
                                <span>{meta.label}</span>
                              </span>
                            );
                          })()}
                          {msg.payload.risk_summary && msg.payload.response_mode !== 'concise' && (
                            <span className="text-[11px] font-medium text-[#0F766E]">
                              {msg.payload.risk_summary}
                            </span>
                          )}
                        </div>

                        {msg.payload.fallback_reason && !msg.payload.is_gemini && (
                          <p className="text-[11px] text-[#475569]">
                            {msg.payload.fallback_reason}
                          </p>
                        )}
                        {msg.payload.language_note && (
                          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-[#B45309]">
                            {msg.payload.language_note}
                          </p>
                        )}

                        {/* Short Conversational Summary First */}
                        <div className="space-y-1.5">
                          {msg.payload.heading && msg.payload.response_mode !== 'concise' && (
                            <h2 className="text-sm font-semibold text-[#0F172A]">
                              {msg.payload.heading}
                            </h2>
                          )}
                          <p className="text-[13px] leading-relaxed text-[#0F172A]">
                            {msg.payload.direct_answer || msg.payload.summary}
                          </p>
                        </div>

                        {/* SKU / Financial Breakdown Strip (Rendered only when relevant to specific facility/cost) */}
                        {msg.payload.response_mode !== 'concise' &&
                          msg.payload.response_mode !== 'guardrail' &&
                          (msg.payload.medicine_facility !== 'Network-wide' ||
                            Boolean(msg.payload.cost_summary_inr)) && (
                            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] sm:grid-cols-4">
                              <div>
                                <p className="text-[#475569]">Scope</p>
                                <p className="mt-0.5 font-semibold text-[#0F172A]">
                                  {msg.payload.medicine_facility}
                                </p>
                              </div>
                              <div>
                                <p className="text-[#475569]">Usable Stock</p>
                                <p className="mt-0.5 font-semibold text-[#0F172A]">
                                  {msg.payload.current_stock}
                                </p>
                              </div>
                              <div>
                                <p className="text-[#475569]">Demand / ETA</p>
                                <p className="mt-0.5 font-semibold text-[#0F172A]">
                                  {msg.payload.predicted_daily_demand}
                                </p>
                              </div>
                              <div>
                                <p className="text-[#475569]">Coverage / Cost</p>
                                <p className="mt-0.5 font-semibold text-[#0F766E]">
                                  {msg.payload.cost_summary_inr ||
                                    msg.payload.estimated_stockout_time}
                                </p>
                              </div>
                            </div>
                          )}

                        {/* Redistribution Route & Before/After Impact */}
                        {msg.payload.before_after && (
                          <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#0F172A]">
                                Before vs. After Transfer Impact (
                                {msg.payload.before_after.medicine})
                              </span>
                              <span className="font-medium text-[#0F766E]">
                                Transit {msg.payload.before_after.eta_hours}h ·{' '}
                                {msg.payload.before_after.transport_cost_inr}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div className="rounded-md border border-[#E2E8F0] bg-white p-2.5">
                                <p className="font-semibold text-[#0F172A]">
                                  Donor: {msg.payload.before_after.donor_name}
                                </p>
                                <p className="mt-1 text-[#475569]">
                                  Stock: <strong>{msg.payload.before_after.donor_before}</strong> →{' '}
                                  <strong>{msg.payload.before_after.donor_after}</strong>{' '}
                                  {msg.payload.before_after.unit}
                                </p>
                                <p className="text-[11px] text-[#047857]">
                                  Safety floor preserved (min{' '}
                                  {msg.payload.before_after.donor_safety_stock})
                                </p>
                              </div>
                              <div className="rounded-md border border-emerald-200 bg-emerald-50/40 p-2.5">
                                <p className="font-semibold text-[#0F172A]">
                                  Recipient: {msg.payload.before_after.recipient_name}
                                </p>
                                <p className="mt-1 text-[#475569]">
                                  Stock:{' '}
                                  <strong>{msg.payload.before_after.recipient_before}</strong> →{' '}
                                  <strong className="text-[#047857]">
                                    {msg.payload.before_after.recipient_after}{' '}
                                    {msg.payload.before_after.unit}
                                  </strong>
                                </p>
                                <p className="text-[11px] font-medium text-[#047857]">
                                  Coverage: {msg.payload.before_after.coverage_before_days ?? 'N/A'}
                                  d → {msg.payload.before_after.coverage_after_days ?? 'N/A'}d ·{' '}
                                  {Math.round(msg.payload.before_after.shortage_reduction)}{' '}
                                  {msg.payload.before_after.unit} relieved
                                </p>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Compact Responsive Data Table */}
                        {msg.payload.table?.length > 0 && (
                          <div className="rounded-lg border border-[#E2E8F0] bg-white">
                            <table className="w-full table-fixed text-left text-[11px]">
                              <thead>
                                <tr className="border-b border-[#E2E8F0] bg-slate-50/80 text-[#475569]">
                                  {Object.keys(msg.payload.table[0]).map((col) => (
                                    <th key={col} className="px-2.5 py-1.5 font-semibold">
                                      {col}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E2E8F0]">
                                {msg.payload.table.map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {Object.values(row).map((val, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className="break-words px-2.5 py-1.5 text-[#0F172A]"
                                      >
                                        {String(val)}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Lightweight Inline Chart */}
                        {msg.payload.chart?.data?.length > 0 && (
                          <div className="min-w-0 rounded-lg border border-[#E2E8F0] bg-white p-3">
                            <p className="mb-2 text-xs font-semibold text-[#0F172A]">
                              {msg.payload.chart.title}
                            </p>
                            <div className="h-44 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                {msg.payload.chart.type === 'bar' ? (
                                  <BarChart data={msg.payload.chart.data}>
                                    <CartesianGrid
                                      strokeDasharray="3 3"
                                      stroke="#E2E8F0"
                                      vertical={false}
                                    />
                                    <XAxis
                                      dataKey="label"
                                      tick={{ fontSize: 10, fill: '#475569' }}
                                    />
                                    <YAxis tick={{ fontSize: 10, fill: '#475569' }} width={38} />
                                    <Tooltip
                                      contentStyle={{ fontSize: '11px', borderRadius: '6px' }}
                                    />
                                    <Bar
                                      dataKey="value"
                                      name={msg.payload.chart.unit || 'Value'}
                                      fill="#0F766E"
                                      isAnimationActive={false}
                                      radius={[4, 4, 0, 0]}
                                    />
                                  </BarChart>
                                ) : (
                                  <LineChart data={msg.payload.chart.data}>
                                    <CartesianGrid
                                      strokeDasharray="3 3"
                                      stroke="#E2E8F0"
                                      vertical={false}
                                    />
                                    <XAxis
                                      dataKey="date"
                                      tick={{ fontSize: 10, fill: '#475569' }}
                                      tickFormatter={(v) => String(v).slice(5)}
                                    />
                                    <YAxis tick={{ fontSize: 10, fill: '#475569' }} width={36} />
                                    <Tooltip
                                      contentStyle={{ fontSize: '11px', borderRadius: '6px' }}
                                    />
                                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                                    <Line
                                      type="monotone"
                                      dataKey="historical"
                                      name="Historical"
                                      stroke="#0D9488"
                                      strokeWidth={2}
                                      dot={false}
                                      isAnimationActive={false}
                                    />
                                    <Line
                                      type="monotone"
                                      dataKey="forecast"
                                      name="Forecast"
                                      stroke="#2563EB"
                                      strokeWidth={2}
                                      strokeDasharray="4 4"
                                      dot={false}
                                      isAnimationActive={false}
                                    />
                                  </LineChart>
                                )}
                              </ResponsiveContainer>
                            </div>
                          </div>
                        )}

                        {/* Recommended Action Callout */}
                        {msg.payload.recommended_action && (
                          <div className="rounded-lg border-l-2 border-l-[#0D9488] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]">
                            <span className="font-semibold text-[#0F766E]">Recommended next: </span>
                            <span className="text-[#334155]">{msg.payload.recommended_action}</span>
                          </div>
                        )}

                        {/* Expandable Details, Safety Checks, Formula & Database Sources */}
                        {(msg.payload.methodology ||
                          msg.payload.before_after?.checks?.length > 0 ||
                          msg.payload.data_references?.length > 0) && (
                          <div className="text-[11px]">
                            <button
                              type="button"
                              aria-expanded={Boolean(openDetails[msg.id])}
                              onClick={() =>
                                setOpenDetails((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                              }
                              className="inline-flex items-center gap-1 font-medium text-[#475569] hover:text-[#0F172A]"
                            >
                              {openDetails[msg.id] ? (
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>Details, Calculations &amp; Sources</span>
                            </button>

                            {openDetails[msg.id] && (
                              <div className="mt-2 space-y-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] text-[#475569]">
                                {msg.payload.methodology && (
                                  <dl className="space-y-1">
                                    {Object.entries(msg.payload.methodology).map(([k, v]) => (
                                      <div key={k}>
                                        <dt className="inline font-semibold capitalize text-[#0F172A]">
                                          {k.replace(/_/g, ' ')}:{' '}
                                        </dt>
                                        <dd className="inline">{String(v)}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                )}
                                {msg.payload.before_after?.checks?.length > 0 && (
                                  <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                                    {msg.payload.before_after.checks.map((c) => (
                                      <li key={c.rule} className="flex items-start gap-1.5">
                                        <CheckCircle2
                                          className="mt-0.5 h-3 w-3 shrink-0 text-[#047857]"
                                          aria-hidden="true"
                                        />
                                        <span>
                                          <strong className="text-[#0F172A]">{c.label}:</strong>{' '}
                                          {c.detail}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {msg.payload.data_references?.length > 0 && (
                                  <p className="text-[10px] text-[#475569]">
                                    Sources: {msg.payload.data_references.join(' · ')}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Context-Aware Navigation Links & Turn Utility Controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {msg.payload.action_links?.map((lnk) => (
                              <Link
                                key={lnk.to + lnk.label}
                                to={lnk.to}
                                className="inline-flex items-center gap-1 rounded-md border border-[#0F766E]/30 bg-teal-50/40 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-teal-50"
                              >
                                <span>{lnk.label}</span>
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            ))}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.payload)}
                              aria-label="Copy response"
                              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#475569] transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[#047857]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() =>
                                sendQuestion(findPrecedingUserQuestion(idx), { regenerate: true })
                              }
                              aria-label="Regenerate response"
                              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#475569] transition-colors hover:bg-slate-100 hover:text-[#0F172A] disabled:opacity-40"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Regenerate</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                )}

                {loading && (
                  <div className="flex items-start gap-3">
                    <AssistantAvatar />
                    <div
                      role="status"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569]"
                    >
                      <span
                        className="h-2 w-2 animate-pulse rounded-full bg-[#0D9488]"
                        aria-hidden="true"
                      />
                      <span>
                        Querying live inventory tools &amp; synthesizing grounded insight...
                      </span>
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#B91C1C]"
                  >
                    <span>{error}</span>
                    {lastQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => sendQuestion(lastQuestion)}
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Retry
                      </Button>
                    )}
                  </div>
                )}
                <div ref={threadEndRef} />
              </div>
            )}
          </div>

          {showJumpLatest && (
            <button
              type="button"
              onClick={scrollToLatest}
              aria-label="Jump to latest message"
              className="sticky bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-[11px] font-medium text-[#0F172A] shadow-md hover:border-[#0D9488]"
            >
              <ArrowDown className="h-3 w-3 text-[#0F766E]" />
              <span>Latest</span>
            </button>
          )}
        </div>

        {/* Anchored Bottom Input Composer & Compact Suggestions Bar */}
        <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-4 py-3 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-2">
            {messages.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPromptsBar((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#475569] hover:border-[#0D9488] hover:text-[#0F766E]"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>{showPromptsBar ? 'Hide suggestions' : 'Suggestions'}</span>
                </button>
                {showPromptsBar &&
                  (suggested.length > 0
                    ? suggested.slice(0, 4)
                    : WELCOME_CARDS.map((c) => c.prompt)
                  ).map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={loading}
                      onClick={() => sendQuestion(q)}
                      className="rounded-full border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[11px] text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 shadow-xs transition-colors focus-within:border-[#0D9488] focus-within:ring-1 focus-within:ring-[#0D9488]"
            >
              <label htmlFor="assistant-input" className="sr-only">
                Ask a supply-chain question
              </label>
              <input
                id="assistant-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask PharmIQ about shortages, near-expiry FEFO batches, transfers, or INR procurement..."
                className="h-9 min-w-0 flex-1 bg-transparent text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none sm:text-[13px]"
              />
              {question && !loading && (
                <button
                  type="button"
                  onClick={() => setQuestion('')}
                  aria-label="Clear question"
                  className="rounded-md p-1 text-[#475569] hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {loading ? (
                <Button type="button" variant="secondary" size="sm" onClick={handleStop}>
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
      </div>
    </div>
  );
}
