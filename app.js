// ─────────────────────────────────────────────
//  COMMAND CENTRAL — APP
//  Live Google data + localStorage persistence
// ─────────────────────────────────────────────

// ── State ──
let gToken = null;
let authGeneration = 0;
let liveEmails = [], liveEvents = [], liveFiles = [];
const sourceStates = { gmail: 'disconnected', calendar: 'disconnected', drive: 'disconnected' };
function ownValue(object, key, fallback) { return Object.hasOwn(object, key) ? object[key] : fallback; }
const storageProblems=new Set();
function safeStored(key) {
  try {
    const value=JSON.parse(localStorage.getItem(key)||'[]');
    if(!Array.isArray(value)){storageProblems.add(key);return [];}
    if(value.some(v=>!v || typeof v!=='object' || safeId(v.id)===null))storageProblems.add(key);
    return value.filter(v=>v && typeof v==='object' && safeId(v.id)!==null);
  } catch (_) { storageProblems.add(key);return []; }
}
function canChangeLocal(key) {
  if(!storageProblems.has(key))return true;
  const notice=document.getElementById(key==='cc_tasks'?'local-task-note':'local-project-note');
  if(notice)notice.textContent='Existing browser data could not be fully read. Editing is disabled to avoid overwriting it.';
  return false;
}
function safeId(value) { return Number.isSafeInteger(value) && value > 0 ? value : null; }
let tasks = safeStored('cc_tasks').filter(t=>safeId(t.id)!==null);
let projects = safeStored('cc_projects').filter(p=>safeId(p.id)!==null);
let nextTaskId = Math.max(0,...tasks.map(t=>t.id))+1;
let nextProjId = Math.max(0,...projects.map(p=>p.id))+1;
let lastSync = null;
let editingProjId = null;
function saveTasks() { if(!canChangeLocal('cc_tasks'))return; try{localStorage.setItem('cc_tasks', JSON.stringify(tasks));}catch(_){storageProblems.add('cc_tasks');canChangeLocal('cc_tasks');} updateTaskBadge(); }
function saveProjects(){ if(!canChangeLocal('cc_projects'))return; try{localStorage.setItem('cc_projects', JSON.stringify(projects));}catch(_){storageProblems.add('cc_projects');canChangeLocal('cc_projects');} updateProjBadge(); }

// ── Startup and optional personal Google connection ──
window.addEventListener('DOMContentLoaded', () => {
  try { sessionStorage.removeItem('cc_token'); } catch (_) {} // purge obsolete token from older builds
  setDate();
  showPublicShell();
  if(personalConnectionAllowed())loadGoogleIdentity();
  refreshAll();
});
function showPublicShell() {
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('user-name').textContent = 'Local browser';
  document.getElementById('user-email').textContent = 'Private data disconnected';
  document.getElementById('user-avatar').textContent = '?';
  renderAll();
  canChangeLocal('cc_tasks');canChangeLocal('cc_projects');
}
function personalConnectionAllowed() {
  return Boolean(CONFIG.PRIVATE_OPS_ENABLED && CONFIG.GOOGLE_CLIENT_ID && !CONFIG.GOOGLE_CLIENT_ID.includes('YOUR_CLIENT_ID') &&
    typeof CommandCentralOps !== 'undefined' && CommandCentralOps.isPrivateOrigin(window.location.href));
}
function loadGoogleIdentity() {
  const script=document.createElement('script');
  script.src='https://accounts.google.com/gsi/client';script.async=true;
  document.head.appendChild(script);
}
function openAuth() {
  if (gToken) { signOut(); return; }
  document.getElementById('auth-screen').style.display='flex';
  const btn=document.getElementById('sign-in-btn');
  btn.disabled = !personalConnectionAllowed();
  document.getElementById('auth-note').textContent = btn.disabled
    ? 'Personal Google connection is disabled on the public dashboard.'
    : 'Optional personal connection. Existing read-only Google scopes only; tokens are kept in memory.';
}
function closeAuth() { document.getElementById('auth-screen').style.display='none'; if(!gToken)++authGeneration; }
function startSignIn() {
  const btn=document.getElementById('sign-in-btn');
  if (!personalConnectionAllowed() || !window.google?.accounts?.oauth2) {
    document.getElementById('auth-note').textContent='Google connection unavailable or not configured.';
    btn.disabled=false;
    return;
  }
  const generation=++authGeneration;
  btn.disabled=true; btn.textContent='Opening…';
  const recover=()=>{ btn.disabled=false; btn.textContent='Sign in with Google'; };
  const client=window.google.accounts.oauth2.initTokenClient({
    client_id:CONFIG.GOOGLE_CLIENT_ID,
    scope:[
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' '),
    callback:resp=>{
      recover();
      if (generation!==authGeneration) return;
      if (resp.access_token) { gToken=resp.access_token; closeAuth(); loadUserProfile(); refreshAll(); }
      else document.getElementById('auth-note').textContent='Google connection unsuccessful.';
    },
    error_callback:recover
  });
  try { client.requestAccessToken(); } catch (_) { recover(); }
}
async function loadUserProfile() {
  const generation=authGeneration;
  try {
    const r=await gFetch('https://www.googleapis.com/oauth2/v2/userinfo',generation);
    if (generation!==authGeneration) return;
    document.getElementById('user-name').textContent=r.name||'Connected user';
    document.getElementById('user-email').textContent='Google (personal, read-only)';
    document.getElementById('user-avatar').textContent=(r.name||'?')[0].toUpperCase();
    document.getElementById('google-connect-btn').title='Disconnect Google';
  } catch (_) { /* explicit source status handles failure */ }
}
function clearPersonal() {
  liveEmails=[]; liveEvents=[]; liveFiles=[];
  for (const source in sourceStates) sourceStates[source]='disconnected';
  for (const id of ['badge-inbox','m-email','m-events']) document.getElementById(id).textContent='—';
  document.getElementById('ai-msgs').textContent='';
}
function signOut() {
  ++authGeneration;
  gToken=null;
  try { sessionStorage.removeItem('cc_token'); } catch (_) {}
  clearPersonal();
  showPublicShell();
  document.getElementById('google-connect-btn').title='Optional Google connection';
}
async function gFetch(url, generation=authGeneration) {
  if (!gToken || generation!==authGeneration) throw new Error('Disconnected');
  const r=await fetch(url,{headers:{Authorization:'Bearer '+gToken},cache:'no-store',redirect:'error'});
  if (generation!==authGeneration) throw new Error('Connection changed');
  if (r.status===401) { signOut(); throw new Error('Session expired'); }
  if (!r.ok) throw new Error('Source unavailable');
  const result=await r.json();
  if (generation!==authGeneration || !gToken) throw new Error('Connection changed');
  return result;
}
let refreshGeneration=0;
async function refreshAll() {
  const generation=++refreshGeneration;
  const btn=document.getElementById('refresh-btn');
  btn.classList.add('spinning');
  const pending=[fetchOpsBoard()];
  if (gToken) pending.push(fetchEmails(),fetchEvents(),fetchDrive());
  await Promise.allSettled(pending);
  if (generation!==refreshGeneration) return;
  btn.classList.remove('spinning');
  lastSync=new Date();
  document.getElementById('last-sync').textContent='Checked '+lastSync.toLocaleString();
  renderAll();
}

// ── Fetch Gmail ──
async function fetchEmails() {
const generation=authGeneration, refresh=refreshGeneration; liveEmails=[]; sourceStates.gmail='checking';
try {
const data = await gFetch(
`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${CONFIG.EMAIL_COUNT}&q=is:inbox -category:promotions`
);
if (!Array.isArray(data.messages) && data.resultSizeEstimate!==0) throw new Error('Malformed Gmail result');
if (!data.messages) { if(generation!==authGeneration||refresh!==refreshGeneration)return; sourceStates.gmail='fresh'; liveEmails=[]; return; }
const details = await Promise.all(
data.messages.slice(0, CONFIG.EMAIL_COUNT).map(m =>
gFetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)
)
);
if (generation!==authGeneration || refresh!==refreshGeneration) return;
liveEmails = details.map(msg => {
const h = Object.create(null);
(msg.payload?.headers||[]).forEach(x => h[x.name.toLowerCase()] = x.value);
const from = h.from || '';
const name = from.replace(/<.*>/, '').trim().replace(/"/g, '') || from;
const email = (from.match(/<(.+)>/) || [])[1] || from;
const initials = name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2) || '??';
const unread = (msg.labelIds||[]).includes('UNREAD');
const ts = parseInt(msg.internalDate);
return {
id: msg.id, from: name, email, initials,
subject: h.subject || '(no subject)',
time: formatTime(ts), unread,
avatarBg: strColor(email, true),
avatarColor: strColor(email, false),
};
});
sourceStates.gmail='fresh';
document.getElementById('badge-inbox').textContent = liveEmails.filter(e=>e.unread).length || '0';
document.getElementById('m-email').textContent = liveEmails.filter(e=>e.unread).length;
} catch (_) { if (generation===authGeneration && refresh===refreshGeneration) { liveEmails=[]; sourceStates.gmail='unavailable'; document.getElementById('badge-inbox').textContent='—'; } }
}

// ── Fetch Calendar ──
async function fetchEvents() {
const generation=authGeneration, refresh=refreshGeneration; liveEvents=[]; sourceStates.calendar='checking';
try {
const now = new Date();
const end = new Date(now); end.setDate(end.getDate() + CONFIG.EVENT_DAYS_AHEAD);
const tmin = now.toISOString();
const tmax = end.toISOString();
const data = await gFetch(
`https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${tmin}&timeMax=${tmax}&singleEvents=true&orderBy=startTime&maxResults=20`
);
if (generation!==authGeneration || refresh!==refreshGeneration) return;
if (!Array.isArray(data.items)) throw new Error('Malformed calendar result');
liveEvents = data.items.map(ev => {
const start = ev.start?.dateTime || ev.start?.date;
const isAllDay = !ev.start?.dateTime;
const startD = new Date(start);
const dayLabel = getDayLabel(startD);
const timeStr = isAllDay ? 'All day' : startD.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
return {
id: ev.id, name: ev.summary || '(no title)',
time: timeStr, day: dayLabel,
detail: ev.location || (ev.attendees?.length ? `${ev.attendees.length} attendees` : 'Personal'),
color: calColor(ev.colorId),
allDay: isAllDay,
htmlLink: ev.htmlLink,
};
});
const todayEvents = liveEvents.filter(e => e.day === 'Today');
sourceStates.calendar='fresh';
document.getElementById('m-events').textContent = todayEvents.length;
} catch (_) { if (generation===authGeneration && refresh===refreshGeneration) { liveEvents=[]; sourceStates.calendar='unavailable'; } }
}

// ── Fetch Drive ──
async function fetchDrive() {
const generation=authGeneration, refresh=refreshGeneration; liveFiles=[]; sourceStates.drive='checking';
try {
const data = await gFetch(
`https://www.googleapis.com/drive/v3/files?pageSize=${CONFIG.DRIVE_FILES_COUNT}&orderBy=viewedByMeTime+desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)&q=trashed=false`
);
if (generation!==authGeneration || refresh!==refreshGeneration) return;
if (!Array.isArray(data.files)) throw new Error('Malformed Drive result');
liveFiles = data.files.map(f => ({
id: f.id, name: f.name,
meta: 'Modified ' + relTime(f.modifiedTime),
icon: mimeIcon(f.mimeType),
iconBg: mimeBg(f.mimeType),
iconColor: mimeColor(f.mimeType),
url: f.webViewLink,
}));
sourceStates.drive='fresh';
} catch (_) { if (generation===authGeneration && refresh===refreshGeneration) { liveFiles=[]; sourceStates.drive='unavailable'; } }
}

// ── Render all panels ──
function renderAll() {
renderOverview();
renderProjects();
renderInbox();
renderCalendar();
renderTasks();
renderDrive();
updateTaskBadge();
updateProjBadge();
}

function renderOverview() { renderRevenueWidget(); }
function sourceEmpty(source, emptyLabel) {
  const state=sourceStates[source];
  return '<div class="empty-row">'+esc(state==='fresh'?emptyLabel:state==='checking'?'Checking…':state==='unavailable'?'Unavailable — no current data':'Not connected — no current data')+'</div>';
}
function renderProjects() {
document.getElementById('full-projects').innerHTML = projects.length
? projects.map(renderProjCard).join('')
: '<div class="empty-row" style="padding:2rem;color:var(--text3)">No projects yet. Hit "+ New project" to add one.</div>';
}

function renderInbox() {
document.getElementById('full-inbox').innerHTML = liveEmails.length
? '<div class="scope-note">Showing recent inbox results only (up to '+esc(CONFIG.EMAIL_COUNT)+'), not total unread.</div>'+liveEmails.map(renderEmailRow).join('')
: sourceEmpty('gmail','No messages in the recent inbox result.');
}

function renderCalendar() {
if (!liveEvents.length) { document.getElementById('full-cal').innerHTML = sourceEmpty('calendar','No events in the returned calendar window.'); return; }
const groups = Object.create(null);
liveEvents.forEach(e => { if (!groups[e.day]) groups[e.day]=[]; groups[e.day].push(e); });
let html = '';
Object.keys(groups).forEach(day => {
html += `<div class="cal-day-header">${esc(day)}</div>` + groups[day].map(renderCalRow).join('');
});
document.getElementById('full-cal').innerHTML = html || '<div class="empty-row">No events this week.</div>';
}

function renderTasks(filter = activeFilt()) {
let list;
if (!['today','week','done'].includes(filter)) list = tasks;
else if (filter==='done') list = tasks.filter(t=>t.done);
else if (filter==='today') list = tasks.filter(t=>t.tag==='today'&&!t.done);
else if (filter==='week') list = tasks.filter(t=>t.tag==='week'&&!t.done);
document.getElementById('full-tasks').innerHTML = list.length
? list.map(renderTaskRow).join('')
: '<div class="empty-row">Nothing here.</div>';
}

function renderDrive() {
document.getElementById('full-drive').innerHTML = liveFiles.length
? liveFiles.map(renderDriveRow).join('')
: sourceEmpty('drive','No recently accessed files returned.');
}

// ── Row renderers ──
function renderEmailRow(e) {
return `<div class="email-row" data-action="open-url" data-url="${esc('https://mail.google.com/mail/u/0/#inbox/'+safeJsString(e.id))}" role="button" tabindex="0">
${e.unread?'<div class="unread-dot"></div>':'<div class="read-gap"></div>'}
<div class="email-av" style="background:${safeColor(e.avatarBg,'#eee')};color:${safeColor(e.avatarColor,'#555')}">${esc(e.initials)}</div>
<div class="email-body">
<div class="email-from">${esc(e.from)}</div>
<div class="email-subj">${esc(e.subject)}</div>
</div>
<div class="email-time">${esc(e.time)}</div>

  </div>`;
}

function renderCalRow(ev) {
return `<div class="cal-row" data-action="open-url" data-url="${safeHref(ev.htmlLink)}" role="button" tabindex="0">
<div class="cal-time">${esc(ev.time)}</div>
<div class="cal-bar" style="background:${safeColor(ev.color)}"></div>
<div><div class="cal-name">${esc(ev.name)}</div><div class="cal-detail">${esc(ev.detail)}</div></div>

  </div>`;
}

function renderTaskRow(t) {
const tagClass=t.done?'tp-done':ownValue({today:'tp-today',week:'tp-week',someday:'tp-someday'},t.tag,'tp-someday');
const tagLabel=t.done?'Done':ownValue({today:'Today',week:'This week',someday:'Someday'},t.tag,'Unknown');
return `<div class="task-row" id="tr-${safeId(t.id)||''}">
<div class="tcheck ${t.done?'done':''}" data-action="toggle-task" data-id="${safeId(t.id)||''}" role="button" tabindex="0"></div>
<div class="task-txt ${t.done?'done':''}">${esc(t.text)}</div>
<span class="tpill ${tagClass}">${esc(tagLabel)}</span>

  </div>`;
}

function renderDriveRow(f) {
return `<div class="drive-row" data-action="open-url" data-url="${safeHref(f.url)}" role="button" tabindex="0">
<div class="drive-icon" style="background:${safeColor(f.iconBg,'#eee')};color:${safeColor(f.iconColor,'#555')}">${esc(f.icon)}</div>
<div class="drive-name">${esc(f.name)}</div>
<div class="drive-meta">${esc(f.meta)}</div>

  </div>`;
}

function renderProjStrip(p) {
const lnk = (Array.isArray(p.links)?p.links:[]).filter(l=>l && typeof l==='object').map(l=>`<a class="ps-link" href="${safeHref(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
return `<div class="ps-card" style="border-left:3px solid ${safeColor(p.color)}" data-action="show-projects" role="button" tabindex="0">
<div class="ps-top">
<div class="ps-av" style="background:${safeColor(p.color)}">${esc(p.initials)}</div>
<div class="ps-name">${esc(p.name)}</div>
<span class="status-pill ${spClass(p.status)}">${esc(spLabel(p.status))}</span>
</div>
<div class="ps-desc">${esc(p.description)}</div>
<div class="ps-links">${lnk}</div>
<div class="ps-updated">Updated ${esc(p.updated)}</div>

  </div>`;
}

function renderProjCard(p) {
const lnk = (Array.isArray(p.links)?p.links:[]).filter(l=>l && typeof l==='object').map(l=>`<a class="pc-link" href="${safeHref(l.url)}" target="_blank" rel="noopener">↗ ${esc(l.label)}</a>`).join('');
return `<div class="pc" style="border-left:4px solid ${safeColor(p.color)}">
<div class="pc-head">
<div class="pc-av" style="background:${safeColor(p.color)}">${esc(p.initials)}</div>
<div><div class="pc-name">${esc(p.name)}</div><span class="status-pill ${spClass(p.status)}">${esc(spLabel(p.status))}</span></div>
</div>
<div class="pc-desc">${esc(p.description)}</div>
<div class="pc-links">${lnk}</div>
<div class="pc-foot">
<div class="pc-updated">Updated ${esc(p.updated)}</div>
<button class="pc-edit" data-action="edit-project" data-id="${safeId(p.id)||''}">Edit</button>
</div>

  </div>`;
}

// ── Tasks ──
function toggleTask(id) {
if(!canChangeLocal('cc_tasks'))return;
const t = tasks.find(t=>t.id===id);
if (!t) return;
t.done = !t.done;
saveTasks();
renderTasks();
renderOverview();
}

function addTask() {
if(!canChangeLocal('cc_tasks'))return;
const inp = document.getElementById('new-task-input');
const text = inp.value.trim();
if (!text) return;
tasks.push({ id: nextTaskId++, text, tag: 'today', done: false });
inp.value = '';
saveTasks();
renderTasks();
renderOverview();
}

function updateTaskBadge() {
const n = tasks.filter(t=>!t.done).length;
document.getElementById('badge-tasks').textContent = n;
document.getElementById('m-tasks').textContent = n;
}

// ── Projects ──
function updateProjBadge() {
document.getElementById('badge-projects').textContent = projects.filter(p=>p.status!=='done').length;
}

function openAddProject() {
if(!canChangeLocal('cc_projects'))return;
editingProjId = null;
['pf-name','pf-desc','pf-url','pf-label'].forEach(id => document.getElementById(id).value = '');
document.getElementById('pf-status').value = 'active';
document.getElementById('proj-modal').style.display = 'flex';
}

function editProject(id) {
if(!canChangeLocal('cc_projects'))return;
const p = projects.find(p=>p.id===id);
if (!p) return;
editingProjId = id;
document.getElementById('pf-name').value = p.name;
document.getElementById('pf-desc').value = p.description;
document.getElementById('pf-status').value = p.status;
document.getElementById('pf-url').value = p.links?.[0]?.url || '';
document.getElementById('pf-label').value = p.links?.[0]?.label || '';
document.getElementById('proj-modal').style.display = 'flex';
}

function closeAddProject() { document.getElementById('proj-modal').style.display = 'none'; }

const projColors = ['#5b4fe8','#1a9e75','#d85a30','#c07a12','#d4537e','#378add','#7c4fe8'];

function saveProject() {
if(!canChangeLocal('cc_projects'))return;
const name   = document.getElementById('pf-name').value.trim();
if (!name) return;
const desc   = document.getElementById('pf-desc').value.trim();
const status = document.getElementById('pf-status').value;
const url    = document.getElementById('pf-url').value.trim();
const label  = document.getElementById('pf-label').value.trim();
const links  = url ? [{ label: label||'Open', url }] : [];

if (editingProjId) {
const p = projects.find(p=>p.id===editingProjId);
if (p) {
  // The form edits only the primary link; preserve all remaining records and primary metadata.
  const prior=Array.isArray(p.links)?p.links:[];
  const primary=links.length?[{...(prior[0]&&typeof prior[0]==='object'?prior[0]:{}),...links[0]}]:[];
  p.name=name; p.description=desc; p.status=status; p.links=[...primary,...prior.slice(1)]; p.updated=today();
}
} else {
const initials = name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
const color = projColors[projects.length % projColors.length];
projects.push({ id: nextProjId++, name, description: desc||'No description.', status, updated: today(), links, color, initials });
}
saveProjects();
closeAddProject();
renderProjects();
renderOverview();
}

// ── Panel nav ──
function gotoPanel(name) {
document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
document.getElementById('panel-'+name).classList.add('active');
document.querySelector(`[data-panel="${name}"]`).classList.add('active');
}

document.querySelectorAll('.nav-btn').forEach(btn => {
btn.addEventListener('click', () => gotoPanel(btn.dataset.panel));
});

// ── Task filters ──
document.querySelectorAll('.filt').forEach(btn => {
btn.addEventListener('click', function(){
document.querySelectorAll('.filt').forEach(b=>b.classList.remove('active'));
this.classList.add('active');
renderTasks(this.dataset.f);
});
});

function activeFilt() {
return document.querySelector('.filt.active')?.dataset.f || 'all';
}

// ── AI Assistant ──
function aiPrompt(text) {
gotoPanel('assistant');
document.getElementById('ai-input').value = text;
document.getElementById('ai-input').focus();
}

function sendAIInput() {
const inp = document.getElementById('ai-input');
const text = inp.value.trim();
if (!text) return;
inp.value = '';
sendAI(text);
}

function sendAI(text) {
gotoPanel('assistant');
appendMsg(text, 'user');
setTimeout(() => appendMsg(aiReply(text), 'bot'), 500);
}

function appendMsg(text, role) {
const msgs = document.getElementById('ai-msgs');
const div = document.createElement('div');
div.className = `ai-msg ai-msg-${role} clearfix`;
const bubble = document.createElement('div');
bubble.className = 'ai-bubble';
bubble.textContent = text;
div.appendChild(bubble);
msgs.appendChild(div);
msgs.scrollTop = msgs.scrollHeight;
}

function aiReply() { return 'Agent dispatch is not connected. No job submitted.'; }
// ── Utilities ──
function today() {
return new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
}

function setDate() {
const d = new Date();
const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
document.getElementById('page-date').textContent = days[d.getDay()]+', '+months[d.getMonth()]+' '+d.getDate();
const h = d.getHours();
const name = CONFIG.YOUR_NAME || '';
document.getElementById('page-title').textContent = 'Command Central';
}

function getDayLabel(d) {
const now = new Date(); now.setHours(0,0,0,0);
const t = new Date(d); t.setHours(0,0,0,0);
const diff = Math.round((t-now)/86400000);
if (diff===0) return 'Today';
if (diff===1) return 'Tomorrow';
return d.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
}

function formatTime(ms) {
const d = new Date(ms), now = new Date();
const diff = now - d;
if (diff < 86400000 && d.getDate()===now.getDate()) return d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
if (diff < 172800000) return 'Yesterday';
return d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
}

function relTime(iso) {
const d = new Date(iso), now = new Date(), diff = now - d;
if (diff < 3600000) return Math.round(diff/60000)+' min ago';
if (diff < 86400000) return Math.round(diff/3600000)+' hrs ago';
if (diff < 604800000) return Math.round(diff/86400000)+' days ago';
return d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
}

function strColor(str, bg) {
let h = 0;
for (let i=0;i<str.length;i++) h = str.charCodeAt(i) + ((h<<5)-h);
const hue = ((h % 360) + 360) % 360;
return bg ? `hsl(${hue},60%,92%)` : `hsl(${hue},60%,35%)`;
}

function calColor(id) {
const map = {'1':'#7986CB','2':'#33B679','3':'#8E24AA','4':'#E67C73','5':'#F6BF26','6':'#F4511E','7':'#039BE5','8':'#616161','9':'#3F51B5','10':'#0B8043','11':'#D50000'};
return map[id] || '#5b4fe8';
}

function mimeIcon(m) {
if (m.includes('spreadsheet')) return 'S';
if (m.includes('presentation')) return 'P';
if (m.includes('document')||m.includes('text')) return 'D';
if (m.includes('pdf')) return 'F';
if (m.includes('image')) return 'I';
return 'F';
}
function mimeBg(m) {
if (m.includes('spreadsheet')) return '#e1f5ee';
if (m.includes('presentation')) return '#faeeda';
if (m.includes('document')) return '#e8f0fe';
if (m.includes('pdf')) return '#fce8e6';
return '#f2f1ee';
}
function mimeColor(m) {
if (m.includes('spreadsheet')) return '#0f6e56';
if (m.includes('presentation')) return '#854f0b';
if (m.includes('document')) return '#1a73e8';
if (m.includes('pdf')) return '#d93025';
return '#5a5a5a';
}

function spClass(s) { return ownValue({active:'sp-active','in-progress':'sp-progress','on-hold':'sp-hold',done:'sp-done'},s,'sp-progress'); }
function spLabel(s) { return ownValue({active:'Active','in-progress':'In progress','on-hold':'On hold',done:'Done'},s,'Unknown'); }

function esc(str) {
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
return String(str ?? '').replace(/[&<>"']/g, ch => entities[ch]);
}

function sanitizeUrl(raw) {
if (!raw || raw==='#') return '#';
try {
const base = window.location && window.location.href ? window.location.href : 'https://mackeyaustin18-afk.github.io/command-central/';
const parsed = new URL(String(raw), base);
if (parsed.protocol==='https:' && !parsed.username && !parsed.password) return parsed.href;
} catch (_) {}
return '#';
}

function safeHref(raw) { return esc(sanitizeUrl(raw)); }

function safeJsString(raw) {
// URI encoding leaves apostrophes intact; encode them too for the single-quoted
// JavaScript string inside a double-quoted HTML event-handler attribute.
return encodeURIComponent(String(raw || '')).replace(/'/g, '%27');
}

function safeColor(raw, fallback = '#5b4fe8') {
const value = String(raw || '').trim();
return /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : fallback;
}

function openSafeUrl(raw) {
const url = sanitizeUrl(raw);
if (url !== '#') window.open(url, '_blank', 'noopener');
}

function skeletonRows(n) {
return Array.from({length:n},(_,i)=>`<div style="display:flex;gap:10px;padding:10px 14px;border-bottom:0.5px solid var(--border)"><div class="skeleton" style="width:28px;height:28px;border-radius:50%;flex-shrink:0"></div><div style="flex:1"><div class="skeleton" style="width:40%;margin-bottom:6px"></div><div class="skeleton" style="width:70%"></div></div></div>`).join('');
}
function skeletonCard(n) { return `<div>${skeletonRows(n)}</div>`; }

// ─────────────────────────────────────────────────────────────────────────────
// COMMAND CENTRAL — APP.JS OPS PATCH
// Add this entire block to the bottom of app.js in command-central repo.
// Also: add fetchOpsBoard() call inside refreshAll() (see comment below).
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// OPS BOARD — reads from local status.json (generated by cron)
// ─────────────────────────────────────────────────────────────────────────────

// Public shell never requests status.json, nor any private feed unless explicitly configured on private HTTPS origin.
let opsResult = {state:'disabled', snapshot:null, checkedAt:null};
let opsRequest = 0;
async function fetchOpsBoard() {
  const request=++opsRequest;
  opsResult={state:'checking',snapshot:null,checkedAt:null};
  renderOpsBoard();
  const result=await CommandCentralOps.fetchSnapshot(CONFIG,window.location.href,fetch);
  if (request!==opsRequest) return;
  opsResult=result;
  renderOpsBoard();
}
function renderRevenueWidget() {
  if (typeof CommandCentralOps!=='undefined') CommandCentralOps.renderPortfolio(document,opsResult);
}
function renderOpsBoard() {
  if (typeof CommandCentralOps!=='undefined') {
    CommandCentralOps.renderOps(document,opsResult);
    CommandCentralOps.renderPortfolio(document,opsResult);
  }
}
// WEATHER WIDGET — wttr.in (no key needed)
// ─────────────────────────────────────────────────────────────────────────────
async function fetchWeather() {
  const el = document.getElementById('weather-widget');
  if (!el) return;
  const loc = (CONFIG && CONFIG.WEATHER_LOCATION) || 'Pennsylvania';
  try {
    const r = await fetch(`https://wttr.in/${encodeURIComponent(loc)}?format=j1`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const cur = (data.current_condition && data.current_condition[0]) || {};
    const tempF = cur.temp_F || '—';
    const desc = (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) || '';
    const icon = weatherIcon(desc);
    el.innerHTML = `
      <div class="weather-icon">${icon}</div>
      <div class="weather-body">
        <div class="weather-temp">${esc(tempF)}°F</div>
        <div class="weather-desc">${esc(desc)}</div>
        <div class="weather-loc">${esc(loc)}</div>
      </div>`;
  } catch (e) {
    console.warn('Weather fetch failed', e);
    el.innerHTML = `<div class="weather-body"><div class="weather-desc">Weather unavailable</div></div>`;
  }
}

function weatherIcon(desc) {
  const d = (desc || '').toLowerCase();
  if (d.includes('thunder')) return '⛈️';
  if (d.includes('snow') || d.includes('sleet') || d.includes('ice')) return '❄️';
  if (d.includes('rain') || d.includes('drizzle') || d.includes('shower')) return '🌧️';
  if (d.includes('fog') || d.includes('mist') || d.includes('haze')) return '🌫️';
  if (d.includes('cloud') && d.includes('part')) return '⛅';
  if (d.includes('cloud') || d.includes('overcast')) return '☁️';
  if (d.includes('clear') || d.includes('sun')) return '☀️';
  return '🌤️';
}

// ─────────────────────────────────────────────────────────────────────────────
// QUICK LINKS — render from CONFIG.QUICK_LINKS
// ─────────────────────────────────────────────────────────────────────────────
function renderQuickLinks() {
  const el = document.getElementById('quick-links');
  if (!el) return;
  const links = (CONFIG && CONFIG.QUICK_LINKS) || [];
  el.innerHTML = links.map(l =>
    `<a class="qlink" href="${safeHref(l.url)}" target="_blank" rel="noopener">
       <span class="qlink-icon">${esc(l.icon || '↗')}</span>
       <span class="qlink-label">${esc(l.label)}</span>
     </a>`
  ).join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// MOBILE SIDEBAR TOGGLE
// ─────────────────────────────────────────────────────────────────────────────
function toggleSidebar() {
  const sb = document.querySelector('.sidebar');
  const backdrop = document.getElementById('sb-backdrop');
  if (!sb) return;
  const open = sb.classList.toggle('open');
  if (backdrop) backdrop.style.display = open ? 'block' : 'none';
}
function closeSidebar() {
  const sb = document.querySelector('.sidebar');
  const backdrop = document.getElementById('sb-backdrop');
  if (sb) sb.classList.remove('open');
  if (backdrop) backdrop.style.display = 'none';
}
// Close mobile sidebar whenever a nav button is tapped
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (btn && window.innerWidth <= 768) closeSidebar();
});

// ─────────────────────────────────────────────────────────────────────────────
// INIT extras on DOM ready — render quick links + weather regardless of auth
// ─────────────────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  try { renderQuickLinks(); } catch(e) { console.warn('quick links', e); }
  // Weather intentionally omitted from business overview.
  // Revenue widget renders once status.json loads (via fetchOpsBoard)
});


const ACTIONS = Object.freeze({
 'start-sign-in':()=>startSignIn(), 'close-auth':()=>closeAuth(), 'open-auth':()=>openAuth(), 'open-personal':()=>openAuth(),
 'toggle-sidebar':()=>toggleSidebar(), 'close-sidebar':()=>closeSidebar(), 'refresh':()=>refreshAll(),
 'open-project':()=>openAddProject(), 'close-project':()=>closeAddProject(), 'save-project':()=>saveProject(),
 'modal-background':(el,event)=>{if(event.target===el)closeAddProject();}, 'add-task':()=>addTask(),
 'show-projects':()=>gotoPanel('projects'),
 'open-url':el=>openSafeUrl(el.dataset.url),
 'toggle-task':el=>{const id=safeId(Number(el.dataset.id));if(id!==null)toggleTask(id);},
 'edit-project':el=>{const id=safeId(Number(el.dataset.id));if(id!==null)editProject(id);}
});
function dispatchAction(el,event) { if(!el || el.disabled)return; const fn=ownValue(ACTIONS,el.dataset.action,null); if(fn)fn(el,event); }
document.addEventListener('click', event=>{
  const el=event.target.closest('[data-action]');
  if (!el || event.target.closest('a')) return;
  dispatchAction(el,event);
});
document.addEventListener('keydown', event=>{
  const target=event.target;
  if(event.key==='Enter' && target.dataset?.enterAction==='add-task') { event.preventDefault();addTask();return; }
  if((event.key==='Enter'||event.key===' ') && target.getAttribute?.('role')==='button' && target.dataset?.action){event.preventDefault();dispatchAction(target,event);}
});
window.addEventListener('DOMContentLoaded',()=>{ if(typeof setInterval==='function')setInterval(()=>renderOpsBoard(),30000); });
