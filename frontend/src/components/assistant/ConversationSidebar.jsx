import React from 'react';
import { Check, MessageSquarePlus, Pencil, Trash2, X } from 'lucide-react';

function ConversationItem({
  conv,
  isActive,
  isEditing,
  editingTitle,
  onEditingTitleChange,
  onSelect,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onDelete,
}) {
  const turnCount = Math.max(1, Math.floor(conv.message_count / 2));
  const turnLabel = `${turnCount} turn${Math.floor(conv.message_count / 2) === 1 ? '' : 's'}`;

  return (
    <div
      className={`group rounded-lg px-2.5 py-2 text-xs transition-colors ${
        isActive
          ? 'bg-teal-50/90 text-[#0F766E] ring-1 ring-[#0D9488]/25'
          : 'text-[#0F172A] hover:bg-slate-200/50'
      }`}
    >
      {isEditing ? (
        <form onSubmit={(e) => onSaveRename(e, conv.conversation_id)} className="flex items-center gap-1">
          <input
            type="text"
            value={editingTitle}
            onChange={(e) => onEditingTitleChange(e.target.value)}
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
            onClick={onCancelRename}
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
            onClick={() => onSelect(conv.conversation_id)}
            className="min-w-0 flex-1 text-left"
          >
            <p className="truncate font-medium">{conv.title}</p>
            <p className="mt-0.5 truncate text-[10px] text-[#475569]">{turnLabel}</p>
          </button>
          <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={(e) => onStartRename(e, conv)}
              aria-label={`Rename conversation ${conv.title}`}
              className="rounded p-1 text-[#475569] hover:bg-white hover:text-[#0F172A]"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => onDelete(e, conv.conversation_id)}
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
}

/**
 * Collapsible left conversation history drawer within the AI Assistant workspace.
 */
export function ConversationSidebar({
  conversations,
  conversationId,
  editingConvId,
  editingTitle,
  onEditingTitleChange,
  onNewConversation,
  onCloseMobile,
  onSelectConversation,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onDeleteConversation,
}) {
  return (
    <aside
      aria-label="Conversation history"
      className="absolute inset-y-0 left-0 z-20 flex w-64 shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F8FAFC] shadow-lg lg:static lg:shadow-none"
    >
      <div className="flex items-center justify-between border-b border-[#E2E8F0] px-3 py-2.5">
        <span className="text-xs font-semibold text-[#0F172A]">Conversations</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNewConversation}
            aria-label="New chat conversation"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#0D9488] hover:text-[#0F766E]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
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
            Your session conversations will appear here for easy switching, renaming, or cleanup.
          </p>
        ) : (
          conversations.map((conv) => (
            <ConversationItem
              key={conv.conversation_id}
              conv={conv}
              isActive={conv.conversation_id === conversationId}
              isEditing={editingConvId === conv.conversation_id}
              editingTitle={editingTitle}
              onEditingTitleChange={onEditingTitleChange}
              onSelect={onSelectConversation}
              onStartRename={onStartRename}
              onSaveRename={onSaveRename}
              onCancelRename={onCancelRename}
              onDelete={onDeleteConversation}
            />
          ))
        )}
      </div>
    </aside>
  );
}
