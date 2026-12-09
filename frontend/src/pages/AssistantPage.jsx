import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, RotateCcw } from 'lucide-react';
import {
  api,
  clearStoredActiveConversation,
  getStoredActiveConversation,
  setStoredActiveConversation,
} from '../services/api';
import { useSession } from '../hooks/useSession';
import { Button } from '../components/ui/Button';
import { AssistantAvatar } from '../components/assistant/AssistantAvatar';
import { AssistantComposer } from '../components/assistant/AssistantComposer';
import { AssistantHeader, ProactiveInsightsTray } from '../components/assistant/AssistantHeader';
import { AssistantMessageCard } from '../components/assistant/AssistantMessageCard';
import { AssistantWelcome } from '../components/assistant/AssistantWelcome';
import { ConversationSidebar } from '../components/assistant/ConversationSidebar';
import {
  dropTrailingAssistantReply,
  fetchConversationAndRestore,
  findPrecedingUserQuestion,
  formatAssistantCopyText,
  mergeAssistantReply,
} from '../components/assistant/assistantConfig';

/**
 * Conversational AI Decision Intelligence workspace backed by Gemini tool-calling and session history.
 */
export function AssistantPage() {
  const { session, facilities, selectedFacility, refreshTick, loading: sessionLoading } = useSession();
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
    if (!activeSessionId || lastSessionIdRef.current === activeSessionId) return;
    lastSessionIdRef.current = activeSessionId;
    explicitNewConvIdRef.current = '';
    setConversationId(getStoredActiveConversation(activeSessionId) || 'default');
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
      .then((res) => {
        if (!cancelled) setInsights(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, localFacility, refreshTick, sessionLoading]);

  const loadConversationState = useCallback(async () => {
    if (!activeSessionId) return;
    const targetConvId = getStoredActiveConversation(activeSessionId) || conversationId || 'default';
    if (explicitNewConvIdRef.current && explicitNewConvIdRef.current === targetConvId) {
      refreshConversationsList();
      return;
    }

    const result = await fetchConversationAndRestore({
      api,
      activeSessionId,
      targetConvId,
      setStoredActiveConversation,
    });

    if (result.convList !== null) setConversations(result.convList);
    if (result.restoredConvId) setConversationId(result.restoredConvId);
    if (isSendingRef.current) return;

    if (result.nextMessages !== null) {
      setMessages(result.nextMessages);
    } else if (result.historyFailed) {
      setError((prev) => prev || 'Unable to load conversation history.');
    }
  }, [activeSessionId, conversationId, refreshConversationsList]);

  useEffect(() => {
    if (!sessionLoading && activeSessionId) loadConversationState();
  }, [loadConversationState, refreshTick, sessionLoading, activeSessionId]);

  const handleScroll = () => {
    const el = scrollPaneRef.current;
    if (!el) return;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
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
      setMessages(dropTrailingAssistantReply);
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
      explicitNewConvIdRef.current = '';
      if (activeSessionId && res?.user_message_id) {
        setStoredActiveConversation(activeSessionId, res.conversation_id || conversationId);
      }
      setMessages((prev) => mergeAssistantReply(prev, tempUserId, res));
      refreshConversationsList();
      api.getAssistantInsights(localFacility).then(setInsights).catch(() => {});
    } catch (err) {
      setError(
        err.name === 'AbortError'
          ? 'Generation stopped.'
          : err.message || 'Unable to reach AI intelligence service.'
      );
    } finally {
      abortRef.current = null;
      isSendingRef.current = false;
      setLoading(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  const handleNewConversation = () => {
    abortRef.current?.abort();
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
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setHistoryOpen(false);
  };

  const handleSelectConversation = async (cid) => {
    abortRef.current?.abort();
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
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setHistoryOpen(false);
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
      if (cid !== conversationId) return;
      if (remaining.length > 0) handleSelectConversation(remaining[0].conversation_id);
      else handleNewConversation();
    } catch {
      // Ignore transient delete errors cleanly
    }
  };

  const handleCopy = async (id, payload) => {
    try {
      await navigator.clipboard.writeText(formatAssistantCopyText(payload));
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard API fallback ignored cleanly
    }
  };

  const alerts = insights?.alerts || [];
  const suggested = insights?.suggested_questions || [];

  return (
    <div className="relative flex h-[calc(100vh-88px)] min-h-[520px] w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
      {historyOpen && (
        <ConversationSidebar
          conversations={conversations}
          conversationId={conversationId}
          editingConvId={editingConvId}
          editingTitle={editingTitle}
          onEditingTitleChange={setEditingTitle}
          onNewConversation={handleNewConversation}
          onCloseMobile={() => setHistoryOpen(false)}
          onSelectConversation={handleSelectConversation}
          onStartRename={handleStartRename}
          onSaveRename={handleSaveRename}
          onCancelRename={() => setEditingConvId(null)}
          onDeleteConversation={handleDeleteConversation}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        <AssistantHeader
          historyOpen={historyOpen}
          onToggleHistory={() => setHistoryOpen((o) => !o)}
          conversationCount={conversations.length}
          activeScenarioType={session?.active_scenario?.scenario_type}
          alertsCount={alerts.length}
          insightsOpen={insightsOpen}
          onToggleInsights={() => setInsightsOpen((o) => !o)}
          localFacility={localFacility}
          onFacilityChange={setLocalFacility}
          facilities={facilities}
          language={language}
          onLanguageChange={setLanguage}
          onNewConversation={handleNewConversation}
        />

        {insightsOpen && <ProactiveInsightsTray alerts={alerts} onAskPrompt={sendQuestion} />}

        <div
          ref={scrollPaneRef}
          onScroll={handleScroll}
          className="panel-scroll relative flex-1 overflow-y-auto overflow-x-hidden"
        >
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
              <AssistantWelcome
                loading={loading}
                suggested={suggested}
                onSelectQuestion={sendQuestion}
              />
            ) : (
              <div className="space-y-6">
                {messages.map((msg, idx) => (
                  <AssistantMessageCard
                    key={msg.id}
                    msg={msg}
                    isDetailsOpen={openDetails[msg.id]}
                    onToggleDetails={() =>
                      setOpenDetails((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                    }
                    copiedId={copiedId}
                    onCopy={handleCopy}
                    loading={loading}
                    onRegenerate={() =>
                      sendQuestion(findPrecedingUserQuestion(messages, idx, lastQuestion), {
                        regenerate: true,
                      })
                    }
                  />
                ))}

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
                      <span>Querying live inventory tools &amp; synthesizing grounded insight...</span>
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
                      <Button size="sm" variant="secondary" onClick={() => sendQuestion(lastQuestion)}>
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

        <AssistantComposer
          hasMessages={messages.length > 0}
          showPromptsBar={showPromptsBar}
          onTogglePromptsBar={() => setShowPromptsBar((s) => !s)}
          suggested={suggested}
          loading={loading}
          question={question}
          onQuestionChange={setQuestion}
          onSelectSuggestion={sendQuestion}
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(question);
          }}
          onStop={handleStop}
        />
      </div>
    </div>
  );
}
