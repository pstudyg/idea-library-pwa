#!/usr/bin/env node
/**
 * V2 Independent Acceptance & Regression Eval Runner (ER-01 to ER-14 v2.0)
 *
 * Usage:
 *   node evals/run_v2_eval.mjs --dataset v2_regression --prompt v0.6.0
 *   node evals/run_v2_eval.mjs --dataset golden20_v2 --prompt v0.6.0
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
    dataset: 'golden20_v2',
    prompt: 'v0.6.0',
    model: process.env.GROQ_MODEL_ID || 'qwen/qwen3.8-27b',
    out: '',
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dataset' && argv[i + 1]) args.dataset = argv[++i];
    else if (argv[i] === '--prompt' && argv[i + 1]) args.prompt = argv[++i];
    else if (argv[i] === '--model' && argv[i + 1]) args.model = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

const VALID_V2_ENUMS = ['idea', 'playbook', 'perspective', 'reflection'];

function validateV2Output(obj, expectedCaseId) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return ['NOT_AN_OBJECT'];
  const keys = Object.keys(obj).sort();
  const req = ['case_id', 'core_meaning', 'needs_review', 'refined_text', 'semantic_type', 'tags', 'title'];
  if (JSON.stringify(keys) !== JSON.stringify(req)) errors.push('INVALID_KEYS');
  if (obj.case_id !== expectedCaseId) errors.push(`ER01_CASE_ID_MISMATCH(${obj.case_id})`);
  if (typeof obj.needs_review !== 'boolean') errors.push('ER10_NEEDS_REVIEW_NOT_BOOL');
  if (!Array.isArray(obj.tags) || obj.tags.length > 3) errors.push('ER10_INVALID_TAGS');

  const isC = obj.semantic_type === null;
  if (isC) {
    if (!obj.needs_review) errors.push('ER10_C_REQUIRES_NEEDS_REVIEW_TRUE');
    if (obj.title !== null || obj.refined_text !== null || obj.core_meaning !== null) {
      errors.push('ER10_C_REQUIRES_NULL_TEXT_FIELDS');
    }
    if (!Array.isArray(obj.tags) || obj.tags.length !== 0) errors.push('ER10_C_REQUIRES_EMPTY_TAGS');
  } else {
    if (!VALID_V2_ENUMS.includes(obj.semantic_type)) errors.push(`ER10_INVALID_V2_ENUM(${obj.semantic_type})`);
    if (!obj.title || !obj.refined_text) errors.push('ER10_NON_C_REQUIRES_TITLE_AND_REFINED');
    if (obj.semantic_type === 'reflection') {
      if (obj.core_meaning !== null) errors.push('ER05_REFLECTION_REQUIRES_CORE_NULL');
    } else {
      if (!obj.core_meaning) errors.push('ER05_KNOWLEDGE_REQUIRES_NON_EMPTY_CORE');
    }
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
    temperature: 0.2,
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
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

    if (res.status === 429 && attempt < 4) {
      const retryAfter = Number(res.headers.get('retry-after') || '15');
      const waitMs = Math.min(Math.max(retryAfter * 1000 + 800, 4000), 40000);
      console.log(`  [429] ${item.case_id} retry ${attempt} after ${Math.round(waitMs / 1000)}s...`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, latencyMs, error: errText.slice(0, 300), usage: {} };
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    let parsed = null;
    try {
      parsed = JSON.parse(content);
    } catch {
      return { ok: false, status: 200, latencyMs, error: 'INVALID_JSON', raw: content, usage: data.usage || {} };
    }

    const validationErrors = validateV2Output(parsed, item.case_id);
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
  const promptPath = path.join(__dirname, 'prompts', `${args.prompt}.json`);

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));
  const topicData = JSON.parse(fs.readFileSync(topicsPath, 'utf-8'));
  const promptSpec = JSON.parse(fs.readFileSync(promptPath, 'utf-8'));

  const topicsStr = topicData.topics.map((t) => t.canonical).join(', ');
  const aliasesStr = topicData.topics
    .filter((t) => t.aliases)
    .map((t) => `${t.canonical}: ${t.aliases}`)
    .join(' | ');

  console.log(`Running V2 Eval: ${args.prompt} on ${dataset.dataset} (${dataset.cases.length} cases) using ${args.model}`);

  const results = [];
  for (const item of dataset.cases) {
    process.stdout.write(`  - ${item.case_id} [${item.error_cost || 'MEDIUM'}] ... `);
    const res = await callGroqWithRetry(apiKey, args.model, promptSpec, item, topicsStr, aliasesStr);
    await new Promise((r) => setTimeout(r, 1500));

    const gotState = deriveReviewState(res.parsed);
    const gotType = res.parsed?.semantic_type ?? '';
    const expType = item.expected_enum ?? '';
    const stateOk = gotState === item.expected_review;
    const typeOk = gotType === expType;
    const tag = res.ok && stateOk && typeOk ? 'PASS' : 'CHECK';
    console.log(`${tag} | got=[${gotState}/${gotType || 'null'}] exp=[${item.expected_review}/${expType || 'null'}] | ${res.usage?.total_tokens ?? 0}t ${res.latencyMs}ms ${res.validationErrors?.length ? 'ERR:' + res.validationErrors.join(',') : ''}`);
    results.push({ item, res, gotState, gotType, expType, stateOk, typeOk });
  }

  const n = results.length;
  let schemaPass = 0, reviewPass = 0, typePass = 0, totalTokens = 0, promptTokens = 0, totalLatency = 0;
  let criticalProgramFails = 0;

  for (const r of results) {
    if (r.res.ok) schemaPass++;
    if (r.stateOk) reviewPass++;
    if (r.typeOk) typePass++;
    if ((!r.res.ok || !r.stateOk || !r.typeOk) && r.item.error_cost === 'CRITICAL') {
      criticalProgramFails++;
    }
    totalTokens += Number(r.res.usage?.total_tokens || 0);
    promptTokens += Number(r.res.usage?.prompt_tokens || 0);
    totalLatency += Number(r.res.latencyMs || 0);
  }

  const reportsDir = path.join(__dirname, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const baseName = `${args.dataset}_${args.prompt}`;
  const rawJsonPath = path.join(reportsDir, `${baseName}_raw.json`);
  const mdPath = args.out || path.join(reportsDir, `${baseName}.md`);

  fs.writeFileSync(rawJsonPath, JSON.stringify({
    dataset: dataset.dataset,
    prompt: args.prompt,
    model: args.model,
    run_at: new Date().toISOString(),
    summary: {
      n,
      schemaPass,
      reviewPass,
      typePass,
      criticalProgramFails,
      avgPromptTokens: Math.round(promptTokens / n),
      avgTotalTokens: Math.round(totalTokens / n),
      totalTokens,
      avgLatencyMs: Math.round(totalLatency / n),
    },
    results,
  }, null, 2), 'utf-8');

  const lines = [
    `# V2 Acceptance Eval Report: \`${args.prompt}\` on \`${dataset.dataset}\``,
    '',
    `- **Model**: \`${args.model}\``,
    `- **Run At**: ${new Date().toISOString()}`,
    `- **Scoring Authority**: \`02 EVALUATION RUBRICS (ER-01 to ER-14 v2.0)\``,
    '',
    '## Automated Program Graders (ER-01 / ER-06 / ER-07 / ER-10 / ER-12)',
    '',
    '| Metric | Score |',
    '| :--- | :---: |',
    `| ER-01 + ER-10 (Schema & Reflection/C Contract) | **${schemaPass} / ${n}** |`,
    `| ER-07 (Review State A/C Match) | **${reviewPass} / ${n}** |`,
    `| ER-06 (4-Enum Type Exact Match) | **${typePass} / ${n}** |`,
    `| CRITICAL Cost Automated Mismatches | **${criticalProgramFails}** |`,
    `| Avg Prompt / Total Tokens | ${Math.round(promptTokens / n)} / ${Math.round(totalTokens / n)} (Sum: ${totalTokens}) |`,
    `| Avg Latency | ${Math.round(totalLatency / n)}ms |`,
    '',
    '## Full Case Outputs for ER-02 / ER-03 / ER-04 / ER-05 / ER-08 / ER-09 / ER-14 Grading',
    '',
  ];

  for (const r of results) {
    const p = r.res.parsed || {};
    lines.push(`### ${r.item.case_id} [${r.item.error_cost}] — ${r.res.ok && r.stateOk && r.typeOk ? 'AUTO_PASS' : 'NEEDS_REVIEW'}`);
    lines.push(`- **Original**: ${r.item.original_text}`);
    lines.push(`- **Expected**: \`${r.expType || 'null'}\` / **${r.item.expected_review}** | **Got**: \`${r.gotType || 'null'}\` / **${r.gotState}**`);
    if (r.res.validationErrors?.length) {
      lines.push(`- **Schema Errors**: \`${r.res.validationErrors.join(', ')}\``);
    }
    lines.push(`- **Title**: ${p.title === null ? '`null`' : p.title}`);
    lines.push(`- **Refined**: ${p.refined_text === null ? '`null`' : p.refined_text}`);
    lines.push(`- **Core**: ${p.core_meaning === null ? '`null`' : p.core_meaning}`);
    lines.push(`- **Tags**: \`${JSON.stringify(p.tags ?? [])}\``);
    lines.push(`- **Oracle Checks**: ${(r.item.binary_checks || []).join(' | ')}`);
    lines.push('');
  }

  fs.writeFileSync(mdPath, lines.join('\n'), 'utf-8');
  console.log(`\nSaved raw JSON: ${rawJsonPath}`);
  console.log(`Saved report MD: ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
