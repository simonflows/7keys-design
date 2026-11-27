const fallbackVersions = [
  { id: 'drafts', title: 'Черновые стили', entry: 'versions/drafts/index.html', path: 'versions/drafts/' },
  { id: 'original', title: 'Первая версия', entry: 'versions/original/index.html', path: 'versions/original/' },
  { id: 'third', title: 'Третья версия', entry: 'versions/third/index.html', path: 'versions/third/' },
  { id: 'fourth', title: 'Четвёртая версия', entry: 'versions/fourth/index.html', path: 'versions/fourth/' }
];
const versions = fallbackVersions;
const stage = document.getElementById('frame-stage');
const title = document.getElementById('preview-title');
const picker = document.getElementById('version-select');
const openLink = document.getElementById('open-site');
const caption = document.getElementById('page-caption');
const status = document.getElementById('load-status');
const frames = new Map();
const loaded = new Set();
const base = new URL('./', location.href);
let active = 'drafts';

function updatePageLink(id) {
  if (active !== id) return;
  const version = versions.find(item => item.id === id);
  const frame = frames.get(id);
  let href = new URL(version.entry, base).href;
  try {
    const candidate = new URL(frame.contentWindow.location.href);
    const prefix = new URL(version.path, base);
    if (candidate.origin === prefix.origin && candidate.pathname.startsWith(prefix.pathname)) href = candidate.href;
  } catch { /* External destinations retain the version's entry link. */ }
  openLink.href = href;
}

function connectFrame(frame, id) {
  frames.set(id, frame);
  const ready = () => {
    loaded.add(id);
    if (active === id) { stage.setAttribute('aria-busy', 'false'); status.hidden = true; }
    updatePageLink(id);
    try { frame.contentWindow.addEventListener('hashchange', () => updatePageLink(id)); } catch { /* Cross-origin links can be opened separately. */ }
  };
  frame.addEventListener('load', ready);
  try {
    const prefix = new URL(versions.find(version => version.id === id).path, base);
    if (frame.contentDocument?.readyState === 'complete' && frame.contentWindow.location.href.startsWith(prefix.href)) ready();
  } catch { /* A later load event will update cross-origin destinations. */ }
}
connectFrame(document.getElementById('frame-drafts'), 'drafts');

function selectVersion(id, { historyMode = 'push' } = {}) {
  const version = versions.find(item => item.id === id) || versions[0];
  active = version.id;
  for (const link of document.querySelectorAll('[data-version]')) {
    if (link.dataset.version === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  title.textContent = version.title;
  picker.value = active;
  caption.textContent = active === 'drafts'
    ? 'Внутри черновых стилей есть отдельное меню из десяти вариантов.'
    : 'Полный сайт: разделы школы, поступление, стоимость и контакты.';
  document.title = `${version.title} — 7 ключей`;
  let frame = frames.get(active);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.className = 'site-frame';
    frame.id = `frame-${active}`;
    frame.dataset.frame = active;
    frame.title = `${version.title} сайта школы «7 ключей»`;
    frame.allow = 'clipboard-write; fullscreen';
    connectFrame(frame, active);
    frame.src = version.entry;
    stage.append(frame);
  }
  for (const [frameId, element] of frames) element.hidden = frameId !== active;
  stage.setAttribute('aria-busy', String(!loaded.has(active)));
  status.hidden = loaded.has(active);
  openLink.href = version.entry;
  updatePageLink(active);
  if (historyMode !== 'none') {
    const url = new URL(location.href);
    if (active === 'drafts') url.searchParams.delete('version');
    else url.searchParams.set('version', active);
    history[historyMode === 'replace' ? 'replaceState' : 'pushState']({ version: active }, '', url);
  }
}

for (const link of document.querySelectorAll('[data-version]')) {
  link.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.dataset.version !== active) selectVersion(link.dataset.version);
  });
}
picker.addEventListener('change', () => selectVersion(picker.value));
for (const button of document.querySelectorAll('button[data-width]')) {
  button.addEventListener('click', () => {
    stage.dataset.width = button.dataset.width;
    for (const control of document.querySelectorAll('[data-width][aria-pressed]')) control.setAttribute('aria-pressed', String(control === button));
  });
}
window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('version') || 'drafts';
  if (id !== active) selectVersion(id, { historyMode: 'none' });
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  frames.get(active)?.focus();
});
selectVersion(new URLSearchParams(location.search).get('version') || 'drafts', { historyMode: 'replace' });
