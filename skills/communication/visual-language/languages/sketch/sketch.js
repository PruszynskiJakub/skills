// Hand-drawn SVG path data. Same seed, same wobble.
const sketch=(()=>{
const hash=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
const rng=seed=>{let a=hash(seed);return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
const f=n=>n.toFixed(1);
// one or two slightly different passes, bowed like a wrist movement
function line(x1,y1,x2,y2,{seed=0,passes=1,bow=.04,wobble=2}={}){const r=rng(seed),L=Math.hypot(x2-x1,y2-y1)||1,nx=-(y2-y1)/L,ny=(x2-x1)/L,b=(r()-.5)*2*bow*L;let d='';
 for(let i=0;i<passes;i++){const j=()=>(r()-.5)*wobble*2,c=b+j();d+=`M${f(x1+(i?j():0))} ${f(y1+(i?j():0))}C${f(x1+(x2-x1)*.33+nx*c+j())} ${f(y1+(y2-y1)*.33+ny*c+j())} ${f(x1+(x2-x1)*.67+nx*c+j())} ${f(y1+(y2-y1)*.67+ny*c+j())} ${f(x2+(i?j():0))} ${f(y2+(i?j():0))}`}return d}
function ellipse(cx,cy,rx,ry,{seed=0,passes=2,wobble=.03}={}){const r=rng(seed);let d='';
 for(let p=0;p<passes;p++){const s=r()*6.28,n=9,P=[];for(let i=0;i<=n+1;i++){const a=s+i/n*6.283,k=1+(r()-.5)*2*wobble;P.push([cx+Math.cos(a)*rx*k,cy+Math.sin(a)*ry*k])}
  d+=`M${f(P[0][0])} ${f(P[0][1])}`;for(let i=0;i<P.length-1;i++){const a=P[Math.max(0,i-1)],b=P[i],c=P[i+1],e=P[Math.min(P.length-1,i+2)];d+=`C${f(b[0]+(c[0]-a[0])/6)} ${f(b[1]+(c[1]-a[1])/6)} ${f(c[0]-(e[0]-b[0])/6)} ${f(c[1]-(e[1]-b[1])/6)} ${f(c[0])} ${f(c[1])}`}}return d}
function rect(x,y,w,h,{seed=0}={}){const o={passes:2,bow:.008,wobble:1.6};return line(x,y,x+w,y,{...o,seed:seed+'a'})+line(x+w,y,x+w,y+h,{...o,seed:seed+'b'})+line(x+w,y+h,x,y+h,{...o,seed:seed+'c'})+line(x,y+h,x,y,{...o,seed:seed+'d'})}
// diagonal fill for an ellipse
function hatch(cx,cy,rx,ry,{seed=0,gap=7}={}){const r=rng(seed+'h');let d='';const R=Math.hypot(rx,ry);
 for(let o=-R;o<R;o+=gap){const c=o,A=1/(rx*rx)+1/(ry*ry),B=-2*c/(ry*ry),C=c*c/(ry*ry)-1,q=B*B-4*A*C;if(q<=0)continue;const a=(-B-Math.sqrt(q))/(2*A),b=(-B+Math.sqrt(q))/(2*A),j=()=>(r()-.5)*3;if(b-a<4)continue;d+=`M${f(cx+a+j())} ${f(cy+c-a+j())}L${f(cx+b+j())} ${f(cy+c-b+j())}`}return d}
// the two strokes of an arrowhead, apart from the shaft so a dashed shaft keeps a solid head
function head(x1,y1,x2,y2,{seed=0,size=9}={}){const r=rng(seed+'t'),a=Math.atan2(y2-y1,x2-x1),h=s=>{const t=a+Math.PI+s*(.42+r()*.12);return[x2+Math.cos(t)*size,y2+Math.sin(t)*size]},[p,q]=[h(1),h(-1)];return `M${f(p[0])} ${f(p[1])}L${f(x2)} ${f(y2)}L${f(q[0])} ${f(q[1])}`}
const arrow=(x1,y1,x2,y2,o={})=>line(x1,y1,x2,y2,o)+head(x1,y1,x2,y2,o);
// the loose end of a string; dir is 1 (right) or -1 (left)
function curl(x,y,dir=1){const p=(a,b)=>`${f(x+a*dir)} ${f(y+b)}`;return `M${p(0,0)}C${p(10,-9)} ${p(20,9)} ${p(29,-1)}C${p(37,-11)} ${p(24,-17)} ${p(23,-7)}C${p(22,4)} ${p(38,6)} ${p(43,-3)}`}
return{line,ellipse,rect,hatch,head,arrow,curl,rng}})();
