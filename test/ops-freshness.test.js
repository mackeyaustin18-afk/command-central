const {test}=require('node:test'), assert=require('node:assert/strict');
const ops=require('../ops');
const now=Date.parse('2026-12-28T05:00:00Z'), at='2026-12-28T04:55:00Z', stale='2026-04-25T23:17:42.137Z';
const cfg={PRIVATE_OPS_ENABLED:true,OPS_ENDPOINT:'/api/command-central/status'};
const origin='https://private.example.invalid/';
const markup='<img src=x onerror=alert(1)>';
const row={project_id:'pawzen',observed_at:at,currency:'USD',period:'2026-12',revenue:0,cost:2,next_action:markup,blocker:'Test only'};
const snapshot=overrides=>({schema_version:1,mode:'private',generated_at:at,sources:{
 portfolio:{observed_at:at,rows:[row]},services:{observed_at:at,rows:[{project_id:'pawzen',observed_at:at,name:markup,status:'up'}]},
 agents:{observed_at:at,rows:[{project_id:'pawzen',heartbeat_at:at,name:markup,status:'green',assignment:'Fixture only'}]},
 approvals:{observed_at:at,rows:[]}},...overrides});
const result=(p=snapshot())=>({state:'received',snapshot:p});
const response=(body,opts={})=>({ok:true,status:200,headers:{get:n=>n==='content-type'?'application/json':'no-store'},json:async()=>body,...opts});
class Element{
 constructor(){this.children=[];this._text='';this.className='';}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return this._text+this.children.map(e=>e.textContent??String(e)).join('');}
 appendChild(el){this.children.push(el);return el;}
 set innerHTML(v){throw Error('unsafe HTML: '+v);}
}
const doc=()=>({ids:new Map(),createTextNode:text=>({textContent:text}),createElement:()=>new Element(),getElementById(id){if(!this.ids.has(id))this.ids.set(id,new Element());return this.ids.get(id);}});
test('public/default, cross-origin, non-HTTPS and arbitrary endpoint never fetch',async()=>{
 let calls=0; const fetcher=()=>{calls++;throw Error('fetch should not happen');};
 for(const [config,url] of [[{},origin],[cfg,'https://example.github.io/command-central/'],[cfg,'http://local.invalid/'],[{...cfg,OPS_ENDPOINT:'https://other.invalid/status'},origin],[{...cfg,OPS_ENDPOINT:'/status.json'},origin]]){
  assert.equal((await ops.fetchSnapshot(config,url,fetcher)).state,'disabled');
 }
 assert.equal(calls,0);
});
test('private fetch uses same-origin cookie GET, no-store, no redirect, no exposed token',async()=>{
 const out=await ops.fetchSnapshot(cfg,origin,async(url,opts)=>{
  assert.equal(url,origin+'api/command-central/status'); assert.equal(opts.credentials,'same-origin');assert.equal(opts.cache,'no-store');
  assert.equal(opts.redirect,'error');assert.deepEqual(opts.headers,{Accept:'application/json'}); return response(snapshot());
 });
 assert.equal(out.state,'received');
});
test('401/403, offline, malformed, disabled manifest, missing no-store invalidate snapshot',async()=>{
 for(const [mock,state] of [
  [response(null,{ok:false,status:401}),'unauthenticated'],[response(null,{ok:false,status:403}),'unauthenticated'],
  [response(null,{ok:false,status:500}),'offline'],[response({schema_version:1,mode:'disabled'}),'unknown'],
  [response(snapshot(),{headers:{get:n=>n==='content-type'?'application/json':'max-age=3600'}}),'unknown'],
  [response({schema_version:1,mode:'private',generated_at:at,sources:null}),'unknown'],
  [response(snapshot(),{headers:{get:()=>null}}),'unknown'],
 ]){
  const out=await ops.fetchSnapshot(cfg,origin,async()=>mock);assert.equal(out.state,state);assert.equal(out.snapshot,null);
 }
 assert.equal((await ops.fetchSnapshot(cfg,origin,async()=>{throw Error('unreachable')})).state,'offline');
});
test('freshness and future timestamps are not inferred from request time',()=>{
 assert.equal(ops.freshness(at,now).state,'fresh');
 assert.equal(ops.freshness(stale,now).state,'stale');
 assert.equal(ops.freshness('2027-01-01T00:00:00Z',now).state,'unknown');
 assert.equal(ops.freshness(null,now).state,'unknown');
 assert.match(ops.stamp(ops.freshness(stale,now)),/2026-04-25 23:17:42.137 UTC.*days old/);
});
test('fresh explicit zero still zero; missing, wrong period, wrong unit and stale row are unknown',()=>{
 const p=ops.portfolio(result(),now).projects;
 assert.deepEqual(p[0].metrics,{revenue:0,cost:2,net:-2,period:'2026-12'});
 assert.equal(p[1].metrics.revenue,null);
 for(const entry of [{...row,currency:'EUR'},{...row,period:'2026-11'},{...row,revenue:'0'},{...row,observed_at:stale}]){
  const r=result(snapshot({sources:{portfolio:{observed_at:at,rows:[entry]}}}));
  assert.equal(ops.portfolio(r,now).projects[0].metrics.revenue,null);
 }
 const old=result(snapshot({generated_at:stale}));
 assert.equal(ops.portfolio(old,now).projects[0].metrics.revenue,null);
 const dup=result(snapshot({sources:{portfolio:{observed_at:at,rows:[row,row]}}}));
 assert.equal(ops.portfolio(dup,now).projects[0].metrics.revenue,null);
});
test('safe DOM text, explicit unknown and no green after data loss or expiry',()=>{
 const d=doc(), fresh=result();
 ops.renderPortfolio(d,fresh,now); ops.renderOps(d,fresh,now);
 assert.match(d.getElementById('portfolio-grid').textContent,/PawZen.*\$0\.00.*-\$2\.00/);
 assert.match(d.getElementById('portfolio-grid').textContent,/Unknown/);
 assert.match(d.getElementById('portfolio-grid').textContent,/<img src=x onerror=alert\(1\)>/);
 assert.match(d.getElementById('ops-agent-grid').textContent,/Healthy/);
 assert.match(d.getElementById('ops-trading').textContent,/Trading is isolated/);
 for(const r of [fresh,{state:'offline',snapshot:null},{state:'unauthenticated',snapshot:null},{state:'disabled',snapshot:null}]){
  ops.renderPortfolio(d,r,now+ops.MAX_AGE_MS+1);ops.renderOps(d,r,now+ops.MAX_AGE_MS+1);
  assert.doesNotMatch(d.getElementById('portfolio-grid').textContent,/\$0\.00/);
  assert.doesNotMatch(d.getElementById('ops-agent-grid').textContent,/Healthy/);
  assert.match(d.getElementById('portfolio-grid').textContent,/Unknown/);
 }
});
