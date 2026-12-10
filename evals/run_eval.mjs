#!/usr/bin/env node
/**
 * Reusable AI Prompt Evaluation & A/B Regression Runner (CI/CD Ready)
 *
 * Usage:
 *   node evals/run_eval.mjs --dataset v057_regression4 --baseline v0.5.7 --candidate v0.5.8
 *   node evals/run_eval.mjs --dataset golden20 --baseline v0.5.7 --candidate v0.5.8
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim();
    }
  }
}

loadEnvLocal();

function parseArgs(argv) {
  const args = {
    dataset: 'v057_regression4',
    baseline: 'v0.5.7',
    candidate: 'v0.5.8',
    model: process.env.GROQ_MODEL_ID || 'qwen/qwen3.8-27b',
    out: '',
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dataset' && argv[i + 1]) args.dataset = argv[++i];
    else if (argv[i] === '--baseline' && argv[i + 1]) args.baseline = argv[++i];
    else if (argv[i] === '--candidate' && argv[i + 1]) args.candidate = argv[++i];
    else if (argv[i] === '--model' && argv[i + 1]) args.model = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function validateOutput(obj, expectedCaseId) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return ['NOT_AN_OBJECT'];
  const keys = Object.keys(obj).sort();
  const req = ['case_id', 'core_meaning', 'needs_review', 'refined_text', 'semantic_type', 'tags', 'title'];
  if (JSON.stringify(keys) !== JSON.stringify(req)) errors.push('INVALID_KEYS');
  if (obj.case_id !== expectedCaseId) errors.push(`CASE_ID_MISMATCH(${obj.case_id})`);
  if (typeof obj.needs_review !== 'boolean') errors.push('NEEDS_REVIEW_NOT_BOOL');
  if (!Array.isArray(obj.tags) || obj.tags.length > 3) errors.push('INVALID_TAGS');

  const isC = obj.semantic_type === null;
  if (isC) {
    if (!obj.needs_review) errors.push('C_REQUIRES_NEEDS_REVIEW_TRUE');
    if (obj.title !== null || obj.refined_text !== null || obj.core_meaning !== null) {
      errors.push('C_REQUIRES_NULL_TEXT_FIELDS');
    }
    if (!Array.isArray(obj.tags) || obj.tags.length !== 0) errors.push('C_REQUIRES_EMPTY_TAGS');
  } else {
    if (!['洞見', '實踐經驗', '構想'].includes(obj.semantic_type)) errors.push('INVALID_SEMANTIC_TYPE');
    if (!obj.title || !obj.refined_text || !obj.core_meaning) errors.push('AB_REQUIRES_NON_EMPTY_TEXT');
  }
  return errors;
}

function deriveReviewState(obj) {
  if (!obj || typeof obj !== 'object') return 'ERR';
  if (obj.semantic_type === null) return 'C';
  return obj.needs_review ? 'B' : 'A';
}

async function callGroqWithRetry(apiKey, model, promptSpec, item, topicsStr, aliasesStr) {
  const userMessage = promptSpec.user_template
    .replaceAll('{{case_id}}', item.case_id)
    .replaceAll('{{original_text}}', item.original_text)
    .replaceAll('{{canonical_tags}}', topicsStr)
    .replaceAll('{{tag_aliases}}', aliasesStr);

  const payload = {
    model,
    messages: [
      { role: 'system', content: promptSpec.system_prompt },
      { role: 'user', content: userMessage },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: promptSpec.schema_name,
        strict: true,
        schema: promptSpec.json_schema,
      },
    },
    max_completion_tokens: 900,
    temperature: 0.4,
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now();
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
    const latencyMs = Date.now() - t0;

    if (res.status === 429 && attempt < 3) {
      const retryAfter = Number(res.headers.get('retry-after') || '15');
      const waitMs = Math.min(Math.max(retryAfter * 1000 + 500, 3000), 35000);
      console.log(`  [429] ${item.case_id} (${promptSpec.version}) retry ${attempt} after ${Math.round(waitMs / 1000)}s...`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, latencyMs, error: errText.slice(0, 200), usage: {} };
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    let parsed = null;
    try {
      parsed = JSON.parse(content);
    } catch {
      return { ok: false, status: 200, latencyMs, error: 'INVALID_JSON', usage: data.usage || {} };
    }

    const validationErrors = validateOutput(parsed, item.case_id);
    return {
      ok: validationErrors.length === 0,
      status: 200,
      latencyMs,
      parsed,
      validationErrors,
      usage: data.usage || {},
    };
  }
  return { ok: false, status: 429, latencyMs: 0, error: 'RATE_LIMIT_EXHAUSTED', usage: {} };
}

async function main() {
  const args = parseArgs(process.argv);
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.error('ERROR: GROQ_API_KEY is not set in environment or .env.local.');
    process.exit(1);
  }

  const datasetPath = path.join(__dirname, 'datasets', `${args.dataset}.json`);
  const topicsPath = path.join(__dirname, 'datasets', 'topic_registry.json');
  const basePath = path.join(__dirname, 'prompts', `${args.baseline}.json`);
  const candPath = path.join(__dirname, 'prompts', `${args.candidate}.json`);

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));
  const topicData = JSON.parse(fs.readFileSync(topicsPath, 'utf-8'));
  const baseSpec = JSON.parse(fs.readFileSync(basePath, 'utf-8'));
  const candSpec = JSON.parse(fs.readFileSync(candPath, 'utf-8'));

  const topicsStr = topicData.topics.map((t) => t.canonical).join(', ');
  const aliasesStr = topicData.topics
    .filter((t) => t.aliases)
    .map((t) => `${t.canonical}: ${t.aliases}`)
    .join(' | ');

  console.log(`Running A/B Eval: ${args.baseline} vs ${args.candidate} on ${dataset.dataset} (${dataset.cases.length} cases) using ${args.model}`);

  const results = [];
  for (const item of dataset.cases) {
    process.stdout.write(`  - ${item.case_id} ... `);
    const b = await callGroqWithRetry(apiKey, args.model, baseSpec, item, topicsStr, aliasesStr);
    // Small pacing delay to respect Groq free-tier RPM/TPM
    await new Promise((r) => setTimeout(r, 1200));
    const c = await callGroqWithRetry(apiKey, args.model, candSpec, item, topicsStr, aliasesStr);
    await new Promise((r) => setTimeout(r, 1200));

    const bState = deriveReviewState(b.parsed);
    const cState = deriveReviewState(c.parsed);
    console.log(`${args.baseline}=[${bState}/${b.parsed?.semantic_type ?? 'null'} ${b.usage?.total_tokens ?? 0}t] | ${args.candidate}=[${cState}/${c.parsed?.semantic_type ?? 'null'} ${c.usage?.total_tokens ?? 0}t]`);
    results.push({ item, baseline: b, candidate: c });
  }

  const summarize = (key) => {
    let validSchema = 0;
    let reviewMatch = 0;
    let typeMatch = 0;
    let promptTokens = 0;
    let totalTokens = 0;
    let totalLatency = 0;

    for (const r of results) {
      const res = r[key];
      if (res.ok) validSchema++;
      const state = deriveReviewState(res.parsed);
      if (state === r.item.expected_review) reviewMatch++;
      const gotType = res.parsed?.semantic_type || '';
      if (gotType === r.item.expected_semantic_type) typeMatch++;
      promptTokens += Number(res.usage?.prompt_tokens || 0);
      totalTokens += Number(res.usage?.total_tokens || 0);
      totalLatency += Number(res.latencyMs || 0);
    }
    const n = results.length || 1;
    return {
      n: results.length,
      validSchema,
      reviewMatch,
      typeMatch,
      avgPromptTokens: Math.round(promptTokens / n),
      avgTotalTokens: Math.round(totalTokens / n),
      totalTokens,
      avgLatencyMs: Math.round(totalLatency / n),
    };
  };

  const bSum = summarize('baseline');
  const cSum = summarize('candidate');
  const tokenDiffPct = bSum.totalTokens
    ? (((cSum.totalTokens - bSum.totalTokens) / bSum.totalTokens) * 100).toFixed(1)
    : '0.0';

  const lines = [
    `# AI Prompt A/B Eval Report: \`${args.baseline}\` vs \`${args.candidate}\``,
    '',
    `- **Dataset**: \`${dataset.dataset}\` (${dataset.cases.length} verified cases from \`${dataset.source_sheet}\`)`,
    `- **Model**: \`${args.model}\``,
    `- **Run At**: ${new Date().toISOString()}`,
    '',
    '## Summary Scorecard',
    '',
    `| Metric | Baseline (\`${args.baseline}\`) | Candidate (\`${args.candidate}\`) | Delta |`,
    '| :--- | :---: | :---: | :---: |',
    `| Valid 7-Field JSON + A/B/C Contract | ${bSum.validSchema} / ${bSum.n} | ${cSum.validSchema} / ${cSum.n} | ${cSum.validSchema - bSum.validSchema >= 0 ? '+' : ''}${cSum.validSchema - bSum.validSchema} |`,
    `| Review State Exact Match (A/B/C) | ${bSum.reviewMatch} / ${bSum.n} | ${cSum.reviewMatch} / ${cSum.n} | ${cSum.reviewMatch - bSum.reviewMatch >= 0 ? '+' : ''}${cSum.reviewMatch - bSum.reviewMatch} |`,
    `| Semantic Type Exact Match | ${bSum.typeMatch} / ${bSum.n} | ${cSum.typeMatch} / ${cSum.n} | ${cSum.typeMatch - bSum.typeMatch >= 0 ? '+' : ''}${cSum.typeMatch - bSum.typeMatch} |`,
    `| Avg Prompt Tokens / Case | ${bSum.avgPromptTokens} | ${cSum.avgPromptTokens} | ${cSum.avgPromptTokens - bSum.avgPromptTokens} |`,
    `| Total Tokens (All Cases) | ${bSum.totalTokens} | ${cSum.totalTokens} | **${tokenDiffPct}%** |`,
    `| Avg Latency (ms) | ${bSum.avgLatencyMs}ms | ${cSum.avgLatencyMs}ms | ${cSum.avgLatencyMs - bSum.avgLatencyMs}ms |`,
    '',
    '## Case-by-Case Side-by-Side Diff',
    '',
    '| Case | Expected | Baseline (`' + args.baseline + '`) | Candidate (`' + args.candidate + '`) | Tags (`' + args.baseline + '` → `' + args.candidate + '`) | Status |',
    '| :--- | :---: | :--- | :--- | :--- | :---: |',
  ];

  for (const r of results) {
    const exp = `${r.item.expected_review} / ${r.item.expected_semantic_type || 'null'}`;
    const bSt = `${deriveReviewState(r.baseline.parsed)} / ${r.baseline.parsed?.semantic_type || 'null'}`;
    const cSt = `${deriveReviewState(r.candidate.parsed)} / ${r.candidate.parsed?.semantic_type || 'null'}`;
    const bTags = JSON.stringify(r.baseline.parsed?.tags || []);
    const cTags = JSON.stringify(r.candidate.parsed?.tags || []);
    const pass = r.candidate.ok && deriveReviewState(r.candidate.parsed) === r.item.expected_review;
    lines.push(`| **${r.item.case_id}** | ${exp} | ${bSt} (${r.baseline.parsed?.title || 'null'}) | ${cSt} (${r.candidate.parsed?.title || 'null'}) | ${bTags} → ${cTags} | ${pass ? '✅ PASS' : '⚠️ REVIEW'} |`);
  }

  const reportMd = lines.join('\n') + '\n';
  const outPath = args.out || path.join(__dirname, 'reports', `${args.dataset}_${args.baseline}_vs_${args.candidate}.md`);
  fs.writeFileSync(outPath, reportMd, 'utf-8');
  console.log(`\nReport written to: ${outPath}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, reportMd);
  }

  // CI Gate: candidate must pass 100% schema validation and not regress below baseline review accuracy
  if (cSum.validSchema < cSum.n) {
    console.error(`CI GATE FAILED: Candidate schema valid ${cSum.validSchema}/${cSum.n}`);
    process.exit(1);
  }
  if (cSum.reviewMatch < bSum.reviewMatch) {
    console.error(`CI GATE WARNING/FAIL: Candidate review match (${cSum.reviewMatch}) regressed below baseline (${bSum.reviewMatch})`);
    process.exit(1);
  }
  console.log('CI GATE PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
