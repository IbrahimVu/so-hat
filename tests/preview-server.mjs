// Isolated demo: fake GitHub, in-memory SQLite, no requests to the production Worker.
import {createServer} from 'node:http';
import {readFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {fixture} from './helpers.mjs';
import worker from '../worker/worker.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const f = fixture();
const port = Number(process.env.SOHAT_TEST_PORT || 3000);
const localOrigin = 'http://localhost:' + port;
f.env.ALLOWED_ORIGIN = localOrigin;
const image = (await readdir(root + 'images')).find(name => name.endsWith('.jpg'));
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, localOrigin);
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];for await (const chunk of req) chunks.push(chunk);
      const data = Buffer.concat(chunks);
      f.env.ALLOWED_ORIGIN = req.headers.origin || localOrigin;
      const request = new Request(localOrigin + url.pathname.slice(4), {method: req.method,
        headers: {...req.headers, origin: req.headers.origin || localOrigin, 'CF-Connecting-IP': 'preview-only'},
        ...(['GET','HEAD'].includes(req.method) ? {} : {body: data})});
      const result = await worker.fetch(request, f.env);
      res.writeHead(result.status, Object.fromEntries(result.headers));res.end(await result.text());return;
    }
    const path = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
    if (path === 'config.json') {res.setHeader('Content-Type','application/json');res.end(JSON.stringify({workerUrl:'/api',branch:'main',turnstileSiteKey:''}));return;}
    if (f.files.has(path)) {res.setHeader('Content-Type','application/json');res.end(f.files.get(path));return;}
    const file = path.startsWith('community/abcdefgh12/img/') ? 'images/' + image : path;
    if (!/^(index\.html|account\.js|account\.css|journal\.css|data\.json|images\/[A-Za-z0-9._-]+)$/.test(file)) {res.writeHead(404);res.end();return;}
    const type = file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'image/jpeg';
    res.writeHead(200, {'Content-Type':type,'Cache-Control':'no-store'});res.end(await readFile(root + file));
  } catch (error) {res.writeHead(500);res.end('Preview error');console.error(error.message);}
});
server.listen(port, '0.0.0.0', () => console.log('Isolated preview ready on ' + localOrigin));
