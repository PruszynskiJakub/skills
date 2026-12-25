// Physics, shared by the page and build.mjs. Links pull, everything pushes apart, gravity holds it together,
// and a line pushes away the names it would run under. Nodes need x, y, rx, ry, tail; n.pin = [x, y] holds one still.
const K={push:2500,gx:.3,gy:.36,len:20,clear:.8}; // measured on a 59-node map: fewest crossings and lines under names that still fit a screen
const FORCES={gravity:1,push:1,pull:1,length:1};
function physics(N,links,F){
 const at=new Map(N.map((n,i)=>[n.id,i])),E=links.map(l=>({a:N[at.get(l.from)],b:N[at.get(l.to)],w:l.w,add:l.label?110:0})).filter(e=>e.a!=e.b),deg=new Map(N.map(n=>[n,0]));
 for(const e of E)if(e.w>.2){deg.set(e.a,deg.get(e.a)+1);deg.set(e.b,deg.get(e.b)+1)}
 for(const n of N){n.vx=n.vy=0;n.hw=n.rx+n.tail;n.hh=n.ry}
 return t=>{const firm=Math.max(.04,1-1.6*t); // untangle first, then make room for the names
  for(const n of N){n.vx-=n.x*K.gx*F.gravity*t;n.vy-=n.y*K.gy*F.gravity*t}
  for(let i=0;i<N.length;i++)for(let j=i+1;j<N.length;j++){const a=N[i],b=N[j],dx=a.x-b.x||.1,dy=a.y-b.y||.1,q=K.push*F.push/Math.max(900,dx*dx+dy*dy)*t;a.vx+=dx*q;a.vy+=dy*q;b.vx-=dx*q;b.vy-=dy*q}
  for(const e of E){const{a,b}=e,dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1,reach=n=>Math.min(n.rx/Math.abs(dx/d||1e-6),n.ry/Math.abs(dy/d||1e-6)),da=deg.get(a)||1,db=deg.get(b)||1,q=(d-reach(a)-reach(b)-(K.len+e.add)*F.length)/d*t*e.w*F.pull*.7/Math.sqrt(Math.min(da,db)),s=da/(da+db);a.vx+=dx*q*(1-s);a.vy+=dy*q*(1-s);b.vx-=dx*q*s;b.vy-=dy*q*s;
   if(e.w>.2)for(const c of N)if(c!=a&&c!=b){const u=((c.x-a.x)*dx+(c.y-a.y)*dy)/(d*d);if(u<.04||u>.96)continue;const nx=-dy/d,ny=dx/d,o=(c.x-a.x)*nx+(c.y-a.y)*ny,need=Math.abs(nx)*(c.rx+4)+Math.abs(ny)*(c.ry+4);if(Math.abs(o)<need){const p=(o<0?-1:1)*(need-Math.abs(o))*K.clear*firm*t;c.vx+=nx*p;c.vy+=ny*p;a.vx-=nx*p*.4;a.vy-=ny*p*.4;b.vx-=nx*p*.4;b.vy-=ny*p*.4}}}
  for(const n of N){if(n.pin){[n.x,n.y]=n.pin;n.vx=n.vy=0;continue}n.vx=Math.max(-40,Math.min(40,n.vx*.62));n.vy=Math.max(-40,Math.min(40,n.vy*.62));n.x+=n.vx;n.y+=n.vy}
  for(let i=0;i<N.length;i++)for(let j=i+1;j<N.length;j++){const a=N[i],b=N[j],dx=a.x-b.x||.1,dy=a.y-b.y||.1,ox=a.hw+b.hw+16-Math.abs(dx),oy=a.hh+b.hh+12-Math.abs(dy);if(ox<=0||oy<=0)continue;const k=(a.pin||b.pin?.7:.35)*firm,sx=ox<oy*2?Math.sign(dx)*ox*k:0,sy=sx?0:Math.sign(dy)*oy*k;if(!a.pin){a.x+=sx;a.y+=sy}if(!b.pin){b.x-=sx;b.y-=sy}}
 }}
const pulls=D=>[...D.links.map(l=>({from:l.from,to:l.to,label:l.label,w:l.kind=='calls'?.15:1})),...D.missing.map(m=>({from:m.from,to:m.to,w:.06}))];
