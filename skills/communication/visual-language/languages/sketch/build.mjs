#!/usr/bin/env node
// node build.mjs data.json out.html [--seconds 6] [--layout layout.json]
// Checks the data, finds a layout, writes one offline page. Data format: LANGUAGE.md.
import{readFileSync as R,writeFileSync as W,existsSync}from'node:fs';import{dirname,join}from'node:path';import{fileURLToPath}from'node:url';
const here=dirname(fileURLToPath(import.meta.url)),f=n=>R(join(here,n),'utf8'),b64=n=>R(join(here,n)).toString('base64');
const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?null:args.splice(i,2)[1]},secs=+(opt('--seconds')||6),keep=opt('--layout'),[src,out]=args;
if(!src||!out){console.error('usage: node build.mjs data.json out.html [--seconds 6] [--layout layout.json]');process.exit(2)}
const D=JSON.parse(R(src,'utf8')),bad=[];D.links??=[];D.missing??=[];D.words={thing:'thing',things:'Things',actor:'actor',actors:'Actors',...D.words};
const N=D.nodes||[],by=Object.fromEntries(N.map(n=>[n.id,n]));
if(!D.title)bad.push('title is missing');if(Object.keys(by).length!=N.length)bad.push('two nodes share an id');
for(const n of N)if(!['thing','actor'].includes(n.kind)||!n.name)bad.push(`node ${n.id}: needs a name, and kind "thing" or "actor"`);
for(const l of[...D.links,...D.missing])for(const k of['from','to'])if(!by[l[k]])bad.push(`${k} "${l[k]}" is not a node`);
if(!bad.length)for(const l of D.links){if(!['writes','reads','calls'].includes(l.kind))bad.push(`${l.from} > ${l.to}: kind must be writes, reads or calls`);else if(l.kind!='calls'&&(by[l.from].kind!='actor'||by[l.to].kind!='thing'))bad.push(`${l.from} ${l.kind} ${l.to}: from must be an actor and to a thing, for reads too`)}
for(const m of D.missing)if(!m.title)bad.push(`missing ${m.from} > ${m.to}: needs a title`);
if(bad.length){console.error(bad.join('\n'));process.exit(1)}
const lib=new Function('N','D','by',f('sketch.js')+f('model.js')+'size((s,fs)=>s.length*fs*.53);return{rng:sketch.rng,orphan}')(N,D,by);
const WW=Math.max(620,1420*Math.sqrt(N.length/52)),HH=WW*.676,fixed=n=>n.x!=null&&n.y!=null;
const P=N.map(n=>({n,fx:fixed(n)?[n.x,n.y]:null,rx:n.rx+n.tail,ry:n.ry})),ix=Object.fromEntries(N.map((n,i)=>[n.id,i]));
const E=[...D.links.map(l=>[ix[l.from],ix[l.to],l.kind=='calls'?.012:.03,l.label?1:0]),...D.missing.map(m=>[ix[m.from],ix[m.to],.012,2])].filter(e=>e[0]!=e[1]);
function solve(seed){const r=lib.rng(seed);for(const p of P){[p.x,p.y]=p.fx||[WW/2+(r()-.5)*WW*.9,HH/2+(r()-.5)*HH*.9];p.vx=p.vy=0}
 for(let it=0;it<1100;it++){const t=1-it/1100;
  for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++){const a=P[i],b=P[j],dx=a.x-b.x||.1,dy=a.y-b.y||.1,d=Math.hypot(dx,dy),q=Math.min(9,11000/(d*d))*t/d;a.vx+=dx*q;a.vy+=dy*q;b.vx-=dx*q;b.vy-=dy*q;
   const ox=a.rx+b.rx+26-Math.abs(dx),oy=a.ry+b.ry+16-Math.abs(dy);if(ox>0&&oy>0){if(ox<oy*2.2){const s=Math.sign(dx)*ox*.25;a.x+=s;b.x-=s}else{const s=Math.sign(dy)*oy*.25;a.y+=s;b.y-=s}}}
  for(const[i,j,k,l]of E){const a=P[i],b=P[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1,q=(d-(l?250:185))*k*t/d/Math.sqrt(Math.min(a.n.L.length||1,b.n.L.length||1));a.vx+=dx*q;a.vy+=dy*q;b.vx-=dx*q;b.vy-=dy*q}
  for(const p of P){if(p.fx){[p.x,p.y]=p.fx;continue}p.vx+=(WW/2-p.x)*.0022*t;p.vy+=(HH/2-p.y)*.0055*t;p.x+=p.vx=Math.max(-20,Math.min(20,p.vx*.8));p.y+=p.vy=Math.max(-20,Math.min(20,p.vy*.8));p.x=Math.max(p.rx,Math.min(WW-p.rx,p.x));p.y=Math.max(p.ry,Math.min(HH-p.ry,p.y))}}
 let c=0;for(const[i,j,,l]of E){const a=P[i],b=P[j];const d=Math.hypot(a.x-b.x,a.y-b.y);c+=d*.02;if(l&&d-(a.n.rx+b.n.rx)*Math.abs(a.x-b.x)/(d||1)<110)c+=40;for(const p of P)if(p!=a&&p!=b)for(let u=.06;u<1;u+=.08)if(Math.abs(a.x+(b.x-a.x)*u-p.x)<p.n.rx+4&&Math.abs(a.y+(b.y-a.y)*u-p.y)<p.ry+2){c+=l==2?45:p.n.round?14:10;break}else if(p.n.tail&&Math.abs(a.x+(b.x-a.x)*u-p.x)<p.rx&&Math.abs(a.y+(b.y-a.y)*u-p.y)<14){c+=6;break}}
 for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++)if(Math.abs(P[i].x-P[j].x)<P[i].rx+P[j].rx+8&&Math.abs(P[i].y-P[j].y)<P[i].ry+P[j].ry+3)c+=300;return c}
let pos=keep&&existsSync(keep)?JSON.parse(R(keep,'utf8')):null;
if(!pos||N.some(n=>!pos[n.id])){let best=1/0,t=Date.now();for(let i=0;i<4||(Date.now()-t<secs*1e3&&!N.every(fixed));i++){const c=solve('s'+i);if(c<best){best=c;pos=Object.fromEntries(P.map(p=>[p.n.id,[Math.round(p.x),Math.round(p.y)]]))}}if(keep)W(keep,JSON.stringify(pos))}
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`),safe=o=>JSON.stringify(o).replace(/</g,'\\u003c');
const clean={...D,nodes:JSON.parse(R(src,'utf8')).nodes},name=i=>esc(by[i].name);
const no=`<h1>${esc(D.title)}</h1><p>${esc(D.sub)}</p><ul>${D.links.map(l=>`<li>${name(l.from)} ${l.kind} ${name(l.to)} ${esc(l.label)}</li>`).join('')}</ul>`;
const fill=(s,o)=>s.replace(/\{\{([A-Z_]+)\}\}/g,(m,k)=>k in o?o[k]:m);
const css=fill(f('sketch.css'),{EXCALIFONT:b64('excalifont.woff2'),EXCALIFONT_EXT:b64('excalifont-latin-ext.woff2')});
W(out,fill(f('shell.html'),{CSS:css,TITLE:esc(D.title),SUB:esc(D.sub),NOSCRIPT:no,JS:f('sketch.js'),SHELL:fill(f('shell.js'),{DATA:safe(clean),POS:safe(pos),MODEL:f('model.js')})}));
const loose=N.filter(lib.orphan).map(n=>`${n.name} (${lib.orphan(n)})`);console.log(`${out}\n${N.length} nodes, ${D.links.length} links, ${D.missing.length} missing\nloose: ${loose.join(', ')||'none'}`);
