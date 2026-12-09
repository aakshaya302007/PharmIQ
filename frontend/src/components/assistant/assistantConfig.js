import { AlertTriangle, ArrowRight, CalendarClock, ShoppingCart } from 'lucide-react';

export const WELCOME_CARDS = [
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

/**
 * Returns provenance pill styling and label for Gemini vs fallback assistant answers.
 */
export function getSourceBadgeMeta(payload) {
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

/**
 * Formats an assistant payload into clipboard-friendly plain text.
 */
export function formatAssistantCopyText(payload) {
  return [
    payload.heading,
    payload.direct_answer || payload.summary,
    payload.recommended_action ? `Recommended Action: ${payload.recommended_action}` : '',
    payload.cost_summary_inr ? `Cost Summary: ${payload.cost_summary_inr}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Finds the nearest preceding user prompt for an assistant message when regenerating.
 */
export function findPrecedingUserQuestion(messages, index, fallbackQuestion) {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user' && messages[i]?.text) {
      return messages[i].text;
    }
  }
  return fallbackQuestion;
}

/**
 * Updates the optimistic user message ID and appends the saved assistant response without duplicates.
 */
export function mergeAssistantReply(prevMessages, tempUserId, reply) {
  const savedAsstId = reply?.message_id || `a-${Date.now()}`;
  const savedUserId = reply?.user_message_id || tempUserId;
  const updated = prevMessages.map((m) => (m.id === tempUserId ? { ...m, id: savedUserId } : m));
  if (updated.some((m) => m.id === savedAsstId)) {
    return updated;
  }
  return [...updated, { id: savedAsstId, role: 'assistant', payload: reply }];
}

/**
 * Strips the trailing assistant reply when regenerating a response.
 */
export function dropTrailingAssistantReply(prevMessages) {
  if (prevMessages.length > 0 && prevMessages[prevMessages.length - 1].role === 'assistant') {
    return prevMessages.slice(0, -1);
  }
  return prevMessages;
}

/**
 * Loads active conversation history and restores the most recent session thread when needed.
 */
export async function fetchConversationAndRestore({
  api,
  activeSessionId,
  targetConvId,
  setStoredActiveConversation,
}) {
  const [histSettled, convSettled] = await Promise.allSettled([
    api.getAssistantHistory(targetConvId),
    api.getAssistantConversations(),
  ]);

  const convList = convSettled.status === 'fulfilled' ? convSettled.value?.conversations || [] : null;
  let nextMessages = histSettled.status === 'fulfilled' ? histSettled.value?.messages || [] : null;
  let restoredConvId = null;

  const canRestore =
    (!nextMessages || nextMessages.length === 0) && convList?.length > 0 && targetConvId === 'default';

  if (canRestore) {
    const latestCid = convList[0].conversation_id;
    try {
      const latestHist = await api.getAssistantHistory(latestCid);
      nextMessages = latestHist?.messages || [];
      setStoredActiveConversation(activeSessionId, latestCid);
      restoredConvId = latestCid;
    } catch {
      // Keep current view if history lookup fails transiently
    }
  }

  return {
    convList,
    nextMessages,
    restoredConvId,
    historyFailed: histSettled.status === 'rejected',
  };
}
