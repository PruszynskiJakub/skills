#!/usr/bin/env node
// Deterministic gate. It checks that claims have something behind them; it does not judge truth.
//   validate.mjs inventory <file.json|html> [--fix]
//   validate.mjs report <judgments.json|report.html> --baseline <inv> --target <inv>
// Exit 1 on errors. --fix (inventory only) downgrades unbacked "observed" rules to "read" and writes the file back.
import fs from 'node:fs';
import path from 'node:path';
import { load, jsonForHtml } from './lib.mjs';

const LIVES = ['in-system', 'outside-system', 'implicit'];
const CONF = ['read', 'observed', 'claimed'];
// Any file:line counts as code except prose documents, so legacy stacks (jsp, cbl, pls, properties) pass.
const CODE_REF = /[\w./-]+\.(?!(?:md|markdown|txt|rst|adoc|pdf|docx?|odt|rtf|pptx?|xlsx?|csv|eml|msg)\b)[A-Za-z0-9]+:\d+/i;
const AREA_STATE = ['crawled', 'skipped', 'not-reached'];
const CELL = ['covered', 'not-applicable', 'unknown'];

export function validateInventory(inv, dir, { fix = false } = {}) {
  const errors = [], warnings = [], downgraded = [];
  const need = (c, m) => { if (!c) errors.push(m); };
  need(inv.kind === 'inventory', 'kind must be "inventory"');
  need(['baseline', 'target'].includes(inv.role), 'role must be baseline|target');
  need(inv.system && inv.version, 'system and version are required');
  const areaIds = new Set(), ruleIds = new Set();
  for (const a of inv.areas ?? []) {
    need(a.id && !areaIds.has(a.id), `area id missing or duplicated: ${a.id}`);
    areaIds.add(a.id);
    need(AREA_STATE.includes(a.state), `area ${a.id}: state must be ${AREA_STATE.join('|')}`);
    if (a.state !== 'crawled') need(a.reason, `area ${a.id}: ${a.state} needs a reason`);
    if (a.state === 'crawled') {
      need(a.framing, `area ${a.id}: framing is required`);
      need((a.behaviours ?? []).length > 0, `area ${a.id}: crawled but has no behaviours`);
      const steps = a.flow?.steps ?? [], sid = new Set();
      need(steps.length >= 2, `area ${a.id}: flow.steps needs at least 2 steps`);
      if (steps.length > 12) warnings.push(`area ${a.id}: ${steps.length} steps; split the area past about 10`);
      for (const st of steps) {
        need(st.id && !sid.has(st.id), `area ${a.id}: step id missing or duplicated: ${st.id}`); sid.add(st.id);
        need(st.label, `area ${a.id}: step ${st.id} needs a label`);
        need(!st.kind || ['step', 'decision', 'outside'].includes(st.kind), `area ${a.id}: step ${st.id} kind must be step|decision|outside`);
      }
    }
  }
  for (const r of inv.rules ?? []) {
    need(r.id && !ruleIds.has(r.id), `rule id missing or duplicated: ${r.id}`);
    ruleIds.add(r.id);
    need(areaIds.has(r.areaId), `rule ${r.id}: unknown areaId ${r.areaId}`);
    need(LIVES.includes(r.livesIn), `rule ${r.id}: livesIn must be ${LIVES.join('|')}`);
    need(CONF.includes(r.confidence), `rule ${r.id}: confidence must be ${CONF.join('|')}`);
    need(r.text, `rule ${r.id}: text is required`);
    need((r.evidence ?? []).length > 0, `rule ${r.id}: needs at least one evidence ref`);
    if (r.confidence !== 'claimed') need((r.evidence ?? []).some((e) => CODE_REF.test(e)), `rule ${r.id}: "${r.confidence}" needs a code reference (path/file.ext:line) in evidence; docs alone make it "claimed"`);
    if (r.confidence === 'claimed') need(r.livesIn === 'outside-system' || r.searched, `rule ${r.id}: a claimed rule must be outside-system, or say in "searched" where in the code you looked and found nothing`);
    if (r.confidence === 'observed') {
      const ok = r.artifact && fs.existsSync(path.resolve(dir, r.artifact)) && fs.statSync(path.resolve(dir, r.artifact)).size > 0;
      if (!ok) {
        downgraded.push(r.id);
        if (fix) { r.confidence = 'read'; r.claimedObserved = true; }
        else errors.push(`rule ${r.id}: "observed" without a non-empty artifact file (${r.artifact ?? 'none'})`);
      }
    }
  }
  for (const a of inv.areas ?? []) {
    const axes = Object.fromEntries((a.axes ?? []).map((x) => [x.name, new Set(x.values)]));
    for (const b of a.behaviours ?? []) {
      need(/^As .+, I .+/i.test(b.story ?? ''), `behaviour ${b.id}: story must read "As a <actor>, I <...>"`);
      need(CELL.includes(b.status), `behaviour ${b.id}: status must be ${CELL.join('|')}`);
      for (const [k, v] of Object.entries(b.cell ?? {})) {
        need(axes[k], `behaviour ${b.id}: unknown axis "${k}"`);
        if (axes[k]) need(axes[k].has(v), `behaviour ${b.id}: "${v}" is not a value of axis "${k}"`);
      }
      for (const id of b.ruleIds ?? []) need(ruleIds.has(id), `behaviour ${b.id}: unknown rule ${id}`);
      if (b.status === 'covered') need((b.ruleIds ?? []).length > 0, `behaviour ${b.id}: covered but no rules`);
      if (b.status === 'unknown') warnings.push(`behaviour ${b.id}: unknown cell (nobody has said what happens)`);
    }
  }
  return { errors, warnings, downgraded };
}

const key = (a, b) => `${a}::${b.id}`;
export function validateReport(j, base, tgt) {
  const errors = [], warnings = [];
  const need = (c, m) => { if (!c) errors.push(m); };
  const VERDICT = ['mirror', 'deviate', 'new', 'dropped'], STANCE = ['worth-mirroring', 'bug', 'does-not-fit'];
  const BASIS = ['decided', 'unexplained', 'inferred'], RISK = ['high', 'medium', 'low'];
  const rules = (inv) => new Map((inv.rules ?? []).map((r) => [r.id, r]));
  const bR = rules(base), tR = rules(tgt);
  const bB = new Set(), tB = new Set();
  for (const a of base.areas) for (const b of a.behaviours ?? []) if (b.status !== 'not-applicable') bB.add(key(a.id, b));
  for (const a of tgt.areas) for (const b of a.behaviours ?? []) if (b.status !== 'not-applicable') tB.add(key(a.id, b));
  const seen = new Set(), ids = new Set();
  for (const it of j.items ?? []) {
    need(it.id && !ids.has(it.id), `item id missing or duplicated: ${it.id}`); ids.add(it.id);
    need(VERDICT.includes(it.verdict), `item ${it.id}: verdict must be ${VERDICT.join('|')}`);
    const br = it.baselineRuleIds ?? [], tr = it.targetRuleIds ?? [];
    for (const id of br) need(bR.has(id), `item ${it.id}: baseline rule ${id} not in baseline inventory`);
    for (const id of tr) need(tR.has(id), `item ${it.id}: target rule ${id} not in target inventory`);
    for (const [side, list, map] of [['baseline', br, bR], ['target', tr, tR]]) for (const id of list) {
      const r = map.get(id);
      if (r?.confidence === 'claimed') need(!['mirror', 'deviate'].includes(it.verdict), `item ${it.id}: ${side} rule ${id} is only claimed in docs; it cannot support a ${it.verdict} verdict`);
    }
    if (['mirror', 'deviate', 'dropped'].includes(it.verdict)) need(br.length, `item ${it.id}: ${it.verdict} needs baseline evidence`);
    if (['mirror', 'deviate', 'new'].includes(it.verdict)) need(tr.length, `item ${it.id}: ${it.verdict} needs target evidence`);
    if (it.baselineBehaviour) { need(bB.has(it.baselineBehaviour), `item ${it.id}: unknown baseline behaviour ${it.baselineBehaviour}`); seen.add('b:' + it.baselineBehaviour); }
    if (it.targetBehaviour) { need(tB.has(it.targetBehaviour), `item ${it.id}: unknown target behaviour ${it.targetBehaviour}`); seen.add('t:' + it.targetBehaviour); }
    if (it.verdict !== 'mirror') {
      need(BASIS.includes(it.basis), `item ${it.id}: basis must be ${BASIS.join('|')}`);
      need(STANCE.includes(it.stance), `item ${it.id}: stance must be ${STANCE.join('|')}`);
      need(it.impact, `item ${it.id}: impact is required`);
      need(it.risk && RISK.includes(it.risk.level) && it.risk.evidence, `item ${it.id}: risk needs level and evidence`);
      if (it.basis === 'decided') need(it.source, `item ${it.id}: decided needs a cited source`);
      if (it.basis === 'unexplained') {
        const o = it.options ?? [];
        need(o.length >= 2 && o.length <= 3, `item ${it.id}: unexplained needs 2-3 options`);
        need(o.filter((x) => x.recommended).length === 1, `item ${it.id}: exactly one option must be recommended`);
      }
    }
  }
  const stepIds = (inv) => new Map(inv.areas.map((a) => [a.id, new Set((a.flow?.steps ?? []).map((x) => x.id))]));
  const bS = stepIds(base), tS = stepIds(tgt), aligned = new Set();
  for (const r of j.alignment ?? []) {
    need(r.baseline || r.target, `alignment row in ${r.areaId} has neither baseline nor target step`);
    need(!r.baseline || bS.get(r.areaId)?.has(r.baseline), `alignment: baseline step ${r.baseline} not in ${r.areaId}`);
    need(!r.target || tS.get(r.areaId)?.has(r.target), `alignment: target step ${r.target} not in ${r.areaId}`);
    need(!r.itemId || ids.has(r.itemId), `alignment: unknown item ${r.itemId}`);
    if (r.itemId) aligned.add(r.itemId);
  }
  for (const a of base.areas.filter((x) => x.state === 'crawled')) {
    if (!(j.alignment ?? []).some((r) => r.areaId === a.id)) warnings.push(`area ${a.id}: no alignment rows, the report cannot show the side-by-side flow`);
  }
  for (const it of j.items ?? []) if (it.verdict !== 'mirror' && !aligned.has(it.id)) warnings.push(`item ${it.id} is not on the side-by-side flow`);
  for (const k of bB) if (!seen.has('b:' + k)) warnings.push(`baseline behaviour ${k} has no verdict (silently skipped?)`);
  for (const k of tB) if (!seen.has('t:' + k)) warnings.push(`target behaviour ${k} has no verdict (silently skipped?)`);
  for (const d of j.decisions ?? []) {
    need(ids.has(d.itemId), `decision for unknown item ${d.itemId}`);
    need(['decided', 'ask-po'].includes(d.status), `decision ${d.itemId}: status must be decided|ask-po`);
    if (d.status === 'decided') need(d.chosen && d.source && d.date, `decision ${d.itemId}: needs chosen, source, date`);
  }
  return { errors, warnings };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [kind, file, ...rest] = process.argv.slice(2);
  const opt = (n) => rest[rest.indexOf(n) + 1];
  let res;
  if (kind === 'inventory') {
    const data = load(file);
    res = validateInventory(data, path.dirname(path.resolve(file)), { fix: rest.includes('--fix') });
    if (rest.includes('--fix') && res.downgraded.length) {
      if (file.endsWith('.json')) fs.writeFileSync(file, JSON.stringify(data, null, 2));
      else console.log('note: rewrite the data block and re-render to keep the downgrade:', JSON.stringify(res.downgraded));
    }
  } else if (kind === 'report') {
    res = validateReport(load(file), load(opt('--baseline')), load(opt('--target')));
  } else { console.error('usage: validate.mjs inventory|report <file> [...]'); process.exit(2); }
  for (const e of res.errors) console.log('ERROR  ' + e);
  for (const w of res.warnings) console.log('warn   ' + w);
  if (res.downgraded?.length) console.log(`downgraded to "read": ${res.downgraded.join(', ')}`);
  console.log(res.errors.length ? `FAIL (${res.errors.length} errors)` : 'OK');
  process.exit(res.errors.length ? 1 : 0);
}
