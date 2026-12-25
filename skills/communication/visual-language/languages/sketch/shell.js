// The page: canvas, panel, views. Data and positions are put in by build.mjs.
const D={{DATA}},POS={{POS}};
const NS='http://www.w3.org/2000/svg',$=i=>document.getElementById(i),app=$('app'),cv=$('cv'),w=$('w'),side=$('side');
const N=D.nodes,by=Object.fromEntries(N.map(n=>[n.id,n])),ctx=document.createElement('canvas').getContext('2d');
const el=(t,a,p)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);p&&p.append(e);return e};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let view={x:0,y:0,k:1},sel=null,mode='all',drag=null,pinch=0;const pts=new Map;
{{MODEL}}
const width=(s,fs)=>{ctx.font=fs+'px Excalifont,cursive';return ctx.measureText(s).width};
function edgePt(n,x,y,g=6){const dx=x-n.x,dy=y-n.y;if(n.round){const k=1/Math.hypot(dx/(n.rx+g),dy/(n.ry+g));return[n.x+dx*k,n.y+dy*k]}const k=Math.min((n.rx+g-2)/Math.abs(dx||1e-6),(n.ry+g-2)/Math.abs(dy||1e-6));return[n.x+dx*k,n.y+dy*k]}
const ends=(a,b)=>[...edgePt(a,b.x,b.y),...edgePt(b,a.x,a.y)];
let LE=[],ME=[];
function build(){w.textContent='';const gl=el('g',{},w),gm=el('g',{class:'miss'},w),gn=el('g',{},w),gx=el('g',{},w);
 LE=D.links.map((l,i)=>{const o={l,i,e:el('path',{class:'l '+({writes:'sk-write',reads:'sk-read',calls:'sk-call'}[l.kind])},gl)};if(l.label){o.t=el('text',{class:'sk-note'},gx);o.t.textContent=l.label}return o});
 ME=D.missing.map((m,i)=>{const g=el('g',{class:'num'},gx);el('circle',{r:14},g);el('text',{y:5.5},g).textContent=i+1;return{m,i,e:el('path',{class:'sk-missing'},gm),h:el('path',{class:'sk-missing head'},gm),g}});
 for(const n of N){const act=n.kind=='actor',g=n.g=el('g',{class:'n',tabindex:0,role:'button','aria-label':`${D.words[n.kind]} ${n.name}${n.absent?', not there':''}`},gn);
  if(n.absent)el('path',{class:'sk-thing sk-ghost'+(act?' act':''),style:'fill:var(--canvas)',d:sketch.ellipse(0,0,n.rx,n.ry,{seed:n.id,passes:1})},g);
  else if(!act){el('ellipse',{rx:n.rx,ry:n.ry,style:'fill:var(--canvas)'},g);el('path',{class:'sk-hatch',d:sketch.hatch(0,0,n.rx-2,n.ry-2,{seed:n.id}),style:'opacity:.5'},g);el('path',{class:'sk-thing',d:sketch.ellipse(0,0,n.rx,n.ry,{seed:n.id})},g)}
  else el('rect',{x:-n.rx,y:-n.ry,width:2*n.rx,height:2*n.ry,style:'fill:transparent'},g);
  if(n.tail){const t=n.T[0]&&by[other(n.T[0],n.id)],c={class:'sk-read',style:`stroke:var(${act?'--orange':'--read'});stroke-width:1.8`},x=act?n.tw/2+6:n.rx+4;for(const dir of !t?[-1,1]:[t.x>=n.x?-1:1]){el('path',{...c,d:sketch.curl(dir*x,2,dir)},g);if(n.unknown)el('text',{class:'sk-note',x:dir*(x+54),y:7,style:'font-size:21px'},g).textContent='?'}}
  const t=el('text',{class:'sk-label'+(act?' act':''),y:n.fs*.33,style:`font-size:${n.fs}px;${n.absent?'opacity:.75':''}`},g);t.textContent=n.name;
  g.addEventListener('pointerenter',()=>{if(!drag&&!sel)hi(n)});g.addEventListener('pointerleave',()=>{if(!drag&&!sel)hi(null)});
  g.addEventListener('keydown',e=>{if(e.key=='Enter'||e.key==' '){e.preventDefault();open(n)}})}
 draw()}
function draw(){for(const n of N)n.g.setAttribute('transform',`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
 for(const{l,i,e,t}of LE){let a=by[l.from],b=by[l.to];if(l.kind=='reads')[a,b]=[b,a];const p=ends(a,b);e.setAttribute('d',sketch[l.kind=='calls'?'line':'arrow'](...p,{seed:i,bow:.05,size:l.kind=='reads'?8:9}));if(t){t.setAttribute('x',(p[0]+p[2])/2);t.setAttribute('y',(p[1]+p[3])/2-9)}}
 for(const{m,i,e,h,g}of ME){const p=ends(by[m.from],by[m.to]),o={seed:'m'+i,bow:.1,size:14};e.setAttribute('d',sketch.line(...p,o));h.setAttribute('d',sketch.head(...p,o));const L=e.getTotalLength(),q=e.getPointAtLength(L*.45);g.setAttribute('transform',`translate(${q.x} ${q.y})`)}}
const cam=()=>w.setAttribute('transform',`translate(${view.x} ${view.y}) scale(${view.k})`),phone=()=>cv.getBoundingClientRect().width<=820;
function fit(){const r=cv.getBoundingClientRect(),m=phone(),t=n=>n.tail?n.unknown?70:48:0,x0=Math.min(...N.map(n=>n.x-n.rx-t(n))),x1=Math.max(...N.map(n=>n.x+n.rx+t(n))),y0=Math.min(...N.map(n=>n.y-n.ry)),y1=Math.max(...N.map(n=>n.y+n.ry)),W=r.width-(m?20:400),H=r.height*(m?.62:1)-(m?110:200),k=Math.min(W/(x1-x0),H/(y1-y0),1.4);view={k,x:(m?10:16)+(W-(x0+x1)*k)/2,y:(m?80:110)+(H-(y0+y1)*k)/2};cam()}
function start(){fit();if(phone()&&view.k<.6){const a=[...N].sort((a,b)=>b.L.length-a.L.length)[0],r=cv.getBoundingClientRect();view={k:.72,x:r.width/2-a.x*.72,y:r.height*.36-a.y*.72};cam()}}
function hi(n){const on=new Set;if(n){on.add(n.id);n.L.forEach(l=>{on.add(l.from);on.add(l.to)})}
 const keep=x=>n?on.has(x.id):mode=='orphans'?!!orphan(x):mode=='missing'?D.missing.some(m=>m.from==x.id||m.to==x.id):true;
 for(const x of N)x.g.classList.toggle('off',!keep(x));for(const{l,e,t}of LE){const off=n?l.from!=n.id&&l.to!=n.id:mode!='all'&&!(mode=='orphans'&&(orphan(by[l.from])||orphan(by[l.to])));e.classList.toggle('off',off);t?.classList.toggle('off',off)}}
const lk=id=>`<button class="sk-link ${by[id].kind=='actor'?'act':''}" data-go="${esc(id)}">${esc(by[id].name)}</button>`;
const chips=a=>`<ul class="chips">${a.map(n=>`<li>${lk(n.id)}</li>`).join('')}</ul>`,sec=(t,h)=>h?`<h3>${t}</h3><ul>${h}</ul>`:'';
const row=(id,l)=>`<li>${lk(id)} ${esc(l.what||l.label||'')}${l.source?`<span class="sk-path">${esc(l.source)}</span>`:''}</li>`;
const claim=m=>m.by=='source'?'':' <span style="color:var(--muted)">(suggested)</span>';
function home(){const W=D.words;
 if(mode=='all')side.innerHTML=`<h2 class="sk-title">Pick anything</h2><p>Click something to open its note. Drag to move it.</p><h3>${esc(W.things)}, busiest first</h3>${chips(N.filter(n=>n.kind=='thing').sort((a,b)=>b.L.length-a.L.length))}<h3>${esc(W.actors)}</h3>${chips(N.filter(n=>n.kind=='actor'))}`;
 if(mode=='orphans')side.innerHTML='<h2 class="sk-title">What hangs loose</h2>'+Object.entries(ORPHANS).map(([k,t])=>{const a=N.filter(n=>orphan(n)==k);return a.length?`<h3>${t}</h3>${chips(a)}`:''}).join('');
 if(mode=='missing')side.innerHTML=`<h2 class="sk-title">Threads worth tying</h2>${D.missing.every(m=>m.by!='source')?'<p>Suggestions. The source does not ask for these.</p>':''}<ol>${D.missing.map(m=>`<li><b>${esc(m.title)}</b>${D.missing.some(x=>x.by=='source')?claim(m):''}<br>${lk(m.from)} → ${lk(m.to)}<br>${esc(m.why||'')}</li>`).join('')}</ol>`}
function open(n){sel=n;hi(n);const R=k=>n.L.filter(l=>l.kind==k).map(l=>row(other(l,n.id),l)).join(''),A=n.kind=='thing',k=orphan(n),C=(d)=>n.L.filter(l=>l.kind=='calls'&&l[d]==n.id).map(l=>row(other(l,n.id),l)).join('');
 side.innerHTML=`<button class="sk-link" data-back>← back</button><h2 class="sk-title" style="margin-top:10px;color:var(${A?'--violet':'--orange'})">${esc(n.name)}</h2>${n.note?`<p>${esc(n.note)}</p>`:''}${k?`<p><b>${ORPHANS[k]}.</b>${n.unknown?' '+esc(n.unknown):''}</p>`:''}${sec(A?'Written by':'Writes',R('writes'))}${sec(A?'Read by':'Reads',R('reads'))}${sec('Calls',C('from'))}${sec('Called by',C('to'))}${sec('Missing threads',D.missing.filter(m=>m.from==n.id||m.to==n.id).map(m=>`<li><b>${esc(m.title)}</b>${claim(m)}<br>${esc(m.why||'')}</li>`).join(''))}`;side.scrollTop=0}
function shut(){sel=null;hi(null);home()}
function key(){const E=(c,s='')=>`<ellipse class="${c}" style="${s}" cx="18" cy="9" rx="16" ry="7.5"/>`,P=c=>`<path class="${c}" d="M2 9H33M26 4L33 9L26 14"/>`,W=D.words,has=f=>N.some(f),k=m=>D.links.some(l=>l.kind==m),I=[];
 const add=(ok,s,t)=>ok&&I.push(`<span>${s[0]=='b'?`<b style="color:var(--orange);font:17px var(--hand);width:36px">abc</b>`:`<svg viewBox="0 0 36 18">${s}</svg>`}${esc(t)}</span>`);
 add(has(n=>n.kind=='thing'),E('','fill:var(--violet-fill);stroke:var(--violet);stroke-width:1.6'),W.thing);add(k('writes'),P('sk-write'),'writes');add(has(n=>n.kind=='actor'),'b',W.actor);add(k('reads'),P('sk-read'),'is read by');add(has(n=>n.absent),E('sk-thing sk-ghost'),'named, not there');add(k('calls'),'<path class="sk-call" d="M2 9H34"/>','calls or points to');add(has(n=>n.tail),`<path class="sk-read" d="${sketch.curl(1,11,.8)}"/>`,'loose end');add(has(n=>n.unknown),'<text class="sk-note" x="18" y="15" style="font-size:20px">?</text>','not known');$('key').innerHTML=I.join('')}
side.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;b.dataset.go!=null?open(by[b.dataset.go]):shut()});
document.querySelectorAll('#bar button').forEach(b=>{if(b.dataset.v=='missing'&&!D.missing.length||b.dataset.v=='orphans'&&!N.some(orphan))b.hidden=true;b.onclick=()=>{mode=b.dataset.v;app.dataset.v=mode;document.querySelectorAll('#bar button').forEach(x=>x.setAttribute('aria-pressed',x==b));shut()}});
cv.addEventListener('pointerdown',e=>{pts.set(e.pointerId,[e.clientX,e.clientY]);cv.setPointerCapture(e.pointerId);if(pts.size==2){const[a,b]=[...pts.values()];pinch=Math.hypot(a[0]-b[0],a[1]-b[1]);drag=null;return}const g=e.target.closest('.n');drag={n:g&&N.find(n=>n.g==g),x:e.clientX,y:e.clientY,m:0};cv.classList.add('drag')});
cv.addEventListener('pointermove',e=>{if(pts.has(e.pointerId))pts.set(e.pointerId,[e.clientX,e.clientY]);if(pts.size==2){const[a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);zoom(d/pinch,(a[0]+b[0])/2,(a[1]+b[1])/2);pinch=d;return}if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.m+=Math.abs(dx)+Math.abs(dy);drag.x=e.clientX;drag.y=e.clientY;if(drag.m<4)return;if(drag.n){drag.n.x+=dx/view.k;drag.n.y+=dy/view.k;draw()}else{view.x+=dx;view.y+=dy;cam()}});
const up=e=>{pts.delete(e.pointerId);if(drag&&drag.m<4&&e.type=='pointerup'){drag.n?(sel==drag.n?shut():open(drag.n)):sel&&shut()}drag=null;cv.classList.remove('drag')};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
function zoom(f,x,y){const k=Math.max(.3,Math.min(3,view.k*f));f=k/view.k;view={k,x:x-(x-view.x)*f,y:y-(y-view.y)*f};cam()}
cv.addEventListener('wheel',e=>{e.preventDefault();e.ctrlKey||Math.abs(e.deltaY)>=40&&!e.deltaX?zoom(Math.exp(-e.deltaY*(e.ctrlKey?.01:.0016)),e.clientX,e.clientY):(view.x-=e.deltaX,view.y-=e.deltaY,cam())},{passive:false});
$('zi').onclick=()=>zoom(1.25,innerWidth/3,innerHeight/2);$('zo').onclick=()=>zoom(.8,innerWidth/3,innerHeight/2);$('fit').onclick=fit;addEventListener('resize',fit);addEventListener('keydown',e=>e.key=='Escape'&&shut());
(async()=>{try{await Promise.all([document.fonts.load('20px Excalifont','abc'),document.fonts.load('20px Excalifont','ąęł')])}catch{}size(width);for(const n of N)[n.x,n.y]=POS[n.id];build();key();start();home();window.READY=1})();
