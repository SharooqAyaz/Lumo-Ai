"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; content: string };
type State = {
  now: string; total: number; docs: string[];
  todos: { id: number; text: string; done: number }[];
  reminders: { id: number; text: string; due: string }[];
  expenses: { id: number; amount: number; category: string; note: string }[];
  memories: { id: number; text: string }[];
};
type View = "chat" | "todo" | "reminders" | "expenses" | "memory" | "docs";
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

const EN: Record<string, string> = {
  brand: "Lumo AI", search: "Search", newChat: "New chat", history: "History",
  chat: "Chat", todo: "Todo", reminders: "Reminders", expenses: "Expenses", memory: "Memory", pdfs: "PDFs",
  welcome1: "Hi, I'm Lumo. What can I help with?", welcome2: "today?",
  sub: "Tasks, reminders, expenses and your documents, all in one chat.",
  placeholder: "Ask anything...", send: "Send",
  chipTask: "Add task", chipReminder: "Set reminder", chipExpense: "Log expense", chipPdf: "Ask my PDF",
  statTasks: "Open tasks", statNext: "Next reminder", statSpent: "Spent this month",
  noTodos: "No tasks yet", noReminders: "No reminders", noExpenses: "No expenses yet",
  noMemory: "Nothing saved. Say: 'Remember that I ...'", noPdfs: "No PDFs yet",
  uploadPdf: "Upload PDF", uploaded: "uploaded. Ask me anything about it.",
  connectErr: "Could not connect to the backend.", none: "None",
};

const LANGS = [
  { id: "auto", label: "Auto (detect)", name: "the same language the user writes in", rtl: false },
  { id: "en", label: "English", name: "English", rtl: false },
  { id: "rur", label: "Roman Urdu", name: "Roman Urdu (Urdu written in English letters)", rtl: false },
  { id: "ur", label: "اردو", name: "Urdu (Urdu script)", rtl: true },
  { id: "ar", label: "العربية", name: "Arabic", rtl: true },
  { id: "fa", label: "فارسی", name: "Persian", rtl: true },
  { id: "he", label: "עברית", name: "Hebrew", rtl: true },
  { id: "hi", label: "हिन्दी", name: "Hindi", rtl: false },
  { id: "bn", label: "বাংলা", name: "Bengali", rtl: false },
  { id: "pa", label: "ਪੰਜਾਬੀ", name: "Punjabi", rtl: false },
  { id: "ta", label: "தமிழ்", name: "Tamil", rtl: false },
  { id: "te", label: "తెలుగు", name: "Telugu", rtl: false },
  { id: "tr", label: "Türkçe", name: "Turkish", rtl: false },
  { id: "fr", label: "Français", name: "French", rtl: false },
  { id: "es", label: "Español", name: "Spanish", rtl: false },
  { id: "de", label: "Deutsch", name: "German", rtl: false },
  { id: "it", label: "Italiano", name: "Italian", rtl: false },
  { id: "pt", label: "Português", name: "Portuguese", rtl: false },
  { id: "nl", label: "Nederlands", name: "Dutch", rtl: false },
  { id: "pl", label: "Polski", name: "Polish", rtl: false },
  { id: "ru", label: "Русский", name: "Russian", rtl: false },
  { id: "uk", label: "Українська", name: "Ukrainian", rtl: false },
  { id: "zh", label: "中文", name: "Chinese (Simplified)", rtl: false },
  { id: "ja", label: "日本語", name: "Japanese", rtl: false },
  { id: "ko", label: "한국어", name: "Korean", rtl: false },
  { id: "th", label: "ไทย", name: "Thai", rtl: false },
  { id: "vi", label: "Tiếng Việt", name: "Vietnamese", rtl: false },
  { id: "id", label: "Bahasa Indonesia", name: "Indonesian", rtl: false },
  { id: "ms", label: "Bahasa Melayu", name: "Malay", rtl: false },
  { id: "sw", label: "Kiswahili", name: "Swahili", rtl: false },
];

const Empty = ({ t }: { t: string }) => <p className="py-6 text-center text-[#6b7a71]">{t}</p>;

export default function App() {
  const [langId, setLangId] = useState("auto");
  const lang = LANGS.find((l) => l.id === langId)!;
  const [T, setT] = useState<Record<string, string>>(EN);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [view, setView] = useState<View>("chat");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [history, setHistory] = useState<{ title: string; messages: Msg[] }[]>([]);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [s, setS] = useState<State | null>(null);
  const [alertText, setAlertText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  // Zaban badalne par poori app ka text translate hota hai
  useEffect(() => {
    if (langId === "auto" || langId === "en") { setT(EN); return; }
    let cancel = false;
    fetch(`${API}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: lang.name, strings: EN }),
    })
      .then((r) => r.json())
      .then((out) => { if (!cancel) setT({ ...EN, ...out }); })
      .catch(() => { if (!cancel) setT(EN); });
    return () => { cancel = true; };
  }, [langId, lang.name]);

  const refresh = useCallback(async () => {
    try {
      const st: State = await (await fetch(`${API}/state`)).json();
      setS(st);
      for (const r of st.reminders) {
        if (r.due <= st.now) {
          setAlertText(`⏰ ${r.text}`);
          if ("Notification" in window && Notification.permission === "granted")
            new Notification("Reminder", { body: r.text });
          await fetch(`${API}/reminders/${r.id}/done`, { method: "POST" });
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetch(`${API}/models`).then((r) => r.json()).then((m) => {
      const names = Object.keys(m);
      setModels(names);
      setModel(names[0]);
    });
    if ("Notification" in window) Notification.requestPermission();
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send() {
    if (!input.trim() || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: input }];
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch(`${API}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages: next, language: lang.name }),
      });
      const { reply } = await res.json();
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch {
      setMessages([...next, { role: "assistant", content: T.connectErr }]);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function upload(f: File) {
    const fd = new FormData();
    fd.append("file", f);
    await fetch(`${API}/upload`, { method: "POST", body: fd });
    setView("chat");
    setMessages((m) => [...m, { role: "assistant", content: `"${f.name}" ${T.uploaded}` }]);
    refresh();
  }

  function newChat() {
    if (messages.length)
      setHistory((h) => [{ title: messages[0].content.slice(0, 32), messages }, ...h]);
    setMessages([]);
    setView("chat");
  }

  function openChat(i: number) {
    const target = history[i];
    setHistory((h) => {
      const rest = h.filter((_, j) => j !== i);
      return messages.length ? [{ title: messages[0].content.slice(0, 32), messages }, ...rest] : rest;
    });
    setMessages(target.messages);
    setView("chat");
  }

  const nav: { id: View; label: string; count?: number }[] = [
    { id: "chat", label: T.chat },
    { id: "todo", label: T.todo, count: s?.todos.filter((t) => !t.done).length },
    { id: "reminders", label: T.reminders, count: s?.reminders.length },
    { id: "expenses", label: T.expenses },
    { id: "memory", label: T.memory, count: s?.memories.length },
    { id: "docs", label: T.pdfs, count: s?.docs.length },
  ];

  const chips = [
    { label: T.chipTask, text: "Add a task: " },
    { label: T.chipReminder, text: "Remind me " },
    { label: T.chipExpense, text: "I spent " },
    { label: T.chipPdf, text: "From my PDF: " },
  ];

  const welcome = view === "chat" && messages.length === 0;

  const inputBox = (
    <div className="w-full rounded-2xl border border-[#24302a] bg-[#0f1412] p-3 focus-within:border-[#5fd0a0]">
      <textarea
        value={input}
        dir="auto"
        rows={welcome ? 3 : 1}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
        }}
        placeholder={T.placeholder}
        className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-[#6b7a71]"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <button key={c.label} onClick={() => setInput(c.text)}
            className="rounded-full bg-[#1e2622] px-3 py-1 text-xs text-[#c5d2ca] hover:bg-[#24302a]">
            {c.label}
          </button>
        ))}
        <button onClick={send} disabled={busy || !input.trim()} aria-label={T.send}
          className="ms-auto rounded-full bg-[#5fd0a0] px-4 py-1.5 text-sm font-medium text-[#0f1412] disabled:opacity-40">
          {T.send}
        </button>
      </div>
    </div>
  );

  const card = "rounded-xl bg-[#161c19] p-4";
  const filtered = history.map((h, i) => ({ ...h, i })).filter((h) => h.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <div dir={lang.rtl ? "rtl" : "ltr"}
      className="grid h-screen grid-cols-1 gap-2 bg-[#0b0f0d] p-2 text-[#e6ece8] md:grid-cols-[230px_1fr]">
      {/* Sidebar */}
      <aside className="hidden min-h-0 flex-col gap-1 rounded-2xl bg-[#161c19] p-3 md:flex">
        <div className="px-2 pb-3 text-base font-semibold text-[#5fd0a0]">{T.brand}</div>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={T.search} dir="auto"
          className="mb-2 rounded-lg bg-[#1e2622] px-3 py-1.5 text-sm outline-none placeholder:text-[#6b7a71]" />
        <button onClick={newChat}
          className="mb-1 rounded-lg border border-[#24302a] px-3 py-1.5 text-start text-sm hover:bg-[#1e2622]">
          + {T.newChat}
        </button>
        {nav.map((n) => (
          <button key={n.id} onClick={() => setView(n.id)}
            className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-sm ${
              view === n.id ? "bg-[#24302a] text-[#e6ece8]" : "text-[#a9b8af] hover:bg-[#1e2622]"}`}>
            <span>{n.label}</span>
            {!!n.count && <span className="rounded-full bg-[#2f7d5b] px-2 text-xs">{n.count}</span>}
          </button>
        ))}
        <div className="px-3 pt-4 text-xs text-[#6b7a71]">{T.history}</div>
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {filtered.map((h) => (
            <button key={h.i} onClick={() => openChat(h.i)} dir="auto"
              className="block w-full truncate rounded-lg px-3 py-1 text-start text-sm text-[#a9b8af] hover:bg-[#1e2622]">
              {h.title}
            </button>
          ))}
        </div>
      </aside>

      {/* Main */}
      <main className="flex min-h-0 flex-col rounded-2xl bg-gradient-to-b from-[#131a17] to-[#16251f] p-4">
        <header className="flex items-center justify-between gap-2 pb-2">
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model"
            className="rounded-full bg-[#1e2622] px-3 py-1 text-sm outline-none">
            {models.map((m) => <option key={m}>{m}</option>)}
          </select>
          <select value={langId} onChange={(e) => setLangId(e.target.value)} aria-label="Language"
            className="rounded-full bg-[#1e2622] px-3 py-1 text-sm outline-none">
            {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </header>

        {alertText && (
          <div className="mb-2 flex justify-between rounded-lg bg-[#7a5b12] px-3 py-2 text-sm">
            {alertText}
            <button onClick={() => setAlertText("")} aria-label="Close">x</button>
          </div>
        )}

        {welcome && (
          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 overflow-y-auto">
            <h1 className="text-center text-3xl font-medium">
              {T.welcome1} <span className="text-[#5fd0a0]">{T.welcome2}</span>
            </h1>
            <p className="max-w-md text-center text-sm text-[#8a9a90]">{T.sub}</p>
            {inputBox}
            <div className="grid w-full grid-cols-3 gap-2">
              <div className={card}>
                <div className="text-xs text-[#8a9a90]">{T.statTasks}</div>
                <div className="mt-1 text-xl font-medium">{s?.todos.filter((t) => !t.done).length ?? 0}</div>
              </div>
              <div className={card}>
                <div className="text-xs text-[#8a9a90]">{T.statNext}</div>
                <div className="mt-1 text-xl font-medium" dir="ltr">{s?.reminders[0]?.due.slice(5) ?? "-"}</div>
              </div>
              <div className={card}>
                <div className="text-xs text-[#8a9a90]">{T.statSpent}</div>
                <div className="mt-1 text-xl font-medium">{s?.total ?? 0}</div>
              </div>
            </div>
          </div>
        )}

        {view === "chat" && !welcome && (
          <>
            <div className="mx-auto w-full max-w-2xl flex-1 space-y-3 overflow-y-auto py-2">
              {messages.map((m, i) => (
                <div key={i} dir="auto" className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${
                  m.role === "user" ? "ms-auto bg-[#2f7d5b]" : "bg-[#1e2622]"}`}>
                  {m.content}
                </div>
              ))}
              {busy && <div className="w-fit rounded-2xl bg-[#1e2622] px-4 py-2 text-sm">…</div>}
              <div ref={endRef} />
            </div>
            <div className="mx-auto w-full max-w-2xl pt-2">{inputBox}</div>
          </>
        )}

        {view === "todo" && (
          <div className="mx-auto w-full max-w-2xl space-y-2 overflow-y-auto">
            <h2 className="pb-2 text-xl font-medium">{T.todo}</h2>
            {s?.todos.length ? s.todos.map((t) => (
              <div key={t.id} className={`${card} flex items-center gap-3 text-sm`}>
                <input type="checkbox" checked={!!t.done}
                  onChange={() => fetch(`${API}/todos/${t.id}/toggle`, { method: "POST" }).then(refresh)} />
                <span dir="auto" className={`flex-1 ${t.done ? "text-[#6b7a71] line-through" : ""}`}>{t.text}</span>
                <button aria-label="Delete" className="text-[#6b7a71] hover:text-[#ff7a7a]"
                  onClick={() => fetch(`${API}/todos/${t.id}`, { method: "DELETE" }).then(refresh)}>✕</button>
              </div>
            )) : <Empty t={T.noTodos} />}
          </div>
          )}

        {view === "reminders" &&  (
          <div className="mx-auto w-full max-w-2xl space-y-2 overflow-y-auto">
            <h2 className="pb-2 text-xl font-medium">{T.reminders}</h2>
            {s?.reminders.length ? s.reminders.map((r) => (
              <div key={r.id} className={`${card} flex items-center gap-3 text-sm`}>
                <span dir="auto" className="flex-1">{r.text}</span>
                <span className="text-[#5fd0a0]" dir="ltr">{r.due}</span>
                <button aria-label="Delete" className="text-[#6b7a71] hover:text-[#ff7a7a]"
                  onClick={() => fetch(`${API}/reminders/${r.id}`, { method: "DELETE" }).then(refresh)}>✕</button>
              </div>
            )) : <Empty t={T.noReminders} />}
          </div>
        )}

        {view === "expenses" &&(
          <div className="mx-auto w-full max-w-2xl space-y-2 overflow-y-auto">
            <h2 className="pb-2 text-xl font-medium">
              {T.expenses}: <span className="text-[#5fd0a0]">{s?.total ?? 0}</span>
            </h2>
            {s?.expenses.length ? s.expenses.map((e) => (
              <div key={e.id} className={`${card} flex items-center gap-3 text-sm`}>
                <span dir="auto" className="flex-1">{e.category}{e.note ? ` · ${e.note}` : ""}</span>
                <span>{e.amount}</span>
                <button aria-label="Delete" className="text-[#6b7a71] hover:text-[#ff7a7a]"
                  onClick={() => fetch(`${API}/expenses/${e.id}`, { method: "DELETE" }).then(refresh)}>✕</button>
              </div>
            )) : <Empty t={T.noExpenses} />}
          </div>
        )}
        {view === "memory" && (
          <div className="mx-auto w-full max-w-2xl space-y-2 overflow-y-auto">
            <h2 className="pb-2 text-xl font-medium">{T.memory}</h2>
            {s?.memories.length ? s.memories.map((m) => (
              <div key={m.id} className={`${card} flex justify-between gap-3 text-sm`}>
                <span dir="auto">{m.text}</span>
                <button aria-label="Delete" className="text-[#6b7a71] hover:text-[#e6ece8]"
                  onClick={() => fetch(`${API}/memories/${m.id}`, { method: "DELETE" }).then(refresh)}>x</button>
              </div>
            )) : <Empty t={T.noMemory} />}
          </div>
        )}

        {view === "docs" && (
          <div className="mx-auto w-full max-w-2xl space-y-2 overflow-y-auto">
            <div className="flex items-center justify-between pb-2">
              <h2 className="text-xl font-medium">{T.pdfs}</h2>
              <label className="cursor-pointer rounded-full bg-[#5fd0a0] px-4 py-1.5 text-sm font-medium text-[#0f1412]">
                {T.uploadPdf}
                <input type="file" accept="application/pdf" hidden
                  onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
            </div>
            {s?.docs.length ? s.docs.map((d) => <div key={d} className={`${card} text-sm`}>{d}</div>)
              : <Empty t={T.noPdfs} />}
          </div>
        )}
      </main>
    </div>
  );
}