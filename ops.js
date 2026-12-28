// Read-only browser adapter. A private HTTPS server must authenticate and
// authorize the request; the static public shell never retrieves operational data.
(function(root, factory) {
  const api=factory();
  if(typeof module==='object' && module.exports)module.exports=api;
  else root.CommandCentralOps=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const PROJECTS=Object.freeze([
    {id:'pawzen',name:'PawZen',description:'Digital product operations'},
    {id:'rustic',name:'Rustic Homestead',description:'Printable products'},
    {id:'services',name:'AI Services',description:'Service delivery'},
    {id:'common-folk',name:'Common Folk',description:'Apparel concepts'},
  ]);
  const PROJECT_IDS=new Set(PROJECTS.map(p=>p.id));
  const MAX_AGE_MS=15*60*1000;
  const MAX_SKEW_MS=60*1000;
  const PUBLIC_HOSTS=/(^|\.)(github\.io|gitlab\.io|netlify\.app|vercel\.app|pages\.dev|web\.app|firebaseapp\.com)$/i;
  const isRecord=x=>x!==null && typeof x==='object' && !Array.isArray(x);
  const text=(v,fallback='Unknown')=>typeof v==='string' && v.trim() ? v.slice(0,500):fallback;
  const finite=v=>typeof v==='number' && Number.isFinite(v) ? v:null;
  const list=v=>Array.isArray(v) ? v.filter(isRecord).slice(0,100):[];
  function isPrivateOrigin(locationHref) {
    try {
      const url=new URL(locationHref);
      return url.protocol==='https:' && !PUBLIC_HOSTS.test(url.hostname) && !url.username && !url.password;
    } catch(_){return false;}
  }
  function endpoint(config,locationHref) {
    if(!config || config.PRIVATE_OPS_ENABLED!==true || !isPrivateOrigin(locationHref))return null;
    // Explicit deployment contract; refuse arbitrary URLs, public status.json, redirects or query strings.
    if(config.OPS_ENDPOINT!=='/api/command-central/status')return null;
    return new URL(config.OPS_ENDPOINT,locationHref).href;
  }
  function freshness(value,now=Date.now()){
    if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value))
      return {state:'unknown',timestamp:null,ageMs:null};
    const parsed=Date.parse(value);
    if(!Number.isFinite(parsed) || parsed-now>MAX_SKEW_MS)return {state:'unknown',timestamp:null,ageMs:null};
    const ageMs=Math.max(0,now-parsed);
    return {state:ageMs>MAX_AGE_MS?'stale':'fresh',timestamp:new Date(parsed).toISOString(),ageMs};
  }
  function inspect(result,now=Date.now()){
    if(!result || result.state!=='received')return {state:result?.state||'disabled',timestamp:null,ageMs:null};
    return freshness(result.snapshot?.generated_at,now);
  }
  function source(result,key,now=Date.now()){
    const feed=inspect(result,now);
    if(feed.state!=='fresh') return {...feed,data:null};
    const raw=result.snapshot?.sources?.[key];
    if(!isRecord(raw) || !Array.isArray(raw.rows))return {state:'unknown',timestamp:null,ageMs:null,data:null};
    const f=freshness(raw.observed_at,now);
    return {...f,data:f.state==='fresh'?list(raw.rows):null,incomplete:raw.rows.length>100 || raw.rows.some(row=>!isRecord(row))};
  }
  function validSnapshot(payload){
    return isRecord(payload) && payload.schema_version===1 && payload.mode==='private' &&
      typeof payload.generated_at==='string' && isRecord(payload.sources);
  }
  async function fetchSnapshot(config,locationHref,fetcher,options={}){
    const url=endpoint(config,locationHref);
    if(!url)return {state:'disabled',snapshot:null,checkedAt:null};
    const checkedAt=()=>new Date().toISOString();
    const controller=typeof AbortController==='function'?new AbortController():null;
    const timer=controller?setTimeout(()=>controller.abort(),options.timeoutMs||5000):null;
    try{
      const response=await fetcher(url,{method:'GET',credentials:'same-origin',cache:'no-store',
        redirect:'error',headers:{Accept:'application/json'},...(controller?{signal:controller.signal}:{})});
      if(response.status===401 || response.status===403)return {state:'unauthenticated',snapshot:null,checkedAt:checkedAt()};
      if(!response.ok)return {state:'offline',snapshot:null,checkedAt:checkedAt()};
      if(!/application\/json\b/i.test(response.headers?.get('content-type')||'') ||
         !/\bno-store\b/i.test(response.headers?.get('cache-control')||''))
        return {state:'unknown',snapshot:null,checkedAt:checkedAt()};
      const snapshot=await response.json();
      if(!validSnapshot(snapshot))return {state:'unknown',snapshot:null,checkedAt:checkedAt()};
      return {state:'received',snapshot,checkedAt:checkedAt()};
    }catch(_){return {state:'offline',snapshot:null,checkedAt:checkedAt()};}
    finally{if(timer)clearTimeout(timer);}
  }
  const STATES={disabled:'Not connected',checking:'Checking',unknown:'Unknown / invalid data',stale:'Stale',offline:'Offline',unauthenticated:'Sign-in required',fresh:'Current'};
  function stateLabel(s){return Object.hasOwn(STATES,s)?STATES[s]:'Unknown';}
  function stamp(s){
    if(!s.timestamp)return stateLabel(s.state);
    const mins=Math.floor(s.ageMs/60000);
    const age=mins<1?'under 1 min old':mins<60?mins+' min old':mins<1440?Math.floor(mins/60)+'h '+mins%60+'m old':Math.floor(mins/1440)+' days old';
    return stateLabel(s.state)+' · '+s.timestamp.replace('T',' ').replace('Z',' UTC')+' · '+age;
  }
  function money(row,key) {
    if(!row || row.currency!=='USD'||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(row.period||''))return null;
    return finite(row[key]);
  }
  function metrics(row,now=Date.now()) {
    // Require explicit current month and units; never assume missing values are zero.
    const month=new Date(now).toISOString().slice(0,7);
    if(!row || row.period!==month)return {revenue:null,cost:null,net:null,period:null};
    const rev=money(row,'revenue'),cost=money(row,'cost');
    return {revenue:rev,cost,net:rev!==null&&cost!==null?finite(rev-cost):null,period:month};
  }
  function portfolio(result,now=Date.now()) {
    const src=source(result,'portfolio',now);
    const rows=src.data||[];
    return {src,projects:PROJECTS.map(p=>{
      const matches=rows.filter(row=>row.project_id===p.id);
      const row=matches.length===1?matches[0]:null;
      const perRow=row?freshness(row.observed_at,now):{state:'unknown',timestamp:null,ageMs:null};
      const current=perRow.state==='fresh'?row:null;
      return {...p,metrics:metrics(current,now),source:src.state==='fresh'?perRow:src,
        next:text(current?.next_action,'Not supplied'),
        blocker:text(current?.blocker,'Not supplied'),
      };
    })};
  }
  function clear(el){if(el)el.textContent='';}
  function add(doc,parent,tag,content,cls){
    const el=doc.createElement(tag);if(cls)el.className=cls;
    if(content!==undefined)el.textContent=String(content);
    parent.appendChild(el);return el;
  }
  function pair(doc,parent,label,value){add(doc,parent,'dt',label);add(doc,parent,'dd',value);}
  function formatMoney(v){return finite(v)===null?'Unknown':v.toLocaleString('en-US',{style:'currency',currency:'USD'});}
  function renderPortfolio(doc,result,now=Date.now()){
    const data=portfolio(result,now);
    const header=doc.getElementById('portfolio-status');
    if(header)header.textContent='Private portfolio source: '+stamp(data.src)+(data.src.state==='fresh'?'':' · No verified figures');
    const summary=doc.getElementById('revenue-widget');
    if(summary){
      clear(summary);
      for(const [label,key] of [['Month-to-date revenue','revenue'],['Month-to-date costs','cost'],['Month-to-date net','net']]){
        const values=data.projects.map(p=>p.metrics[key]);
        const complete=values.every(v=>v!==null);
        const card=add(doc,summary,'div',undefined,'rev-item');
        add(doc,card,'div',label,'rev-label');
        add(doc,card,'div',formatMoney(complete?finite(values.reduce((a,b)=>a+b,0)):null),'rev-val');
      }
    }
    const grid=doc.getElementById('portfolio-grid');
    if(grid){
      clear(grid);
      for(const p of data.projects){
        const card=add(doc,grid,'article',undefined,'portfolio-card');
        add(doc,card,'h3',p.name);
        add(doc,card,'p',p.description);
        add(doc,card,'p',stamp(p.source),'scope-note');
        const facts=add(doc,card,'dl');
        for(const [label,key] of [['Revenue','revenue'],['Costs','cost'],['Net','net']])pair(doc,facts,label,formatMoney(p.metrics[key]));
        add(doc,card,'p','Next action: '+p.next);
        add(doc,card,'p','Blocker: '+p.blocker);
      }
    }
    const approvals=doc.getElementById('portfolio-approvals');
    if(approvals){
      clear(approvals);
      const a=source(result,'approvals',now);
      add(doc,approvals,'p','Approvals source: '+stamp(a));
      const valid=r=>PROJECT_IDS.has(r.project_id) && ['pending','approved','rejected','cancelled'].includes(r.status) &&
        freshness(r.observed_at,now).state==='fresh' && (r.status!=='pending'||typeof r.title==='string'&&r.title.trim());
      const complete=a.data&&!a.incomplete&&a.data.every(valid);
      const rows=(a.data||[]).filter(r=>valid(r)&&r.status==='pending');
      if(!complete)add(doc,approvals,'p','Approval coverage unknown / incomplete. No action can be submitted.');
      else if(!rows.length)add(doc,approvals,'p','No pending approvals returned by this source.');
      for(const row of rows)add(doc,approvals,'p',text(row.title)+' · pending review (read-only) · '+stamp(freshness(row.observed_at,now)));
    }
  }
  function renderOps(doc,result,now=Date.now()){
    const status=inspect(result,now);
    const sync=doc.getElementById('ops-sync-time');
    if(sync)sync.textContent='Board: '+stamp(status);
    const badge=doc.getElementById('badge-ops');
    if(badge)badge.textContent='—';
    const svc=doc.getElementById('ops-services');
    if(svc){
      clear(svc);const s=source(result,'services',now);
      add(doc,svc,'p','Services source: '+stamp(s),'scope-note');
      for(const row of s.data||[]){
        if(!PROJECT_IDS.has(row.project_id))continue;
        const f=freshness(row.observed_at,now);
        const state=f.state==='fresh'&&['up','degraded','down'].includes(row.status)?row.status:'unknown';
        const card=add(doc,svc,'div',undefined,'svc-pill');
        add(doc,card,'span',undefined,'status-dot '+({up:'dot-green',degraded:'dot-yellow',down:'dot-red',unknown:'dot-unknown'}[state]));
        add(doc,card,'span',text(row.name,'Service')+' · '+state+' · '+stamp(f));
      }
    }
    const grid=doc.getElementById('ops-agent-grid');
    if(grid){
      clear(grid);const s=source(result,'agents',now);
      add(doc,grid,'div','Agent source: '+stamp(s),'scope-note');
      const rows=(s.data||[]).filter(r=>PROJECT_IDS.has(r.project_id));
      if(!rows.length)add(doc,grid,'p',s.state==='fresh'?'No revenue-project agent records returned.':'Current agent activity unknown.','empty-row');
      let attention=0;
      for(const row of rows){
        const f=freshness(row.heartbeat_at,now);
        const state=f.state==='fresh'&&['green','yellow','red'].includes(row.status)?row.status:'unknown';
        if(state==='red'||state==='yellow')attention++;
        const card=add(doc,grid,'article',undefined,'portfolio-card');
        const name=add(doc,card,'h3',undefined);
        add(doc,name,'span',undefined,'status-dot '+({green:'dot-green',yellow:'dot-yellow',red:'dot-red',unknown:'dot-unknown'}[state]));
        name.appendChild(doc.createTextNode(' '+text(row.name,'Agent')));
        add(doc,card,'p','Heartbeat: '+stamp(f)+' · '+({green:'Healthy',yellow:'Attention',red:'Blocked',unknown:'Unknown'}[state]));
        const current=f.state==='fresh'?row:null;
        add(doc,card,'p','Assignment: '+text(current?.assignment,'Unknown'));
        add(doc,card,'p','Blocker: '+text(current?.blocker,'Not supplied'));
        add(doc,card,'p','Result: '+text(current?.result,'Not supplied'));
        add(doc,card,'p','Budget: '+(current?.currency==='USD'?formatMoney(finite(current?.budget)):'Unknown'));
      }
      if(badge && rows.length)badge.textContent=attention?String(attention):'—';
    }
    const trade=doc.getElementById('ops-trading');
    if(trade){clear(trade);add(doc,trade,'p','Trading is isolated. No positions, balances, bots, or P&L imported.','scope-note');}
  }
  return Object.freeze({PROJECTS,MAX_AGE_MS,isPrivateOrigin,endpoint,freshness,inspect,source,validSnapshot,fetchSnapshot,stamp,metrics,portfolio,renderPortfolio,renderOps});
});
