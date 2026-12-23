import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./dist/', import.meta.url));
const args = process.argv.slice(2);
let base = '/';
let port = 4173;
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === '--base') base = args[i+1] ?? '';
  else if (args[i] === '--port') port = Number(args[i+1]);
  else throw new Error('Usage: node preview.mjs [--base /ViewCheck/] [--port 4173]');
}
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview options');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
createServer(async (req, res) => {
  let code = 200;
  let path;
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!pathname.startsWith(base)) throw Error('not found');
    path = resolve(root, pathname.slice(base.length));
    const rootResolved = resolve(root);
    if (path !== rootResolved && !path.startsWith(rootResolved + sep)) throw Error('not found');
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    const data = await readFile(path);
    res.writeHead(code, {'Content-Type':mime[extname(path)] ?? 'application/octet-stream','Cache-Control':'no-store'});
    return res.end(data);
  } catch {
    code = 404;
    path = resolve(root, '404.html');
    let data = await readFile(path).catch(() => Buffer.from('Not found'));
    res.writeHead(code, {'Content-Type': 'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(data);
  }
}).listen(port, '127.0.0.1', () => console.log(`Preview http://127.0.0.1:${port}${base}`));
