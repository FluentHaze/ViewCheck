const fs=require('node:fs');
const p=require('./package.json');p.version='0.1.0';fs.writeFileSync('package.json',JSON.stringify(p,null,2));
const f='electron/updater.cjs',s=fs.readFileSync(f,'utf8'),old='autoUpdater.setFeedURL({';
if(!s.includes(old))throw Error('fixture patch mismatch');
fs.writeFileSync(f,s.replace(old,'autoUpdater.setFeedURL(process.env.VIEWCHECK_TEST_FEED?{provider:"generic",url:process.env.VIEWCHECK_TEST_FEED}: {'));
