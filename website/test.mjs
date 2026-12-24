import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const dir = fileURLToPath(new URL('.',import.meta.url));
const dist = join(dir,'dist');
test('both deployment bases: static locale links, assets, doc structure and no JS requirement', async () => {
  for (const base of ['/', '/ViewCheck/']) {
    execFileSync(process.execPath, ['build.mjs', '--base', base], { cwd: dir });
    const list = await readdir(dist);
    for (const expected of ['.nojekyll','404.html','en','favicon.svg','index.html','robots.txt','styles.css','motion.js']) assert.ok(list.includes(expected), expected);
    for (const [file, lang, other] of [['index.html','zh-CN',base+'en/'], ['en/index.html','en',base]]) {
      const html = await readFile(join(dist,file),'utf8');
      assert.ok(html.includes(`<html lang="${lang}">`));
      assert.ok(html.includes(`href="${base}styles.css"`));
      assert.ok(html.includes(`href="${base}favicon.svg"`));
      assert.ok(html.includes(`href="${other}" hreflang=`));
      assert.ok(html.includes('https://github.com/FluentHaze/ViewCheck/releases/tag/v0.1.3'));
      const packages=[...html.matchAll(/href="(https:\/\/github\.com\/FluentHaze\/ViewCheck\/releases\/download\/v0\.1\.3\/[^"]+)"/g)].map(x=>x[1]);
      assert.deepEqual(packages, [
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-arm64.dmg',
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-arm64.zip',
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-x64.dmg',
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-mac-x64.zip',
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-Setup-0.1.3-x64.exe',
        'https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.3/ViewCheck-0.1.3-win-x64.exe'
      ]);
      assert.ok(html.includes('v0.1.0'));
      assert.ok(html.includes('Intel'));
      assert.equal((html.match(/<h1>/g) ?? []).length, 1);
      assert.equal((html.match(/<details>/g) ?? []).length, 4);
      assert.equal((html.match(/<script\b/g) ?? []).length, 1);
      assert.ok(html.includes(`<script src="${base}motion.js" defer></script>`));
      assert.equal((html.match(/data-story-panel=/g) ?? []).length, 3);
      assert.ok(html.includes('class="story-controls" role="group"'));
      for (const anchor of ['top','main','workflow','features','start']) assert.ok(html.includes(`id="${anchor}"`));
      if (base !== '/') assert.doesNotMatch(html, /href="\/(?!ViewCheck\/)/);
    }
    const error = await readFile(join(dist,'404.html'),'utf8');
    assert.ok(error.includes(`href="${base}"`));
  }
  execFileSync(process.execPath, ['build.mjs'], { cwd: dir });
});
