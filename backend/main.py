import io, json, os, re, sqlite3
from datetime import datetime

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pypdf import PdfReader

load_dotenv()
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

URL = "https://api.groq.com/openai/v1/chat/completions"
MODELS = {"GPT-OSS 120B": "openai/gpt-oss-120b", "Llama 3.3 70B": "llama-3.3-70b-versatile"}

DB_PATH = "/tmp/app.db" if os.environ.get("VERCEL") else "app.db"
db = sqlite3.connect(DB_PATH, check_same_thread=False)
db.row_factory = sqlite3.Row
db.executescript("""
create table if not exists todos(id integer primary key, text text, done int default 0);
create table if not exists reminders(id integer primary key, text text, due text, done int default 0);
create table if not exists expenses(id integer primary key, amount real, category text, note text, day text);
create table if not exists memories(id integer primary key, text text);
create table if not exists chunks(id integer primary key, doc text, text text);
""")


def q(sql, args=()):
    cur = db.execute(sql, args)
    db.commit()
    return [dict(r) for r in cur.fetchall()]


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M")


# ---------- tools ----------
def add_todo(text):
    q("insert into todos(text) values(?)", (text,))
    return "todo added"


def list_todos():
    return q("select id,text,done from todos")


def complete_todo(id):
    q("update todos set done=1 where id=?", (id,))
    return "todo completed"


def add_reminder(text, due):
    q("insert into reminders(text,due) values(?,?)", (text, due))
    return f"reminder set for {due}"


def add_expense(amount, category, note=""):
    q("insert into expenses(amount,category,note,day) values(?,?,?,?)",
      (amount, category, note, now()[:10]))
    return "expense saved"


def expense_summary():
    return q("select category, sum(amount) total from expenses "
             "where substr(day,1,7)=? group by category", (now()[:7],))


def remember(fact):
    q("insert into memories(text) values(?)", (fact,))
    return "remembered"


def search_pdf(query):
    words = set(re.findall(r"\w+", query.lower()))
    scored = []
    for c in q("select doc,text from chunks"):
        score = len(words & set(re.findall(r"\w+", c["text"].lower())))
        if score:
            scored.append((score, c))
    scored.sort(key=lambda x: -x[0])
    return [{"doc": c["doc"], "text": c["text"]} for _, c in scored[:3]] or "nothing found"


def tool(name, desc, props, req):
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": req}}}


S, N, I = {"type": "string"}, {"type": "number"}, {"type": "integer"}
TOOLS = [
    tool("add_todo", "Add a todo task", {"text": S}, ["text"]),
    tool("list_todos", "List todo tasks", {}, []),
    tool("complete_todo", "Mark a todo done by id", {"id": I}, ["id"]),
    tool("add_reminder", "Set a reminder. due format: YYYY-MM-DD HH:MM", {"text": S, "due": S}, ["text", "due"]),
    tool("add_expense", "Record an expense", {"amount": N, "category": S, "note": S}, ["amount", "category"]),
    tool("expense_summary", "This month's spending by category", {}, []),
    tool("remember", "Save a lasting fact about the user", {"fact": S}, ["fact"]),
    tool("search_pdf", "Search the user's uploaded PDFs", {"query": S}, ["query"]),
]
FUNCS = {f.__name__: f for f in [add_todo, list_todos, complete_todo, add_reminder,
                                 add_expense, expense_summary, remember, search_pdf]}


# ---------- chat ----------
class Msg(BaseModel):
    role: str
    content: str


class ChatReq(BaseModel):
    model: str
    messages: list[Msg]
    language: str = "the same language the user writes in"


@app.get("/models")
def models():
    return MODELS


@app.post("/chat")
async def chat(req: ChatReq):
    key = os.environ.get("GROQ_API_KEY")
    if not key:
        return {"reply": "Error: GROQ_API_KEY not found in .env file."}
    mem = "; ".join(m["text"] for m in q("select text from memories"))
    system = (
        f"You are a helpful personal assistant. Always reply in {req.language}. "
        f"Current local time: {datetime.now():%A %Y-%m-%d %H:%M}. "
        "Use tools for todos, reminders, expenses, saving lasting facts about the user, "
        "and searching uploaded PDFs. Convert relative times like 'tomorrow 5 PM' to an exact due time. "
        f"Known facts about the user: {mem or 'none'}."
    )
    msgs = [{"role": "system", "content": system}] + [m.model_dump() for m in req.messages]
    async with httpx.AsyncClient(timeout=60) as c:
        for _ in range(5):
            r = await c.post(URL, headers={"Authorization": f"Bearer {key}"}, json={
                "model": MODELS.get(req.model, req.model), "messages": msgs, "tools": TOOLS})
            if r.status_code != 200:
                return {"reply": f"Error {r.status_code}: {r.text}"}
            m = r.json()["choices"][0]["message"]
            if not m.get("tool_calls"):
                return {"reply": m.get("content") or ""}
            msgs.append({"role": "assistant", "content": m.get("content") or "",
                         "tool_calls": m["tool_calls"]})
            for t in m["tool_calls"]:
                try:
                    out = FUNCS[t["function"]["name"]](**json.loads(t["function"]["arguments"] or "{}"))
                except Exception as e:
                    out = f"error: {e}"
                msgs.append({"role": "tool", "tool_call_id": t["id"],
                             "content": json.dumps(out, default=str)})
    return {"reply": "Something went wrong, please try again."}


# ---------- UI translation ----------
class TrReq(BaseModel):
    language: str
    strings: dict[str, str]


TR_CACHE: dict = {}


@app.post("/translate")
async def translate(req: TrReq):
    if req.language in TR_CACHE:
        return TR_CACHE[req.language]
    key = os.environ.get("GROQ_API_KEY", "")
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(URL, headers={"Authorization": f"Bearer {key}"}, json={
                "model": "llama-3.3-70b-versatile",
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": f"Translate the JSON values into {req.language}. "
                     "Keep the keys unchanged. Return only valid JSON."},
                    {"role": "user", "content": json.dumps(req.strings, ensure_ascii=False)},
                ],
            })
        out = json.loads(r.json()["choices"][0]["message"]["content"])
    except Exception:
        return req.strings
    TR_CACHE[req.language] = out
    return out


# ---------- panel data ----------
@app.get("/state")
def state():
    return {
        "now": now(),
        "todos": q("select * from todos order by done, id desc"),
        "reminders": q("select * from reminders where done=0 order by due"),
        "expenses": q("select * from expenses order by id desc limit 8"),
        "total": q("select coalesce(sum(amount),0) t from expenses where substr(day,1,7)=?", (now()[:7],))[0]["t"],
        "memories": q("select * from memories order by id desc"),
        "docs": [d["doc"] for d in q("select distinct doc from chunks")],
    }


@app.post("/todos/{id}/toggle")
def toggle(id: int):
    q("update todos set done = 1 - done where id=?", (id,))
    return {"ok": True}


@app.post("/reminders/{id}/done")
def reminder_done(id: int):
    q("update reminders set done=1 where id=?", (id,))
    return {"ok": True}


@app.delete("/memories/{id}")
def forget(id: int):
    q("delete from memories where id=?", (id,))
    return {"ok": True}


@app.post("/upload")
async def upload(file: UploadFile = File(...)):
    reader = PdfReader(io.BytesIO(await file.read()))
    words = " ".join((p.extract_text() or "") for p in reader.pages).split()
    for i in range(0, len(words), 200):
        q("insert into chunks(doc,text) values(?,?)", (file.filename, " ".join(words[i:i + 200])))
    return {"ok": True, "words": len(words)}
    # ---------- delete ----------
@app.delete("/todos/{id}")
def delete_todo(id: int):
    q("delete from todos where id=?", (id,))
    return {"ok": True}


@app.delete("/reminders/{id}")
def delete_reminder(id: int):
    q("delete from reminders where id=?", (id,))
    return {"ok": True}


@app.delete("/expenses/{id}")
def delete_expense(id: int):
    q("delete from expenses where id=?", (id,))
    return {"ok": True}