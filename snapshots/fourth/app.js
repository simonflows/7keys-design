import { validateInquiry, createMailto } from './forms.mjs';
document.documentElement.classList.remove('no-js');

const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.site-nav');
const siteHeader = document.querySelector('.site-header');
function updateMenuBounds(){
  const bottom=siteHeader.getBoundingClientRect().bottom;
  document.documentElement.style.setProperty('--v3-nav-top',`${bottom}px`);
  if(menuButton?.getAttribute('aria-expanded')==='true')navigation.style.top=`${bottom}px`;
}
updateMenuBounds();
if(typeof ResizeObserver==='function')new ResizeObserver(updateMenuBounds).observe(siteHeader);
window.addEventListener('resize',updateMenuBounds,{passive:true});
window.addEventListener('scroll',()=>{
  if(menuButton?.getAttribute('aria-expanded')==='true'||document.querySelector('.nav-dropdown[open]'))updateMenuBounds();
},{passive:true});
function closeMenu() {
  menuButton?.setAttribute('aria-expanded', 'false');
  menuButton?.setAttribute('aria-label', 'Открыть меню');
  navigation?.classList.remove('is-open');
  document.body.classList.remove('menu-open');
}
menuButton?.addEventListener('click', () => {
  const open = menuButton.getAttribute('aria-expanded') !== 'true';
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  navigation.classList.toggle('is-open', open);
  if (open) updateMenuBounds();
  document.body.classList.toggle('menu-open', open);
});
navigation?.addEventListener('click', event => {
  if (event.target.closest('a')) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    const focusedDropdown=document.activeElement?.closest('.nav-dropdown[open]');
    document.querySelectorAll('.nav-dropdown[open]').forEach(details => { details.open = false; });
    if (menuButton?.getAttribute('aria-expanded') === 'true') { closeMenu(); menuButton.focus(); }
    else focusedDropdown?.querySelector('summary')?.focus();
  }
  if (event.key === 'Tab' && menuButton?.getAttribute('aria-expanded') === 'true') {
    const controls = [...navigation.querySelectorAll('a,summary,button')].filter(node => node.getClientRects().length);
    const last = controls.at(-1);
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); menuButton.focus(); }
    if (event.shiftKey && document.activeElement === menuButton) { event.preventDefault(); last?.focus(); }
  }
});
document.addEventListener('click', event => {
  if (!event.target.closest('.nav-dropdown')) document.querySelectorAll('.nav-dropdown[open]').forEach(details => { details.open = false; });
});
for(const dropdown of document.querySelectorAll('.nav-dropdown')){
  dropdown.addEventListener('focusout',event=>{if(!dropdown.contains(event.relatedTarget))dropdown.open=false;});
  dropdown.addEventListener('toggle',()=>{if(dropdown.open)updateMenuBounds();});
}
const desktopMedia = window.matchMedia('(min-width:761px)');
desktopMedia.addEventListener('change', event => { if (event.matches) closeMenu(); });
function updateTabOrientation() {
  for (const list of document.querySelectorAll('.vertical-tabs')) list.setAttribute('aria-orientation', desktopMedia.matches ? 'vertical' : 'horizontal');
}
updateTabOrientation();
desktopMedia.addEventListener('change', updateTabOrientation);

for (const group of document.querySelectorAll('[data-tabs]')) {
  const tabs = [...group.querySelectorAll('[role=tab]')];
  const panels = [...group.querySelectorAll('[role=tabpanel]')];
  for (const panel of panels) {
    panel.tabIndex = 0;
    panel.addEventListener('focus', () => panel.scrollIntoView({ block: 'start', behavior: 'instant' }));
  }
  function select(tab, focus = false) {
    for (const button of tabs) {
      button.setAttribute('aria-selected', String(button === tab));
      button.tabIndex = button === tab ? 0 : -1;
    }
    for (const panel of panels) panel.hidden = panel.id !== tab.getAttribute('aria-controls');
    if (focus) tab.focus();
    if (group.hasAttribute('data-admission-tabs')) {
      const route = document.querySelector(`input[name=mode][value=${tab.dataset.tab}]`);
      if (route) { route.checked = true; route.dispatchEvent(new Event('change')); }
    }
  }
  group.addEventListener('click', event => {
    const tab = event.target.closest('[role=tab]');
    if (tabs.includes(tab)) select(tab);
  });
  group.addEventListener('keydown', event => {
    if (!tabs.includes(event.target)) return;
    const vertical = event.target.closest('[role=tablist]').getAttribute('aria-orientation') === 'vertical';
    const next = vertical ? 'ArrowDown' : 'ArrowRight';
    const prev = vertical ? 'ArrowUp' : 'ArrowLeft';
    let index = tabs.indexOf(event.target);
    if (event.key === next) index = (index + 1) % tabs.length;
    else if (event.key === prev) index = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else return;
    event.preventDefault();
    select(tabs[index], true);
  });
  if (group.hasAttribute('data-admission-tabs')) {
    const mode = new URLSearchParams(location.search).get('mode');
    const tab = tabs.find(t => t.dataset.tab === mode);
    if (tab) select(tab);
  }
}

const form = document.querySelector('#inquiry-form');
if (form) {
  const grade = form.elements.grade;
  function resetPrepared() {
    document.getElementById('form-result').hidden = true;
    document.getElementById('email-link').removeAttribute('href');
    document.getElementById('copy-inquiry').textContent = 'Скопировать текст';
  }
  function updateGradeRules() {
    const mode = form.querySelector('input[name=mode]:checked').value;
    for (const option of grade.options) {
      option.disabled = Boolean(option.value) && ((mode === 'first' && option.value !== '1') || (mode === 'transfer' && option.value === 'preschool'));
    }
    if (mode === 'first') grade.value = '1';
    else if (mode === 'transfer' && grade.value === 'preschool') grade.value = '';
    grade.removeAttribute('aria-invalid');
    document.getElementById('error-grade').textContent = '';
    resetPrepared();
  }
  for (const radio of form.querySelectorAll('input[name=mode]')) radio.addEventListener('change', () => {
    if (radio.checked) updateGradeRules();
  });
  const queryMode = new URLSearchParams(location.search).get('mode');
  const chosen = form.querySelector(`input[name=mode][value="${['first','transfer','tour'].includes(queryMode)?queryMode:'tour'}"]`);
  if (chosen) { chosen.checked = true; if (chosen.value === 'first') grade.value = '1'; }
  for (const control of form.querySelectorAll('input,select,textarea')) control.addEventListener('input', () => {
    const error = document.getElementById(`error-${control.name}`);
    if (error) { error.textContent = ''; control.removeAttribute('aria-invalid'); }
    resetPrepared();
  });
  for (const control of form.querySelectorAll('select,input[type=radio]')) control.addEventListener('change', resetPrepared);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const result = validateInquiry(data);
    for (const field of ['name','phone','grade']) {
      document.getElementById(`error-${field}`).textContent = result.errors[field] || '';
      if (result.errors[field]) form.elements[field].setAttribute('aria-invalid','true');
      else form.elements[field].removeAttribute('aria-invalid');
    }
    if (!result.valid) { form.elements[Object.keys(result.errors)[0]].focus(); return; }
    const href = createMailto(data);
    document.getElementById('email-link').href = href;
    const body = new URL(href).searchParams.get('body');
    document.getElementById('inquiry-preview').textContent = body;
    const output = document.getElementById('form-result');
    output.hidden = false;
    output.focus();
  });
  document.getElementById('copy-inquiry').addEventListener('click', async event => {
    try {
      await navigator.clipboard.writeText(document.getElementById('inquiry-preview').textContent);
      event.target.textContent = 'Текст скопирован';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('inquiry-preview'));
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
      event.target.textContent = 'Выделено — нажмите Ctrl+C';
    }
  });
  updateGradeRules();
  form.querySelector('.inquiry-fields').disabled = false;
  form.querySelector('[data-form-unavailable]').hidden = true;
}
