const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto');
const yaml = require('js-yaml');
const asar = require('@electron/asar');
const version = '0.1.1', repo = process.cwd(), dir = path.join(repo,'release');
const setup = 'ViewCheck-Setup-0.1.1-x64.exe', portable = 'ViewCheck-0.1.1-win-x64.exe';
const manifest = yaml.load(fs.readFileSync(path.join(dir,'latest.yml'),'utf8'));
assert.equal(manifest.version,version);
assert.deepEqual(manifest.files.map(x=>x.url),[setup]);
assert.equal(manifest.path,setup);
const f=manifest.files[0], bytes=fs.readFileSync(path.join(dir,setup));
assert.equal(f.size,bytes.length);assert.equal(f.sha512,crypto.createHash('sha512').update(bytes).digest('base64'));assert.equal(manifest.sha512,f.sha512);
const names=[setup,setup+'.blockmap',portable,'latest.yml'];
for(const n of names) assert(fs.statSync(path.join(dir,n)).size>0,n);
const app=path.join(dir,'win-unpacked','ViewCheck.exe'), pe=fs.readFileSync(app);
const offset=pe.readUInt32LE(0x3c);assert.equal(pe.toString('ascii',offset,offset+4),'PE\0\0');assert.equal(pe.readUInt16LE(offset+4),0x8664);
const bundle=path.join(dir,'win-unpacked','resources','app.asar');
for(const d of ['electron','dist']) for(const item of fs.readdirSync(d,{recursive:true})){
 const file=path.join(d,item);if(!fs.statSync(file).isFile()||file===path.join('electron','smoke.cjs'))continue;
 assert(asar.extractFile(bundle,file.replaceAll('\\','/')).equals(fs.readFileSync(file)),file);
}
assert.equal(JSON.parse(asar.extractFile(bundle,'package.json')).version,version);
assert(fs.readFileSync(path.join(dir,'win-unpacked','resources','app-update.yml'),'utf8').includes('repo: ViewCheck'));
fs.writeFileSync(path.join(dir,'SHA256SUMS-Windows-v0.1.1.txt'),names.map(n=>crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,n))).digest('hex')+'  '+n).join('\n')+'\n');
console.log('PASS: x64 app, exact runtime bytes/version, setup SHA512 & size, blockmap, portable and SHA256');
