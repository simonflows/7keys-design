import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { basePath as defaultBasePath, projectRoot } from './check.mjs';

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function inDirectory(root, file) {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

function respond(response, status, message, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  response.end(message);
}

export async function createPreviewServer({
  out = resolve(projectRoot, 'dist'),
  basePath = defaultBasePath,
} = {}) {
  const base = '/' + basePath.replace(/^\/+|\/+$/g, '');
  const mount = base === '/' ? '/' : base + '/';
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(mount)) throw new Error('BASE_PATH must be a URL path.');
  const root = await realpath(out);
  if (!(await stat(root)).isDirectory()) throw new Error('The preview output must be a directory.');

  return createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      respond(response, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }

    const url = request.url ?? '';
    const queryStart = url.indexOf('?');
    const rawPath = queryStart === -1 ? url : url.slice(0, queryStart);
    const query = queryStart === -1 ? '' : url.slice(queryStart);
    let pathname;
    try {
      pathname = decodeURIComponent(rawPath);
    } catch {
      respond(response, 403, 'Forbidden');
      return;
    }
    if (!pathname.startsWith('/') || /[\\:\x00-\x1f]/.test(pathname) ||
      pathname.split('/').some(part => part === '..' || part === '.')) {
      respond(response, 403, 'Forbidden');
      return;
    }
    if (mount !== '/' && (pathname === '/' || pathname === base)) {
      respond(response, 302, '', { Location: mount + query });
      return;
    }
    if (!pathname.startsWith(mount)) {
      respond(response, 404, 'Not found');
      return;
    }

    try {
      let file = resolve(root, pathname.slice(mount.length));
      if (!inDirectory(root, file)) {
        respond(response, 403, 'Forbidden');
        return;
      }
      file = await realpath(file);
      if (!inDirectory(root, file)) {
        respond(response, 403, 'Forbidden');
        return;
      }
      let info = await stat(file);
      if (info.isDirectory()) {
        if (!pathname.endsWith('/')) {
          respond(response, 302, '', { Location: rawPath + '/' + query });
          return;
        }
        file = await realpath(join(file, 'index.html'));
        info = await stat(file);
      }
      if (!inDirectory(root, file)) {
        respond(response, 403, 'Forbidden');
        return;
      }
      if (!info.isFile()) {
        respond(response, 404, 'Not found');
        return;
      }

      response.writeHead(200, {
        'Content-Type': mimeTypes[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': info.size,
      });
      if (request.method === 'HEAD') {
        response.end();
      } else {
        await pipeline(createReadStream(file), response);
      }
    } catch (error) {
      if (response.destroyed || response.headersSent) return;
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        respond(response, 404, 'Not found');
      } else if (error.code === 'EACCES' || error.code === 'EPERM') {
        respond(response, 403, 'Forbidden');
      } else {
        respond(response, 500, 'Preview error');
      }
    }
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT ?? 4180);
  const basePath = process.env.BASE_PATH || defaultBasePath;
  const server = await createPreviewServer({ basePath });
  server.listen(port, '127.0.0.1', () => {
    const path = '/' + basePath.split('/').filter(Boolean).map(segment => segment + '/').join('');
    console.log('Preview: http://localhost:' + server.address().port + path);
  });
}
