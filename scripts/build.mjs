import { copyFile, lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectRoot, readManifest, tree } from './check.mjs';

function contains(parent, child) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

async function existing(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function canonical(path) {
  if (await existing(path)) return realpath(path);
  return join(await canonical(dirname(path)), basename(path));
}

export async function build({ root = projectRoot, out = resolve(root, 'dist') } = {}) {
  root = await realpath(root);
  out = resolve(out);
  const canonicalOut = await canonical(out);
  const portal = join(root, 'portal');
  const snapshots = join(root, 'snapshots');
  if (contains(canonicalOut, root) || contains(portal, canonicalOut) || contains(snapshots, canonicalOut)) {
    throw new Error('Output overlaps a source directory.');
  }
  const outputInfo = await existing(out);
  if (outputInfo && (!outputInfo.isDirectory() || outputInfo.isSymbolicLink())) {
    throw new Error('Output must be a regular directory.');
  }
  for (const directory of [portal, snapshots]) {
    if (!(await lstat(directory)).isDirectory()) throw new Error('Bundle sources must be regular directories.');
  }

  const manifestFile = join(root, 'versions.json');
  if (!(await lstat(manifestFile)).isFile()) throw new Error('versions.json must be a regular file.');
  const manifest = await readManifest(manifestFile);
  const snapshotIds = new Set(manifest.map(version => version.id));
  const expected = new Map([
    ['versions', { isDirectory: true }],
    ['.nojekyll', { isDirectory: false }],
    ['versions.json', { source: manifestFile, isDirectory: false }],
  ]);

  for (const { path, isDirectory } of await tree(snapshots)) {
    const [id] = path.split('/');
    if (!snapshotIds.has(id)) throw new Error('Unexpected directory or file in snapshots.');
    expected.set('versions/' + path, { source: join(snapshots, path), isDirectory });
  }
  for (const { path, isDirectory } of await tree(portal)) {
    const top = path.split('/')[0].toLowerCase();
    if (['versions', 'versions.json', '.nojekyll', 'report.md', 'cname'].includes(top)) {
      throw new Error('Reserved public path in portal: ' + top);
    }
    expected.set(path, { source: join(portal, path), isDirectory });
  }

  const report = join(root, 'REPORT.md');
  const reportInfo = await existing(report);
  if (reportInfo) {
    if (!reportInfo.isFile()) throw new Error('REPORT.md must be a regular file.');
    expected.set('REPORT.md', { source: report, isDirectory: false });
  }

  for (const path of ['index.html', 'app.js', 'styles.css', ...manifest.map(version => version.entry)]) {
    if (expected.get(path)?.isDirectory !== false) throw new Error('Missing bundle input: ' + path);
  }

  if (outputInfo) {
    for (const entry of await tree(out)) {
      if (expected.get(entry.path)?.isDirectory !== entry.isDirectory) {
        throw new Error('Unexpected existing output path: ' + entry.path + '. Use an empty output directory.');
      }
    }
  }

  await mkdir(out, { recursive: true });
  for (const [path, entry] of expected) {
    const destination = join(out, path);
    if (entry.isDirectory) {
      await mkdir(destination, { recursive: true });
    } else if (entry.source) {
      await copyFile(entry.source, destination);
    } else {
      await writeFile(destination, '');
    }
  }
  return out;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await build();
    console.log('Built the collection in dist.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
