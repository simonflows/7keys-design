import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

if (!process.argv[2]) throw new Error('Pass the absolute path to playwright/index.mjs.');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const base = process.argv[3] || 'http://127.0.0.1:4180/7keys-design/';
const versions = JSON.parse(await readFile('versions.json', 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(7000);
const passed = [], failed = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
await mkdir('docs/screenshots', { recursive: true });
async function check(name, fn) {
  try { await fn(); passed.push(name); console.log('PASS ' + name); }
  catch (error) { failed.push({ name, message: error.message }); console.log('FAIL ' + name + ': ' + error.message.slice(0, 180)); }
}
async function home(query = '') { await page.goto(base + query); await page.evaluate(() => document.fonts.ready); }
async function currentFrame(id) {
  const element = page.locator(`[data-frame="${id}"]`);
  await element.waitFor({ state: 'visible' });
  const frame = await (await element.elementHandle()).contentFrame();
  await frame.waitForSelector('h1');
  await page.waitForFunction(() => document.getElementById('frame-stage').getAttribute('aria-busy') === 'false');
  return frame;
}
async function choose(id) {
  if (await page.locator('#version-select').isVisible()) await page.locator('#version-select').selectOption(id);
  else await page.locator(`[data-version="${id}"]`).click();
  return currentFrame(id);
}
async function allFiles(dir) {
  const output = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) output.push(...await allFiles(path));
    else output.push(path);
  }
  return output;
}
try {
  await check('draft styles open first and all four versions are ordered correctly', async () => {
    await home(); await currentFrame('drafts');
    assert.deepEqual(await page.locator('[data-version]').evaluateAll(items => items.map(item => item.dataset.version)), ['drafts', 'original', 'third', 'fourth']);
    assert.equal(await page.locator('[data-version=drafts]').getAttribute('aria-current'), 'page');
    const frame = await currentFrame('drafts');
    assert.equal(await frame.locator('.style-options a').count(), 10);
  });
  await check('all 74 standalone pages respond under the repository prefix', async () => {
    const files = (await allFiles(resolve('snapshots'))).filter(file => file.endsWith('.html'));
    assert.equal(files.length, 74);
    for (const file of files) {
      const path = 'versions/' + relative(resolve('snapshots'), file).replaceAll('\\', '/');
      const response = await page.request.get(base + path);
      assert.equal(response.status(), 200, path);
      assert.match(await response.text(), /<html\b[^>]*lang="ru"/);
    }
  });
  await check('the ten draft styles load their images and retain the style menu', async () => {
    await home(); const frame = await currentFrame('drafts');
    const paths = await frame.locator('.style-options a').evaluateAll(links => links.map(link => link.getAttribute('href')));
    for (const path of paths) {
      const response = await frame.goto(base + 'versions/drafts/' + path); assert.equal(response.status(), 200);
      await frame.evaluate(async () => { await document.fonts.ready; for (const image of document.images) image.loading = 'eager'; await Promise.all([...document.images].map(image => image.decode().catch(() => {}))); });
      assert.equal(await frame.locator('h1').count(), 1, path);
      assert.equal(await frame.locator('.style-options a').count(), 10, path);
      assert.deepEqual(await frame.evaluate(() => [...document.images].filter(image => !image.naturalWidth).map(image => image.src)), [], path);
    }
  });
  await check('switching versions preserves the open page and scroll position', async () => {
    await home(); const original = await choose('original');
    await original.goto(base + 'versions/original/high-school.html');
    await original.evaluate(async () => { await document.fonts.ready; scrollTo(0, 480); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
    const before = await original.evaluate(() => scrollY);
    await choose('third'); const restored = await choose('original');
    assert.ok(restored.url().endsWith('/high-school.html'));
    assert.ok(Math.abs(await restored.evaluate(() => scrollY) - before) <= 20);
    assert.equal(await page.locator('iframe:visible').count(), 1);
    assert.ok((await page.locator('#open-site').getAttribute('href')).endsWith('/high-school.html'));
  });
  await check('phone mode stays selected when the surrounding canvas is clicked', async () => {
    await home(); await currentFrame('drafts'); await page.getByRole('button', { name: 'Телефон', exact: true }).click();
    const frame = await currentFrame('drafts'); assert.ok(await frame.evaluate(() => innerWidth <= 390));
    await page.locator('#frame-stage').click({ position: { x: 5, y: 5 } });
    assert.equal(await page.getByRole('button', { name: 'Телефон', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'По ширине', exact: true }).click();
    assert.ok(await frame.evaluate(() => innerWidth > 900));
  });
  await check('direct version links and browser Back choose the expected site', async () => {
    await home('?version=third'); await currentFrame('third');
    await choose('fourth'); await page.goBack(); await currentFrame('third');
    assert.equal(await page.locator('#version-select').inputValue(), 'third');
    await home('?version=fifth'); await currentFrame('drafts'); assert.equal(new URL(page.url()).searchParams.has('version'), false);
  });
  await check('the viewer fits five widths and the mobile selector reaches every version', async () => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 }); await home(); await currentFrame('drafts');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), String(width));
      assert.ok((await page.locator('a[href="report.html"]').all()).length > 0);
      assert.equal(await page.locator('a[href="report.html"]').evaluateAll(links => links.some(link => Boolean(link.getClientRects().length))), true, 'The report must remain reachable');
      for (const version of versions) { const frame = await choose(version.id); assert.equal(await frame.locator('h1').count(), 1); }
      await page.screenshot({ path: `docs/screenshots/viewer-${width}.png` });
    }
  });
  await check('the embedded fourth version keeps senior transfer and the prepared letter', async () => {
    const frame = await choose('fourth'); await frame.goto(base + 'versions/fourth/admission.html?mode=transfer');
    await frame.locator('#parent-name').fill('Тест просмотра'); await frame.locator('#parent-phone').fill('+7 999 123-45-67'); await frame.locator('#child-grade').selectOption('10');
    await frame.getByRole('button', { name: 'Подготовить обращение' }).click();
    assert.match(await frame.locator('#inquiry-preview').textContent(), /10/);
    assert.match(await frame.locator('#email-link').getAttribute('href'), /^mailto:/);
    await page.waitForFunction(() => document.getElementById('open-site').href.includes('mode=transfer'));
  });
  await check('version links remain useful with JavaScript disabled', async () => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    await p.goto(base); assert.equal(await p.locator('[data-version]').count(), 4);
    assert.equal(await p.locator('[data-version=original]').isVisible(), true);
    await p.locator('[data-version=original]').click(); assert.ok(p.url().includes('/versions/original/')); assert.equal(await p.locator('h1').count(), 1);
    await p.goto(base + 'report.html'); await p.locator('[data-report-version=third]').click();
    assert.ok(p.url().includes('/versions/third/'));
    await ctx.close();
  });
  await check('the keyboard skip link enters the preview on a narrow screen', async () => {
    await page.setViewportSize({width:320,height:844});await home();const frame=await currentFrame('drafts');
    await page.locator('.skip-link').focus();await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.tagName),'IFRAME');
    await page.keyboard.press('Tab');assert.equal(await frame.evaluate(()=>document.activeElement.matches('a,button,input,select,textarea')),true);
  });
  await check('the short report links to all four versions', async () => {
    await page.goto(base + 'report.html'); assert.equal(await page.locator('h1').count(), 1);
    assert.equal(await page.locator('.report-versions a').count(), 4); assert.ok(await page.getByRole('link', { name: 'Вернуться к версиям' }).isVisible());
    await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'docs/screenshots/report-mobile.png', fullPage: true });
  });
  await check('excluded versions and unused portrait are not public', async () => {
    for (const path of ['versions/fifth/index.html', 'versions/fourth/assets/reference/midis-portrait.webp']) assert.equal((await page.request.get(base + path)).status(), 404);
  });
  await check('the collection has no browser runtime or failed-resource errors', async () => assert.deepEqual(errors, []));
} finally { await browser.close(); }
await writeFile('docs/browser-check.json', JSON.stringify({ base, passed, failed, errors }, null, 2));
console.log(JSON.stringify({ passed: passed.length, failed }, null, 2));
if (failed.length) process.exitCode = 1;
