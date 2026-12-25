// node --test map.test.mjs
import{test}from'node:test';import assert from'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync}from'node:fs';import{join,dirname}from'node:path';import{tmpdir}from'node:os';import{spawnSync}from'node:child_process';import{fileURLToPath}from'node:url';
const M=join(dirname(fileURLToPath(import.meta.url)),'map.mjs');
function repo(){const d=mkdtempSync(join(tmpdir(),'map-test-')),rec=join(d,'skill-map.json');
 const skill=(n,t)=>{mkdirSync(join(d,'skills/x',n),{recursive:true});writeFileSync(join(d,'skills/x',n,'SKILL.md'),t)};
 skill('maker','# Maker\nWrite the plan\ninto plan.md now.\n');skill('user','# User\nRead plan.md before you start.\n');
 const base={artifacts:{plan:{name:'Plan'}},skills:{maker:{ties:[{to:'plan',does:'writes',quote:'Write the plan into plan.md'}]},user:{ties:[{to:'plan',does:'reads',quote:'Read plan.md before'}]}}};
 const put=o=>writeFileSync(rec,JSON.stringify(o)),run=(...a)=>{const r=spawnSync(process.execPath,[M,...a],{cwd:d,encoding:'utf8'});return{code:r.status,out:r.stdout+r.stderr}};
 return{d,skill,put,run,base,get:()=>JSON.parse(readFileSync(rec)),ready(){put(base);run('seen','maker','user')}}}
const it=(n,f)=>test(n,()=>{const r=repo();try{f(r)}finally{rmSync(r.d,{recursive:true,force:true})}});
it('starts a record and lists every skill as new',r=>{const x=r.run('check');assert.equal(x.code,1);assert.match(x.out,/new +maker[\s\S]*new +user/);assert.deepEqual(r.get().skills,{})});
it('is clean once read, and finds a quote across a line break',r=>{r.ready();const x=r.run('check');assert.equal(x.code,0,x.out);assert.match(x.out,/Clean/)});
it('stops on a quote that is not there',r=>{r.base.skills.user.ties[0].quote='Read the plan twice';r.ready();const x=r.run('draw','p.html');assert.equal(x.code,1);assert.match(x.out,/not in SKILL.md any more[\s\S]*Not drawn/)});
it('asks to reread a skill that changed even when its quotes hold',r=>{r.ready();r.skill('user','# User\nRead plan.md before you start. Then write notes.md.\n');const x=r.run('check');assert.equal(x.code,1);assert.match(x.out,/changed +user/);assert.doesNotMatch(x.out,/To fix/)});
it('asks to reread when only a script changed, and names a record nobody else reads',r=>{r.base.skills.user.ties=[];r.base.skills.maker.ties.push({to:'plan',does:'reads',quote:'into plan.md now'});r.ready();assert.match(r.run('check').out,/read only by the skill that writes it: Plan/);writeFileSync(join(r.d,'skills/x/user/run.py'),'1');assert.match(r.run('check').out,/changed +user/)});
it('notices a renamed skill',r=>{r.ready();rmSync(join(r.d,'skills/x/user'),{recursive:true});r.skill('reader','# Reader\n');assert.match(r.run('check').out,/new +reader[\s\S]*user is gone/)});
it('reports loose ends',r=>{delete r.base.skills.user.ties;r.ready();assert.match(r.run('check').out,/no skill reads it: Plan[\s\S]*reads and writes nothing: user/)});
it('refuses unknown artifacts and callees',r=>{r.base.skills.user={ties:[{to:'nope',does:'reads',quote:'Read plan.md before'}],calls:[{to:'ghost',quote:'Read plan.md before'}]};r.ready();assert.match(r.run('check').out,/no such artifact[\s\S]*add it to absent/)});
it('draws a page and keeps the layout, with the user\'s own keys intact',r=>{r.base.mine='kept';r.ready();const x=r.run('draw','p.html');assert.equal(x.code,0,x.out);assert.match(readFileSync(join(r.d,'p.html'),'utf8'),/skills\/x\/maker\/SKILL.md:2/);const a=r.get();assert.equal(a.mine,'kept');assert.ok(a.layout['a:plan']);r.run('draw','p.html');assert.deepEqual(r.get().layout,a.layout)});
