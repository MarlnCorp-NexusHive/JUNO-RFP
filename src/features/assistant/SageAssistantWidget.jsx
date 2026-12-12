import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiSend, FiThumbsDown, FiThumbsUp, FiTrash2, FiX, FiZap } from "react-icons/fi";
import { useLocation } from "react-router-dom";
import { useLocalization } from "../../hooks/useLocalization";
import { GRANARY_CARD, GRANARY_INPUT } from "../../styles/granarySurfaces.js";
import { accountScope } from "../../services/entitlements.js";
import { askSageAssistant, spokenNameFromSession } from "./sageAssistantApi.js";

const PROMPTS = [
  "How do I find a grant and start a pursuit?",
  "Where do color-team reviews happen?",
  "What work is open in this workspace?",
];

function storageKey() {
  return `juno_sage_assistant_${accountScope() || "demo"}`;
}

function loadThread() {
  try {
    const raw = sessionStorage.getItem(storageKey());
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function SageAssistantWidget() {
  const { isRTLMode, isArabic } = useLocalization();
  const isAr = Boolean(isArabic || isRTLMode);
  const location = useLocation();
  const name = useMemo(() => spokenNameFromSession(), []);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [messages, setMessages] = useState(loadThread);
  const endRef = useRef(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey(), JSON.stringify(messages.slice(-30)));
    } catch {
      /* ignore */
    }
  }, [messages]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, open, busy]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const send = async (text) => {
    const question = String(text || "").trim();
    if (!question || busy) return;
    const history = messages
      .filter((item) => item.role === "user" || item.role === "assistant")
      .map((item) => ({ role: item.role, content: item.content }));
    setDraft("");
    setError("");
    setBusy(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", content: question }]);
    try {
      const result = await askSageAssistant({ question, route: location.pathname, history });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: result?.answer || `${name}, I could not finish that answer. Try again.`,
          vote: "",
        },
      ]);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Sage Assistant could not answer just now.");
    } finally {
      setBusy(false);
    }
  };

  const vote = (id, value) => {
    setMessages((prev) => prev.map((item) => (item.id === id ? { ...item, vote: item.vote === value ? "" : value } : item)));
  };

  const side = isRTLMode ? "left-5" : "right-5";

  return (
    <div className={`fixed bottom-[10.75rem] ${side} z-[47] flex flex-col items-end gap-3`}>
      {open ? (
        <section
          role="dialog"
          aria-label={isAr ? "مساعد Sage" : "Sage Assistant"}
          className={`${GRANARY_CARD} flex max-h-[min(74vh,34rem)] w-[min(100vw-2rem,22.5rem)] flex-col overflow-hidden shadow-lg dark:shadow-black/40`}
        >
          <header className="flex items-center justify-between gap-2 border-b border-[#D8E0EA] px-3 py-2.5 dark:border-[#2A3548]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3D4F66] text-white dark:bg-[#8FA3B8] dark:text-[#0B1017]">
                <FiZap className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{isAr ? "مساعد Sage" : "Sage Assistant"}</p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? `مرحباً ${name}. اسأل عن أي شيء في JUNO.` : `Hi ${name}. Ask anything about JUNO.`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              {messages.length ? (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError("");
                  }}
                  title={isAr ? "محادثة جديدة" : "New conversation"}
                  aria-label={isAr ? "محادثة جديدة" : "New conversation"}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <FiTrash2 className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={isAr ? "إغلاق مساعد Sage" : "Close Sage Assistant"}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FiX className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </header>

          <div className="min-h-[16rem] flex-1 space-y-3 overflow-y-auto bg-[#F7F9FB] px-3 py-3 dark:bg-[#0B1017]">
            {messages.length === 0 ? (
              <div className="space-y-2.5">
                <p className="px-0.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
                  {isAr
                    ? `${name}، يمكنني شرح الميزات والتنقل وبيانات مساحة العمل هذه.`
                    : `${name}, I can explain features, show you where to go, and answer from the work in this workspace.`}
                </p>
                <div className="space-y-1.5">
                  {PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void send(prompt)}
                      className="w-full rounded-[8px] border border-[#D8E0EA] bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition hover:border-[#3D4F66]/40 hover:bg-[#F0F3F7] dark:border-[#2A3548] dark:bg-[#151D2A] dark:text-slate-100 dark:hover:bg-[#1B2533]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((item) => (
                <div key={item.id} className={item.role === "user" ? "flex justify-end" : "flex items-start gap-2"}>
                  {item.role === "assistant" ? (
                    <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#3D4F66] text-white dark:bg-[#8FA3B8] dark:text-[#0B1017]">
                      <FiZap className="h-3 w-3" aria-hidden />
                    </span>
                  ) : null}
                  <div
                    className={
                      item.role === "user"
                        ? "max-w-[85%] rounded-[10px] rounded-br-sm bg-[#3D4F66] px-3 py-2 text-xs leading-5 text-white dark:bg-[#8FA3B8] dark:text-[#0B1017]"
                        : "max-w-[88%] rounded-[10px] rounded-bl-sm border border-[#D8E0EA] bg-white px-3 py-2 text-xs leading-5 text-slate-800 dark:border-[#2A3548] dark:bg-[#151D2A] dark:text-slate-100"
                    }
                  >
                    <p className="whitespace-pre-wrap">{item.content}</p>
                    {item.role === "assistant" ? (
                      <div className="mt-2 flex items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={item.vote === "up"}
                          aria-label="Helpful"
                          onClick={() => vote(item.id, "up")}
                          className={`rounded-md p-1 ${item.vote === "up" ? "bg-[#3D4F66] text-white dark:bg-[#8FA3B8] dark:text-[#0B1017]" : "text-slate-400 hover:bg-[#F0F3F7] hover:text-slate-700 dark:hover:bg-[#2A3548]"}`}
                        >
                          <FiThumbsUp className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-pressed={item.vote === "down"}
                          aria-label="Not helpful"
                          onClick={() => vote(item.id, "down")}
                          className={`rounded-md p-1 ${item.vote === "down" ? "bg-[#3D4F66] text-white dark:bg-[#8FA3B8] dark:text-[#0B1017]" : "text-slate-400 hover:bg-[#F0F3F7] hover:text-slate-700 dark:hover:bg-[#2A3548]"}`}
                        >
                          <FiThumbsDown className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            {busy ? (
              <p className="px-8 text-[11px] text-slate-500 dark:text-slate-400">{name}, I’m checking the workspace…</p>
            ) : null}
            {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-end gap-2 border-t border-[#D8E0EA] bg-white p-2.5 dark:border-[#2A3548] dark:bg-[#151D2A]"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <label className="sr-only" htmlFor="sage-assistant-input">
              Ask Sage Assistant
            </label>
            <textarea
              id="sage-assistant-input"
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              placeholder={isAr ? "اسأل عن ميزة أو مهمة…" : "Ask about a feature or a task…"}
              className={`${GRANARY_INPUT} min-h-[2.5rem] resize-none py-2 text-xs`}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              aria-label="Send"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#3D4F66] text-white transition hover:bg-[#2C3B4F] disabled:opacity-40 dark:bg-[#8FA3B8] dark:text-[#0B1017] dark:hover:bg-[#B8C5D6]"
            >
              <FiSend className="h-4 w-4" aria-hidden />
            </button>
          </form>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={isAr ? "فتح مساعد Sage" : "Open Sage Assistant"}
        title="Sage Assistant"
        className="relative inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#3D4F66] text-white shadow-lg transition hover:scale-105 hover:bg-[#2A3548] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3D4F66] dark:bg-[#8FA3B8] dark:text-[#0B1017] dark:hover:bg-[#B8C5D6]"
      >
        <FiZap className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}
