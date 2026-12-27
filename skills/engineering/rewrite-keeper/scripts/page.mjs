#!/usr/bin/env node
// node page.mjs rewrite.json page.html --root <folder the evidence paths start from>
// Checks the data, then draws one offline page. Data format: ../references/page.md. A page can be read back as data.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEIGHT = ['high', 'medium', 'low'], VERDICT = ['holds', 'weaker', 'unchecked'], BY = ['ran', 'read', 'told'];
const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

export function load(file) {
  const text = readFileSync(file, 'utf8');
  const m = text.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  return JSON.parse(m ? m[1] : text);
}

// root: where evidence paths start; dir: where the data file is, for saved proof output
export function check(d, root, dir) {
  const bad = [], need = (ok, m) => { if (!ok) bad.push(m); };
  need(d.title && d.answer, 'title and answer are required');
  need(d.old?.name, 'old.name is required');
  const steps = list(d.walk), rules = list(d.rules), ids = new Set(steps.map((s) => s.id));
  need(steps.length > 1, 'walk needs the steps of the process');
  need(ids.size === steps.length, 'two steps share an id');
  need(new Set(rules.map((r) => r.id)).size === rules.length, 'two rules share an id');
  for (const s of steps) {
    need(s.id && (s.old || s.new), `step ${s.id}: needs an id, and old or new text`);
    if (d.new && !s.same) need(rules.some((r) => r.at === s.id), `step ${s.id}: differs, but no rule explains it (or say "same": true)`);
    if (s.same) need(s.old, `step ${s.id}: "same" needs the old text`);
  }
  const place = (where, label) => {
    const m = String(where).match(/^(.+?)(?::(\d+)(?:-(\d+))?)?$/), file = resolve(root, m[1]);
    if (!existsSync(file) || !statSync(file).isFile()) return bad.push(`${label}: no such file: ${where}`);
    const lines = readFileSync(file, 'utf8').split('\n').length;
    if (+(m[3] || m[2] || 0) > lines) bad.push(`${label}: ${m[1]} has only ${lines} lines: ${where}`);
  };
  for (const r of rules) {
    const at = `rule ${r.id}`;
    need(r.id && r.title && r.old && r.follows, `${at}: needs id, title, old and follows`);
    need(!d.new || r.new, `${at}: needs new`);
    need(ids.has(r.at), `${at}: "at" is not a step of the walk: ${r.at}`);
    need(WEIGHT.includes(r.weight), `${at}: weight must be ${WEIGHT.join(', ')}`);
    need(!!r.chosen?.by !== !!r.chosen?.looked, `${at}: chosen needs either "by" (the record of the decision) or "looked" (where you searched and found none)`);
    const o = list(r.options);
    if (r.chosen?.looked && r.weight !== 'low') need(o.length > 1 && o.filter((x) => x.recommended).length === 1, `${at}: an open choice needs 2 or more options, exactly one recommended`);
    need(BY.includes(r.sure?.by) && VERDICT.includes(r.sure?.verdict), `${at}: sure needs by (${BY.join(', ')}) and verdict (${VERDICT.join(', ')})`);
    if (r.sure?.by === 'ran') {
      const f = r.sure.output && resolve(dir, r.sure.output);
      need(f && existsSync(f) && statSync(f).size > 0 && r.sure.shows, `${at}: "ran" needs "output", a saved non-empty file, and "shows", what it proved`);
    }
    if (r.sure?.by === 'told') need(r.sure.shows, `${at}: "told" needs "shows": who or what says so`);
    else need(list(r.evidence).some((e) => /:\d+/.test(e)), `${at}: needs evidence with a line, path/file.ext:12`);
    for (const e of list(r.evidence)) place(e, at);
  }
  return bad;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (x1, y1, x2, y2) => `M${x1} ${y1}L${x2} ${y2}`;

// The user's shared look when it is installed next to this skill; a plain one otherwise.
function look() {
  const me = dirname(dirname(fileURLToPath(import.meta.url))), tail = 'visual-language/languages/sketch';
  const at = [join(me, '../../communication', tail), join(me, '..', tail)].find((p) => existsSync(join(p, 'sketch.css')));
  if (!at) return { line: plain, curl: (x, y) => plain(x, y, x + 40, y), css: ':root{color-scheme:light dark;--canvas:light-dark(#fdfdfc,#1c1c1e);--ink:light-dark(#1e1e1e,#e6e6ea);--muted:light-dark(#6a6a73,#a3a3ae);--island:light-dark(#fff,#26262a);--edge:light-dark(#d9d9e0,#3d3d44);--read:#8b8b96;--violet:light-dark(#6741d9,#b197fc);--orange:light-dark(#c2540a,#ffa94d);--red:light-dark(#e03131,#ff7b7b);--accent-soft:light-dark(#ece6ff,#383055);--hand:Georgia,serif;--text:system-ui,sans-serif;--mono:ui-monospace,monospace}.sk-canvas{background:var(--canvas);color:var(--ink)}' };
  const font = (n) => readFileSync(join(at, n)).toString('base64');
  const css = readFileSync(join(at, 'sketch.css'), 'utf8').replace('{{EXCALIFONT}}', font('excalifont.woff2')).replace('{{EXCALIFONT_EXT}}', font('excalifont-latin-ext.woff2'));
  return { css, ...new Function(readFileSync(join(at, 'sketch.js'), 'utf8') + ';return sketch')() };
}

const CSS = `
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;min-height:100vh;font:16px/1.5 var(--text)}
h1,h2,h3{font-family:var(--hand);font-weight:400;line-height:1.2;margin:0}a{color:var(--violet)}
#page{display:grid;grid-template-columns:minmax(0,1fr) 440px;gap:32px;max-width:1560px;margin:0 auto;padding:32px 28px}
#top{grid-column:1/-1;max-width:900px}#top h1{font-size:36px}#top p{font-size:19px;margin:10px 0 0}
#key{display:flex;flex-wrap:wrap;gap:6px 24px;margin:0 0 18px;color:var(--muted);font-size:14px}#key span{display:flex;align-items:center;gap:8px}#key svg{width:52px;height:20px}
.row{display:grid;grid-template-columns:minmax(0,1fr) 104px minmax(0,1fr);align-items:stretch;padding-bottom:26px;position:relative}
.one .row{grid-template-columns:minmax(0,680px)}.one .mid,.one .new{display:none}
.lanes h2{font-size:25px}.lanes small{font:14px var(--text);color:var(--muted);display:block}
.step{background:var(--island);border:1.6px solid var(--edge);border-radius:14px 11px 15px 10px;padding:13px 16px;position:relative}
.step .who{font:16px/1.2 var(--hand);color:var(--orange);display:block;margin-bottom:2px}
.step.out{border-style:dashed;border-color:var(--orange)}.step.none{background:none;border-style:dashed;color:var(--muted);display:grid;place-items:center;font:17px var(--hand)}
.row:not(:last-child) .step:not(.none):after{content:"";position:absolute;left:28px;bottom:-25px;height:22px;border-left:1.8px solid var(--read)}
.mid{display:grid;place-items:center}.mid svg,#key svg{overflow:visible;fill:none;stroke-linecap:round}.mid svg{width:104px;height:44px}
.same{stroke:var(--read);stroke-width:1.5}.chosen{stroke:var(--ink);stroke-width:2.4}.open{stroke:var(--red);stroke-width:3;stroke-dasharray:9 8}
.mid text,#key text{font:24px var(--hand);stroke:var(--canvas);stroke-width:7px;paint-order:stroke;text-anchor:middle;fill:var(--ink)}.mid text.q,#key text.q{fill:var(--red)}
.pins{display:flex;flex-direction:column;gap:7px;margin-top:10px;align-items:flex-start}
.pin{display:flex;gap:9px;text-decoration:none;color:var(--ink);font:15px/1.35 var(--text);padding:4px 8px 4px 4px;border-radius:9px}.pin:hover,.pin.on{background:var(--accent-soft)}
.n{flex:none;width:24px;height:24px;border-radius:50%;font:15px/24px var(--hand);text-align:center;background:var(--red);color:var(--canvas)}.n.ok{background:none;color:var(--ink);box-shadow:inset 0 0 0 1.6px var(--ink)}
#key text{font-size:18px;stroke-width:4px}
#side{position:sticky;top:20px;align-self:start;max-height:calc(100vh - 40px);overflow:auto;background:var(--island);border:1px solid var(--edge);border-radius:14px;box-shadow:0 2px 12px rgb(0 0 0/.08);padding:20px 24px}
#side h2{font-size:26px}#side h3{font-size:19px;color:var(--muted);margin:18px 0 3px}#side p{margin:0}#side section+section{margin-top:44px}.js #side section{margin:0;scroll-margin-top:24px}
.two{display:grid;gap:10px;margin-top:14px}.two div{border-left:3px solid var(--edge);padding-left:12px}.two .now{border-color:var(--violet)}.two b{font:17px var(--hand);color:var(--muted);display:block}
.why{padding:10px 14px;border-radius:10px;border:1.6px solid var(--edge)}.why.no{border:2px dashed var(--red)}
.opt{margin:8px 0;padding:9px 13px;border:1.4px solid var(--edge);border-radius:10px}.opt.rec{border-color:var(--violet);background:var(--accent-soft)}.opt i{font:16px var(--hand);color:var(--violet);display:block}.opt small{display:block;color:var(--muted);font-size:14px}
.src{font:13px/1.5 var(--mono);color:var(--muted);overflow-wrap:anywhere;margin:0;padding:0;list-style:none}pre{font:13px/1.45 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;background:var(--canvas);border:1px solid var(--edge);border-radius:8px;padding:9px 11px;margin:8px 0 0}
#side ol,#side ul.gaps{margin:8px 0 0;padding:0;list-style:none}ul.gaps li{margin:0 0 7px;padding-left:16px;position:relative}ul.gaps li:before{content:"?";position:absolute;left:0;color:var(--red);font-family:var(--hand)}
nav{display:flex;justify-content:space-between;margin-bottom:12px;font:17px var(--hand)}
@media(max-width:1000px){#page{display:block;padding:18px 14px}#side{position:static;max-height:none;margin-top:22px;scroll-margin-top:10px}.row{grid-template-columns:minmax(0,1fr) 46px minmax(0,1fr)}.mid svg{width:46px}.step{padding:10px}#top h1{font-size:29px}}
@media(max-width:620px){.row{grid-template-columns:1fr;gap:8px}.mid svg{width:104px;height:30px}.lanes .mid{display:none}.row:not(:last-child) .step:after{display:none}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;

export function draw(d, outputs = {}) {
  const L = look(), two = !!d.new, steps = list(d.walk);
  const rank = (r) => (r.chosen.by ? 10 : 0) + WEIGHT.indexOf(r.weight);
  const rules = [...list(d.rules)].sort((a, b) => rank(a) - rank(b)).map((r, i) => ({ ...r, n: i + 1 })), open = rules.filter((r) => r.chosen.looked);
  const mark = (kind, seed, w = 104, h = 44) => {
    const y = h / 2, s = { seed, bow: .05, wobble: 1.4 };
    const at = kind === 'open' ? '<text class="q"' : '<text';
    return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="${kind}" d="${L.line(5, y, w - 5, y, s)}"/>${kind === 'same' ? '' : `${at} x="${w / 2}" y="${y + 8}">${kind === 'open' ? '?' : '≠'}</text>`}</svg>`;
  };
  const of = (s) => rules.filter((r) => r.at === s.id);
  const kind = (s) => (of(s).some((r) => r.chosen.looked) ? 'open' : of(s).length ? 'chosen' : 'same');
  const say = { same: 'the same', chosen: 'different, on purpose', open: 'different, and nobody decided it' };
  const num = (r) => `<span class="n${r.chosen.by ? ' ok' : ''}">${r.n}</span>`;
  const pin = (r) => `<a class="pin" href="#r-${esc(r.id)}">${num(r)}<span>${esc(r.title)}</span></a>`;
  const box = (text, s, side) => (text ? `<div class="step ${side}${s.outside ? ' out' : ''}"><span class="who">${esc(s.who ?? '')}${s.outside ? ' (by hand, outside the system)' : ''}</span>${esc(text)}` : `<div class="step none ${side}"><span>not there</span>`);
  const row = (s) => { const pins = of(s).length ? `<div class="pins">${of(s).map(pin).join('')}</div>` : '', now = s.same ? s.old : s.new; // pins sit where the reader decides: on the new side
    return `<div class="row" id="s-${esc(s.id)}">${box(s.old, s, 'old')}${two ? '' : pins}</div><div class="mid" role="img" aria-label="${say[kind(s)]}">${mark(kind(s), s.id)}</div>${box(now, s, 'new')}${two ? pins : ''}</div></div>`; };
  const SURE = { ran: 'Tested by running a script', read: 'Read in the code', told: 'Somebody says so; not in the code' }, HOLD = { holds: 'and it held', weaker: 'and it turned out smaller than first thought', unchecked: 'but nobody has tried to break it' };
  const rule = (r, i) => `<section id="r-${esc(r.id)}"><nav><a href="#start">All of them</a><span>${rules[i - 1] ? `<a href="#r-${esc(rules[i - 1].id)}">Back</a>` : ''} ${rules[i + 1] ? `<a href="#r-${esc(rules[i + 1].id)}">Next</a>` : ''}</span></nav>
<h2>${esc(r.title)}</h2><div class="two"><div><b>${two ? 'Old' : 'Today'}</b>${esc(r.old)}</div>${two ? `<div class="now"><b>${d.new.plan ? 'Planned' : 'New'}</b>${esc(r.new)}</div>` : ''}</div>
<h3>What follows</h3><p>${esc(r.follows)}</p>
<h3>Chosen?</h3><p class="why${r.chosen.by ? '' : ' no'}">${r.chosen.by ? `Yes: ${esc(r.chosen.by)}` : `Nobody has said. Looked in: ${esc(r.chosen.looked)}`}</p>
${list(r.options).length ? `<h3>${r.chosen.by ? 'Next' : 'Your move'}</h3>${list(r.options).map((o) => `<div class="opt${o.recommended ? ' rec' : ''}">${o.recommended ? '<i>I would do this</i>' : ''}${esc(o.text)}<small>${esc(o.cost)}</small></div>`).join('')}` : ''}
<h3>How sure</h3><p>${SURE[r.sure.by]}, ${HOLD[r.sure.verdict]}. ${esc(r.sure.shows)}</p>${outputs[r.id] ? `<pre>${esc(outputs[r.id])}</pre>` : ''}
${list(r.evidence).length ? `<h3>Where</h3><ul class="src">${list(r.evidence).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}</section>`;
  const settled = rules.filter((r) => r.chosen.by), items = (rs) => `<ol>${rs.map((r) => `<li>${pin(r)}</li>`).join('')}</ol>`;
  const start = `<section id="start"><h2>${open.length ? (two ? 'Nobody decided these' : 'Worth discussing') : 'Nothing left to decide'}</h2>${open.length ? '<p>Worst consequence first. Pick one to see what follows from it.</p>' : ''}${items(open)}
${settled.length ? `<h3>${two ? 'Changed on purpose' : 'Meant to be this way'}</h3>${items(settled)}` : ''}${list(d.gaps).length ? `<h3>Not known</h3><ul class="gaps">${list(d.gaps).map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}</section>`;
  const key = two ? `<div id="key">${['same', 'chosen', 'open'].map((k) => `<span>${mark(k, 'k' + k, 52, 20).replace('y="18"', 'y="17"')}${say[k]}</span>`).join('')}</div>` : '';
  const lane = (s, c) => `<div class="${c}"><h2>${esc(s?.name)}</h2><small>${esc(s?.version ?? '')}${s?.plan ? ' (a plan, not built)' : ''}</small></div>`;
  return `<!DOCTYPE html><html lang="${esc(d.lang ?? 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)}</title><style>${L.css}${CSS}</style></head>
<body class="sk-canvas"><div id="page"><header id="top"><h1>${esc(d.title)}</h1><p>${esc(d.answer)}</p></header>
<main class="${two ? '' : 'one'}">${key}<div class="row lanes">${lane(d.old, 'old')}<div class="mid"></div>${lane(d.new, 'new')}</div>${steps.map(row).join('')}</main>
<aside id="side" aria-live="polite">${start}${rules.map(rule).join('')}</aside></div>
<script type="application/json" id="data">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>
<script>const S=[...document.querySelectorAll('#side section')],P=document.querySelectorAll('.pin');document.body.classList.add('js');
function show(){const id=decodeURIComponent(location.hash.slice(1)),t=S.find(s=>s.id===id)||S[0];S.forEach(s=>s.hidden=s!==t);P.forEach(p=>p.classList.toggle('on',p.hash==='#'+t.id));const a=document.getElementById('side');a.scrollTop=0;
if(t!==S[0]){const m=document.querySelector('main .pin.on');if(innerWidth>1000&&m)m.scrollIntoView({block:'center'});else a.scrollIntoView()}}
addEventListener('hashchange',show);show()</script></body></html>`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), i = args.indexOf('--root'), root = i < 0 ? process.cwd() : args.splice(i, 2)[1], [src, out] = args;
  if (!src || !out) { console.error('usage: node page.mjs rewrite.json page.html --root <folder the evidence paths start from>'); process.exit(2); }
  const d = load(src), dir = dirname(resolve(src)), bad = check(d, root, dir);
  if (bad.length) { console.error(bad.join('\n') + `\nnot drawn: ${bad.length} to fix in the data`); process.exit(1); }
  const outputs = Object.fromEntries(list(d.rules).filter((r) => r.sure.by === 'ran').map((r) => { const t = readFileSync(resolve(dir, r.sure.output), 'utf8').trim(); return [r.id, t.length > 900 ? t.slice(0, 900) + '\n…' : t]; }));
  writeFileSync(out, draw(d, outputs));
  const open = list(d.rules).filter((r) => r.chosen.looked).length;
  console.log(`${out}\n${list(d.walk).length} steps, ${list(d.rules).length} rules, ${open} nobody decided, ${list(d.rules).filter((r) => r.sure.by === 'ran').length} tested by a script`);
}
