const {app,BrowserWindow,BaseWindow,WebContentsView,nativeImage,screen}=require('electron');
const http=require('node:http'); const wait=ms=>new Promise(r=>setTimeout(r,ms));
const w=390,h=844;
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html'});r.end('<!doctype html><style>body{margin:0;background:#aabbee}.marker{position:fixed;left:20px;bottom:0;width:26px;height:12px;background:#ed1c24}</style><div class="marker"></div>')});
const bound=(promise,label,ms=7000)=>Promise.race([promise,new Promise((_,rej)=>{const t=setTimeout(()=>rej(Error(label+' timeout')),ms);t.unref()})]);
function inspectImage(img){const dim=img.getSize();if(dim.width!==w||dim.height!==h)return {dim,ok:false};const b=img.toBitmap();const i=((h-5)*w+30)*4;return {dim,bottom:[...b.subarray(i,i+4)],ok:b[i+2]>220&&b[i+1]<60&&b[i]<80}}
async function test(name,{osr=true,min=false,emulation='none',method='native',view=false,preCapture=false,frame=false}){
 let win,wc;let phase='create';
 try{
  const prefs={nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:osr};
  if(view){win=new BaseWindow({show:false,width:400,height:400,frame:false,paintWhenInitiallyHidden:true});const child=new WebContentsView({webPreferences:prefs});win.contentView.addChildView(child);child.setBounds({x:0,y:0,width:w,height:h});wc=child.webContents;}
  else {win=new BrowserWindow({show:false,frame,useContentSize:true,width:w,height:h,paintWhenInitiallyHidden:true,...(min?{minWidth:w,minHeight:h}:{}),webPreferences:prefs});wc=win.webContents;if(min){win.setMinimumSize(w,h);win.setContentSize(w,h);}}
  phase='blank';await bound(wc.loadURL('about:blank'),phase);
  phase='emulation';
  if(emulation==='cdp'){wc.debugger.attach('1.3');await bound(wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false}),phase)}
  if(emulation==='electron'){wc.enableDeviceEmulation({screenPosition:'desktop',screenSize:{width:w,height:h},viewSize:{width:w,height:h},deviceScaleFactor:1,scale:1})}
  phase='load'; await bound(wc.loadURL('http://127.0.0.1:'+server.address().port),phase); await wait(400);
  const size=await bound(wc.executeJavaScript('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio})'),'DOM'); console.log('PROBE DOM',name,JSON.stringify(size),JSON.stringify(win.getBounds()));
  phase='native/cdp screenshot';
  if(preCapture) {const n=await bound(wc.capturePage(),'preCapture'); console.log('PRE',name,JSON.stringify(n.getSize()));}
  let img;
  if(method==='native'){img=await bound(wc.capturePage(undefined,{stayHidden:false}),'native screenshot')}
  else{if(!wc.debugger.isAttached())wc.debugger.attach('1.3');const x=await bound(wc.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:true,clip:{x:0,y:0,width:w,height:h,scale:1}}),'CDP screenshot');img=nativeImage.createFromBuffer(Buffer.from(x.data,'base64'))}
  console.log('PROBE RESULT',name,JSON.stringify({size,...inspectImage(img)}));
 }catch(e){console.log('PROBE FAIL',name,phase,e.message)}
 finally{try{if(wc&&!wc.isDestroyed())wc.close();if(win&&!win.isDestroyed())win.destroy()}catch(e){}}
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));console.log('SCREEN',JSON.stringify(screen.getPrimaryDisplay().workAreaSize));
 for(const [name,opt] of [
  ['minimum-native-osr',{min:true}],
  ['normal-minimum-native',{min:true,osr:false}],
  ['osr-cdp-after-blank',{emulation:'cdp',method:'cdp'}],
  ['osr-cdp-native',{emulation:'cdp',method:'native'}],
  ['osr-electron-emulation',{emulation:'electron',method:'native'}],
  ['normal-cdp-native',{osr:false,emulation:'cdp',method:'native'}],
  ['normal-cdp-pre-native',{osr:false,emulation:'cdp',method:'cdp',preCapture:true}],
  ['view-native',{view:true,osr:false}],
  ['view-osr-native',{view:true}],
  ['view-cdp',{view:true,osr:false,emulation:'cdp',method:'cdp'}]
 ]) await test(name,opt);
 server.closeAllConnections();server.close();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
