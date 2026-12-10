# Idea Library — AI Product PWA & Interactive Sandbox

> From fleeting Cantonese thoughts to trusted, reusable knowledge — with explicit human control, deterministic validation, and observable AI quality.

## What This Repo Is
This is the standalone **Level 1 True PWA + Public Interactive Sandbox** for **Idea Library**, designed with a clean **Adapter Architecture** for zero-rewrite evolution to Level 2 (multi-user Supabase + OAuth) and Level 3 (Thinking Partner).

### Key AI PM Design Highlights
- **Source-First Persistence**: Original input is saved before any LLM call; human edits never silently trigger an LLM (`0 LLM` on manual Save / Review confirmation / Tag merge).
- **A / B / C Semantic Review Contract**:
  - `A`: Sufficient evidence → auto-organize
  - `B`: Provisional classification → ask author to confirm provenance (`0 LLM`)
  - `C`: Insufficient/corrupted input → honest abstention (no hallucinated title or tags)
- **Stale Guard（「已過時」保護）**: Editing `original_text` increments `source_version` and marks prior AI output as stale rather than letting outdated AI results overwrite human edits.
- **Hybrid Public Sandbox**: Preloaded synthetic Cantonese cases (`0 tokens`) + strictly rate-limited live Groq/Qwen v0.5.7 tryouts (`8/visitor`, `30/day`, `300 chars`) with automatic safe fallback and zero access to private owner data.

## Environment Variables (Vercel / `.env.local`)
See [`.env.example`](./.env.example). Never commit `.env.local` or real API keys.

## Local Development
```bash
npm install
npm run dev
```
