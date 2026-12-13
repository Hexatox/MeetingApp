import { FormEvent, useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import type { ChatMessage } from '../types/meeting';

interface ChatPanelProps {
  messages: ChatMessage[];
  currentUserId: string | null;
  onSend: (text: string) => void;
  onClose: () => void;
}

export function ChatPanel({ messages, currentUserId, onSend, onClose }: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);
  const submit = (event: FormEvent) => { event.preventDefault(); if (!draft.trim()) return; onSend(draft); setDraft(''); };
  return <aside className="chat-panel" aria-label="Meeting chat">
    <div className="panel-header"><div className="chat-heading"><span className="chat-heading-icon"><MessageCircle size={16} /></span><div><h2>Meeting chat</h2><small>{messages.length ? `${messages.length} message${messages.length === 1 ? '' : 's'}` : 'Start the conversation'}</small></div></div><button type="button" className="panel-close-btn" onClick={onClose} aria-label="Close chat"><X size={18} /></button></div>
    <div className="chat-list">{messages.length === 0 && <div className="chat-empty"><MessageCircle size={24} /><strong>No messages yet</strong><span>Share links, notes, or questions with everyone in the meeting.</span></div>}{messages.map((message) => <div className={`chat-message ${message.userId === currentUserId ? 'own' : ''}`} key={message.id}><div className="chat-message-meta"><strong>{message.userId === currentUserId ? 'You' : message.name}</strong><time>{new Date(message.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.text}</p></div>)}<div ref={endRef} /></div>
    <form className="chat-compose" onSubmit={submit}><input value={draft} maxLength={500} onChange={(event) => setDraft(event.target.value)} placeholder="Send a message…" aria-label="Chat message" /><button type="submit" aria-label="Send message" disabled={!draft.trim()}><Send size={16} /></button></form>
  </aside>;
}
