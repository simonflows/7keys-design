import { readFile, readdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const projectRoot = fileURLToPath(new URL('..', import.meta.url));
export const basePath = '/7keys-design/';
export const pageCounts = Object.freeze({ drafts: 11, original: 21, third: 21, fourth: 21 });
const versionIds = Object.keys(pageCounts);
const site = 'https://local-pages.invalid';
const ignoredText = /<!--[\s\S]*?-->/g;
const textExtensions = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.md', '.xml']);
const credentialPatterns = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
  /\b(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|sk-proj-|sk-ant-)[A-Za-z0-9_-]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{30,}\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bAIza[A-Za-z0-9_-]{35}\b/,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/,
  /['"]?\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key|password)\b['"]?\s*[:=]\s*(['"])[^'"\r\n]{8,}\1/i,
  /^\s*(?:export\s+)?(?:[A-Z0-9]+_)*(?:API_KEY|ACCESS_TOKEN|CLIENT_SECRET|PRIVATE_KEY|PASSWORD)\s*=\s*[\w+./=-]{8,}\s*(?:#.*)?$/m,
];

export async function tree(directory, base = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = base + entry.name;
    if (entry.isDirectory()) {
      files.push({ path, isDirectory: true });
      files.push(...await tree(join(directory, entry.name), path + '/'));
    } else if (entry.isFile()) {
      files.push({ path, isDirectory: false });
    } else {
      throw new Error('Only regular files and directories are allowed in the bundle.');
    }
  }
  return files;
}

export async function readManifest(file) {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    throw new Error('Missing or invalid versions.json.');
  }
  if (!Array.isArray(manifest) || manifest.length !== versionIds.length ||
    manifest.some((version, index) => {
      const id = versionIds[index];
      return !version || version.id !== id || version.path !== 'versions/' + id + '/' ||
        version.entry !== 'versions/' + id + '/index.html' || version.pageCount !== pageCounts[id] ||
        typeof version.title !== 'string' || typeof version.subtitle !== 'string' ||
        (id === 'drafts' && version.styleCount !== 10);
    })) {
    throw new Error('versions.json must list drafts, original, third and fourth in order with their public entries and page counts.');
  }
  return manifest;
}

function decodeHtml(value) {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|quot|apos|lt|gt));/gi, (match, hex, decimal, name) => {
    if (name) return entities[name.toLowerCase()];
    const point = hex ? Number.parseInt(hex, 16) : Number(decimal);
    return point <= 0x10ffff ? String.fromCodePoint(point) : match;
  });
}

function tagAttributes(tag) {
  const attributes = new Map();
  const text = tag.replace(/^<[\w:-]+/, '');
  for (const [, name, doubleQuoted, singleQuoted, unquoted] of text.matchAll(
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  )) {
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, decodeHtml(doubleQuoted ?? singleQuoted ?? unquoted ?? ''));
  }
  return attributes;
}

const htmlTags = /<[\w:-]+(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;

function srcsetUrls(value) {
  const urls = [];
  let remainder = value;
  while (remainder) {
    const start = remainder.match(/^[,\s]*([^\s]+)/);
    if (!start) break;
    const url = start[1];
    urls.push(url.replace(/,+$/, ''));
    remainder = remainder.slice(start[0].length);
    if (!url.endsWith(',')) {
      const next = remainder.indexOf(',');
      remainder = next === -1 ? '' : remainder.slice(next + 1);
    }
  }
  return urls;
}

function cssReferences(text) {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const urls = [];
  for (const match of css.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi)) {
    const url = match.slice(1).find(value => value !== undefined);
    if (url && !url.startsWith('#')) urls.push(url);
  }
  return urls;
}

function moduleReferences(text) {
  const urls = [];
  const imports = /\b(?:import\s*(?:\(\s*|(?=['"])|[^;'"]+?\bfrom\s+)|export\s+(?:\*|{[^}]*})[^;'"]*?\bfrom\s+)(['"])([^'"\r\n]+)\1/g;
  for (const [, , url] of text.matchAll(imports)) urls.push(url);
  for (const [, , url] of text.matchAll(/\bnew\s+URL\(\s*(['"])([^'"\r\n]+)\1\s*,\s*import\.meta\.url/g)) urls.push(url);
  return urls;
}

function htmlDocument(text) {
  return text.replace(ignoredText, '').replace(/(<(script|style)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>)[\s\S]*?<\/\2\s*>/gi, '$1');
}

export function references(path, text) {
  const extension = extname(path).toLowerCase();
  if (extension === '.css') return cssReferences(text);
  if (extension === '.js' || extension === '.mjs') return moduleReferences(text);
  if (extension !== '.html') return [];

  const urls = [];
  for (const [tag] of htmlDocument(text).matchAll(htmlTags)) {
    const attributes = tagAttributes(tag);
    for (const key of ['href', 'src', 'action', 'poster']) {
      if (attributes.has(key)) urls.push(attributes.get(key));
    }
    for (const key of ['srcset', 'imagesrcset']) {
      if (attributes.has(key)) urls.push(...srcsetUrls(attributes.get(key)));
    }
    if (attributes.has('style')) urls.push(...cssReferences(attributes.get('style')));
  }
  for (const [, css] of text.replace(ignoredText, '').matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    urls.push(...cssReferences(css));
  }
  for (const [, opening, js] of text.replace(ignoredText, '').matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) {
    if (tagAttributes(opening).get('type') === 'module') urls.push(...moduleReferences(js));
  }
  return urls;
}

export function localTarget(source, value) {
  const url = new URL(value, site + basePath + source.split('/').map(encodeURIComponent).join('/'));
  if (url.origin !== site) return null;

  const path = decodeURIComponent(url.pathname);
  if (!path.startsWith(basePath)) return { outside: true };
  const relativePath = path.slice(basePath.length);
  if (relativePath.includes('\\') || relativePath.includes('\0') ||
    relativePath.split('/').some(part => part === '..' || part === '.')) return { outside: true };

  return { path: relativePath, fragment: decodeURIComponent(url.hash.slice(1)) };
}

function anchorNames(text) {
  const names = new Set();
  for (const [tag] of htmlDocument(text).matchAll(htmlTags)) {
    const attributes = tagAttributes(tag);
    if (attributes.has('id')) names.add(attributes.get('id'));
    if (/^<a\b/i.test(tag) && attributes.has('name')) names.add(attributes.get('name'));
  }
  return names;
}

function restrictedPath(path) {
  const parts = path.toLowerCase().split('/');
  return parts.some(part => /^(?:fifth|school-v5|midis-pure)(?:[._-]|$)/.test(part)) ||
    parts.includes('midis-portrait.webp') || parts.includes('cname');
}

function privatePath(path) {
  return path.split('/').some(part =>
    /^(?:\.env(?:\..*)?|\.git|\.npmrc|id_(?:rsa|ecdsa|ed25519)|credentials(?:\.[\w-]+)?|.*\.(?:pem|p12|key))$/i.test(part));
}

export async function check({ out = resolve(projectRoot, 'dist') } = {}) {
  const entries = await tree(out);
  const files = new Set(entries.filter(entry => !entry.isDirectory).map(entry => entry.path));
  const directories = new Set(entries.filter(entry => entry.isDirectory).map(entry => entry.path));
  const problems = [];
  const pages = Object.fromEntries(versionIds.map(id => [id, 0]));
  const documents = new Map();
  const anchors = new Map();
  const manifest = await readManifest(join(out, 'versions.json'));

  for (const path of ['index.html', '.nojekyll', ...manifest.map(version => version.entry)]) {
    if (!files.has(path)) problems.push('Missing public entry: ' + path);
  }

  for (const { path, isDirectory } of entries) {
    if (privatePath(path)) {
      problems.push('Unexpected sensitive configuration file or directory.');
      continue;
    }
    const [, version] = path.split('/');
    if (restrictedPath(path) || (path.startsWith('versions/') && !versionIds.includes(version))) {
      problems.push('Unexpected public path: ' + path);
      continue;
    }
    if (isDirectory) continue;

    const extension = extname(path).toLowerCase();
    if (!textExtensions.has(extension)) continue;
    const text = await readFile(join(out, path), 'utf8');
    if (credentialPatterns.some(pattern => pattern.test(text))) {
      problems.push('Potential credential in public text file: ' + path);
      continue;
    }
    documents.set(path, text);
    if (extension === '.html') {
      if (path.startsWith('versions/')) pages[version]++;
      anchors.set(path, anchorNames(text));
    }
  }

  for (const id of versionIds) {
    if (pages[id] !== pageCounts[id]) {
      problems.push('versions/' + id + ' has ' + pages[id] + ' HTML pages, expected ' + pageCounts[id]);
    }
  }

  let checkedLinks = 0;
  for (const [path, text] of documents) {
    for (const url of new Set(references(path, text))) {
      let target;
      try {
        target = localTarget(path, url);
      } catch {
        problems.push(path + ': invalid reference URL');
        continue;
      }
      if (!target) continue;
      checkedLinks++;
      if (target.outside) {
        problems.push(path + ': reference outside ' + basePath);
        continue;
      }
      let file = target.path;
      if (!file || file.endsWith('/')) file += 'index.html';
      else if (directories.has(file)) file += '/index.html';
      if (!files.has(file)) {
        problems.push(path + ': missing file ' + file);
      } else if (target.fragment && !/^top$/i.test(target.fragment) &&
        anchors.has(file) && !anchors.get(file).has(target.fragment)) {
        problems.push(path + ': missing anchor #' + target.fragment + ' in ' + file);
      }
    }
  }

  if (problems.length) throw new Error([...new Set(problems)].join('\n'));
  const snapshotPages = Object.values(pages).reduce((sum, count) => sum + count, 0);
  return { pages, snapshotPages, checkedLinks };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const result = await check();
    console.log(result.snapshotPages + ' snapshot pages and ' + result.checkedLinks + ' local references verified.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
