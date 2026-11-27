import {validateInquiry,createMailto} from './forms.mjs';

const picker=document.querySelector('.style-picker');
const bar=document.querySelector('.style-bar');
function measureBar(){document.documentElement.style.setProperty('--compare-height',`${bar.getBoundingClientRect().height}px`);}
measureBar();new ResizeObserver(measureBar).observe(bar);
document.addEventListener('click',event=>{if(picker.open&&!picker.contains(event.target))picker.open=false;});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&picker.open){picker.open=false;picker.querySelector('summary').focus();}});
picker.addEventListener('focusout',event=>{if(!picker.contains(event.relatedTarget))picker.open=false;});

const choices=[...document.querySelectorAll('[data-lab-choice]')];
const panels=[...document.querySelectorAll('[data-lab-panel]')];
function chooseDirection(choice){
  for(const button of choices){button.setAttribute('aria-pressed',String(button===choice));}
  for(const panel of panels){panel.hidden=panel.dataset.labPanel!==choice.dataset.labChoice;}
}
if(choices.length){
  for(const choice of choices){choice.addEventListener('click',()=>chooseDirection(choice));choice.disabled=false;}
  chooseDirection(choices[0]);
}

for(const group of document.querySelectorAll('[data-experiment-group]')){
  const sceneChoices=[...group.querySelectorAll('[data-experiment-choice]')];
  const scenePanels=[...group.querySelectorAll('[data-experiment-panel]')];
  function selectScene(choice){
    for(const button of sceneChoices)button.setAttribute('aria-pressed',String(button===choice));
    for(const panel of scenePanels)panel.hidden=panel.dataset.experimentPanel!==choice.dataset.experimentChoice;
    group.dataset.activeScene=choice.dataset.experimentChoice;
  }
  for(const choice of sceneChoices){choice.addEventListener('click',()=>selectScene(choice));choice.disabled=false;}
  if(sceneChoices.length)selectScene(sceneChoices[0]);
}

const dialog=document.querySelector('#visit-dialog');
const form=document.querySelector('#visit-form');
const grade=form.elements.grade;
let trigger=null;
function clearPrepared(){
  document.querySelector('#visit-result').hidden=true;
  document.querySelector('#visit-mail').removeAttribute('href');
  document.querySelector('#visit-copy').textContent='Скопировать текст';
}
function updateGrade(){
  const mode=form.querySelector('input[name=mode]:checked').value;
  for(const option of grade.options){option.disabled=Boolean(option.value)&&((mode==='first'&&option.value!=='1')||(mode==='transfer'&&option.value==='preschool'));}
  if(mode==='first')grade.value='1';
  else if(mode==='transfer'&&grade.value==='preschool')grade.value='';
  grade.removeAttribute('aria-invalid');document.querySelector('#visit-error-grade').textContent='';
  clearPrepared();
}
for(const radio of form.querySelectorAll('input[name=mode]'))radio.addEventListener('change',updateGrade);
for(const control of form.querySelectorAll('input,select,textarea')){
  control.addEventListener('input',()=>{
    const error=document.getElementById(`visit-error-${control.name}`);
    if(error){error.textContent='';control.removeAttribute('aria-invalid');}
    clearPrepared();
  });
  control.addEventListener('change',clearPrepared);
}
form.addEventListener('submit',event=>{
  event.preventDefault();const data=Object.fromEntries(new FormData(form));const validation=validateInquiry(data);
  for(const name of ['name','phone','grade']){
    document.getElementById(`visit-error-${name}`).textContent=validation.errors[name]||'';
    if(validation.errors[name])form.elements[name].setAttribute('aria-invalid','true');else form.elements[name].removeAttribute('aria-invalid');
  }
  if(!validation.valid){form.elements[Object.keys(validation.errors)[0]].focus();return;}
  const href=createMailto(data);
  document.querySelector('#visit-mail').href=href;
  document.querySelector('#visit-preview').textContent=new URL(href).searchParams.get('body');
  const result=document.querySelector('#visit-result');result.hidden=false;result.focus();
});
document.querySelector('#visit-copy').addEventListener('click',async event=>{
  const preview=document.querySelector('#visit-preview');
  try{await navigator.clipboard.writeText(preview.textContent);event.target.textContent='Текст скопирован';}
  catch{const range=document.createRange();range.selectNodeContents(preview);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);event.target.textContent='Текст выделен — скопируйте его';}
});
for(const link of document.querySelectorAll('[data-open-contact]'))link.addEventListener('click',event=>{
  if(typeof dialog.showModal!=='function')return;
  event.preventDefault();trigger=link;
  const mode=['first','transfer','tour'].includes(link.dataset.mode)?link.dataset.mode:'tour';
  form.querySelector(`input[name=mode][value="${mode}"]`).checked=true;
  const stageGrades=link.dataset.grades?.split(',');
  if(stageGrades&&!stageGrades.includes(grade.value))grade.value='';
  for(const name of ['name','phone','grade']){form.elements[name].removeAttribute('aria-invalid');document.getElementById(`visit-error-${name}`).textContent='';}
  updateGrade();dialog.showModal();dialog.scrollTop=0;document.querySelector('#dialog-title').focus({preventScroll:true});
});
document.querySelector('[data-close-dialog]').addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>trigger?.focus({preventScroll:true}));
dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
});
updateGrade();form.querySelector('.visit-fields').disabled=false;
