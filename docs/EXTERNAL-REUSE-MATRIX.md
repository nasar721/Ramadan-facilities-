# External Feature Extraction Matrix — Ramadan Companion

## Scope
Analysis branch only. Keep the current React/TypeScript app and Arabic/English experience. No publishing or deployment. No Python framework code is copied.

## Current project surfaces inspected
- `App.tsx`, `components/QuranView.tsx`, `components/DailyInspirationView.tsx`, `components/GreetingsGeneratorView.tsx`, `components/RecipePlannerView.tsx`, `services/geminiService.ts`.

## Extraction matrix

| Public source | Exact upstream modules worth studying | NASSER destination | Decision |
|---|---|---|---|
| LangGraph (MIT) | `libs/langgraph/langgraph/graph/state.py`, `graph/_branch.py`, `pregel/_checkpoint.py`, `libs/checkpoint-sqlite/langgraph/checkpoint/sqlite/*` | A separate orchestration API for multi-step user journeys, resumable plans, reminders and offline queue reconciliation | Reuse concepts or a small backend service only; the frontend remains TypeScript. |
| CrewAI (MIT) | `lib/crewai/src/crewai/agent/core.py`, agent/flow/task and execution-hook modules | Optional content helpers: meal-plan drafting, greeting composition and daily reflection generation | Keep AI outputs clearly labeled; religious text must come from verified sources, not generative recall. |
| Supabase (Apache-2.0 project) | Auth, Edge Functions, RLS, Storage and migration patterns | Secure server-side Gemini proxy, optional account sync and user-owned saved plans | Adopt only after designing anonymous/local use and explicit sign-in; no API key in browser bundle. |
| Mixpost (AGPL) | Scheduler/job state patterns only | No direct module target | Not relevant to Ramadan core; avoid importing its framework. |
| ERPNext (GPL) | None | None | Exclude. |

## High-priority changes
1. Move Gemini requests behind a server-side function; current README notes the browser-side `process.env.API_KEY` exposure risk.
2. Create a verified-content boundary for Quran text, translations, tafsir and hadith: store source/reference metadata and never let AI rewrite canonical text.
3. Add offline-first caching and an explicit sync queue for user preferences, saved plans and reminders.
4. Model reminders as user-configurable local notifications with timezone-aware scheduling and permission checks.
5. Add source/version metadata and review workflow for generated religious explanations.

## Acceptance checks
- Quran text and citations are loaded from trusted datasets/APIs and displayed verbatim.
- AI cannot fabricate a verse, hadith attribution or prayer time; uncertain outputs are labeled and withheld from canonical sections.
- App remains usable when offline; sync failures do not erase local content.
- Gemini secrets exist only in server-side environment variables.
- Arabic RTL and English LTR flows pass UI and accessibility tests.

## Licensing
LangGraph and CrewAI are MIT; preserve notices if code is reused. Supabase repository is Apache-2.0; verify the exact component license. Mixpost AGPL and ERPNext GPL are not proposed for reuse here.
