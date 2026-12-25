#!/usr/bin/env node
// node build.mjs data.json out.html [--seconds 6] [--layout layout.json]
// Checks the data, finds a layout, writes one offline page. Data format: LANGUAGE.md.
import{readFileSync as R,writeFileSync as W,existsSync}from'node:fs';import{dirname,join}from'node:path';import{fileURLToPath}from'node:url';
const here=dirname(fileURLToPath(import.meta.url)),f=n=>R(join(here,n),'utf8'),b64=n=>R(join(here,n)).toString('base64');
const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?null:args.splice(i,2)[1]},secs=+(opt('--seconds')||6),keep=opt('--layout'),[src,out]=args;
if(!src||!out){console.error('usage: node build.mjs data.json out.html [--seconds 6] [--layout layout.json]');process.exit(2)}
const D=JSON.parse(R(src,'utf8')),bad=[];D.links??=[];D.missing??=[];D.groups??=[];D.words={thing:'thing',things:'Things',actor:'actor',actors:'Actors',groups:'Groups',...D.words};
const N=D.nodes||[],by=Object.fromEntries(N.map(n=>[n.id,n]));
if(!D.title)bad.push('title is missing');if(Object.keys(by).length!=N.length)bad.push('two nodes share an id');
for(const n of N)if(!['thing','actor'].includes(n.kind)||!n.name)bad.push(`node ${n.id}: needs a name, and kind "thing" or "actor"`);
for(const l of[...D.links,...D.missing])for(const k of['from','to'])if(!by[l[k]])bad.push(`${k} "${l[k]}" is not a node`);
if(!bad.length)for(const l of D.links){if(!['writes','reads','calls'].includes(l.kind))bad.push(`${l.from} > ${l.to}: kind must be writes, reads or calls`);else if(l.kind!='calls'&&(by[l.from].kind!='actor'||by[l.to].kind!='thing'))bad.push(`${l.from} ${l.kind} ${l.to}: from must be an actor and to a thing, for reads too`)}
for(const n of N)for(const g of n.groups||[])if(!D.groups.some(x=>x.id==g.id))bad.push(`node ${n.id}: no group "${g.id}"`);
for(const m of D.missing)if(!m.title)bad.push(`missing ${m.from} > ${m.to}: needs a title`);
if(bad.length){console.error(bad.join('\n'));process.exit(1)}
const lib=new Function('N','D','by',f('sketch.js')+f('model.js')+f('force.js')+'size((s,fs)=>s.length*fs*.53);return{rng:sketch.rng,orphan,physics,pulls,FORCES}')(N,D,by);
const fixed=n=>n.x!=null&&n.y!=null,step=lib.physics(N,lib.pulls(D),lib.FORCES),size=Math.sqrt(N.length)*110;for(const n of N)if(fixed(n))n.pin=[n.x,n.y];
const lines=[...D.links,...D.missing].map(l=>[by[l.from],by[l.to],l.kind=='calls'?.3:l.kind?1:.5]).filter(e=>e[0]!=e[1]);
// lower is easier to read: lines under names, crossing lines, long lines, overlaps
function score(){let c=0;const side=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
 for(const[a,b,w]of lines){c+=Math.hypot(a.x-b.x,a.y-b.y)*.02*w;for(const p of N)if(p!=a&&p!=b)for(let u=.04;u<1;u+=.05)if(Math.abs(a.x+(b.x-a.x)*u-p.x)<p.rx+3&&Math.abs(a.y+(b.y-a.y)*u-p.y)<p.ry+1){c+=16*w;break}}
 for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++){const[a,b,w]=lines[i],[p,q,v]=lines[j];if(a!=p&&a!=q&&b!=p&&b!=q&&side(a,b,p)*side(a,b,q)<0&&side(p,q,a)*side(p,q,b)<0)c+=4*w*v}
 for(let i=0;i<N.length;i++)for(let j=i+1;j<N.length;j++)if(Math.abs(N[i].x-N[j].x)<N[i].rx+N[j].rx&&Math.abs(N[i].y-N[j].y)<N[i].ry+N[j].ry)c+=200;return c}
const settle=t=>{for(const n of N)n.vx=n.vy=0;for(;t>.004;t*=.985)step(t);return Object.fromEntries(N.map(n=>[n.id,[Math.round(n.x),Math.round(n.y)]]))};
let pos=keep&&existsSync(keep)?JSON.parse(R(keep,'utf8')):null;
if(pos&&N.some(n=>!pos[n.id])&&N.some(n=>pos[n.id])){ // something new: let it find its place among the rest
 const near=n=>n.L.map(l=>pos[l.from==n.id?l.to:l.from]).find(Boolean)||[0,0];N.forEach((n,i)=>{if(n.pin)return;const p=pos[n.id]||near(n).map(v=>v+30+i);[n.x,n.y]=p});pos=settle(.25)}
else if(!pos||!N.every(n=>pos[n.id])){let best=1/0;const t=Date.now(),spent=()=>(Date.now()-t)/secs/1e3,put=p=>N.forEach(n=>{[n.x,n.y]=n.pin||p[n.id]});for(let i=0;i<3||(spent()<.35&&!N.every(fixed));i++){const r=lib.rng('s'+i);for(const n of N)[n.x,n.y]=n.pin||[(r()-.5)*size*1.6,(r()-.5)*size];const p=settle(1),c=score();if(c<best){best=c;pos=p}}
 // then keep moving one thing across, or swapping two, and keep what reads better once the physics has settled
 const r=lib.rng('swap'),free=N.filter(n=>!n.pin),pick=()=>free[Math.floor(r()*free.length)];let cur=pos,c0=best;
 while(free.length>1&&spent()<1){put(cur);const a=pick(),b=pick();if(r()<.5){[a.x,b.x]=[b.x,a.x];[a.y,b.y]=[b.y,a.y]}else{a.x=b.x+(r()-.5)*260;a.y=b.y+(r()-.5)*160}const p=settle(.22),c=score();if(c<c0+(1-spent())*6*r()){cur=p;c0=c}if(c<best){best=c;pos=p}}}
if(keep)W(keep,JSON.stringify(pos));
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`),safe=o=>JSON.stringify(o).replace(/</g,'\\u003c');
const clean={...D,nodes:JSON.parse(R(src,'utf8')).nodes},name=i=>esc(by[i].name);
const no=`<h1>${esc(D.title)}</h1><p>${esc(D.sub)}</p><ul>${D.links.map(l=>`<li>${name(l.from)} ${l.kind} ${name(l.to)} ${esc(l.label)}</li>`).join('')}</ul>`;
const fill=(s,o)=>s.replace(/\{\{([A-Z_]+)\}\}/g,(m,k)=>k in o?o[k]:m);
const css=fill(f('sketch.css'),{EXCALIFONT:b64('excalifont.woff2'),EXCALIFONT_EXT:b64('excalifont-latin-ext.woff2')});
W(out,fill(f('shell.html'),{CSS:css,GROUPS:esc(D.words.groups),TITLE:esc(D.title),SUB:esc(D.sub),NOSCRIPT:no,JS:f('sketch.js'),SHELL:fill(f('shell.js'),{DATA:safe(clean),POS:safe(pos),MODEL:f('model.js')+f('force.js')})}));
const loose=N.filter(lib.orphan).map(n=>`${n.name} (${lib.orphan(n)})`);console.log(`${out}\n${N.length} nodes, ${D.links.length} links, ${D.missing.length} missing\nloose: ${loose.join(', ')||'none'}`);
