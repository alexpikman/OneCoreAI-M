export function diagnosticsHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OneCoreAI · Diagnostics</title>
<style>
:root{color-scheme:light;--bg:#f5f8fb;--panel:#fff;--text:#1d2b3a;--muted:#7a909a;--line:#dce8eb;--accent:#7187e8;--good:#269f83;--bad:#cf6477;--warn:#b87936;--soft:#eff7f7;--teal:#68c9bd;--violet:#a78be8;--brand:linear-gradient(118deg,#72cfc2 0%,#8298ed 52%,#ad8de8 100%)}
:root[data-theme="dark"]{color-scheme:dark;--bg:#111825;--panel:#172232;--text:#eaf0f8;--muted:#8da1b3;--line:#2b3e50;--accent:#9eafff;--good:#65d8bf;--bad:#f18a9a;--warn:#e5bf7c;--soft:#1d2d3d;--brand:linear-gradient(118deg,#287f79 0%,#5368b8 52%,#7858a8 100%)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1440px;margin:0 auto;padding:28px}header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px}h1{font-size:22px;letter-spacing:-.03em;margin:0}h2{font-size:15px;margin:0 0 16px}.sub{color:var(--muted);font-size:12px;margin-top:3px}.actions{display:flex;gap:8px;align-items:center}.button,button,select,input{font:inherit;color:inherit}.button,button{border:1px solid var(--line);background:var(--panel);border-radius:8px;padding:8px 11px;cursor:pointer}.button:hover,button:hover{border-color:var(--accent)}button.primary{background:var(--accent);border-color:var(--accent);color:white}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:18px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px;min-width:0}.status-card{display:flex;align-items:flex-start;justify-content:space-between}.status-name{font-weight:650}.status-value{font-size:12px;color:var(--muted);margin-top:5px}.dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:7px;background:var(--muted)}.dot.online{background:var(--good)}.dot.offline{background:var(--bad)}.latency{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px}.section{margin-bottom:18px}.toolbar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.toolbar input,.toolbar select{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;min-width:150px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:10px 9px;border-bottom:1px solid var(--line);font-size:12px}th{color:var(--muted);font-weight:600}td code{font-size:11px}.pill{display:inline-block;padding:3px 7px;border-radius:20px;background:var(--soft);font-size:11px}.pill.running,.pill.online{color:var(--good)}.pill.failed,.pill.offline{color:var(--bad)}.feed{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow:auto}.topology-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.module-card{border:1px solid var(--line);border-radius:9px;padding:14px;min-width:0}.module-heading{display:flex;align-items:baseline;justify-content:space-between;gap:10px;overflow-wrap:anywhere}.module-heading strong{font-size:13px}.module-id{font:11px ui-monospace,monospace;color:var(--muted)}.module-meta{color:var(--muted);font-size:11px;margin:5px 0 10px}.module-state{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}.topology-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.topology-group{min-width:0}.topology-group h3{font-size:11px;color:var(--muted);margin:8px 0 5px;text-transform:uppercase;letter-spacing:.04em}.topology-field{display:flex;flex-direction:column;gap:2px;min-width:0;padding:6px 7px;background:var(--soft);border-radius:6px}.topology-label{font-size:10px;color:var(--muted)}.topology-value{font-size:11px;overflow-wrap:anywhere}.topology-links-title{margin:18px 0 10px}.topology-generated{font-size:11px;color:var(--muted);margin:-8px 0 12px}.entry{border:1px solid var(--line);border-radius:8px;padding:10px 12px;display:grid;grid-template-columns:90px minmax(0,1fr);gap:10px}.entry-meta{color:var(--muted);font-size:11px}.entry-title{font-weight:600;font-size:12px}.entry pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0 0;color:var(--muted);font-size:11px;max-height:100px;overflow:auto}.empty{color:var(--muted);padding:20px;text-align:center}.foot{color:var(--muted);font-size:11px;margin-top:12px}@media(max-width:760px){main{padding:16px}.grid{grid-template-columns:1fr}header{align-items:flex-start;flex-direction:column}.entry{grid-template-columns:1fr}}
body{background:radial-gradient(ellipse at 5% 0%,rgba(112,207,194,.14),transparent 34%),radial-gradient(ellipse at 95% 0%,rgba(167,139,232,.13),transparent 32%),var(--bg)}.panel,.module-card{box-shadow:0 10px 28px rgba(72,105,132,.07)}button.primary{background:var(--brand);border-color:transparent;box-shadow:0 6px 16px rgba(117,143,218,.18)}.pill{background:linear-gradient(120deg,rgba(104,201,189,.15),rgba(167,139,232,.13))}</style>
</head>
<body><main>
<header><div><h1>OneCoreAI <span style="color:var(--muted);font-weight:400">/ Diagnostics</span></h1><div class="sub">Main control plane · technical overview</div></div><div class="actions"><a class="button" href="/" style="text-decoration:none">Главная</a><a class="button" href="/ui/" style="text-decoration:none">Control Center</a><a class="button" href="/studio/" style="text-decoration:none">OneCore Studio</a><button id="theme" type="button">Theme</button><button id="refresh" class="primary" type="button">Refresh</button></div></header>
<section class="grid" id="contours" aria-label="Service status"><div class="panel">Loading service status…</div></section>
<section class="panel section"><h2>Module Registry</h2><div class="toolbar"><input id="module-search" type="search" placeholder="Filter ID or name"><select id="module-status"><option value="">All statuses</option><option>registered</option><option>starting</option><option>running</option><option>degraded</option><option>stopped</option><option>failed</option></select></div><div class="table-wrap"><table><thead><tr><th>ID</th><th>Name</th><th>Version</th><th>API</th><th>Status</th><th>Dependencies</th></tr></thead><tbody id="modules"><tr><td colspan="6" class="empty">Loading registry…</td></tr></tbody></table></div></section>
<section class="panel section" aria-label="Capability registry"><h2>Capability Registry</h2><div class="toolbar"><select id="cap-status"><option value="">All statuses</option><option value="active">active</option><option value="degraded">degraded</option><option value="unavailable">unavailable</option></select></div><div class="table-wrap"><table><thead><tr><th>Address</th><th>Contract</th><th>Provider</th><th>Status</th><th>Reason</th></tr></thead><tbody id="capabilities"><tr><td colspan="5" class="empty">Loading capabilities…</td></tr></tbody></table></div></section>
<section class="panel section" aria-label="HUB sessions"><h2>HUB Sessions &amp; Recovery</h2><div class="table-wrap"><table><thead><tr><th>Session ID</th><th>Agent</th><th>Model</th><th>Task</th><th>Messages</th><th>Recovery</th></tr></thead><tbody id="hub-sessions"><tr><td colspan="6" class="empty">Loading HUB sessions…</td></tr></tbody></table></div></section>
<section class="panel section" aria-label="Module topology"><h2>Module Topology</h2><div class="topology-generated" id="topology-updated">Waiting for topology refresh</div><div class="topology-grid" id="topology-modules"><div class="empty">Loading module topology…</div></div><h2 class="topology-links-title">Links</h2><div class="table-wrap"><table><thead><tr><th>Kind</th><th>From module</th><th>To module</th><th>Contract / Event</th></tr></thead><tbody id="topology-links"><tr><td colspan="4" class="empty">Loading links…</td></tr></tbody></table></div></section>
<section class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px"><h2 style="margin:0">Events &amp; Errors</h2><div class="actions"><button id="pause" type="button">Pause</button><button id="clear" type="button">Clear</button></div></div><div class="toolbar"><select id="event-filter"><option value="all">All entries</option><option value="event">Events</option><option value="error">Errors</option></select></div><div class="feed" id="feed"><div class="empty">No entries yet.</div></div><div class="foot" id="updated">Waiting for first refresh</div></section>
</main>
<script>
(()=> {
 const $=id=>document.getElementById(id);
 let statusData=null, topologyData=null, topologyError=null, paused=false, timer=null, lastMainLatency=null;
 const root=document.documentElement;
 try{const saved=localStorage.getItem('onecore-theme');if(saved)root.dataset.theme=saved;}catch{}
 $('theme').addEventListener('click',()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem('onecore-theme',root.dataset.theme)}catch{}});
 const esc=value=>String(value??'');
 function renderStatus(data){
  const cards=[{service:'main',port:data.main?.port??3101,status:'online',latencyMs:lastMainLatency},...(data.contours.hub?[{...data.contours.hub}]:[]),{...data.contours.builder},{...data.contours.runtime}];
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
 function addTopologyField(parent,label,value){
  const field=document.createElement('div');field.className='topology-field';
  const name=document.createElement('span');name.className='topology-label';name.textContent=label;
  const content=document.createElement('span');content.className='topology-value';
  content.textContent=Array.isArray(value)?(value.join(', ')||'—'):esc(value??'—');
  field.append(name,content);parent.append(field);
 }
 function renderTopology(){
  const moduleContainer=$('topology-modules'),linkBody=$('topology-links');
  moduleContainer.replaceChildren();linkBody.replaceChildren();
  if(!topologyData){
   const message=document.createElement('div');message.className='empty';message.textContent=topologyError?'Unable to load topology: '+topologyError:'Loading module topology…';moduleContainer.append(message);
   const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=4;cell.className='empty';cell.textContent=topologyError?'Topology links unavailable':'Loading links…';row.append(cell);linkBody.append(row);
   $('topology-updated').textContent='Topology unavailable';return;
  }
  const query=$('module-search').value.trim().toLowerCase(),selectedStatus=$('module-status').value;
  const modules=(topologyData.modules??[]).filter(module=>
   (!query||String(module.id).toLowerCase().includes(query)||String(module.name).toLowerCase().includes(query))&&
   (!selectedStatus||module.lifecycleStatus===selectedStatus)
  );
  const visibleIds=new Set(modules.map(module=>module.id));
  if(!modules.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No matching modules';moduleContainer.append(empty);}
  for(const module of modules){
   const card=document.createElement('article');card.className='module-card';
   const heading=document.createElement('div');heading.className='module-heading';
   const name=document.createElement('strong');name.textContent=esc(module.name||module.id);
   const id=document.createElement('code');id.className='module-id';id.textContent=esc(module.id);heading.append(name,id);card.append(heading);
   const meta=document.createElement('div');meta.className='module-meta';meta.textContent='Version '+esc(module.version)+' · API '+esc(module.apiVersion);card.append(meta);
   const state=document.createElement('div');state.className='module-state';
   for(const [label,value] of [['Lifecycle',module.lifecycleStatus],['Availability',module.availability?.reachable?'reachable':'unreachable'],['Target',module.availability?.targetService]]){
    const pill=document.createElement('span');pill.className='pill '+(label==='Availability'?(module.availability?.reachable?'online':'offline'):esc(value));pill.textContent=label+': '+esc(value);state.append(pill);
   }
   card.append(state);
   const availability=document.createElement('div');availability.className='topology-fields';
   addTopologyField(availability,'reachable',module.availability?.reachable);
   addTopologyField(availability,'targetService',module.availability?.targetService);
   addTopologyField(availability,'latencyMs',module.availability?.latencyMs);
   addTopologyField(availability,'lastCheckedAt',module.availability?.lastCheckedAt);
   addTopologyField(availability,'errorCode',module.availability?.errorCode);
   card.append(availability);
   for(const [title,values] of [['Inputs',module.inputs??{}],['Outputs',module.outputs??{}]]){
    const group=document.createElement('div');group.className='topology-group';
    const heading=document.createElement('h3');heading.textContent=title;group.append(heading);
    const fields=document.createElement('div');fields.className='topology-fields';
    if(title==='Inputs'){
     addTopologyField(fields,'dependencies',values.dependencies??[]);
     addTopologyField(fields,'consumes',values.consumes??[]);
     addTopologyField(fields,'subscribes',values.subscribes??[]);
    }else{
     addTopologyField(fields,'provides',values.provides??[]);
     addTopologyField(fields,'publishes',values.publishes??[]);
    }
    group.append(fields);card.append(group);
   }
   moduleContainer.append(card);
  }
  const links=(topologyData.links??[]).filter(link=>visibleIds.has(link.fromModuleId)&&visibleIds.has(link.toModuleId));
  if(!links.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=4;cell.className='empty';cell.textContent='No matching links';row.append(cell);linkBody.append(row);}
  for(const link of links){
   const row=document.createElement('tr');
   for(const value of [link.kind,link.fromModuleId,link.toModuleId,link.contractName??link.eventName??'—']){
    const cell=document.createElement('td');cell.textContent=esc(value);row.append(cell);
   }
   linkBody.append(row);
  }
  $('topology-updated').textContent='Generated '+(topologyData.generatedAt?new Date(topologyData.generatedAt).toLocaleString():'—');
 }
 async function refreshCapabilities(){
  try{const status=$('cap-status').value;const url='/api/capabilities'+(status?'?status='+encodeURIComponent(status):'');const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);const data=await response.json();const body=$('capabilities');body.replaceChildren();const rows=data.capabilities??[];if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='empty';td.textContent='No matching capabilities';tr.append(td);body.append(tr);return;}for(const entry of rows){const tr=document.createElement('tr');for(const value of [entry.address,entry.contract,entry.providerModule,entry.status,entry.reason??'—']){const td=document.createElement('td');if(value===entry.status){const pill=document.createElement('span');pill.className='pill '+(entry.status==='active'?'online':entry.status==='degraded'?'':'offline');pill.textContent=value;td.replaceChildren(pill);}else{td.textContent=esc(value);}tr.append(td);}body.append(tr);}}
  catch(error){const body=$('capabilities');body.replaceChildren();const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='empty';td.textContent='Unable to load capabilities: '+error.message;tr.append(td);body.append(tr);}
 }
 async function refreshHubSessions(){
  try{const response=await fetch('/api/hub/sessions',{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);const data=await response.json();const body=$('hub-sessions');body.replaceChildren();const rows=data.sessions??[];if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.className='empty';td.textContent='No active sessions yet.';tr.append(td);body.append(tr);return;}for(const s of rows){const tr=document.createElement('tr');const cells=[s.sessionId,s.agentId,s.modelId,s.taskState?.status??'idle',String((s.conversationContext??[]).length),s.recoveryState?.status??'active'];cells.forEach((value,idx)=>{const td=document.createElement('td');if(idx===5){const pill=document.createElement('span');pill.className='pill '+(value==='active'||value==='recovered'?'online':'offline');pill.textContent=value;td.replaceChildren(pill);}else{td.textContent=esc(value);}tr.append(td);});body.append(tr);}}
  catch(error){const body=$('hub-sessions');body.replaceChildren();const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.className='empty';td.textContent='HUB unavailable: '+error.message;tr.append(td);body.append(tr);}
 }
 async function refresh(){
  const mainCheck=(async()=>{const started=performance.now();const health=await fetch('/health',{cache:'no-store'});if(!health.ok)throw new Error('Main health HTTP '+health.status);return performance.now()-started;})();
  const statusRequest=(async()=>{
   try{const [response,mainLatency]=await Promise.all([fetch('/status',{cache:'no-store'}),mainCheck]);if(!response.ok)throw new Error('HTTP '+response.status);statusData=await response.json();lastMainLatency=mainLatency;renderStatus(statusData);renderModules();$('updated').textContent='Updated '+new Date().toLocaleTimeString();}
   catch(error){$('updated').textContent='Status refresh failed: '+error.message;}
  })();
  const topologyRequest=(async()=>{
   try{const response=await fetch('/api/diagnostics/topology',{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);topologyData=await response.json();topologyError=null;}
   catch(error){topologyData=null;topologyError=error.message;}
   renderTopology();
  })();
  await Promise.all([statusRequest,topologyRequest,refreshCapabilities(),refreshHubSessions(),refreshFeed()]);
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
 $('module-search').addEventListener('input',()=>{renderModules();renderTopology();});$('module-status').addEventListener('change',()=>{renderModules();renderTopology();});
 $('cap-status').addEventListener('change',()=>void refreshCapabilities());
 $('event-filter').addEventListener('change',()=>void refreshFeed());
 $('pause').addEventListener('click',()=>{paused=!paused;$('pause').textContent=paused?'Resume':'Pause';if(timer)clearInterval(timer);if(!paused)timer=setInterval(()=>void refresh(),5000);});
 $('clear').addEventListener('click',async()=>{try{await fetch('/api/diagnostics/events',{method:'DELETE'});await refreshFeed();}catch(error){$('updated').textContent='Clear failed: '+error.message;}});
 void refresh();timer=setInterval(()=>{if(!paused)void refresh();},5000);
})();
</script></body></html>`;
}
