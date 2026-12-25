#!/usr/bin/env node
// map.mjs check | seen <skill>... | draw <page.html>   [--skills <folder>] [--record skill-map.json] [--language <build.mjs>]
import{readFileSync as R,writeFileSync as W,existsSync as X,readdirSync,mkdtempSync,rmSync}from'node:fs';
import{join,dirname,basename,resolve,relative}from'node:path';import{fileURLToPath}from'node:url';import{createHash}from'node:crypto';import{spawnSync}from'node:child_process';import{tmpdir}from'node:os';
const args=process.argv.slice(2),opt=(k,d)=>{const i=args.indexOf(k);return i<0?d:args.splice(i,2)[1]};
const file=resolve(opt('--record','skill-map.json')),root=dirname(file),folder=opt('--skills'),lang=opt('--language'),[cmd,...rest]=args;
const die=(m,c=1)=>{console.error(m);process.exit(c)};
if(!['check','seen','draw'].includes(cmd)||cmd=='draw'&&!rest[0]||cmd=='seen'&&!rest.length)die('usage: map.mjs check | seen <skill>... | draw <page.html>  [--skills <folder>] [--record <file>]',2);
let M;try{M=X(file)?JSON.parse(R(file,'utf8')):{}}catch(e){die(`${file} is not valid JSON: ${e.message}`)}
M={title:'Artifacts are knots, skills are strings',folder:'skills',jobs:{},artifacts:{},skills:{},absent:{},missing:[],declined:[],...M};if(folder)M.folder=folder;
const base=join(root,M.folder);if(!X(base))die(`no folder ${base}; pass --skills <folder>`,2);
// every SKILL.md under the folder
const SKIP=/^(\.git|node_modules|__pycache__)$/,here={},twice=[];(function walk(d){const es=readdirSync(d,{withFileTypes:true});if(es.some(e=>e.name=='SKILL.md')){const n=basename(d);here[n]?twice.push(n):here[n]=d}for(const e of es)if(e.isDirectory()&&!SKIP.test(e.name))walk(join(d,e.name))})(base);
if(!Object.keys(here).length)die(`no SKILL.md under ${base}`,2);
const files=d=>readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1).flatMap(e=>e.isDirectory()?(SKIP.test(e.name)||X(join(d,e.name,'SKILL.md'))?[]:files(join(d,e.name))):e.name.startsWith('.')?[]:[join(d,e.name)]);
const print=n=>{const h=createHash('sha256');for(const f of files(here[n]))h.update(relative(here[n],f)+'\0').update(R(f));return h.digest('hex').slice(0,12)};
function save(){const o=(v,pad)=>Object.entries(v).length?`{\n${Object.entries(v).map(([k,x])=>`${pad}  ${JSON.stringify(k)}: ${JSON.stringify(x)}`).join(',\n')}\n${pad}}`:'{}',a=(v,pad)=>v.length?`[\n${v.map(x=>`${pad}  ${JSON.stringify(x)}`).join(',\n')}\n${pad}]`:'[]';
 const sk=Object.entries(M.skills).sort(([a],[b])=>a<b?-1:1).map(([k,s])=>`    ${JSON.stringify(k)}: {${s.seen?` "seen": ${JSON.stringify(s.seen)},`:''}\n      "jobs": ${a(s.jobs||[],'      ')},\n      "ties": ${a(s.ties||[],'      ')},\n      "calls": ${a(s.calls||[],'      ')} }`).join(',\n');
 const known=['jobs','artifacts','skills','absent','missing','declined','layout'],top=Object.entries(M).filter(([k])=>!known.includes(k)).map(([k,v])=>`  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('');
 W(file,`{\n${top}  "jobs": ${o(M.jobs,'  ')},\n  "artifacts": ${o(M.artifacts,'  ')},\n  "skills": {${sk?`\n${sk}\n  `:''}},\n  "absent": ${o(M.absent,'  ')},\n  "missing": ${a(M.missing,'  ')},\n  "declined": ${a(M.declined,'  ')}${M.layout?`,\n  "layout": ${JSON.stringify(M.layout)}`:''}\n}\n`)}
if(cmd=='seen'){for(const n of rest){if(!here[n])die(`${n} is not in ${M.folder}`);if(!M.skills[n])die(`${n} has no entry in the record yet`);M.skills[n].seen=print(n)}save();console.log(`marked as read: ${rest.join(', ')}`);process.exit(0)}
// where a quote stands; line breaks and runs of spaces don't matter
const cache={};function line(f,q){const t=cache[f]??=(()=>{let s='',at=[];R(f,'utf8').split('\n').forEach((l,i)=>{for(const w of l.trim().split(/\s+/))if(w){for(let k=0;k<=w.length;k++)at.push(i+1);s+=w+' '}});return{s,at}})();const i=t.s.indexOf(q.trim().replace(/\s+/g,' '));return i<0?0:t.at[i]}
const G={};const bad=twice.map(n=>`two skills are called ${n}`),unread=[],links=[],used=new Set;
const cite=(n,x,what)=>{const q=x.quote||'',f=join(here[n],x.in||'SKILL.md');if(q.trim().length<8)return bad.push(`${n} ${what}: quote at least 8 characters`),'';if(!X(f))return bad.push(`${n} ${what}: no file ${x.in}`),'';const l=line(f,q);if(!l)bad.push(`${n} ${what}: not in ${x.in||'SKILL.md'} any more: "${q}"`);return`${relative(root,f)}:${l}`};
for(const n in here){const s=M.skills[n];if(!s){unread.push(`new       ${n}`);continue}if(s.seen!=print(n))unread.push(`${s.seen?'changed  ':'not read '} ${n}`);
 for(const t of s.ties||[]){if(!['reads','writes'].includes(t.does)){bad.push(`${n} > ${t.to}: does must be reads or writes`);continue}if(!M.artifacts[t.to]){bad.push(`${n} ${t.does} ${t.to}: no such artifact`);continue}used.add(t.to);links.push({from:'s:'+n,to:'a:'+t.to,kind:t.does,what:t.what,source:cite(n,t,`${t.does} ${t.to}`)})}
 G[n]=[];if(!s.jobs?.length)bad.push(`${n}: no job yet`);for(const j of s.jobs||[]){if(!M.jobs[j.job]){bad.push(`${n}: no job called ${j.job}; add it to jobs, or use one that is there`);continue}G[n].push({id:j.job,about:j.about,quote:(j.quote||'').replace(/\*\*|`/g,''),source:cite(n,j,`job ${j.job}`)})}
 for(const c of s.calls||[]){if(!here[c.to]&&!(c.to in M.absent)){bad.push(`${n} calls ${c.to}: not in the collection; add it to absent`);continue}links.push({from:'s:'+n,to:'s:'+c.to,kind:'calls',what:c.what||'calls or points to it',source:cite(n,c,`calls ${c.to}`)})}}
for(const n in M.skills)if(!here[n])bad.push(`${n} is gone from ${M.folder}: remove its entry, or rename it`);
for(const n in M.absent)if(here[n])bad.push(`${n} is in the collection now: remove it from absent`);
for(const a in M.artifacts)if(!used.has(a))bad.push(`artifact ${a} is tied to nothing`);
const find=x=>{const a=x in M.artifacts,s=x in here||x in M.absent;if(/^[as]:/.test(x))return x;if(a&&s)bad.push(`missing: ${x} is both an artifact and a skill; write a:${x} or s:${x}`);if(!a&&!s)bad.push(`missing: no ${x}`);return(a?'a:':'s:')+x};
for(const[k,j]of Object.entries(M.jobs)){if(!j.name||!j.asks)bad.push(`job ${k}: needs a name, and asks: the question in the user's voice`);if(!j.without||!j.settled)bad.push(`job ${k}: say what goes wrong without it, and when it is settled`)}
const missing=M.missing.map(m=>({...m,from:find(m.from),to:find(m.to)}));
// loose ends
const T=n=>links.filter(l=>l.from=='s:'+n&&l.kind!='calls'),on=(a,k)=>links.some(l=>l.to=='a:'+a&&l.kind==k),A=Object.keys(M.artifacts).filter(a=>used.has(a)),nm=a=>M.artifacts[a].name,S=Object.keys(here).filter(n=>M.skills[n]);
const loose=[['written, but no skill reads it',A.filter(a=>!on(a,'reads')).map(nm)],['read only by the skill that writes it',A.filter(a=>{const r=links.filter(l=>l.to=='a:'+a&&l.kind=='reads').map(l=>l.from),w=links.filter(l=>l.to=='a:'+a&&l.kind=='writes').map(l=>l.from);return r.length&&w.length&&r.every(x=>w.length==1&&x==w[0])}).map(nm)],['read, but no skill writes it',A.filter(a=>!on(a,'writes')&&!M.artifacts[a].given).map(nm)],['tied only to something that disappears',S.filter(n=>T(n).length&&T(n).every(l=>M.artifacts[l.to.slice(2)].fleeting))],['reads and writes nothing',S.filter(n=>!T(n).length)],['named, but not here',Object.keys(M.absent)]];
if(!X(file)||folder)save();
console.log(`${Object.keys(here).length} skills, ${A.length} artifacts, ${links.length} connections, ${missing.length} missing threads`);
if(unread.length)console.log(`\nTo read:\n  ${unread.join('\n  ')}`);if(bad.length)console.log(`\nTo fix:\n  ${bad.join('\n  ')}`);
if(Object.values(G).some(g=>g.length))console.log('\nJobs:\n'+Object.entries(M.jobs).map(([k,j])=>`  ${j.name} (${j.asks}): ${Object.keys(G).filter(n=>G[n].some(g=>g.id==k)).join(', ')||'nobody'}`).join('\n'));
if(links.length)console.log('\nLoose:\n'+loose.filter(l=>l[1].length).map(([t,x])=>`  ${t}: ${x.join(', ')}`).join('\n'));
if(bad.length||unread.length){if(cmd=='draw')console.error('\nNot drawn: finish the lists above first.');process.exit(1)}
if(cmd=='check'){console.log('\nClean.');process.exit(0)}
const me=dirname(dirname(fileURLToPath(import.meta.url))),tail='languages/sketch/build.mjs',b=[lang,join(me,'../../communication/visual-language',tail),join(me,'../visual-language',tail)].find(p=>p&&X(p));
if(!b)die('The visual-language skill is not installed next to this one, so there is no page. The list above is the map.');
const pick=({name,note,fleeting,given})=>({name,note,fleeting,given});
const D={singles:true,title:M.title,sub:`${S.length} skills and ${A.length} artifacts. Every arrow quotes a line in a skill.`,words:{thing:'artifact',things:'Artifacts',actor:'skill',actors:'Skills',groups:'Jobs'},groups:Object.entries(M.jobs).map(([id,j])=>({id,name:j.name,note:j.asks,details:[['Without it',j.without],['Settled when',j.settled],['Not the same as',j.not]].filter(d=>d[1]).map(([title,text])=>({title,text}))})),nodes:[...A.map(a=>({id:'a:'+a,kind:'thing',...pick(M.artifacts[a])})),...S.map(n=>({id:'s:'+n,kind:'actor',name:n,groups:G[n]})),...Object.entries(M.absent).map(([n,d])=>({id:'s:'+n,kind:'actor',name:n,note:d,absent:true}))],links,missing};
const t=mkdtempSync(join(tmpdir(),'skill-mapper-'));try{W(join(t,'d.json'),JSON.stringify(D));if(M.layout)W(join(t,'l.json'),JSON.stringify(M.layout));
 const r=spawnSync(process.execPath,[b,join(t,'d.json'),resolve(rest[0]),'--seconds','10','--layout',join(t,'l.json')],{encoding:'utf8'});if(r.status)die(r.stderr||'the page build failed');M.layout=JSON.parse(R(join(t,'l.json'),'utf8'));save();console.log(`\nDrawn: ${resolve(rest[0])}`)}finally{rmSync(t,{recursive:true,force:true})}
