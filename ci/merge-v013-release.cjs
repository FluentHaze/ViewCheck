const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),yaml=require("js-yaml");
const {selectMacAsset}=require(process.cwd()+"/electron/mac-update.cjs");
const [armDir,intelDir,winDir,outDir]=process.argv.slice(2);
assert(armDir&&intelDir&&winDir&&outDir);
const version="0.1.3";
const hash=(buffer,algorithm="sha256",encoding="hex")=>crypto.createHash(algorithm).update(buffer).digest(encoding);
fs.mkdirSync(outDir,{recursive:true});
const assets=new Map();
function checked(dir,names,checksums){
 const rows=fs.readFileSync(path.join(dir,checksums),"utf8").trim().split(/\r?\n/);
 assert.equal(rows.length,names.length);
 const sums=new Map(rows.map(x=>{const m=/^([0-9a-f]{64})  (.+)$/.exec(x);assert(m,x);return[m[2],m[1]]}));
 assert.equal(sums.size,names.length);
 for(const name of names){const b=fs.readFileSync(path.join(dir,name));assert.equal(hash(b),sums.get(name),name);if(name!=="latest-mac.yml"){assert(!assets.has(name),name);fs.writeFileSync(path.join(outDir,name),b);assets.set(name,{bytes:b.length,sha256:hash(b)});}}
}
const mac=(dir,arch)=>{
 const dmg="ViewCheck-"+version+"-mac-"+arch+".dmg", zip="ViewCheck-"+version+"-mac-"+arch+".zip";
 checked(dir,[dmg,zip,dmg+".blockmap",zip+".blockmap","latest-mac.yml"],"SHA256SUMS-Mac-"+arch+"-v"+version+".txt");
 const m=yaml.load(fs.readFileSync(path.join(dir,"latest-mac.yml"),"utf8"));
 assert.equal(m.version,version);
 assert.deepEqual(m.files.map(r=>r.url).sort(),[dmg,zip]);
 for(const f of m.files){const b=fs.readFileSync(path.join(dir,f.url));assert.equal(f.size,b.length);assert.equal(f.sha512,hash(b,"sha512","base64"));}
 const primary=m.files.find(f=>f.url===m.path);assert(primary);assert.equal(m.sha512,primary.sha512);
 return m;
};
const arm=mac(armDir,"arm64"),intel=mac(intelDir,"x64");
const merged={...arm,files:[...arm.files,...intel.files],releaseDate:new Date().toISOString()};
assert.equal(new Set(merged.files.map(f=>f.url)).size,4);
for(const arch of ["arm64","x64"]){const chosen=selectMacAsset({...merged,tag:"v"+version},arch,"0.1.2");assert.equal(chosen.size,merged.files.find(f=>f.url.endsWith("-"+arch+".dmg")).size);}
fs.writeFileSync(path.join(outDir,"latest-mac.yml"),yaml.dump(merged,{lineWidth:120}));
const setup="ViewCheck-Setup-"+version+"-x64.exe",portable="ViewCheck-"+version+"-win-x64.exe";
checked(winDir,[setup,setup+".blockmap",portable,"latest.yml"],"SHA256SUMS-Windows-v"+version+".txt");
const windows=yaml.load(fs.readFileSync(path.join(outDir,"latest.yml"),"utf8"));
assert.equal(windows.version,version);assert.equal(windows.path,setup);assert.deepEqual(windows.files.map(f=>f.url),[setup]);const b=fs.readFileSync(path.join(outDir,setup));assert.equal(windows.files[0].size,b.length);assert.equal(windows.sha512,hash(b,"sha512","base64"));assert.equal(windows.files[0].sha512,windows.sha512);
const row=name=>hash(fs.readFileSync(path.join(outDir,name)))+"  "+name;
for(const [name,filter] of [["SHA256SUMS-Mac-v"+version+".txt",n=>n.includes("-mac-")||n==="latest-mac.yml"],["SHA256SUMS-Windows-v"+version+".txt",n=>n===setup||n===setup+".blockmap"||n===portable||n==="latest.yml"]]){
 fs.writeFileSync(path.join(outDir,name),fs.readdirSync(outDir).filter(filter).sort().map(row).join("\n")+"\n");
}
assert.equal(fs.readdirSync(outDir).length,15);
console.log("PASS: exact 15 release assets, architecture-specific DMG selection, 4 Mac packages and Windows installer manifest hashes");
