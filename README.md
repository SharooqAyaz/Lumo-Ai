# AI Chat Starter (Next.js + FastAPI + OpenRouter)

## 1. Backend
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # OpenRouter key yahan daalein (openrouter.ai/keys)
uvicorn main:app --reload   # http://localhost:8000

## 2. Frontend
npx create-next-app@latest frontend-app --ts --tailwind --app --no-src-dir
# frontend/app/page.tsx ko frontend-app/app/page.tsx se replace karein
cd frontend-app && npm run dev   # http://localhost:3000

## Next steps
Auth (Clerk) -> chat history (Postgres) -> markdown rendering -> memory (pgvector) -> agents (LangGraph) -> billing
