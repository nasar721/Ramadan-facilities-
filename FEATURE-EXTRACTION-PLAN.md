# Feature Extraction Plan — Ramadan Companion

Status: research branch only. No production code changed, no deployment, no merge.

## Target outcomes
- Safe server-side AI calls with no Gemini key exposed in the browser.
- Offline-first access to core reading and remembrance features.
- Durable optional AI workflows with resumable state and explicit human review.
- Strong source verification for Quran verses, hadith references and religious content.

## Public reference modules to study
- Supabase Edge Functions: authenticated server-side request handling and RLS-aware database access.
- LangGraph: `libs/langgraph/langgraph/graph`, checkpoint packages and human-in-the-loop patterns such as `examples/human_in_the_loop/wait-user-input.ipynb`.
- CrewAI: `lib/crewai/src/crewai/flow` and task/agent boundaries for optional content workflows.

## Existing project locations to compare
- `services/geminiService.ts` (currently initializes Gemini using `process.env.API_KEY` in the frontend-oriented app).
- `components/QuranView.tsx`, `DailyInspirationView.tsx`, `GreetingsGeneratorView.tsx`, `RecipePlannerView.tsx`.

## Implementation priorities
1. Move Gemini requests behind a server-side function; add authentication, input validation, rate limits and safe error handling.
2. Keep Quran text and approved adhkar in a versioned local dataset; AI must not author or alter canonical text.
3. Cache optional translations/reflections and support offline reading without an AI dependency.
4. Add source/reference validation and a clear "AI-generated reflection" label.
5. Add tests for missing keys, unauthorized requests, invalid output and offline fallback.

## Licensing
LangGraph and CrewAI are MIT; Supabase is Apache-2.0. Preserve required notices if code is ever reused. Prefer integration patterns over wholesale framework adoption.
