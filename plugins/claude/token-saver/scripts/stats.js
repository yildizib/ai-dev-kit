#!/usr/bin/env node
'use strict';
/**
 * Summarize the audit log: node scripts/stats.js
 * Shows this session (CLAUDE_CODE_SESSION_ID), this project (CLAUDE_PROJECT_DIR or cwd)
 * and all projects. All token figures are chars / 4 heuristics; "net" subtracts what
 * the model read back from spill files.
 */
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./lib/common');

async function main() {
  const { parseLog, scopes, withUsage, renderReport } = await import('../hooks/aggregate.mjs');
  const { detectLang } = await import('./lib/devkit-env.mjs');
  const { modeText } = await import('./lib/mode-text.mjs');
  const lang = detectLang(['en', 'tr']);
  const tx = modeText(lang);
  const file = path.join(dataDir(), 'log.jsonl');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    console.log(tx('noLog', { file }));
    return;
  }
  const entries = parseLog(text);
  const ids = {
    session: process.env.CLAUDE_CODE_SESSION_ID,
    project: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
  };
  let usage = { files: {} };
  try {
    usage = JSON.parse(fs.readFileSync(path.join(dataDir(), 'usage.json'), 'utf8'));
  } catch {
    /* run scripts/usage-scan.js (or start a session) to create it */
  }
  const s = withUsage(scopes(entries, ids), usage, ids);
  const projectName = String(ids.project || '').split('/').filter(Boolean).pop() || 'project';
  console.log(`${tx('logLine', { file, count: entries.length })}\n`);
  console.log(renderReport(s, { projectName, lang }));
  if (!Object.keys(usage.files).length) console.log(`\n${tx('noUsage')}`);
  console.log(`\n${tx('estimatesOnly')}`);
}
main();
