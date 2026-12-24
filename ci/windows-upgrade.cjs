// Native Windows runner only. Legacy fixture has a test-only loopback feed; release candidate is unchanged.
const assert=require('node:assert/strict'), fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os'), http=require('node:http'), net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const bind=s=>new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});
async function until(fn,label,ms=90000){const end=Date.now()+ms;let err;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){err=e}await sleep(500)}throw Error(label+': '+(err?.message||'timed out'))}
async function freePort(){const s=net.createServer();await bind(s);const p=s.address().port;await new Promise(r=>s.close(r));return p}
async function connect(exe,profile,env){
 const port=await freePort(),child=spawn(exe,['--user-data-dir='+profile,'--remote-debugging-port='+port],{env:{...process.env,...env},stdio:'ignore'});
 const target=await until(async()=>{const l=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();return l.find(x=>x.url.startsWith('file:')&&x.url.includes('index.html'))},'packaged renderer');
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const d=JSON.parse(e.data);const p=pending.get(d.id);if(p){pending.delete(d.id);if(d.error||d.result?.exceptionDetails)p.reject(Error(JSON.stringify(d.error||d.result.exceptionDetails)));else p.resolve(d.result?.result?.value)}});
 const evaluate=expression=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));setTimeout(()=>{if(pending.delete(id))reject(Error('CDP timeout '+expression))},120000).unref()});
 await until(()=>evaluate("!!window.viewcheck&&!!document.body&&document.body.innerText.includes('ViewCheck')"),'renderer ready');
 return {child,ws,evaluate};
}
function currentWindows(){try{return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',"@(Get-Process -Name ViewCheck -ErrorAction SilentlyContinue | Select-Object Id,MainWindowTitle,Path | ConvertTo-Json -Compress)"],{encoding:'utf8'}).trim()||'[]')}catch{return []}}
function killApp(){try{execFileSync('powershell.exe',['-NoProfile','-Command','Get-Process -Name ViewCheck -ErrorAction SilentlyContinue | Stop-Process -Force'],{stdio:'ignore'})}catch{}}
async function main(){
 assert.equal(process.platform,'win32');
 const [exe,releaseDir]=process.argv.slice(2);
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'viewcheck-upgrade-'));
 const names=new Set(['latest.yml','ViewCheck-Setup-0.1.3-x64.exe','ViewCheck-Setup-0.1.3-x64.exe.blockmap']);
 const requests=[];
 const server=http.createServer(async(q,r)=>{
  const name=new URL(q.url,'http://localhost').pathname.slice(1);
  requests.push(name);
  try{
   if(!names.has(name)){r.writeHead(404).end();return}
   let data=await fs.readFile(path.join(releaseDir,name));if(name==='latest.yml')data=Buffer.concat([data,Buffer.from('\ntag: v0.1.3\n')]);
   const range=/^bytes=(\d+)-(\d*)$/.exec(q.headers.range||'');
   if(range){const from=Number(range[1]),to=range[2]?Math.min(Number(range[2]),data.length-1):data.length-1;if(from>to){r.writeHead(416).end();return}r.writeHead(206,{'Content-Length':to-from+1,'Content-Range':'bytes '+from+'-'+to+'/'+data.length,'Accept-Ranges':'bytes'});r.end(q.method==='HEAD'?undefined:data.subarray(from,to+1));return}
   r.writeHead(200,{'Content-Length':data.length,'Content-Type':'application/octet-stream','Accept-Ranges':'bytes'});r.end(q.method==='HEAD'?undefined:data);
  }catch(e){r.writeHead(500).end();}
 });
 await bind(server);
 let baseline, next;
 try{
  baseline=await connect(exe,profile,{VIEWCHECK_TEST_FEED:'http://127.0.0.1:'+server.address().port+'/'});
  assert.equal((await baseline.evaluate('window.viewcheck.updateState()')).currentVersion,'0.1.2');
  const id=await baseline.evaluate("window.viewcheck.saveProject({name:'Windows upgrade sentinel',url:'http://localhost:5173',viewports:[{label:'Mobile',width:390,height:844}]})");
  await baseline.evaluate('window.viewcheck.guideComplete()');
  let state=await baseline.evaluate("window.viewcheck.updateAction('check')");assert.equal(state.status,'available',JSON.stringify(state));assert.equal(state.version,'0.1.3');
  state=await baseline.evaluate("window.viewcheck.updateAction('download')");assert.equal(state.status,'downloaded',JSON.stringify(state));assert.equal(state.percent,100);
  assert(requests.includes('latest.yml'));assert(requests.includes('ViewCheck-Setup-0.1.3-x64.exe'));
  console.log('PASS: renderer IPC discovery, full download and checksum verification');
  // Installer exits/closes the renderer immediately; a lost CDP response is expected.
  baseline.evaluate("window.viewcheck.updateAction('install')").catch(()=>{});
  await until(()=>baseline.child.exitCode!==null,'old app quit for update');
  baseline.ws.close();
  // Do not repeatedly read a changing ASAR using @electron/asar: its cached
  // archive header may describe the old file, so offsets can point into new bytes.
  // Compare against the already validated candidate archive byte for byte instead.
  const crypto=require('node:crypto');
  const bundle=path.join(path.dirname(exe),'resources','app.asar');
  const candidate=path.join(releaseDir,'win-unpacked','resources','app.asar');
  const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const expected=await digest(candidate);
  await until(async()=>{const actual=await digest(bundle);if(actual!==expected)throw Error('installed ASAR SHA256 '+actual+' expected '+expected);return true},'installed exact candidate SHA256',150000);
  await until(()=>{const list=currentWindows();return (Array.isArray(list)?list:[list]).some(x=>x.Path&&path.normalize(x.Path).toLowerCase()===path.normalize(exe).toLowerCase()&&x.MainWindowTitle==='ViewCheck')},'actual installer-triggered restart',120000);
  console.log('PASS: actual NSIS update replaces app and restarts ViewCheck');
  killApp();await sleep(1500);
  next=await connect(exe,profile,{});
  const after=await next.evaluate('window.viewcheck.state()');
  assert.equal((await next.evaluate('window.viewcheck.updateState()')).currentVersion,'0.1.3');
  assert.equal(after.guideDismissed,true);assert(after.projects.some(x=>x.id===id&&x.name==='Windows upgrade sentinel'));
  console.log('PASS: restarted exact candidate preserves saved project and onboarding');
 }finally{baseline?.ws.close();next?.ws.close();killApp();server.closeAllConnections();server.close();await sleep(1000);await fs.rm(profile,{recursive:true,force:true}).catch(()=>{})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
