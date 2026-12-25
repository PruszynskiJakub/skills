// Shared by the page and build.mjs: what counts as loose, and how big a label is. Needs N, D, by.
const other=(l,id)=>l.from==id?l.to:l.from;
for(const n of N){n.L=D.links.filter(l=>l.from==n.id||l.to==n.id);n.T=n.L.filter(l=>l.kind!='calls')}
const ORPHANS={unknown:'Nobody has said',unread:'Written, but nothing reads it',unwritten:'Read, but nothing here writes it',fleeting:'Tied only to something that disappears',loose:'Reads and writes nothing',absent:'Named, but not there'};
const has=(n,k)=>n.L.some(l=>l.kind==k);
const orphan=n=>n.absent?'absent':n.unknown?'unknown':n.kind=='thing'?(!has(n,'reads')?'unread':!has(n,'writes')&&!n.given?'unwritten':''):!n.T.length?'loose':n.T.every(l=>by[l.to].fleeting)?'fleeting':'';
function size(width){for(const n of N){const a=n.kind=='actor',o=orphan(n);n.fs=a?18:19+Math.min(5,n.L.length*.5);n.tw=width(n.name,n.fs);n.round=!a||!!n.absent;n.rx=n.tw/2+(n.absent?18:a?8:20);n.ry=n.absent?21:a?15:24+Math.min(16,n.L.length*1.5);
 n.tail=n.absent?0:n.unknown?70:a?(new Set(n.T.map(l=>l.to)).size<(D.singles?2:1)?48:0):o?48:0}}
