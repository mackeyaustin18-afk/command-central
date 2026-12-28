const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..');
const source=name=>fs.readFileSync(path.join(root,name),'utf8');
class Element {
 constructor(){this.children=[];this.style={};this.dataset={};this._text='';this._html='';this.classList={add(){},remove(){},toggle(){return false;}};this.disabled=false;this.value='';}
 appendChild(el){this.children.push(el);return el;}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return this._text+this.children.map(el=>el.textContent||'').join('');}
 set innerHTML(v){this._html=String(v);}
 get innerHTML(){return this._html;}
}
async function startup({malformed=false}={}){
 const ids=new Map(),starts=[],calls=[],local=new Map([
  ['cc_tasks',malformed?'unreadable original':'[{"id":7,"text":"existing task","tag":"today","done":false}]'],
  ['cc_projects','[{"id":9,"name":"existing project","links":[]}]']
 ]),before=Array.from(local.entries()),session=new Map([['cc_token','obsolete-fixture']]);
 const document={getElementById(id){if(!ids.has(id))ids.set(id,new Element());return ids.get(id);},createElement:()=>new Element(),createTextNode:v=>({textContent:v}),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},head:new Element()};
 const ctx={document,URL,console,Date,Math,Number,Array,Object,String,Set,Map,JSON,encodeURIComponent,decodeURIComponent,Promise,
  localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)},sessionStorage:{removeItem:k=>session.delete(k)},
  fetch:async(...args)=>{calls.push(args);throw Error('no network expected');},setTimeout,clearTimeout,setInterval:()=>0,
  window:{location:{href:'https://example.github.io/command-central/'},addEventListener(n,fn){if(n==='DOMContentLoaded')starts.push(fn);}},
 };
 vm.createContext(ctx);
 for(const file of ['config.js','ops.js','app.js'])vm.runInContext(source(file),ctx,{filename:file});
 for(const fn of starts)fn();
 await new Promise(resolve=>setImmediate(resolve));
 return {ids,ctx,calls,local,before,session};
}
test('public main startup renders portfolio and preserves existing local notes without GIS script or feed requests',async()=>{
 const {ids,ctx,calls,local,before,session}=await startup();
 assert.equal(ids.get('auth-screen').style.display,'none');
 assert.equal(ids.get('app').style.display,'flex');
 assert.equal(ids.get('portfolio-grid').children.length,4);
 assert.match(ids.get('portfolio-grid').textContent,/PawZen.*Rustic Homestead.*AI Services.*Common Folk/);
 assert.match(ids.get('portfolio-grid').textContent,/Unknown/);
 assert.equal(calls.length,0);
 assert.equal(ctx.document.head.children.length,0);
 assert.deepEqual(Array.from(local.entries()),before);
 assert(!session.has('cc_token'));
 assert.match(ids.get('full-tasks').innerHTML,/existing task/);
 assert.match(ids.get('full-projects').innerHTML,/existing project/);
 ctx.openAuth();assert.equal(ids.get('sign-in-btn').disabled,true);
 assert.match(ids.get('auth-note').textContent,/disabled/);
});
test('unreadable original local data is not overwritten if user attempts to add',async()=>{
 const {ids,ctx,local}=await startup({malformed:true});
 ctx.document.getElementById('new-task-input').value='new note';
 ctx.addTask();
 assert.equal(local.get('cc_tasks'),'unreadable original');
 assert.match(ids.get('local-task-note').textContent,/Editing is disabled/);
});
test('changing primary project link preserves secondary links and existing primary metadata',async()=>{
 const {ctx,local}=await startup();
 const original=[{url:'https://example.invalid/one',label:'One',type:'admin'},{url:'https://example.invalid/two',label:'Two',type:'deploy'},{url:'https://example.invalid/three',label:'Three'}];
 ctx.linkFixture=original;
 vm.runInContext('projects[0].links=linkFixture; editProject(9)',ctx);
 ctx.document.getElementById('pf-url').value='https://example.invalid/updated';
 ctx.document.getElementById('pf-label').value='Updated';
 ctx.document.getElementById('pf-name').value='New project title';
 ctx.document.getElementById('pf-desc').value='Description';
 ctx.document.getElementById('pf-status').value='active';
 ctx.saveProject();
 let saved=JSON.parse(local.get('cc_projects'))[0];
 assert.deepEqual(saved.links,[{url:'https://example.invalid/updated',label:'Updated',type:'admin'},...original.slice(1)]);
 ctx.editProject(9);
 ctx.document.getElementById('pf-url').value='';
 ctx.saveProject();
 saved=JSON.parse(local.get('cc_projects'))[0];
 assert.deepEqual(saved.links,original.slice(1));
});
