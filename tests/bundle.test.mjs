import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const project = fileURLToPath(new URL('..', import.meta.url));

async function fixture(t) {
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, '7keys-bundle-test-'));
  t.after(async () => {
    const resolvedDirectory = await realpath(directory);
    assert.equal(resolvedDirectory, directory);
    assert.equal(dirname(resolvedDirectory), temporaryRoot);
    assert.match(basename(resolvedDirectory), /^7keys-bundle-test-/);
    await rm(resolvedDirectory, { recursive: true, force: true });
  });
  const root = join(directory, 'source');
  const out = join(directory, 'public');
  await mkdir(join(root, 'portal'), { recursive: true });
  await cp(join(project, 'snapshots'), join(root, 'snapshots'), { recursive: true });
  await writeFile(join(root, 'portal', 'index.html'), '<a href="versions/drafts/">Стиль</a>');
  await writeFile(join(root, 'portal', 'app.js'), '');
  await writeFile(join(root, 'portal', 'styles.css'), '');
  await writeFile(join(root, 'REPORT.md'), 'Отчёт');
  await writeFile(join(root, 'versions.json'), await readFile(join(project, 'versions.json')));
  return { root, out };
}

test('publishes the four complete snapshots in the requested order', async t => {
  const { build } = await import('../scripts/build.mjs');
  const { check } = await import('../scripts/check.mjs');
  const { root, out } = await fixture(t);
  await build({ root, out });
  const manifest = JSON.parse(await readFile(join(out, 'versions.json'), 'utf8'));
  assert.deepEqual(manifest.map(version => [version.id, version.entry]), [
    ['drafts', 'versions/drafts/index.html'],
    ['original', 'versions/original/index.html'],
    ['third', 'versions/third/index.html'],
    ['fourth', 'versions/fourth/index.html'],
  ]);
  assert.equal(await readFile(join(out, '.nojekyll'), 'utf8'), '');
  assert.equal(await readFile(join(out, 'REPORT.md'), 'utf8'), 'Отчёт');
  const result = await check({ out });
  assert.deepEqual(result.pages, { drafts: 11, original: 21, third: 21, fourth: 21 });
  assert.equal(result.snapshotPages, 74);
});

test('checks a deep link, query, anchor, CSS URL, srcset and module imports beneath the Pages prefix', async t => {
  const { build } = await import('../scripts/build.mjs');
  const { check } = await import('../scripts/check.mjs');
  const { root, out } = await fixture(t);
  await build({ root, out });
  await mkdir(join(out, 'assets', 'deep'), { recursive: true });
  await writeFile(join(out, 'assets', 'deep', 'index.html'), `
    <a href="../../versions/fourth/index.html?theme=paper#levels">Раздел</a>
    <link rel="stylesheet" href="deep.css">
    <img src="picture.webp" srcset="picture.webp 1x, picture2.webp 2x">
    <script type="module" src="deep.mjs"></script>
  `);
  await writeFile(join(out, 'assets', 'deep', 'deep.css'), '.photo { background: url("picture2.webp") }');
  await writeFile(join(out, 'assets', 'deep', 'deep.mjs'), `export { name } from './imported.mjs';`);
  await writeFile(join(out, 'assets', 'deep', 'imported.mjs'), `export const name = 'ok';`);
  await writeFile(join(out, 'assets', 'deep', 'picture.webp'), '');
  await writeFile(join(out, 'assets', 'deep', 'picture2.webp'), '');
  await check({ out });

  await rm(join(out, 'assets', 'deep', 'picture2.webp'));
  await rm(join(out, 'assets', 'deep', 'imported.mjs'));
  await writeFile(join(out, 'assets', 'deep', 'index.html'), `
    <a href="../../versions/fourth/index.html?theme=paper#missing">Раздел</a>
    <a href="/versions/fourth/index.html">Корневая ссылка</a>
    <link rel="stylesheet" href="deep.css">
    <img srcset="picture.webp 1x, picture2.webp 2x">
  `);
  await assert.rejects(check({ out }), error => {
    assert.match(error.message, /missing.*anchor|anchor.*missing/i);
    assert.match(error.message, /outside.*7keys-design/i);
    assert.match(error.message, /deep\.css.*picture2\.webp/i);
    assert.match(error.message, /deep\/index\.html.*picture2\.webp/i);
    assert.match(error.message, /deep\.mjs.*imported\.mjs/i);
    return true;
  });
});

test('fails a build and a check when an earlier output includes a fifth version', async t => {
  const { build } = await import('../scripts/build.mjs');
  const { check } = await import('../scripts/check.mjs');
  const { root, out } = await fixture(t);
  await build({ root, out });
  const unexpected = join(out, 'versions', 'fifth');
  await mkdir(unexpected);
  await writeFile(join(unexpected, 'index.html'), 'Unexpected site');
  await assert.rejects(build({ root, out }), /unexpected.*versions\/fifth/i);
  await assert.rejects(check({ out }), /unexpected.*versions\/fifth/i);
  assert.equal(await readFile(join(unexpected, 'index.html'), 'utf8'), 'Unexpected site');
});

test('rejects a published credential assignment and omits the value from diagnostics', async t => {
  const { build } = await import('../scripts/build.mjs');
  const { check } = await import('../scripts/check.mjs');
  const { root, out } = await fixture(t);
  await build({ root, out });
  const example = 'synthetic-fixture-value';
  await writeFile(join(out, 'REPORT.md'), 'DEPLOY_ACCESS_TOKEN=' + example);
  await assert.rejects(check({ out }), error => {
    assert.match(error.message, /credential.*REPORT\.md/i);
    assert.ok(!error.message.includes(example));
    return true;
  });
});

test('serves Pages URLs and blocks requests that escape the mount', async t => {
  const { createPreviewServer } = await import('../scripts/serve.mjs');
  const { out } = await fixture(t);
  await mkdir(out);
  await writeFile(join(out, 'index.html'), 'Home');
  await writeFile(join(out, 'font.woff'), 'Font');
  await writeFile(join(out, 'module.mjs'), 'export {};');
  const server = await createPreviewServer({ out });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

  const port = server.address().port;
  assert.deepEqual(await get(port, '/').then(({ status, headers }) => [status, headers.location]), [302, '/7keys-design/']);
  assert.equal((await get(port, '/7keys-design/')).body, 'Home');
  assert.equal((await get(port, '/7keys-design/font.woff')).headers['content-type'], 'font/woff');
  assert.match((await get(port, '/7keys-design/module.mjs')).headers['content-type'], /javascript/);
  assert.equal((await get(port, '/7keys-design/missing.html')).status, 404);
  assert.equal((await get(port, '/7keys-design/%2e%2e%2fsecret.txt')).status, 403);
  assert.equal((await get(port, '/font.woff')).status, 404);
});

function get(port, path) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path }, response => {
      response.setEncoding('utf8');
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
