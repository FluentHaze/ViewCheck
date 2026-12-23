import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { access, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
const dir = fileURLToPath(new URL('.',import.meta.url));
const defaultChrome = process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'linux'
    ? '/usr/bin/google-chrome'
    : 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chromePath = process.env.CHROME_BIN || defaultChrome;
if (typeof WebSocket !== 'function') throw new Error('Browser QA requires Node.js 22 or newer.');
await access(chromePath,constants.X_OK).catch(() => { throw new Error('Set CHROME_BIN to your installed Chrome/Chromium executable.'); });
const temp = await mkdtemp(join(tmpdir(),'viewcheck-web-cdp-'));
const sleep = ms => new Promise(r => setTimeout(r,ms));
const port = async()=> new Promise((resolve,reject)=> {const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
async function waitFor(fn, message, timeout=15000) {
  const end=Date.now()+timeout;
  let error;
  while (Date.now()<end) { try { const result=await fn(); if (result) return result; } catch(e){error=e;} await sleep(150); }
  throw new Error(message + ': ' + (error?.message??''));
}
const debuggingPort=await port();
const chrome=spawn(chromePath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+debuggingPort,'--user-data-dir='+join(temp,'profile'),'about:blank'],{stdio:['ignore','ignore','pipe']});
let logs='';
const exit = new Promise(resolve => chrome.once('exit',resolve));
chrome.stderr.on('data',data=>logs+=data);
let socket, server;
try {
  const info=await waitFor(async()=>{const r=await fetch('http://127.0.0.1:'+debuggingPort+'/json/list');return (await r.json()).find(x=>x.type==='page');},'Chrome CDP server failed; ' + logs);
  socket=new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true}); socket.addEventListener('error',reject,{once:true});});
  let next=0;
  const pending=new Map();
  const errors=[];
  socket.addEventListener('message',async event=>{
    const m=JSON.parse(event.data);
    if (m.id && pending.has(m.id)) {const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}
    else if(m.method==='Network.responseReceived' && m.params.response.status>=400) errors.push({url:m.params.response.url,status:m.params.response.status});
    else if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  function send(method,params={}) { const id=++next; return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error('CDP timeout '+method));}},5000).unref();}); }
  async function evaluate(expression) {const v=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw new Error(v.exceptionDetails.text);return v.result.value;}
  await send('Page.enable');await send('Network.enable');await send('Runtime.enable');
  async function nav(url){
    await send('Page.navigate',{url});
    await waitFor(async()=>await evaluate(`location.href.startsWith(${JSON.stringify(url)}) && document.readyState==='complete'`),'navigation '+url);
    await waitFor(async()=>await evaluate('document.fonts.status==="loaded"'),'fonts');
  }
  for(const base of ['/','/ViewCheck/']){
    execFileSync(process.execPath,['build.mjs','--base',base],{cwd:dir,stdio:'inherit'});
    const p=await port();
    const origin='http://127.0.0.1:'+p;
    server=spawn(process.execPath,['preview.mjs','--base',base,'--port',String(p)],{cwd:dir,stdio:'inherit'});
    await waitFor(async()=> (await fetch(origin+base)).ok,'preview server failed');
    for(const [width,height] of [[1280,900],[390,844]]){
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      for(const locale of ['zh-CN','en']){
        errors.length=0;
        await nav(origin+base+(locale==='en'?'en/':''));
        const stats=await evaluate(`(()=>{
          const a=[...document.querySelectorAll('a[href]')];
          const external=a.filter(x=>x.href.startsWith('https://github.com/FluentHaze/ViewCheck'));
          const bad=a.filter(x=>x.getAttribute('href').startsWith('#') && !document.getElementById(x.hash.slice(1))).map(x=>x.href);
          return {lang:document.documentElement.lang,width:innerWidth,docWidth:document.documentElement.scrollWidth,h1:document.querySelector('h1').getBoundingClientRect().width,htmlLang:document.documentElement.lang,scriptCount:document.scripts.length,links:external.length,bad,stylesheet:document.styleSheets.length,faq:document.querySelectorAll('details').length,brand:document.querySelector('.brand').getBoundingClientRect().toJSON(),nav:document.querySelector('nav').getBoundingClientRect().toJSON()};
        })()`);
        assert.equal(stats.lang,locale);assert.equal(stats.width,width);assert.ok(stats.docWidth<=width,`overflow ${JSON.stringify(stats)}`);
        assert.equal(stats.scriptCount,1);assert.equal(stats.faq,4);assert.ok(stats.links>=4);assert.deepEqual(stats.bad,[]);assert.ok(stats.stylesheet>0);assert.deepEqual(errors,[]);
        // Native scroll updates the progress rail and advances / reverses the story.
        await waitFor(async()=>await evaluate("!document.querySelector('.story-controls').hidden"),'motion initialized');
        const state=()=>evaluate("({active:document.querySelector('[data-scroll-story]').dataset.activeStep, visible:[...document.querySelectorAll('[data-story-panel]')].filter(x=>!x.hidden).length,progress:Number(getComputedStyle(document.documentElement).getPropertyValue('--page-progress'))})");
        assert.equal((await state()).visible,1);
        if(width===1280) {
          for(const i of [0,1,2,0]){
            await evaluate(`document.querySelector('[data-story-step="${i}"]').scrollIntoView({block:'center',behavior:'instant'})`);
            await waitFor(async()=> (await state()).active===String(i),'scroll stage '+i);
          }
          assert.ok((await state()).progress>0);
        }
        // Actual keyboard activation of a demo control.
        await evaluate("document.querySelectorAll('[data-story-button]')[2].focus()");
        await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
        await waitFor(async()=> (await state()).active==='2','demo button selection');
        assert.equal((await state()).visible,1);
        if(base==='/' && locale==='zh-CN') {
          await sleep(450);
          const screenshot=await send('Page.captureScreenshot',{format:'png'});
          await writeFile(join(temp,`story-${width}.png`),Buffer.from(screenshot.data,'base64'));
        }
        // A change in system preference disables scroll motion and preserves manual demo controls.
        await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        await waitFor(async()=>await evaluate("!document.querySelector('[data-scroll-story]').classList.contains('is-scroll-enabled')"),'reduced motion');
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.page-progress')).display"),'none');
        await send('Emulation.setEmulatedMedia',{features:[]});
        // Native details disclosure via actual mouse and keyboard interactions.
        const summary=await evaluate("(()=>{const s=document.querySelector('summary');s.scrollIntoView({block:'center',behavior:'instant'});const r=s.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
        await send('Input.dispatchMouseEvent',{type:'mousePressed',x:summary.x,y:summary.y,button:'left',clickCount:1});
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:summary.x,y:summary.y,button:'left',clickCount:1});
        assert.equal(await evaluate("document.querySelector('details').open"),true);
        await evaluate("document.querySelector('summary').focus()");
        assert.equal(await evaluate("document.activeElement.tagName"),'SUMMARY');
        await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
        await waitFor(async()=>await evaluate("!document.querySelector('details').open"),'keyboard details close');
        await evaluate('scrollTo({top:0,behavior:"instant"})');
        await sleep(1000);
        if(base==='/' && locale==='zh-CN') {
           const image=await send('Page.captureScreenshot',{format:'png'});
           await writeFile(join(temp,`viewcheck-${width}.png`),Buffer.from(image.data,'base64'));
        }
        const translated=await evaluate("document.querySelector('.locale').href");
        assert.equal(translated,origin+base+(locale==='en'?'':'en/'));
        console.log('PASS',base,locale,width,'zero horizontal overflow, scroll and keyboard demo, reduced motion, valid links, mouse + keyboard FAQ');
      }
    }
    await send('Emulation.setScriptExecutionDisabled',{value:true});
    await nav(origin+base);
    await send('Emulation.setScriptExecutionDisabled',{value:false});
    assert.equal(await evaluate("document.querySelector('.story-controls').hidden"),true);
    assert.equal(await evaluate("[...document.querySelectorAll('[data-story-panel]')].filter(x=>!x.hidden).length"),3);
    const missing=await fetch(origin+base+'__viewcheck_404__');assert.equal(missing.status,404); assert.ok((await missing.text()).includes('href="'+base+'"'));
    server.kill('SIGTERM');server=undefined;
  }
  execFileSync(process.execPath,['build.mjs'],{cwd:dir,stdio:'inherit'});
  console.log('Screenshots in',temp);
} catch(e){ console.error(logs.slice(-2500));throw e; }
finally {
  server?.kill(); socket?.close(); chrome.kill('SIGTERM');
  if (await Promise.race([exit.then(()=>true),sleep(5000).then(()=>false)])) {
    await rm(join(temp,'profile'),{recursive:true,force:true});
  }
}
