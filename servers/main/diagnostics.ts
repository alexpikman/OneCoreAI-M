export function diagnosticsHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OneCoreAI · Diagnostics</title>
<style>
:root{color-scheme:light;--bg:#f4f6f8;--panel:#fff;--text:#17202b;--muted:#687482;--line:#e2e7ec;--accent:#2563eb;--good:#16834a;--bad:#c0392b;--warn:#a66b08;--soft:#eef2f6}
:root[data-theme="dark"]{color-scheme:dark;--bg:#11161d;--panel:#19212b;--text:#e7edf4;--muted:#9aa8b7;--line:#2c3947;--accent:#7aa7ff;--good:#54c58a;--bad:#ff8178;--warn:#e5b65d;--soft:#222d39}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1440px;margin:0 auto;padding:28px}header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px}h1{font-size:22px;letter-spacing:-.03em;margin:0}h2{font-size:15px;margin:0 0 16px}.sub{color:var(--muted);font-size:12px;margin-top:3px}.actions{display:flex;gap:8px;align-items:center}.button,button,select,input{font:inherit;color:inherit}.button,button{border:1px solid var(--line);background:var(--panel);border-radius:8px;padding:8px 11px;cursor:pointer}.button:hover,button:hover{border-color:var(--accent)}button.primary{background:var(--accent);border-color:var(--accent);color:white}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:18px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px;min-width:0}.status-card{display:flex;align-items:flex-start;justify-content:space-between}.status-name{font-weight:650}.status-value{font-size:12px;color:var(--muted);margin-top:5px}.dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:7px;background:var(--muted)}.dot.online{background:var(--good)}.dot.offline{background:var(--bad)}.latency{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px}.section{margin-bottom:18px}.toolbar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.toolbar input,.toolbar select{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;min-width:150px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:10px 9px;border-bottom:1px solid var(--line);font-size:12px}th{color:var(--muted);font-weight:600}td code{font-size:11px}.pill{display:inline-block;padding:3px 7px;border-radius:20px;background:var(--soft);font-size:11px}.pill.running,.pill.online{color:var(--good)}.pill.failed,.pill.offline{color:var(--bad)}.feed{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow:auto}.entry{border:1px solid var(--line);border-radius:8px;padding:10px 12px;display:grid;grid-template-columns:90px minmax(0,1fr);gap:10px}.entry-meta{color:var(--muted);font-size:11px}.entry-title{font-weight:600;font-size:12px}.entry pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0 0;color:var(--muted);font-size:11px;max-height:100px;overflow:auto}.empty{color:var(--muted);padding:20px;text-align:center}.foot{color:var(--muted);font-size:11px;margin-top:12px}@media(max-width:760px){main{padding:16px}.grid{grid-template-columns:1fr}header{align-items:flex-start;flex-direction:column}.entry{grid-template-columns:1fr}}
</style>
</head>
<body><main>
<header><div><h1>OneCoreAI <span style="color:var(--muted);font-weight:400">/ Diagnostics</span></h1><div class="sub">Main control plane · technical overview</div></div><div class="actions"><button id="theme" type="button">Theme</button><button id="refresh" class="primary" type="button">Refresh</button></div></header>
<section class="grid" id="contours" aria-label="Service status"><div class="panel">Loading service status…</div></section>
<section class="panel section"><h2>Module Registry</h2><div class="toolbar"><input id="module-search" type="search" placeholder="Filter ID or name"><select id="module-status"><option value="">All statuses</option><option>registered</option><option>starting</option><option>running</option><option>stopped</option><option>failed</option></select></div><div class="table-wrap"><table><thead><tr><th>ID</th><th>Name</th><th>Version</th><th>API</th><th>Status</th><th>Dependencies</th></tr></thead><tbody id="modules"><tr><td colspan="6" class="empty">Loading registry…</td></tr></tbody></table></div></section>
<section class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px"><h2 style="margin:0">Events &amp; Errors</h2><div class="actions"><button id="pause" type="button">Pause</button><button id="clear" type="button">Clear</button></div></div><div class="toolbar"><select id="event-filter"><option value="all">All entries</option><option value="event">Events</option><option value="error">Errors</option></select></div><div class="feed" id="feed"><div class="empty">No entries yet.</div></div><div class="foot" id="updated">Waiting for first refresh</div></section>
</main>
<script>
(()=> {
 const $=id=>document.getElementById(id);
 let statusData=null, paused=false, timer=null, lastMainLatency=null;
 const root=document.documentElement;
 try{const saved=localStorage.getItem('onecore-theme');if(saved)root.dataset.theme=saved;}catch{}
 $('theme').addEventListener('click',()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem('onecore-theme',root.dataset.theme)}catch{}});
 const esc=value=>String(value??'');
 function renderStatus(data){
  const cards=[{service:'main',port:data.main?.port??3001,status:'online',latencyMs:lastMainLatency},{...data.contours.builder},{...data.contours.runtime}];
  $('contours').replaceChildren(...cards.map(item=>{
   const card=document.createElement('div');card.className='panel status-card';
   const left=document.createElement('div');const name=document.createElement('div');name.className='status-name';name.textContent=item.service.toUpperCase()+' · '+item.port;
   const val=document.createElement('div');val.className='status-value';val.textContent=item.error?item.error.code+': '+item.error.message:(item.status==='online'?'Available':'Unavailable');
   left.append(name,val);const right=document.createElement('div');const dot=document.createElement('span');dot.className='dot '+item.status;right.append(dot);
   const latency=document.createElement('div');latency.className='latency';latency.textContent=Number.isFinite(item.latencyMs)?Math.round(item.latencyMs)+' ms':(item.status==='online'?'Online':'—');right.append(latency);card.append(left,right);return card;
  }));
 }
 function renderModules(){
  const rows=(statusData?.modules??[]).filter(m=>{
   const q=$('module-search').value.trim().toLowerCase(),manifest=m.manifest??{};
   return (!q||String(manifest.id).toLowerCase().includes(q)||String(manifest.name).toLowerCase().includes(q))&&(!$('module-status').value||m.status===$('module-status').value);
  });
  const body=$('modules');body.replaceChildren();
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.className='empty';td.textContent='No matching modules';tr.append(td);body.append(tr);return;}
  for(const module of rows){const m=module.manifest??{},tr=document.createElement('tr');for(const value of [m.id,m.name,m.version,m.apiVersion,module.status,(m.dependencies??[]).map(d=>d.id+'@'+d.version).join(', ')||'—']){const td=document.createElement('td');td.textContent=esc(value);if(value===module.status){const pill=document.createElement('span');pill.className='pill '+module.status;pill.textContent=value;td.replaceChildren(pill);}tr.append(td);}body.append(tr);}
 }
 async function refresh(){
  const mainCheck=(async()=>{const started=performance.now();const health=await fetch('/health',{cache:'no-store'});if(!health.ok)throw new Error('Main health HTTP '+health.status);return performance.now()-started;})();
  try{const [response,mainLatency]=await Promise.all([fetch('/status',{cache:'no-store'}),mainCheck]);if(!response.ok)throw new Error('HTTP '+response.status);statusData=await response.json();lastMainLatency=mainLatency;renderStatus(statusData);renderModules();$('updated').textContent='Updated '+new Date().toLocaleTimeString();}
  catch(error){$('updated').textContent='Status refresh failed: '+error.message;}
  await refreshFeed();
 }
 async function refreshFeed(){
  try{const response=await fetch('/api/diagnostics/events?type='+encodeURIComponent($('event-filter').value)+'&limit=100',{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);const result=await response.json();renderFeed(result.entries??[]);}
  catch(error){$('feed').textContent='Unable to load diagnostics feed: '+error.message;}
 }
 function renderFeed(entries){
  const feed=$('feed');feed.replaceChildren();
  if(!entries.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No entries yet.';feed.append(empty);return;}
  for(const entry of entries){const item=document.createElement('article');item.className='entry';const meta=document.createElement('div');meta.className='entry-meta';meta.textContent=new Date(entry.timestamp).toLocaleTimeString();const content=document.createElement('div');const title=document.createElement('div');title.className='entry-title';title.textContent=entry.type.toUpperCase()+' · '+(entry.name??entry.data?.eventName??entry.data?.code??'diagnostic');const pre=document.createElement('pre');pre.textContent=JSON.stringify(entry.data,null,2);content.append(title,pre);item.append(meta,content);feed.append(item);}
 }
 $('refresh').addEventListener('click',()=>void refresh());
 $('module-search').addEventListener('input',renderModules);$('module-status').addEventListener('change',renderModules);
 $('event-filter').addEventListener('change',()=>void refreshFeed());
 $('pause').addEventListener('click',()=>{paused=!paused;$('pause').textContent=paused?'Resume':'Pause';if(timer)clearInterval(timer);if(!paused)timer=setInterval(()=>void refresh(),5000);});
 $('clear').addEventListener('click',async()=>{try{await fetch('/api/diagnostics/events',{method:'DELETE'});await refreshFeed();}catch(error){$('updated').textContent='Clear failed: '+error.message;}});
 void refresh();timer=setInterval(()=>{if(!paused)void refresh();},5000);
})();
</script></body></html>`;
}
