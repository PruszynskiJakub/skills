#!/usr/bin/env node
// Rebuilds the visible page from its data. Never edit the HTML by hand; edit the data and render again.
//   render.mjs inventory <in.json|in.html> -o <out.html>
//   render.mjs report <judgments.json|report.html> --baseline <inv> --target <inv> -o <out.html>
// Self-contained: no scripts, no network. Flows are aligned step rails, not auto-laid-out graphs.
import fs from 'node:fs';
import path from 'node:path';
import { load, esc, jsonForHtml } from './lib.mjs';
import { validateInventory, validateReport } from './validate.mjs';

const CSS = `
:root{--bg:#f6f5f2;--fg:#1d1b19;--mut:#6b665f;--line:#e2dfd9;--card:#fff;--soft:#faf9f7;
--mirror:#15803d;--deviate:#b45309;--new:#1d4ed8;--dropped:#b91c1c;
--mirror-bg:#e8f5ec;--deviate-bg:#fdf1dc;--new-bg:#e6eefc;--dropped-bg:#fbe7e7;--accent:#1d1b19}
@media(prefers-color-scheme:dark){:root{--bg:#161513;--fg:#f1efea;--mut:#a09a90;--line:#33302b;--card:#201e1b;--soft:#1b1a17;
--mirror:#4ade80;--deviate:#fbbf24;--new:#7aa2ff;--dropped:#f87171;
--mirror-bg:#14281b;--deviate-bg:#2e2412;--new-bg:#16223d;--dropped-bg:#33191a;--accent:#f1efea}}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1120px;margin:0 auto;padding:48px 28px 120px}
a{color:inherit}h1{font-size:2.2rem;line-height:1.15;margin:0 0 6px;letter-spacing:-.02em}
h2{font-size:1.55rem;margin:64px 0 6px;letter-spacing:-.01em}h3{font-size:1.1rem;margin:0}
.eyebrow{font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:var(--mut);font-weight:600}
.sub{color:var(--mut)}.lead{font-size:1.15rem;max-width:760px;margin:14px 0 24px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:20px 24px;margin:14px 0}
.bar{display:flex;height:14px;border-radius:99px;overflow:hidden;margin:14px 0 8px;background:var(--line)}
.bar i{display:block}.legend{display:flex;gap:22px;flex-wrap:wrap;font-size:.92rem}
.legend b{font-size:1.5rem;font-weight:700;margin-right:6px;letter-spacing:-.02em}
.c-mirror{color:var(--mirror)}.c-deviate{color:var(--deviate)}.c-new{color:var(--new)}.c-dropped{color:var(--dropped)}
.bg-mirror{background:var(--mirror)}.bg-deviate{background:var(--deviate)}.bg-new{background:var(--new)}.bg-dropped{background:var(--dropped)}
.teaser{border-left:5px solid var(--dropped);padding:6px 0 6px 20px;margin:28px 0}
.teaser ol{margin:10px 0 0;padding-left:22px}.teaser li{margin:6px 0}
.risk{display:inline-block;font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding:2px 9px;border-radius:99px;margin-left:8px;vertical-align:2px}
.risk.high{background:var(--dropped-bg);color:var(--dropped)}.risk.medium{background:var(--deviate-bg);color:var(--deviate)}.risk.low{background:var(--mirror-bg);color:var(--mirror)}
.chip{display:inline-block;font-size:.8rem;padding:2px 10px;border-radius:99px;border:1px solid var(--line);color:var(--mut);margin:0 6px 6px 0;background:var(--soft)}
.chip.strong{color:var(--fg);font-weight:600}
.warn{border-left:5px solid var(--dropped)}.note{border-left:5px solid var(--deviate)}
/* flow rail */
.rail{margin:18px 0 8px}.rail-head,.rail-row{display:grid;grid-template-columns:minmax(0,1fr) 64px minmax(0,1fr);align-items:stretch}
.rail-head div{font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:var(--mut);font-weight:700;padding:0 4px 10px}
.rail-head div:nth-child(2){text-align:center}
.rail-row{margin-bottom:14px;position:relative}
.step{background:var(--card);border:1.5px solid var(--line);border-radius:12px;padding:12px 16px;position:relative}
.step b{display:block;font-weight:600}.step span.n{display:block;font-size:.9rem;color:var(--mut);margin-top:2px}
.step.decision{border-radius:12px 28px 12px 28px}.step.decision::before{content:"?";position:absolute;left:-11px;top:-11px;width:22px;height:22px;border-radius:50%;background:var(--accent);color:var(--bg);font-size:.8rem;font-weight:700;text-align:center;line-height:22px}
.step.outside{border-style:dashed}.step .tag{font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);font-weight:700;display:block;margin-bottom:2px}
.step.ghost{background:transparent;border-style:dashed;color:var(--mut);display:flex;align-items:center;justify-content:center;font-style:italic}
.row-mirror .step{border-color:var(--mirror)}.row-deviate .step{border-color:var(--deviate);background:var(--deviate-bg)}.row-new .step{border-color:var(--new);background:var(--new-bg)}.row-dropped .step{border-color:var(--dropped);background:var(--dropped-bg)}.row-dropped .step.ghost{background:transparent}
.glyph{display:flex;align-items:center;justify-content:center}.glyph a{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:1.25rem;text-decoration:none;color:#fff}
.glyph .plain{width:10px;height:10px;border-radius:50%;background:var(--line)}
.rail-row:not(:last-child)::after{content:"";position:absolute;left:25%;bottom:-14px;height:14px;border-left:2px solid var(--line)}
@media(max-width:760px){.rail-head,.rail-row{grid-template-columns:1fr}.glyph{justify-content:flex-start;margin:6px 0}.rail-row::after{display:none}}
/* items */
.item{background:var(--card);border:1px solid var(--line);border-left-width:6px;border-radius:14px;padding:22px 26px;margin:18px 0}
.item.v-mirror{border-left-color:var(--mirror)}.item.v-deviate{border-left-color:var(--deviate)}.item.v-new{border-left-color:var(--new)}.item.v-dropped{border-left-color:var(--dropped)}
.item header{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:8px}
.verdict{font-size:.74rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase}
.item p{margin:8px 0}.item .why{color:var(--mut);font-size:.95rem}
details{margin-top:10px}summary{cursor:pointer;color:var(--mut);font-size:.92rem;font-weight:600;padding:4px 0}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:8px}@media(max-width:760px){.cols{grid-template-columns:1fr}}
.cols h4{margin:0 0 6px;font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:var(--mut)}
.rule{font-size:.93rem;padding:10px 12px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:var(--soft)}
.rule small{display:block;color:var(--mut);margin-top:4px}
.opts{list-style:none;padding:0;margin:12px 0 0}.opts li{border:1.5px solid var(--line);border-radius:12px;padding:12px 16px;margin:8px 0;background:var(--soft)}
.opts li.rec{border-color:var(--mirror);background:var(--mirror-bg)}.opts b{display:block}
.rec-tag{font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--mirror);margin-right:8px}
.decided{margin-top:12px;padding:10px 14px;border-radius:10px;background:var(--mirror-bg)}
table{border-collapse:collapse;width:100%;font-size:.93rem}th{font-size:.74rem;text-transform:uppercase;letter-spacing:.07em;color:var(--mut);text-align:left}
td,th{border-bottom:1px solid var(--line);padding:9px 10px;vertical-align:top}code{font-size:.84em;background:var(--soft);padding:1px 6px;border-radius:6px;border:1px solid var(--line)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}.stat{text-align:center}.stat b{display:block;font-size:2rem;letter-spacing:-.02em}`;
const page = (title, body, data) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main>
<script type="application/json" id="process-data">${jsonForHtml(data)}</script></body></html>`;

const GLYPH = { mirror: '=', deviate: '≠', new: '+', dropped: '−' };
const LABEL = { mirror: 'Mirrored', deviate: 'Deviates', new: 'New', dropped: 'Dropped' };
const STANCE = { 'worth-mirroring': 'Worth mirroring', bug: 'A bug, do not carry over', 'does-not-fit': "Doesn't fit the new process" };
const LIVES = { 'in-system': 'In the system', 'outside-system': 'Outside the system, a person does it', implicit: 'Implicit side effect' };
const CONF = { read: 'Read in the code', observed: 'Observed by running it', claimed: 'Claimed in docs, not verified in code' };

const stepBox = (s, ghostText) => {
  if (!s) return `<div class="step ghost">${esc(ghostText ?? 'no counterpart')}</div>`;
  return `<div class="step ${esc(s.kind ?? 'step')}">${s.kind === 'outside' ? '<span class="tag">Outside the system</span>' : ''}<b>${esc(s.label)}</b>${s.note ? `<span class="n">${esc(s.note)}</span>` : ''}</div>`;
};
const rulesLookup = (inv) => new Map((inv.rules ?? []).map((r) => [r.id, r]));
const ruleCard = (r) => `<div class="rule">${esc(r.text)}${r.docClaim ? `<small>Docs say: ${esc(r.docClaim)}</small>` : ''}<small>${esc(LIVES[r.livesIn])} · ${esc(CONF[r.confidence])}${r.claimedObserved ? ' (claimed observed, not backed)' : ''}${r.knownBug ? ' · known bug' : ''}${r.surprise ? ' · surprise' : ''}<br>${esc((r.evidence ?? []).join('; '))}${r.artifact ? ' · artifact ' + esc(r.artifact) : ''}</small></div>`;

function inventoryPage(inv, dir) {
  const v = validateInventory(structuredClone(inv), dir, { fix: true });
  const notDone = inv.areas.filter((a) => a.state !== 'crawled');
  const unknown = inv.areas.flatMap((a) => (a.behaviours ?? []).filter((b) => b.status === 'unknown').map((b) => b.story));
  const claimed = (inv.rules ?? []).filter((r) => r.claimedObserved || v.downgraded.includes(r.id));
  const surprises = (inv.rules ?? []).filter((r) => r.surprise);
  const obs = (inv.rules ?? []).filter((r) => r.confidence === 'observed').length;
  const body = `<div class="eyebrow">${esc(inv.role)} inventory</div><h1>${esc(inv.system)}</h1>
<p class="sub">Version ${esc(inv.version)}${inv.commit ? ' · ' + esc(inv.commit) : ''} · crawled ${esc(inv.crawledAt ?? '')}</p>
<div class="card stats"><div class="stat"><b>${inv.areas.filter((a) => a.state === 'crawled').length}/${inv.areas.length}</b>areas crawled</div><div class="stat"><b>${(inv.rules ?? []).length}</b>rules found</div><div class="stat"><b>${obs}</b>observed by running</div><div class="stat"><b>${surprises.length}</b>surprises</div><div class="stat"><b>${unknown.length}</b>unknown cases</div></div>
${obs === 0 && (inv.rules ?? []).length ? '<div class="card note"><b>Nothing was run.</b> Every rule comes from reading code or documents, so treat them as claims, not facts.</div>' : ''}
${notDone.length ? `<div class="card warn"><b>Not crawled</b><ul>${notDone.map((a) => `<li><b>${esc(a.name)}</b> (${esc(a.state)}): ${esc(a.reason)}</li>`).join('')}</ul></div>` : ''}
${claimed.length ? `<div class="card warn"><b>Claimed as observed but not backed by an artifact</b>, shown as read<ul>${claimed.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul></div>` : ''}
${(inv.rules ?? []).some((r) => r.confidence === 'claimed') ? `<div class="card note"><b>Claims not verified in code</b> (from docs, interviews or tickets; things a person does, or behaviour the code does not show)<ul>${(inv.rules ?? []).filter((r) => r.confidence === 'claimed').map((r) => `<li>${esc(r.text)} <span class="sub">(${esc((r.evidence ?? []).join('; '))})</span></li>`).join('')}</ul></div>` : ''}
${surprises.length ? `<div class="card note"><b>Surprises</b>, where the evidence contradicts the docs or the code<ul>${surprises.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul></div>` : ''}
${inv.areas.filter((a) => a.state === 'crawled').map((a) => `<h2 id="${esc(a.id)}">${esc(a.name)}</h2><p class="lead">${esc(a.framing ?? '')}</p>
${a.flow?.steps?.length ? `<div class="rail"><div class="rail-head"><div>How it works</div></div>${a.flow.steps.map((s) => `<div class="rail-row" style="grid-template-columns:minmax(0,640px)">${stepBox(s)}</div>`).join('')}</div>` : ''}
<h3 style="margin-top:28px">What can happen</h3><table><tr><th>Behaviour</th><th>Case</th><th>Status</th></tr>${(a.behaviours ?? []).map((b) => `<tr><td>${esc(b.story)}</td><td class="sub">${esc(Object.entries(b.cell ?? {}).map(([k, x]) => `${k}: ${x}`).join(' · '))}</td><td>${esc(b.status)}</td></tr>`).join('')}</table>
<h3 style="margin-top:28px">Rules and assumptions</h3>${(inv.rules ?? []).filter((r) => r.areaId === a.id).map((r) => `<div class="rule"><b>${esc(r.text)}</b>${r.docClaim ? `<br><span class="sub">Docs say: ${esc(r.docClaim)}</span>` : ''}${r.assumption ? `<br><span class="sub">Assumes: ${esc(r.assumption)}</span>` : ''}<small>${esc(LIVES[r.livesIn])} · ${esc(CONF[r.confidence])}${r.baselineVersion ? ' · ' + esc(r.baselineVersion) : ''}${r.knownBug ? ' · known bug' : ''}${r.surprise ? ' · surprise' : ''}${r.claimedObserved ? ' · claimed observed, not backed' : ''}<br>${esc((r.evidence ?? []).join('; '))}${r.artifact ? ' · artifact ' + esc(r.artifact) : ''}</small></div>`).join('')}
${a.keepInMind ? `<div class="card note"><b>Keep in mind.</b> ${esc(a.keepInMind)}</div>` : ''}`).join('')}`;
  return page(`${inv.system} ${inv.role} inventory`, body, inv);
}

function reportPage(j, base, tgt) {
  const items = j.items ?? [];
  const dec = new Map((j.decisions ?? []).map((d) => [d.itemId, d]));
  const byItem = new Map(items.map((i) => [i.id, i]));
  const diffs = items.filter((i) => i.verdict !== 'mirror');
  const open = diffs.filter((i) => i.basis === 'unexplained' && dec.get(i.id)?.status !== 'decided');
  const rank = { high: 0, medium: 1, low: 2 };
  open.sort((a, b) => rank[a.risk.level] - rank[b.risk.level]);
  const n = (v) => items.filter((i) => i.verdict === v).length;
  const total = items.length || 1;
  const bR = rulesLookup(base), tR = rulesLookup(tgt);
  const notReached = [...base.areas.map((a) => ['baseline', a]), ...tgt.areas.map((a) => ['target', a])].filter(([, a]) => a.state !== 'crawled');
  const clashes = [...base.rules.map((r) => [base.system, r]), ...tgt.rules.map((r) => [tgt.system, r])].filter(([, r]) => r.surprise && r.docClaim);
  const highOpen = open.filter((i) => i.risk.level === 'high').length;
  const nothingRun = ![...base.rules, ...tgt.rules].some((r) => r.confidence === 'observed');

  const itemCard = (i) => {
    const d = dec.get(i.id);
    const br = (i.baselineRuleIds ?? []).map((id) => bR.get(id)).filter(Boolean), tr = (i.targetRuleIds ?? []).map((id) => tR.get(id)).filter(Boolean);
    const basis = d?.status === 'decided' ? `Decided by you: ${d.chosen}` : i.basis === 'decided' ? `Decided: ${i.source}` : i.basis === 'inferred' ? 'Inferred, a guess from the code' : 'No decision on record';
    return `<article class="item v-${esc(i.verdict)}" id="${esc(i.id)}"><header><span class="verdict c-${esc(i.verdict)}">${esc(LABEL[i.verdict])}</span><h3>${esc(i.title)}</h3>${i.risk ? `<span class="risk ${esc(i.risk.level)}">${esc(i.risk.level)} risk</span>` : ''}</header>
${i.impact ? `<p>${esc(i.impact)}</p>` : ''}
${i.verdict !== 'mirror' ? `<div><span class="chip strong">${esc(basis)}</span>${i.stance ? `<span class="chip">${esc(STANCE[i.stance])}</span>` : ''}${i.risk?.lowConfidence ? '<span class="chip">Low confidence</span>' : ''}</div>${i.risk ? `<p class="why">Why this risk: ${esc(i.risk.evidence)}</p>` : ''}` : ''}
${i.basis === 'unexplained' && i.options ? `<ul class="opts">${i.options.map((o) => `<li class="${o.recommended ? 'rec' : ''}"><b>${o.recommended ? '<span class="rec-tag">Recommended</span>' : ''}${esc(o.label)}</b><span class="sub">${esc(o.tradeoff)}</span></li>`).join('')}</ul>` : ''}
${d ? `<div class="decided"><b>${d.status === 'decided' ? 'Your decision' : 'Asked the PO'}:</b> ${esc(d.chosen ?? d.note ?? '')} <span class="sub">(${esc(d.source ?? '')}, ${esc(d.date ?? '')})</span></div>` : ''}
${br.length || tr.length ? `<details><summary>Evidence: what each system does</summary><div class="cols"><div><h4>${esc(base.system)}</h4>${br.map(ruleCard).join('') || '<p class="sub">Nothing found.</p>'}</div><div><h4>${esc(tgt.system)}</h4>${tr.map(ruleCard).join('') || '<p class="sub">Nothing found.</p>'}</div></div></details>` : ''}</article>`;
  };

  const area = (a) => {
    const id = a.id;
    const bs = new Map((a.flow?.steps ?? []).map((s) => [s.id, s]));
    const ta = tgt.areas.find((x) => x.id === id);
    const ts = new Map((ta?.flow?.steps ?? []).map((s) => [s.id, s]));
    const rows = (j.alignment ?? []).filter((r) => r.areaId === id);
    const its = items.filter((i) => i.areaId === id);
    const mir = its.filter((i) => i.verdict === 'mirror'), dif = its.filter((i) => i.verdict !== 'mirror');
    const rail = rows.length ? `<div class="rail"><div class="rail-head"><div>${esc(base.system)} today</div><div></div><div>${esc(tgt.system)}</div></div>${rows.map((r) => {
      const it = r.itemId ? byItem.get(r.itemId) : null, v = it?.verdict ?? 'mirror';
      const ghost = v === 'dropped' ? 'Not in the target' : v === 'new' ? 'Not in the baseline' : 'no counterpart';
      return `<div class="rail-row row-${esc(v)}">${stepBox(bs.get(r.baseline), ghost)}<div class="glyph">${it ? `<a href="#${esc(it.id)}" class="bg-${esc(v)}" title="${esc(LABEL[v])}: ${esc(it.title)}">${GLYPH[v]}</a>` : '<span class="plain"></span>'}</div>${stepBox(ts.get(r.target), ghost)}</div>`;
    }).join('')}</div>` : '<p class="sub">No aligned flow was written for this area.</p>';
    return `<h2 id="area-${esc(id)}">${esc(a.name)}</h2><p class="lead">${esc(a.framing ?? '')}</p>
<h3>The process side by side</h3><p class="sub">Read each row left to right. The symbol in the middle says what happened to that step; click it to jump to the explanation.</p>${rail}
<h3 style="margin-top:36px">What differs</h3>${dif.map(itemCard).join('') || '<p class="sub">Nothing differs.</p>'}
${mir.length ? `<details><summary>${mir.length} mirrored, nothing to decide</summary>${mir.map(itemCard).join('')}</details>` : ''}`;
  };

  const seg = (v) => `<i class="bg-${v}" style="width:${(100 * n(v)) / total}%"></i>`;
  const body = `<div class="eyebrow">Baseline to target comparison</div><h1>${esc(base.system)} → ${esc(tgt.system)}</h1>
<p class="sub">Baseline ${esc(base.version)}<br>Target ${esc(tgt.version)} · ${esc(j.generatedAt ?? '')}</p>
<p class="lead">${items.length} behaviours compared. ${diffs.length} differ, and ${open.length ? `<b>${open.length} of those have no recorded decision${highOpen ? `, ${highOpen} at high risk` : ''}</b>` : 'all of those have a recorded decision'}.</p>
<div class="card"><div class="bar">${seg('mirror')}${seg('deviate')}${seg('new')}${seg('dropped')}</div>
<div class="legend"><span><b class="c-mirror">${n('mirror')}</b>mirrored</span><span><b class="c-deviate">${n('deviate')}</b>deviate</span><span><b class="c-new">${n('new')}</b>new</span><span><b class="c-dropped">${n('dropped')}</b>dropped</span></div></div>
${open.length ? `<div class="teaser"><div class="eyebrow">Needs a decision</div><ol>${open.map((i) => `<li><a href="#dec-${esc(i.id)}"><b>${esc(i.title)}</b></a><span class="risk ${esc(i.risk.level)}">${esc(i.risk.level)}</span></li>`).join('')}</ol></div>` : ''}
${nothingRun ? '<div class="card note"><b>Nothing was run.</b> Every finding is what the code says, read from the source. Documents were used only to know where to look.</div>' : ''}
${clashes.length ? `<div class="card warn"><b>Where the documents and the code disagree</b><ul>${clashes.map(([sys, r]) => `<li>${esc(r.text)}<br><span class="sub"><b>${esc(sys)} code</b> vs docs: ${esc(r.docClaim)}</span></li>`).join('')}</ul></div>` : ''}
${notReached.length ? `<div class="card warn"><b>Not covered</b><ul>${notReached.map(([r, a]) => `<li>${esc(r)}: <b>${esc(a.name)}</b> (${esc(a.state)}): ${esc(a.reason)}</li>`).join('')}</ul></div>` : ''}
${base.areas.filter((a) => a.state === 'crawled').map(area).join('')}
<h2 id="decisions">Decisions needed</h2><p class="sub">Highest risk first. Each has a recommendation, and the choice is yours or the PO's.</p>
${open.map((i, k) => `<div class="item v-dropped" id="dec-${esc(i.id)}"><header><span class="verdict">${k + 1}</span><h3>${esc(i.title)}</h3><span class="risk ${esc(i.risk.level)}">${esc(i.risk.level)} risk</span></header><p>${esc(i.impact)}</p><ul class="opts">${i.options.map((o) => `<li class="${o.recommended ? 'rec' : ''}"><b>${o.recommended ? '<span class="rec-tag">Recommended</span>' : ''}${esc(o.label)}</b><span class="sub">${esc(o.tradeoff)}</span></li>`).join('')}</ul><p class="why"><a href="#${esc(i.id)}">See the full context</a></p></div>`).join('') || '<p class="sub">None open.</p>'}`;
  return page(`${base.system} to ${tgt.system} comparison`, body, j);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [kind, file, ...rest] = process.argv.slice(2);
  const opt = (n) => rest[rest.indexOf(n) + 1];
  const out = opt('-o');
  if (!out) { console.error('usage: render.mjs inventory|report <file> [--baseline f --target f] -o out.html'); process.exit(2); }
  const data = load(file), dir = path.dirname(path.resolve(file));
  const base = kind === 'report' && load(opt('--baseline')), tgt = kind === 'report' && load(opt('--target'));
  // Never render data that fails validation; unbacked "observed" rules are downgraded on the page, not refused.
  const { errors } = kind === 'inventory' ? validateInventory(structuredClone(data), dir, { fix: true }) : validateReport(data, base, tgt);
  if (errors.length) { for (const e of errors) console.error('ERROR  ' + e); console.error(`not rendered: run validate.mjs ${kind} and fix the data`); process.exit(1); }
  const html = kind === 'inventory' ? inventoryPage(data, dir) : reportPage(data, base, tgt);
  fs.writeFileSync(out, html);
  console.log('wrote', out);
}
