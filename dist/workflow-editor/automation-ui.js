export function mountPresti({input, onChange, onResize, onSave, signal}){
  const A=PrestiAutomation,W=PrestiAutomationWorkspace,Y=jsyaml;
  const source = PrestiAutomationSource;
  const examples = [];
  const panel=document.querySelector('[data-automation-editor]');if(!panel)return;
  panel.hidden=false;
  const $=s=>panel.querySelector(s);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const attr=p=>esc(W.key(p)),fieldId=p=>'auto-field-'+encodeURIComponent(W.key(p));
  const yamlField = $('#auto-yaml'), indentStatus = $('#auto-indent-status'), indentHelp = indentStatus.textContent;
  const toolbar = $('.pa-toolbar');
  let model=A.normalizeTargets(A.clone(input.model)),raw=A.stringify(model,Y),rawError='',drafts=new Map(),selection=[],
    shapeHint=input.kind==='spell'?'effects':'action',view='editor',mobileView='outline';
  let past=[],future=[],lastEdit='',message='Select a step to edit its settings.',storageError='',hasSaved=false;
  let collapsed=new Set(),moreOpen=new Set(),picker=null,transferPicker=null,dialogReturn=null,outlineScroll=0;
  let copyState='idle',copyText='',copyTimer=0,copyRequest=0,copyBusy=false;
  let simplifyFeedback=null,simplifyTimer=0;
  const animations=new WeakMap();
  let navigationMotion;
  let editor, reading, structureStale=false, lastProblemCount=0;
  let previousSourceSelection;
  function readSource(text=raw,canonicalize=false) {
    if (reading && reading.input===text && (!canonicalize || !reading.result.removed.length && !reading.result.replaced.length)) return reading.result;
    const result=source.inspect(text,Y,A,{canonicalize});
    reading={input:result.text,result};
    return result;
  }
  function sourceError(result) {
    return result.issues.find(issue=>issue.severity==='error')?.message || '';
  }
  function acceptGrantDefaults() {
    if (locked()) return;
    const report=readSource(raw,true);
    if (report.model && report.text!==raw) {
      raw=report.text;model=report.model;
      yamlField.value=raw;
      if(editor)editor.syncValue(raw);
      save();
    }
  }
  function getEditor() {
    if(!editor)editor=PrestiYamlEditor.create({
      host:$('#auto-source-host'),textarea:yamlField,
      onSelection:({line,column})=>{$('#auto-source-position').textContent='Ln '+line+', Col '+column;},
      onEdit:({previousSelection})=>{previousSourceSelection=previousSelection;},
      onIndent:shiftYaml,onHistory:applyHistory,onNextIssue:nextSourceIssue
    });
    return editor;
  }
  const saved = input.draft;
  if (saved) {
    raw=typeof saved.raw==='string'?saved.raw:raw;
    selection=saved.selection||[];
    view=saved.mode==='yaml'?'yaml':'editor';
    mobileView=saved.mobileView==='detail'?'detail':'outline';
    drafts=new Map(saved.drafts||[]);
    collapsed=new Set(saved.collapsed||[]);
    const recovered=readSource(raw,true);
    rawError=sourceError(recovered);
    if(recovered.model){model=recovered.model;raw=recovered.text;}
  }
  selection=W.safeSelection(model,selection,shapeHint);
  const locked=()=>!!rawError||drafts.size>0;
  function snapshot(rememberView=false) {
    let yamlRange=null;
    if(view==='yaml') {
      if (previousSourceSelection) {
        const {anchor,head}=previousSourceSelection;
        yamlRange=[Math.min(anchor,head),Math.max(anchor,head),anchor>head?'backward':'forward'];
      } else if (yamlField.value===raw.replace(/\r\n?/g,'\n')) {
        yamlRange=[yamlField.selectionStart,yamlField.selectionEnd,yamlField.selectionDirection];
      }
    }
    return JSON.stringify({model,raw,rawError,drafts:[...drafts],selection,shapeHint,yamlRange,
      ...(rememberView?{view,mobileView}:{})});
  }
  function save(){
    const legalShape=input.kind==='spell'?Array.isArray(model):A.object(model)&&Array.isArray(model.automation);
    hasSaved=true;
    onChange({model,raw,mode:view,drafts:[...drafts],selection,shapeHint,mobileView,collapsed:[...collapsed],
      valid:legalShape&&!locked(),
      error:!legalShape?(input.kind==='spell'?'A spell workflow needs an array of effects.':'An action workflow needs one action object.'):rawError||[...drafts.values()][0]?.message||''});
  }
  function checkpoint(group='',rememberView=false){
    if(!group||group!==lastEdit){past.push(snapshot(rememberView));if(past.length>40)past.shift();future=[];}
    lastEdit=group;
  }
  function restore(s) {
    const restored = JSON.parse(s);
    model = A.normalizeGrants(restored.model);
    if(restored.view){view=restored.view;mobileView=restored.mobileView;}
    raw = restored.raw;
    rawError = restored.rawError || '';
    drafts = new Map(restored.drafts || []);
    shapeHint = restored.shapeHint || '';
    selection = W.safeSelection(model, restored.selection, shapeHint);
    lastEdit = '';
    indentStatus.textContent = indentHelp;
    revealSelection();
    render();
    save();
    if (view === 'yaml' && !yamlField.disabled) {
      getEditor().focus();
      if (restored.yamlRange) editor.setSelection(...restored.yamlRange);
    } else focusInspector();
  }
  function applyHistory(direction) {
    const undo=direction==='undo',from=undo?past:future,to=undo?future:past;
    if(!from.length)return;
    const item=from.pop();
    to.push(snapshot(Object.hasOwn(JSON.parse(item),'view')));
    restore(item);message=undo?'Automation change undone.':'Automation change redone.';status();
  }
  function revealSelection(){for(const e of W.entries(model,shapeHint))if(W.prefix(e.path,selection))collapsed.delete(W.key(e.path));}
  function focusInspector(){const el=$('#auto-inspector-title');if(el){el.focus({preventScroll:true});if(panel.closest('.pp-mobile'))$('#auto-inspector-pane').scrollIntoView({block:'start'});}}
  function select(path){
    selection=path;mobileView='detail';lastEdit='';revealSelection();save();render();focusInspector();
    const title=$('#auto-inspector-title');
    if(!panel.closest('.pp-mobile') && !visibleNavigationLabel(title))title.scrollIntoView({block:'nearest'});
    return title;
  }
  function navigationLabel(target){
    return target?.querySelector('[data-auto-nav-label]') || target;
  }
  function visibleNavigationLabel(label){
    if(!label)return false;
    const box=label.getBoundingClientRect();
    return box.width>0 && box.height>0 &&
      box.top>=Math.max(0,toolbar.getBoundingClientRect().bottom) && box.bottom<=window.innerHeight;
  }
  function visibleNavigationPane(){
    if(panel.closest('.pp-mobile') && mobileView==='outline')return $('#auto-outline-pane');
    return $('#auto-inspector-pane');
  }
  function captureNavigationPane(pane, offset){
    const bounds=pane.getBoundingClientRect();
    const top=Math.max(0,Math.max(0,toolbar.getBoundingClientRect().bottom)-bounds.top);
    const bottom=Math.max(0,bounds.bottom-window.innerHeight);
    const root=document.documentElement;
    root.style.setProperty('--pa-motion-out-clip','inset('+top+'px 0 '+bottom+'px)');
    root.style.setProperty('--pa-motion-exit',(-offset)+'px');
    pane.dataset.autoMotionPane='out';
  }
  function animateIncomingPane(offset){
    const right=Math.max(0,offset),left=Math.max(0,-offset);
    return visibleNavigationPane().animate?.([
      {transform:'translateX('+offset+'px)',opacity:0,clipPath:'inset(0 '+right+'px 0 '+left+'px)'},
      {transform:'translateX(0)',opacity:1,clipPath:'inset(0)'}
    ],{duration:200,easing:'ease-out'});
  }
  function clearNavigation(motion){
    if(navigationMotion!==motion)return false;
    navigationMotion=null;
    delete panel.dataset.autoMotion;
    delete motion.pane.dataset.autoMotionPane;
    motion.label?.removeAttribute('data-auto-motion-label');
    motion.incoming?.cancel();
    document.documentElement.style.removeProperty('--pa-motion-out-clip');
    document.documentElement.style.removeProperty('--pa-motion-exit');
    return true;
  }
  function interruptNavigation(){
    const motion=navigationMotion;
    if(!motion)return;
    clearNavigation(motion);
    motion.transition?.skipTransition();
  }
  function navigateWithMotion(direction, origin, update){
    if(panel.hidden || typeof document.startViewTransition!=='function' ||
       matchMedia('(prefers-reduced-motion: reduce)').matches){
      update();
      return;
    }
    const pane=visibleNavigationPane();
    const distance=panel.closest('.pp-mobile')?38:26;
    const offset=direction==='back'?-distance:distance;
    const shared=visibleNavigationLabel(origin);
    const motion={pane,label:shared?origin:null,transition:null};
    const currentModel=model;
    navigationMotion=motion;
    panel.dataset.autoMotion=direction;
    captureNavigationPane(pane,offset);
    motion.label?.setAttribute('data-auto-motion-label','');
    try{
      motion.transition=document.startViewTransition(()=>{
        if(navigationMotion!==motion)return;
        if(panel.hidden || view!=='editor' || model!==currentModel){
          interruptNavigation();
          return;
        }
        motion.label?.removeAttribute('data-auto-motion-label');
        motion.label=null;
        delete pane.dataset.autoMotionPane;
        const destination=update();
        if(shared && visibleNavigationLabel(destination)){
          motion.label=destination;
          destination.setAttribute('data-auto-motion-label','');
        }
      });
    }catch{
      clearNavigation(motion);
      update();
      return;
    }
    motion.transition.ready.then(()=>{
      if(navigationMotion===motion && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        motion.incoming=animateIncomingPane(offset);
      }
    },()=>{});
    motion.transition.finished.then(()=>clearNavigation(motion),error=>{
      if(clearNavigation(motion)){message=error.message;status();}
    });
  }
  function openSelection(button){
    const path=W.safeSelection(model,JSON.parse(button.dataset.autoSelect),shapeHint);
    const onMobileOutline=panel.closest('.pp-mobile') && mobileView==='outline';
    if(button.closest('#auto-outline'))outlineScroll=window.scrollY;
    if(!onMobileOutline && W.same(path,selection)){
      select(path);
      return;
    }
    const direction=!onMobileOutline && W.prefix(path,selection)?'back':'forward';
    navigateWithMotion(direction,navigationLabel(button),()=>select(path));
  }
  function returnToWorkflow(){
    mobileView='outline';
    revealSelection();
    renderOutline();
    status();
    save();
    const path=W.key(selection),outline=$('#auto-outline');
    const row=Array.from(outline.querySelectorAll('[data-auto-select]')).find(el=>el.dataset.autoSelect===path);
    const target=row || Array.from(outline.querySelectorAll('[data-auto-branch]'))
      .find(el=>el.dataset.autoBranch===path)?.querySelector('.pa-branch-heading');
    if(!target){
      window.scrollTo({top:outlineScroll});
      return null;
    }
    if(!row)target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
    return navigationLabel(target);
  }
  function change(fn,text,focus=true){
    if(locked()){message='Repair or discard the unfinished edits first.';status();return false;}
    try{
      const candidate=A.clone(model),r=fn(candidate)||{model:candidate,selection};
      const result=A.validate(r.model);if(result.errors.length)throw Error(result.errors[0]);
      checkpoint();model=A.normalizeGrants(r.model);selection=W.safeSelection(model,r.selection??selection,shapeHint);raw=A.stringify(model,Y);rawError='';mobileView='detail';message=text;
      revealSelection();save();render();if(focus)focusInspector();return true;
    }catch(e){message=e.message;status();return false;}
  }
  function destination(branch, documentModel = model) {
    const path = branch.emptyGrant ? branch.path.slice(0, -1) : branch.path;
    const names = W.trail(documentModel, path, shapeHint).map(crumb => {
      const index = crumb.path.at(-1);
      const owner = W.info(documentModel, crumb.path, shapeHint);
      const label = owner.role === 'effect:ieffect2' && owner.value.name
        ? crumb.label+' ('+owner.value.name+')' : crumb.label;
      return typeof index === 'number' ? (index + 1) + '. ' + label : label;
    });
    if (!branch.path.length || branch.emptyGrant) names.push(branch.label);
    return names.join(' › ');
  }
  function addButtonHTML(branch) {
    return '<button type="button" class="pa-branch-add" data-auto-add="'+attr(branch.path)+'">'
      + '<span aria-hidden="true">+</span> '+esc(branch.addLabel)+'</button>';
  }
  const branchIndentLimit=18;
  panel.style.setProperty('--pa-indent-limit',branchIndentLimit);
  function branchHTML(branch,pane,depth=0) {
    const items = W.info(model, branch.path, shapeHint).value;
    const title = esc(branch.label);
    const level = depth>branchIndentLimit ? '<small class="pa-branch-level">Level '+(depth+1)+'</small>' : '';
    const list = items.length
      ? '<ol class="pa-flow">'+items.map((_, index) => nodeHTML([...branch.path, index], index, pane, depth)).join('')+'</ol>'
      : '';
    return '<section class="pa-branch pa-workflow-branch" data-auto-branch="'+attr(branch.path)+'" aria-label="'+title+'">'
      + '<div class="pa-branch-heading"><span data-auto-nav-label>'+title+'</span><small>'+items.length+'</small>'+level
      + (items.length?'':addButtonHTML(branch))+'</div>' + list + (items.length?addButtonHTML(branch):'') + '</section>';
  }
  function branchSummaryHTML(branch) {
    const count = W.info(model, branch.path, shapeHint).value.length;
    const title = esc(branch.label);
    const noun = branch.role === 'effects' ? 'step' : branch.role === 'buttons' ? 'button' : 'action';
    return '<section class="pa-branch pa-branch-summary" aria-label="'+title+'">'
      + '<button type="button" class="pa-branch-link" data-auto-select="'+attr(branch.path)+'">'
      + '<span><span data-auto-nav-label>'+title+'</span> <small>'+count+' '+noun+(count === 1 ? '' : 's')+'</small></span>'
      + '<span aria-hidden="true">›</span></button>' + addButtonHTML(branch) + '</section>';
  }
  function nodeHTML(path,index,pane,depth){
    const d=W.describe(model,path,shapeHint),branches=W.branches(model,path,shapeHint),children=branches.length>0,closed=collapsed.has(W.key(path));
    const cid='auto-'+pane+'-children-'+encodeURIComponent(W.key(path));
    return '<li class="pa-flow-item"><div class="pa-node-row '+(W.same(path,selection)?'pa-selected':'')+'" data-auto-row="'+attr(path)+'">'
      +'<button type="button" class="pa-grip" data-auto-grip="'+attr(path)+'" draggable="true" aria-label="'+esc('Move '+(index+1)+'. '+d.title)+'" title="Drag to move, or choose a destination"><span aria-hidden="true">⠿</span></button>'
      +'<button type="button" class="pa-node-select" data-auto-select="'+attr(path)+'" aria-current="'+(W.same(path,selection)?'true':'false')+'" aria-label="'+esc('Edit step '+(index+1)+': '+d.title)+'"><span class="pa-node-number" aria-hidden="true">'+(index+1)+'</span><span class="pa-node-copy"><strong data-auto-nav-label>'+esc(d.title)+'</strong><small>'+esc(d.summary)+'</small></span></button>'+
      (children?'<button type="button" class="pa-disclosure" data-auto-collapse="'+attr(path)+'" aria-expanded="'+!closed+'" aria-controls="'+esc(cid)+'" aria-label="'+esc('Show or hide branches for '+d.title)+'"><span aria-hidden="true">›</span></button>':'')+'</div>'+
      (children?'<div class="pa-node-children'+(depth<branchIndentLimit?' pa-guided':'')+'" id="'+esc(cid)+'" '+(closed?'hidden':'')+'>'
        +branches.map(branch=>branchHTML(branch,pane,depth+1)).join('')+'</div>':'')+'</li>';
  }
  function renderOutline(){
    const d=W.describe(model,[],shapeHint),rootKind=W.kind(model,shapeHint);
    const rootLabel='<span><small>'+esc(rootKind==='action'?'ACTION':rootKind==='actions'?'ACTION LIST':'EFFECT ARRAY')+'</small><strong data-auto-nav-label>'+esc(d.title)+'</strong></span>';
    const rootCard=Array.isArray(model)
      ? '<div class="pa-document-card pa-document-label">'+rootLabel+'</div>'
      : '<button type="button" class="pa-document-card" data-auto-select="[]" aria-current="'+!selection.length+'" aria-label="Edit automation details">'+rootLabel+'<span aria-hidden="true">›</span></button>';
    $('#auto-outline').innerHTML=rootCard+W.branches(model,[],shapeHint).map(b=>branchHTML(b,'outline')).join('');
    updateDocumentMeta(rootKind);
  }
  function updateDocumentMeta(rootKind=W.kind(model,shapeHint)){
    $('#auto-shape-label').textContent=({action:'Single action',actions:'Action list',effects:'Effect array'})[rootKind]||'Automation';
    const n=W.entries(model,shapeHint).filter(e=>e.role.startsWith('effect:')).length;$('#auto-step-count').textContent=n+' '+(n===1?'step':'steps');
    $('#auto-empty-format').hidden=!(Array.isArray(model)&&!model.length);$('#auto-empty-kind').value=rootKind==='actions'?'actions':'effects';
  }
  function spellDescription(id) {
    return W.spellName(id) || (id ? 'This ID is outside the saved Avrae catalog.' : 'Choose a spell or enter its ID.');
  }
  function activationOptions(value) {
    const current = value == null ? '' : String(value);
    const options = [['', 'Attack (default)'], ...Object.entries(W.activationNames)
      .map(([id,name]) => [id, name+' ('+id+')'])];
    if (current && !A.own(W.activationNames, current)) {
      options.push([current, current === '0' ? 'Attack (0, imported)' : 'Imported type ('+current+')', true]);
    }
    return options.map(([id,label,imported]) => '<option value="'+esc(id)+'"'
      +(id===current?' selected':'')+(imported?' disabled':'')+'>'+esc(label)+'</option>').join('');
  }
  function typeMark(type,id) {
    if (!type) return '';
    const glyph=type.includes('IntExpression')
      ? '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 4h4m4-2 4 4m0-4-4 4M2 11h5m-2.5-2.5v5M10 10h4m-4 3h4"/></svg>'
      : '<span aria-hidden="true">{}</span>';
    return '<span class="pa-type" role="img" id="'+esc(id)+'" aria-label="'+esc(type)+'" title="'+esc(type)+'">'+glyph+'</span>';
  }
  const customChoice='@custom', importedChoice='@imported';
  function option(value,label,selected=false,disabled=false) {
    return '<option value="'+esc(value)+'"'+(selected?' selected':'')+(disabled?' disabled':'')+'>'+esc(label)+'</option>';
  }
  function namedOptions(spec,current,skip=[]) {
    return Object.entries(spec.names).filter(([key])=>!skip.includes(key)).map(([key,name])=>
      option(key,spec.storage && spec.storage!=='string' ? name+' ('+key+')' : name, current!==null && current!==undefined && String(current)===key)
    ).join('');
  }
  function selectedChoice(f) {
    if (!f.present) return '';
    if (W.choiceName(f.choice,f.value)) return String(f.value);
    return f.choice.storage==='expression' && f.value!==null && f.value!=='' ? customChoice : importedChoice;
  }
  function scalarChoiceHTML(f,attrs) {
    const spec=f.choice, current=selectedChoice(f);
    let options=f.required?'':option('',(spec.defaultLabel||'Avrae')+' (default)',current==='');
    options+=namedOptions(spec,f.value);
    if(current===importedChoice)options+=option(importedChoice,f.value===null?'Not set (null)':'Imported ('+String(f.value)+')',true,true);
    if(spec.storage==='expression')options+=option(customChoice,current===customChoice?'Expression · '+f.value:'Custom expression…',current===customChoice);
    const edit=current===customChoice?'<button type="button" data-auto-edit-expression="'+attr(f.path)+'" aria-label="'+esc('Edit '+f.label+' expression')+'">Edit…</button>':'';
    return '<div class="pa-choice-control"><select'+attrs+' data-auto-choice>'+options+'</select>'+edit+'</div>';
  }
  function tagHTML(f,attrs) {
    const items=Array.isArray(f.value)?f.value:f.value==null?[]:[f.value];
    const chips=items.map((value,index)=>{
      const label=W.choiceName(f.choice,value) ?? (value || 'Empty string'), name=esc(label);
      const attributes=' data-tag-index="'+index+'"';
      const edit='<button type="button" class="pa-tag-edit" data-auto-tag-edit="'+attr(f.path)+'"'+attributes
        +' aria-label="'+esc('Edit '+label+' in '+f.label)+'" title="'+esc(value)+'">'+name+'</button>';
      const remove=f.required && items.length===1?'':'<button type="button" class="pa-tag-remove" data-auto-delete data-auto-tag-remove="'+attr(f.path)+'"'+attributes
        +' aria-label="'+esc('Remove '+label+' from '+f.label)+'" data-confirm-message="'+esc('Press again to remove '+label+'.')+'" title="Press twice to remove">'+confirmationLabels('×','✓')+'</button>';
      return '<span class="pa-tag'+(W.choiceName(f.choice,value)?'':' pa-tag-custom')+'">'+edit+remove+'</span>';
    }).join('');
    const available=Object.entries(f.choice.names).some(([key])=>!items.includes(key)) || f.choice.custom;
    const add='<select'+attrs+' data-auto-tag-add'+(!available?' disabled':'')+'>'+option('',f.choice.addLabel,true)
      +namedOptions(f.choice,undefined,items)+(f.choice.custom?option(customChoice,'Custom annotated string…'):'')+'</select>';
    return '<div class="pa-tags">'+chips+add+'</div>';
  }
  function fieldHTML(f){
    const p=f.path,id=fieldId(p),pending=drafts.get(W.key(p));
    const nullableText=f.value===null && f.def?.nullable && ['expression','string','number'].includes(f.def.kind);
    const text=pending?.value??(!f.present||nullableText?'':typeof f.value==='object'?JSON.stringify(f.value,null,2):String(f.value));
    const domain=W.info(model,p.slice(0,-1),shapeHint).value;
    const generated=f.role==='action' && f.key==='list_display_override'
      ? PrestiListDescription.forAction(domain,{spellName:W.spellName}) : null;
    const isCheck=f.role==='effect:check';
    const excluded=isCheck && f.value==null && ((f.key==='dc' && domain.contestAbility!=null) || (f.key==='contestAbility' && domain.dc!=null));
    const actionType=f.known&&f.key==='activation_type',spellId=f.known&&f.key==='id';
    const hintId=id+'-hint',errorId=id+'-error',described=(f.role==='passive' && f.choice?.list?'auto-passive-tag-help ':'')+(f.hint||spellId?hintId+' ':'')+(f.typeHint?id+'-type ':'')+errorId;
    const checkbox = f.kind === 'boolean';
    const counterField=f.role==='effect:counter'&&f.key==='counter';
    const slotRef=counterField&&A.object(f.value)&&A.own(f.value,'slot')&&['string','number'].includes(typeof f.value.slot);
    const guidedCounter=counterField&&(slotRef||typeof f.value==='string');
    const remove = !f.required && !actionType ? '<button type="button" class="pa-field-remove" '
      +(!f.present?'hidden ':'')+(checkbox?'':'data-auto-delete ')+'data-auto-remove-setting="'+attr(p)+'" aria-label="'+esc('Remove '+f.label)+'">'
      +(checkbox?'Remove':confirmationLabels(f.choice?.list?'Remove field':'Remove','Confirm'))+'</button>' : '';
    const attrs=' id="'+esc(id)+'" data-auto-value="'+attr(p)+'" aria-label="'+esc(f.def?.kind==='target' && typeof f.value==='number'?'Target position':slotRef?'Spell slot level':f.label)+'" aria-describedby="'+esc(described.trim())+'" '+(pending?'aria-invalid="true"':'')+(f.typeHint==='IntExpression'?' data-auto-expression':'')+(excluded?' disabled title="Remove the other check mode to edit this field."':'')
      +(!f.present&&!generated?' placeholder="Avrae default"':'')
      +(nullableText?' data-null-text':'')+(nullableText&&!generated?' placeholder="Not set"':'');
    let control='';
    if(f.kind==='boolean')control='<div class="pa-check-field"><input type="checkbox"'+attrs+' '+(f.value?'checked':'')+'><label for="'+esc(id)+'">'+esc(f.label)+'</label></div>';
    else if(generated){
      control='<textarea'+attrs+' data-auto-list-default="'+esc(generated.text)+'" rows="2">'+esc(text||pending?text:generated.text)+'</textarea>';
    }
    else if(guidedCounter){
      const value=pending?.value??(slotRef?String(f.value.slot):text);
      control='<div class="pa-counter-control"><select aria-label="Counter source" data-auto-counter-source="'+attr(p)+'">'
        +'<option value="custom"'+(!slotRef?' selected':'')+'>Custom counter</option>'
        +'<option value="slot"'+(slotRef?' selected':'')+'>Spell slot</option></select>'
        +'<input'+attrs+(slotRef?' data-auto-counter-slot':'')+' value="'+esc(value)+'">'
        +(slotRef?'<p class="pa-field-hint">Use a level from 1 to 9 or an Avrae integer expression.</p>':'')+'</div>';
    }
    else if(actionType)control='<select'+attrs+' data-auto-activation>'+activationOptions(f.value)+'</select>';
    else if(spellId){
      const value = f.value === 0 && !pending ? '' : text;
      control='<div class="pa-spell-control"><input'+attrs+' data-auto-spell-id inputmode="numeric" value="'+esc(value)+'">'
        +'<button type="button" data-auto-find-spell="'+attr(p)+'">Find spell…</button></div>'
        +'<p class="pa-field-hint" id="'+esc(hintId)+'" aria-live="polite">'+esc(spellDescription(f.value))+'</p>';
    }
    else if(f.def?.kind==='target'){
      const ctx=W.info(model,p.slice(0,-1),shapeHint).context,choices=A.targetChoices(ctx),current=typeof f.value==='number'?'position':f.value==='each'?'all':String(f.value),all=choices.includes(current)?choices:[current,...choices];
      control='<select id="'+esc(typeof f.value==='number'?id+'-choice':id)+'" data-auto-target="'+attr(p)+'" aria-label="Targets" aria-describedby="'+esc(described)+'">'+all.map(v=>'<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(v==='position'?'Target position…':W.targetName(v))+(choices.includes(v)?'':' (imported)')+'</option>').join('')+'</select>';
      if(typeof f.value==='number')control+='<input'+attrs+' inputmode="numeric" value="'+esc(text)+'">';
    }else if(f.choice && pending?.kind==='json') {
      // A browser may still have an unfinished JSON edit from the earlier list control.
      control='<textarea'+attrs+' data-json rows="3" spellcheck="false">'+esc(text)+'</textarea>';
    }else if(f.choice?.list && (f.value==null || typeof f.value==='string' || (Array.isArray(f.value)&&f.value.every(v=>typeof v==='string')))) {
      control=tagHTML(f,attrs);
    }else if(f.choice && !f.choice.list) {
      control=scalarChoiceHTML(f,attrs);
    }else if(f.def?.choices && (!f.present || typeof f.value==='string')){
      const choices=!f.present || f.def.choices.includes(f.value)?f.def.choices:[f.value,...f.def.choices];
      control='<select'+attrs+'>'+(!f.required?'<option value="">Avrae default</option>':'')+choices.map(v=>'<option value="'+esc(v)+'" '+(v===f.value?'selected':'')+'>'+esc(({str:'Strength',dex:'Dexterity',con:'Constitution',int:'Intelligence',wis:'Wisdom',cha:'Charisma',hp_asc:'Lowest HP first',hp_desc:'Highest HP first'})[v]||W.label(v))+'</option>').join('')+'</select>';
    }else if(typeof f.value==='object'&&!nullableText)control='<textarea'+attrs+' data-json rows="'+Math.min(9,Math.max(3,text.split('\n').length))+'" spellcheck="false">'+esc(text)+'</textarea>';
    else if(text.length>70||text.includes('\n')||['text','desc','phrase','list_display_override'].includes(f.key))control='<textarea'+attrs+' rows="'+(f.present?3:2)+'">'+esc(text)+'</textarea>';
    else control='<input'+attrs+((typeof f.value==='number'||f.kind==='number')?' inputmode="decimal"':'')+' value="'+esc(text)+'">';
    const labelId=f.def?.kind==='target'&&typeof f.value==='number'?id+'-choice':id;
    const mark=typeMark(f.typeHint,id+'-type'), wide=control.startsWith('<textarea') || spellId || f.choice?.list;
    return '<div class="pa-value'+(wide?' pa-wide':'')+'"><div class="pa-field-top">'+(f.kind==='boolean'?'':'<div><label for="'+esc(labelId)+'">'+esc(slotRef?'Spell slot level':f.label)+'</label>'+mark+'</div>')+remove+'</div>'+control+(f.hint?'<p class="pa-field-hint" id="'+esc(hintId)+'">'+esc(f.hint)+'</p>':'')+'<p class="pa-field-error" id="'+esc(errorId)+'">'+esc(pending?.message||'')+'</p></div>';

  }
  function confirmationLabels(label, confirm) {
    return '<span class="pa-confirm-idle">'+esc(label)+'</span><span class="pa-confirm-active" aria-hidden="true">'+esc(confirm)+'</span>';
  }
  function stepActions() {
    const index = selection.at(-1);
    if (typeof index !== 'number') return '';
    const list = W.info(model, selection.slice(0,-1), shapeHint).value;
    const arrow = (operation, glyph, disabled) => {
      const label = 'Move '+operation;
      return '<button type="button" class="pa-reorder" data-auto-operation="'+operation+'" aria-label="'+label+'" title="'+label+'"'
        +(disabled?' disabled':'')+'><span aria-hidden="true">'+glyph+'</span></button>';
    };
    return '<div class="pa-step-actions" role="group" aria-label="Selected step actions">'
      +'<div>'+arrow('up','↑',index===0)+arrow('down','↓',index===list.length-1)+'</div>'
      +'<div><button type="button" data-auto-insert="before">Insert before</button><button type="button" data-auto-insert="after">Insert after</button></div>'
      +'<div><button type="button" data-auto-move-node>Move to…</button><button type="button" data-auto-copy-node>Copy to…</button></div>'
      +'<button type="button" class="pa-danger" data-auto-delete data-auto-operation="delete" aria-label="Delete step"'
      +' title="Press twice to delete this step and its branches" data-confirm-message="Press again to delete this step and its branches.">'
      +confirmationLabels('Delete step','Confirm delete')+'</button></div>';
  }
  function renderInspector(){
    selection=W.safeSelection(model,selection,shapeHint);const d=W.describe(model,selection,shapeHint),data=W.info(model,selection,shapeHint),fields=W.fields(model,selection,shapeHint),branches=W.branches(model,selection,shapeHint);
    if(!selection.length&&Array.isArray(model)){
      $('#auto-breadcrumbs').replaceChildren();
      $('#auto-structure').innerHTML='<p class="pa-muted">Select a step to edit its settings.</p>';
      return;
    }
    $('#auto-breadcrumbs').innerHTML=W.trail(model,selection,shapeHint).map((c,i)=>(i?'<span aria-hidden="true">/</span>':'')+(!c.path.length&&Array.isArray(model)
      ? '<span>'+esc(c.label)+'</span>'
      : '<button type="button" data-auto-select="'+attr(c.path)+'"><span data-auto-nav-label>'+esc(c.label)+'</span></button>')).join('');
    const context=d.role==='button'?'Button callback':d.role==='attackInteraction'?'Granted action':d.context.button?'Button callback':d.context.interaction?'Granted action':'Action';
    let body='<div class="pa-inspector-heading"><h2 id="auto-inspector-title" tabindex="-1">'+esc(d.title)+'</h2><span class="pa-context-badge">'+esc(context)+'</span></div>'+stepActions()+'<p class="pa-context-help">'+esc(d.description)+'</p>';
    if (data.fields.meta && Array.isArray(data.value.meta)) {
      const count = data.value.meta.length;
      body += '<div class="pa-imported-meta" role="group" aria-label="Before this step">'
        +'<div><strong>Before this step</strong><p>'+count+' imported '+(count===1?'step':'steps')+'. Edit in YAML.</p></div>'
        +'<button type="button" class="pa-danger" data-auto-delete data-auto-remove-setting="'+attr([...selection,'meta'])+'"'
        +' aria-label="Remove branch" data-confirm-message="Press Remove branch again to remove these imported steps.">'+confirmationLabels('Remove branch','Confirm')+'</button></div>';
    }
    const groups=[...new Set(fields.map(f=>f.group))];
    if(groups.includes('Essentials'))body+='<fieldset class="pa-setting-group"><legend>Settings</legend>'+fields.filter(f=>f.group==='Essentials').map(fieldHTML).join('')+'</fieldset>';
    for(const group of groups.filter(g=>g!=='Essentials')){
      const list=fields.filter(f=>f.group===group),gkey=W.key(selection)+':'+group,advanced=group==='More settings',isOpen=!advanced||moreOpen.has(gkey);
      const tagHelp=group==='Passive bonuses' && list.some(f=>f.choice?.list)
        ? '<p class="pa-tag-help" id="auto-passive-tag-help">Select a tag to edit it. For a custom value, choose Custom annotated string…</p>' : '';
      const inside=tagHelp+list.map(fieldHTML).join('');
      body+=advanced?'<details class="pa-more" data-auto-more="'+esc(gkey)+'" '+(isOpen?'open':'')+'><summary>'+esc(group)+' · '+list.length+' set</summary><div>'+inside+'</div></details>':'<fieldset class="pa-setting-group"><legend>'+esc(group)+'</legend>'+inside+'</fieldset>';
    }
    if(!fields.length)body+='<p class="pa-muted">'+(Array.isArray(data.value)?'Choose a step below or add one to this sequence.':'This step has no required settings.')+'</p>';
    const options=A.object(data.value)?W.settings(model,selection,shapeHint):[];
    if(A.object(data.value))body+='<button type="button" class="pa-add-setting" data-auto-settings="'+attr(selection)+'"'+(!options.length?' disabled aria-describedby="auto-no-settings"':'')+'>+ Add setting</button>'
      +(!options.length?'<span id="auto-no-settings" class="pa-empty-settings">No additional settings available.</span>':'')+
      '<details class="pa-more"><summary>Additional data</summary><div><p class="pa-muted">Add a property that is not listed in this editor. Existing imported data is preserved.</p><label class="pa-format-label">Property name<input data-auto-custom-name aria-label="New property name" placeholder="Property name"></label><label class="pa-format-label">JSON value<textarea data-auto-custom-value aria-label="New property JSON" rows="2">""</textarea></label><button type="button" data-auto-custom="'+attr(selection)+'">Add property</button><p id="auto-custom-error" class="pa-field-error"></p></div></details>';
    if (data.role==='effect:check' && (data.value.dc!=null || data.value.contestAbility!=null)) {
      const both=data.value.dc!=null && data.value.contestAbility!=null;
      body+='<p class="'+(both?'pa-field-error':'pa-muted')+'">'+(both?'This check has both a DC and a contest ability. Remove one to choose its mode.':'Use either a DC or a contested ability. Remove the current option to switch.')+'</p>';
    }
    const missing=W.extraBranches(data);
    if (branches.length || missing.length || data.role==='effect:ieffect2') {
      const renderBranch = Array.isArray(data.value) ? branch => branchHTML(branch,'inspector') : branchSummaryHTML;
      const absent=missing.map(key=>{
        const label={attacks:'Add granted action',buttons:'Add button',success:'Add step on success',fail:'Add step on failure'}[key];
        const path = attr([...selection,key]);
        const drop = data.role==='effect:ieffect2' ? ' data-auto-branch="'+path+'"' : '';
        return '<button type="button" class="pa-branch-add" data-auto-start-branch="'+path+'"'+drop+'>+ '+label+'</button>';
      }).join('');
      const passive=data.role==='effect:ieffect2'
        ? '<button type="button" class="pa-branch-add" data-auto-passive="'+attr(selection)+'">+ Add passive bonus</button>' : '';
      body += '<div class="pa-branch-links">'+branches.map(branch=>renderBranch(branch)).join('')+(absent||passive?'<div class="pa-new-branches">'+passive+absent+'</div>':'')+'</div>';
    }
    $('#auto-structure').innerHTML=body;
  }
  function issueList() {
    const issues=[...drafts].map(([p,d])=>({kind:'field',severity:'error',path:JSON.parse(p),message:W.label(JSON.parse(p).at(-1))+': '+d.message}));
    return issues.concat(readSource().issues.map(issue=>({...issue,kind:'yaml'})));
  }
  function problemRows(issues) {
    return '<ol>'+issues.map((issue,i)=>{
      const kind=issue.severity==='warning'?'Warning':'Error';
      const where=Number.isInteger(issue.line)?'<span class="pa-loc">Ln '+issue.line+', Col '+issue.column+'</span>':'';
      const text=where+'<span><span class="pa-severity pa-severity-'+issue.severity+'">'+kind+'</span> · '+esc(issue.message)+'</span>';
      return '<li><button type="button" class="pa-diagnostic" data-auto-issue="'+i+'">'+text+'</button></li>';
    }).join('')+'</ol>';
  }
  function nextSourceIssue(direction) {
    const issues=issueList(),located=issues.filter(i=>i.kind==='yaml'&&Number.isInteger(i.from));
    if(!located.length)return;
    const range=getEditor().selection();
    located.sort((a,b)=>a.from-b.from || a.to-b.to);
    const hasCR=raw.includes('\r');
    const viewOffset=offset=>hasCR?raw.slice(0,offset).replace(/\r\n?/g,'\n').length:offset;
    const selected=located.findIndex(issue=>viewOffset(issue.from)===range.start && viewOffset(issue.to)===range.end);
    if(selected>=0){jumpIssue(issues.indexOf(located[(selected+direction+located.length)%located.length]));return;}
    const candidates=direction>0?located:located.slice().reverse();
    const next=candidates.find(i=>direction>0?(i.line>range.line||i.line===range.line&&i.column>range.column):(i.line<range.line||i.line===range.line&&i.column<range.column))||candidates[0];
    jumpIssue(issues.indexOf(next));
  }
  function status(){
    panel.dataset.mode=view;panel.dataset.mobileView=mobileView;
    panel.querySelector('.pa-document-meta').hidden=view==='yaml' && !!rawError;
    $('#auto-undo').disabled=!past.length;$('#auto-redo').disabled=!future.length;
    if(copyState!=='idle'&&(raw!==copyText||locked()))resetCopy();
    const copy=$('#auto-copy');copy.disabled=locked()||copyBusy;
    copy.textContent=copyState==='pending'?'Copying…':copyState==='copied'?'Copied!':'Copy YAML';
    copy.classList.toggle('pa-copy-success',copyState==='copied');copy.setAttribute('aria-busy',String(copyBusy));
    const simplify=$('#auto-simplify');
    simplify.disabled=locked();
    if(simplifyFeedback && (simplify.disabled || simplifyFeedback.text!==raw)){
      clearTimeout(simplifyTimer);simplifyFeedback=null;
    }
    simplify.textContent=simplifyFeedback ? (simplifyFeedback.count ? 'Simplified' : 'No defaults') : 'Simplify';
    simplify.classList.toggle('pa-simplify-success',Boolean(simplifyFeedback?.count));
    $('#auto-download').disabled=locked();$('#auto-fields').disabled=!!rawError;$('#auto-yaml').disabled=!!drafts.size;
    $('#auto-yaml').setAttribute('aria-invalid',String(!!rawError));
    $('#auto-yaml').setAttribute('aria-describedby',(rawError?'auto-error-list ':'')+'auto-indent-status auto-source-note');
    for (const button of panel.querySelectorAll('[data-auto-indent]')) button.disabled = yamlField.disabled;
    for (const button of panel.querySelectorAll('[data-auto-move-node],[data-auto-copy-node],[data-auto-grip],[data-auto-start-branch],[data-auto-insert],[data-auto-add],[data-auto-custom],[data-auto-remove-setting],[data-auto-operation="delete"],[data-auto-tag-edit],[data-auto-tag-remove],[data-auto-edit-expression]')) button.disabled = locked();
    for(const select of panel.querySelectorAll('[data-auto-tag-add],[data-auto-choice]')) {
      if(locked() && !select.disabled){select.disabled=true;select.dataset.choiceLocked='';}
      else if(!locked() && select.hasAttribute('data-choice-locked')){select.disabled=false;delete select.dataset.choiceLocked;}
    }
    for (const button of panel.querySelectorAll('[data-auto-operation="up"],[data-auto-operation="down"]')) {
      const index=selection.at(-1), list=W.info(model,selection.slice(0,-1),shapeHint).value;
      button.disabled=locked() || (button.dataset.autoOperation==='up' ? index===0 : index===list.length-1);
    }
    const settingsButton=$('[data-auto-settings]');
    if(settingsButton)settingsButton.disabled=locked() || !W.settings(model,selection,shapeHint).length;
    const passiveButton=$('[data-auto-passive]');
    if(passiveButton)passiveButton.disabled=locked() || !W.settings(model,selection,shapeHint,'Passive bonuses').length;
    for(const b of panel.querySelectorAll('[data-auto-view]'))b.setAttribute('aria-pressed',String(b.dataset.autoView===view));
    const issues=issueList(),errors=issues.filter(issue=>issue.severity==='error').length;
    const issueBox=$('#auto-error');issueBox.hidden=!issues.length;
    issueBox.dataset.severity=errors?'error':'warning';
    $('#auto-error-title').textContent=errors
      ? (errors===1?'One edit needs attention':errors+' edits need attention')
      : (issues.length===1?'One YAML warning':issues.length+' YAML warnings');
    const rows=issues.length?problemRows(issues):'';
    $('#auto-error-list').innerHTML=rows;
    $('#auto-discard').hidden=!locked();
    if(view==='yaml'){
      const ed=getEditor();
      ed.syncValue(raw);ed.setDisabled(!!drafts.size,{invalid:!!rawError,describedBy:'auto-indent-status auto-source-note'});
      ed.showDiagnostics(issues.filter(i=>i.kind==='yaml'),raw);
    }
    $('#auto-problem-count').textContent=String(issues.length);
    $('#auto-problem-list').innerHTML=rows||'<p class="pa-muted">No problems found.</p>';
    if(issues.length && !lastProblemCount)$('#auto-problems').open=true;
    lastProblemCount=issues.length;
    $('#auto-source-discard').hidden=!locked();
    $('#auto-draft-state').textContent=storageError?'Draft not saved':hasSaved?'Draft saved in this browser':'Draft in this browser';
    $('#auto-status').textContent=storageError||message;
    $('#auto-source-note').textContent=drafts.size?'Repair the unfinished field edits before changing YAML.':'Structured edits regenerate YAML formatting and comments.';
    for(const [p,d]of drafts){const input=document.getElementById(fieldId(JSON.parse(p))),error=document.getElementById(fieldId(JSON.parse(p))+'-error');if(input){input.setAttribute('aria-invalid','true');if(error)error.textContent=d.message;}}
  }
  function resetCopy(){clearTimeout(copyTimer);copyTimer=0;copyState='idle';copyRequest++;}
  async function copyYAML(){
    if(locked()||copyBusy)return;
    acceptGrantDefaults();
    clearTimeout(copyTimer);copyTimer=0;const request=++copyRequest,text=raw;
    copyText=text;copyState='pending';copyBusy=true;message='Copying automation YAML…';status();
    try{
      await navigator.clipboard.writeText(text);
      if(request!==copyRequest||raw!==text||locked())return;
      copyState='copied';message='Automation YAML copied.';
      copyTimer=setTimeout(()=>{if(request===copyRequest){copyState='idle';copyTimer=0;status();}},2000);
    }catch{
      if(request!==copyRequest||raw!==text||locked())return;
      copyState='idle';manualCopy('Copy automation YAML','YAML to copy',text,$('#auto-copy'));message='Clipboard unavailable. Select and copy the YAML below.';
    }finally{copyBusy=false;if(!signal.aborted)status();}
  }
  function manualCopy(title,label,text,trigger) {
    const field=$('#auto-copy-text');
    $('#auto-copy-title').textContent=title;field.setAttribute('aria-label',label);
    field.value=text;openDialog($('#auto-copy-dialog'),field,trigger);field.select();
  }
  function simplifyYAML(){
    if(locked())return;
    const report=source.inspect(raw,Y,A,{simplify:true});
    if(!report.model)throw Error(sourceError(report));
    const count=report.removed.length;
    if(count){
      checkpoint();
      model=report.model;raw=report.text;
      save();
    }
    message=count===0?'No default fields to remove.'
      :'Removed '+count+(count===1?' default field.':' default fields.')
        +(report.reformatted?' YAML was reformatted.':'')+' Undo restores the original YAML.';
    clearTimeout(simplifyTimer);
    simplifyFeedback={text:raw,count};
    simplifyTimer=setTimeout(()=>{simplifyFeedback=null;status();},2000);
    if(count)render();else status();
  }
  function render(){
    renderOutline();renderInspector();structureStale=false;
    if(yamlField.value!==raw.replace(/\r\n?/g,'\n'))yamlField.value=raw;
    status();
  }
  function openDialog(dialog,focus,trigger=document.activeElement){dialogReturn=trigger;dialog.showModal();(focus||dialog.querySelector('input,button,select'))?.focus();}
  function closeDialog(dialog,restoreFocus=true){
    dialog.close();
    if(!restoreFocus)return;
    if(dialogReturn?.isConnected)dialogReturn.focus({preventScroll:true});
    else focusInspector();
  }
  const choiceDialog=$('#auto-choice-dialog'), choiceSelect=$('#auto-choice-preset'), choiceText=$('#auto-choice-text');
  let valueEditor=null;
  function fieldFor(path) {
    const parent=W.info(model,path.slice(0,-1),shapeHint), key=path.at(-1);
    return {role:parent.role,key,path,value:parent.value[key],present:A.own(parent.value,key),
      label:W.label(key),choice:W.fieldChoices(parent.role,key)};
  }
  function updateChoiceDialog() {
    const editor=valueEditor;
    if (!editor) return;
    const custom=!editor.field.choice.list || choiceSelect.value===customChoice;
    $('#auto-choice-text-row').hidden=!custom;
    $('#auto-choice-help').hidden=!custom;
    $('#auto-choice-apply').disabled=custom?!choiceText.value.trim():!W.choiceName(editor.field.choice,choiceSelect.value);
  }
  function openValueEditor(field,index,trigger) {
    if (locked()) return;
    const list=field.choice.list, editing=index!==null;
    const value=list ? (editing?[field.value].flat()[index]:'') : field.value;
    const known=W.choiceName(field.choice,value);
    valueEditor={field,index,model,original:value};
    $('#auto-choice-title').textContent=(list?(editing?'Edit entry · ':'Add entry · '):'Edit expression · ')+field.label;
    $('#auto-choice-preset-row').hidden=!list || !editing;
    choiceSelect.innerHTML=list ? namedOptions(field.choice,value)
      +(field.choice.custom?option(customChoice,'Custom annotated string…',!known):'')
      +(!known && !field.choice.custom?option(importedChoice,'Imported ('+value+')',true,true):'') : '';
    choiceText.value=(!list && !known || list && editing && !known)?String(value??''):'';
    $('#auto-choice-text-label').textContent=list?'Annotated String':'IntExpression';
    $('#auto-choice-help').textContent=list?'Enter literal text or an Avrae annotation, such as {damageType}.':'Enter an Avrae expression that evaluates to a number.';
    updateChoiceDialog();
    openDialog(choiceDialog,$('#auto-choice-text-row').hidden?choiceSelect:choiceText,trigger);
  }
  function writeChoice(field,value) {
    return change(candidate=>{
      if(value===undefined)A.remove(candidate,field.path);
      else A.assign(candidate,field.path,value);
      return {model:candidate,selection};
    },field.label+' updated.',false);
  }
  function writeTag(field,index,value) {
    return change(candidate=>({model:W.editTag(candidate,field.path,index,value),selection}),
      field.label+(value===undefined?' entry removed.':' updated.'),false);
  }
  function focusField(path) { document.getElementById(fieldId(path))?.focus({preventScroll:true}); }
  choiceSelect.addEventListener('change',()=>{
    updateChoiceDialog();
    if(choiceSelect.value===customChoice)choiceText.focus();
  });
  choiceText.addEventListener('input',updateChoiceDialog);
  choiceText.addEventListener('keydown',event=>{
    if(event.key==='Enter' && !event.shiftKey && !event.isComposing){
      event.preventDefault();
      if(!$('#auto-choice-apply').disabled)$('#auto-choice-form').requestSubmit();
    }
  });
  $('#auto-choice-form').addEventListener('submit',event=>{
    event.preventDefault();
    if(!valueEditor || $('#auto-choice-apply').disabled)return;
    const {field,index,model:opened,original}=valueEditor;
    if(opened!==model || locked()){closeDialog(choiceDialog);return;}
    const value=field.choice.list && choiceSelect.value!==customChoice?choiceSelect.value:choiceText.value;
    const unchanged=(index!==null || !field.choice.list) && value===original;
    if (unchanged) {closeDialog(choiceDialog);return;}
    if (field.choice.list?writeTag(field,index,value):writeChoice(field,value)) {
      closeDialog(choiceDialog,false);focusField(field.path);
    }
  });
  choiceDialog.addEventListener('close',()=>{if(!choiceDialog.open)valueEditor=null;});
  for(const dialog of panel.querySelectorAll('dialog')){
    dialog.addEventListener('cancel',()=>{setTimeout(()=>{if(dialogReturn?.isConnected)dialogReturn.focus({preventScroll:true});},0);});
    dialog.addEventListener('click',ev=>{
      if(ev.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(ev.clientX<r.left || ev.clientX>=r.right || ev.clientY<r.top || ev.clientY>=r.bottom)closeDialog(dialog);
    });
  }
  const fileMenu=$('#auto-file-menu'),fileTrigger=fileMenu.querySelector('summary');
  const exampleSelect=$('#auto-example-select'),levelSelect=$('#auto-example-level');
  function selectedExample() {
    const item=examples.find(entry=>entry.entry===exampleSelect.value);
    const variant=item?.variants?.find(choice=>choice.level===levelSelect.value);
    return {item,variant,record:variant || item};
  }
  function previewExample(resetLevel=false) {
    const item=examples.find(entry=>entry.entry===exampleSelect.value);
    if(!item)return;
    $('#auto-example-level-row').hidden=!item.variants;
    if(item.variants && resetLevel){
      levelSelect.replaceChildren(...item.variants.map(v=>new Option('Level '+v.level+' · '+v.name,v.level)));
      levelSelect.value=item.args.l;
    }
    const {variant,record}=selectedExample(),rows=[];
    $('#auto-example-description').textContent=item.description;
    if(variant){
      const gate=variant.condition.replace('{l}',variant.level);
      const result=item.args[gate.slice(1,-1)];
      rows.push(['Argument','-l '+variant.level],['Included when',variant.condition+' → '+gate+' → '+result],['Loads',variant.name]);
      const skipped=item.variants.map(v=>v.condition.replace('{l}',variant.level))
        .filter(key=>item.args[key.slice(1,-1)]==='');
      if(skipped.length)rows.push(['Skipped',skipped.join(', ')+' → empty']);
      for(const [cc,template] of Object.entries(item.ccs || {})){
        const resolved=item.args[template.replace('{l}',variant.level).slice(1,-1)];
        if(resolved)rows.push(['Creates CC',cc+' · '+resolved]);
      }
    }else{
      if(item.args)rows.push(['Compendium arguments',Object.entries(item.args).map(([k,v])=>'-'+k+' '+v).join(' · ')]);
      if(item.ccs)rows.push(['Compendium CCs',Object.keys(item.ccs).join(', ')]);
      if(item.cvars)rows.push(['Sets character variable',Object.entries(item.cvars).map(([k,v])=>k+' = '+v).join(', ')]);
    }
    $('#auto-example-setup').innerHTML=rows.length?'<dl>'+rows.map(([label,value])=>'<dt>'+esc(label)+'</dt><dd><code>'+esc(value)+'</code></dd>').join('')+'</dl>':'';
    const link=$('#auto-example-source');link.href='https://avrae.io/dashboard/gvars?lookup='+record.gvar;link.title=record.gvar;
  }
  function replaceDocument(next,text,shape,notice,dialog) {
    checkpoint('',true);model=next;raw=text;shapeHint=shape;rawError='';drafts.clear();
    selection=[];collapsed.clear();moreOpen.clear();view='editor';mobileView='outline';message=notice;
    closeDialog(dialog,false);render();save();$('#auto-outline [data-auto-select]')?.focus({preventScroll:true});
  }
  exampleSelect.replaceChildren(...examples.map(item=>new Option(item.name+' · '+item.kind,item.entry)));
  exampleSelect.addEventListener('change',()=>previewExample(true));
  levelSelect.addEventListener('change',()=>previewExample());
  document.addEventListener('click',ev=>{if(fileMenu.open && !fileMenu.contains(ev.target))fileMenu.open=false;},{signal});
  fileMenu.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();fileMenu.open=false;fileTrigger.focus();}});
  fileMenu.addEventListener('focusout',ev=>{if(ev.relatedTarget && !fileMenu.contains(ev.relatedTarget))fileMenu.open=false;});
  const transferDialog = $('#auto-copy-node-dialog');
  const transferPosition = $('#auto-copy-node-position');
  const transferSubmit = $('#auto-confirm-copy-node');
  transferDialog.addEventListener('close', () => { if (!transferDialog.open) transferPicker = null; });
  function openTransfer(mode, source = selection) {
    if (locked()) return;
    const parent = source.slice(0,-1);
    const destinations = W.transferDestinations(model, source, mode, shapeHint)
      .map(branch => ({...branch, caption:destination(branch)}))
      .sort((a,b) => Number(!!a.reason) - Number(!!b.reason));
    const verb = mode === 'copy' ? 'Copy' : 'Move';
    transferPicker = {model, shapeHint, source:[...source], mode, destinations, selected:null, defaultCopy:false};
    $('#auto-copy-node-title').textContent = verb+' to a branch';
    $('#auto-copy-node-source').textContent = 'From '+destination({path:source});
    $('#auto-copy-node-search').value = '';
    $('#auto-copy-node-error').textContent = destinations.some(b=>!b.reason)?'':'No other valid position. Add a compatible branch or a sibling to move this item.';
    $('#auto-copy-node-preview').textContent = '';
    $('#auto-copy-node-position-box').hidden = true;
    transferSubmit.textContent = verb+' here';
    transferSubmit.disabled = true;
    const current = destinations.findIndex(branch => W.same(branch.path,parent) && !branch.reason);
    if (mode === 'copy' && current !== -1) {
      chooseDestination(current, source.at(-1)+1);
      transferPicker.defaultCopy=true;
    }
    const outside = destinations.filter(branch => !branch.reason && branch.path.length < parent.length && W.prefix(branch.path,parent))
      .sort((a,b) => b.path.length-a.path.length)[0];
    const shortcut = $('#auto-transfer-outside');
    shortcut.hidden = !outside;
    if (outside) {
      shortcut.value = String(destinations.indexOf(outside));
      shortcut.textContent = 'Outside '+W.describe(model,source.slice(0,outside.path.length+1),shapeHint).title;
      shortcut.title = outside.caption;
    }
    renderTransferOptions();
    openDialog(transferDialog, $('#auto-copy-node-search'));
  }
  function renderTransferOptions() {
    if (!transferPicker) return;
    const searchText = value => value.toLowerCase().replace(/[\s›]+/g, ' ').trim();
    const query = searchText($('#auto-copy-node-search').value);
    if (transferPicker.defaultCopy && !searchText(transferPicker.destinations[transferPicker.selected].caption).includes(query)) {
      transferPicker.selected=null;
      transferPicker.defaultCopy=false;
      transferSubmit.disabled=true;
      $('#auto-copy-node-position-box').hidden=true;
      $('#auto-copy-node-preview').textContent='';
    }
    const options = [];
    transferPicker.destinations.forEach((branch,index) => {
      if (!searchText(branch.caption).includes(query)) return;
      options.push('<label class="pa-copy-destination">'
        +'<input type="radio" name="auto-copy-destination" value="'+index+'"'
        +(branch.reason?' disabled':'')+(transferPicker.selected===index?' checked':'')+'>'
        +'<span><strong>'+esc(branch.label)+'</strong><small>'+esc(branch.caption)+'</small>'
        +(branch.reason?'<small class="pa-restriction">'+esc(branch.reason)+'</small>':'')+'</span></label>');
    });
    $('#auto-copy-node-options').innerHTML = options.join('') || '<p class="pa-muted">No branches match this search.</p>';
  }
  function chooseDestination(index, preferredGap) {
    const choice=transferPicker, branch=choice?.destinations[index];
    if (!branch || branch.reason) return;
    const count=branch.count;
    const sameList=W.same(choice.source.slice(0,-1),branch.path), from=choice.source.at(-1);
    const sameMove=sameList && choice.mode==='move';
    const options=[];
    for (let gap=0;gap<=count;gap++) {
      if (sameMove && (gap===from || gap===from+1)) continue;
      let label;
      if (!count) label='First item in the empty branch';
      else if (sameList && gap===from+1) label='Immediately after this item (duplicate)';
      else if (gap===0) label='Start of branch';
      else if (gap===count) label='End of branch';
      else label='After '+gap+'. '+W.describe(choice.model,[...branch.path,gap-1],choice.shapeHint).title;
      options.push({gap,label});
    }
    if (!options.length) return;
    choice.selected=index;
    choice.defaultCopy=false;
    transferPosition.innerHTML=options.map(o=>'<option value="'+o.gap+'">'+esc(o.label)+'</option>').join('');
    transferPosition.value=String(options.some(o=>o.gap===preferredGap)?preferredGap:options.at(-1).gap);
    transferPosition.disabled=options.length===1;
    $('#auto-copy-node-position-box').hidden=false;
    $('#auto-copy-node-error').textContent='';
    transferSubmit.disabled=false;
    previewPosition();
  }
  function previewPosition() {
    const choice=transferPicker, branch=choice?.destinations[choice.selected];
    if (!branch) return;
    const gap=Number(transferPosition.value);
    const adjust=choice.mode==='move' && W.same(choice.source.slice(0,-1),branch.path) && choice.source.at(-1)<gap;
    $('#auto-copy-node-preview').textContent=branch.caption+' · Position '+(gap+1-Number(adjust));
  }
  function placeNode(source,branch,gap,mode) {
    const title=W.describe(model,source,shapeHint).title, oldPath=destination({path:source});
    let result;
    try { result=W.transferNode(model,source,branch,gap,mode,shapeHint); }
    catch(error){ message=error.message;status();return false; }
    const to=destination({path:result.selection.slice(0,-1),label:W.branchInfo(result.model,result.selection.slice(0,-1),shapeHint).label},result.model);
    return change(()=>result,(mode==='copy'?'Copied '+title:'Moved '+oldPath)+' to '+to+' · Position '+(result.selection.at(-1)+1)+'.');
  }
  function commitTransfer() {
    const choice=transferPicker,branch=choice?.destinations[choice.selected];
    if (!branch || branch.reason) return;
    if (locked() || choice.model!==model || choice.shapeHint!==shapeHint || view!=='editor') {
      $('#auto-copy-node-error').textContent='The draft changed. Close this chooser and select the item again.';
      return;
    }
    if (placeNode(choice.source,branch.path,Number(transferPosition.value),choice.mode)) {
      closeDialog(transferDialog,false);
      focusInspector();
    } else $('#auto-copy-node-error').textContent=message;
  }
  let drag = null, dropMark = null;
  function clearDropMark() {
    if (dropMark) delete dropMark.dataset.dropPosition;
    dropMark=null;
  }
  function finishDrag() {
    clearDropMark();
    if (drag) delete drag.handle.dataset.dragging;
    drag=null;
  }
  panel.addEventListener('dragstart', event => {
    const handle=event.target.closest('[data-auto-grip]');
    if (!handle || locked() || !event.dataTransfer) { event.preventDefault(); return; }
    const source=JSON.parse(handle.dataset.autoGrip);
    const branches=W.transferDestinations(model,source,'move',shapeHint);
    drag={handle,source,model,shapeHint,allowed:new Set(branches.filter(b=>!b.reason).map(b=>W.key(b.path)))};
    handle.dataset.dragging='true';
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('text/plain','Move automation item');
  });
  function dropTarget(event) {
    if (!drag || drag.model!==model || drag.shapeHint!==shapeHint || locked() || view!=='editor') return null;
    const target=event.target.closest('[data-auto-row], [data-auto-branch]');
    if (!target) return null;
    let isRow=target.hasAttribute('data-auto-row');
    const path=JSON.parse(isRow?target.dataset.autoRow:target.dataset.autoBranch);
    let branch=isRow?path.slice(0,-1):path;
    const grant=drag.source.at(-2);
    if (isRow && (grant==='attacks' || grant==='buttons') && drag.allowed.has(W.key([...path,grant]))) {
      // Dropping a grant on an initiative effect appends it to the matching collection.
      branch=[...path,grant];
      isRow=false;
    }
    if (!drag.allowed.has(W.key(branch))) return null;
    const rect=target.getBoundingClientRect();
    const position=isRow?(event.clientY < rect.top+rect.height/2?'before':'after'):'end';
    const gap=isRow?path.at(-1)+Number(position==='after'):W.branchInfo(model,branch,shapeHint).count;
    const from=drag.source.at(-1);
    if (W.same(branch,drag.source.slice(0,-1)) && (gap===from || gap===from+1)) return null;
    return {target,branch,gap,position};
  }
  panel.addEventListener('dragover', event => {
    const hit=dropTarget(event);
    if (hit?.target!==dropMark) clearDropMark();
    if (!hit) return;
    event.preventDefault();
    event.dataTransfer.dropEffect='move';
    dropMark=hit.target;
    dropMark.dataset.dropPosition=hit.position;
  });
  panel.addEventListener('dragleave', event => {
    if (dropMark && !dropMark.contains(event.relatedTarget)) clearDropMark();
  });
  panel.addEventListener('drop', event => {
    if (!drag) return;
    event.preventDefault();
    const source=drag.source, hit=dropTarget(event);
    finishDrag();
    if (hit) placeNode(source,hit.branch,hit.gap,'move');
  });
  panel.addEventListener('dragend', finishDrag);
  function openPicker(mode,path,index,prepared=model,group='',trigger=document.activeElement){
    if(mode!=='spell'&&locked()){message='Repair or discard unfinished edits before adding anything.';status();return;}
    const branch = mode === 'steps' ? W.branchInfo(prepared, path, shapeHint) : null;
    if (branch && branch.role !== 'effects') {
      change(() => W.insert(prepared, path, index, null, shapeHint), 'Added '+branch.addLabel.slice(4)+'.');
      return;
    }
    picker = {mode, path, index, model, prepared, group};
    const spell = mode === 'spell', search = $('#auto-picker-search');
    const passive = mode==='settings' && group==='Passive bonuses';
    $('#auto-picker-title').textContent = spell ? 'Find a spell' : branch?.addLabel ?? (passive?'Add passive bonus':'Add setting');
    $('#auto-picker-context').textContent = spell ? 'Search by name or exact spell ID.'
      : branch ? destination(branch,prepared)+' · Position '+(index + 1)
      : (passive?'Passive bonuses for ':'Settings for ')+W.describe(model,path,shapeHint).title;
    search.value = '';
    search.placeholder = spell ? 'Spell name or ID' : passive ? 'Search passive bonuses' : mode==='settings' ? 'Search settings' : 'Search steps';
    search.setAttribute('aria-label', spell ? 'Search by spell name or ID' : search.placeholder);
    renderPicker();
    $('#auto-picker-options').scrollTop=0;
    const focus=spell?search:$('#auto-picker-options button:enabled') || search;
    openDialog($('#auto-picker'),focus,trigger);
  }
  function renderPicker(){
    if(!picker)return;
    const q=$('#auto-picker-search').value.toLowerCase().trim(),options=[],results=$('#auto-picker-results');
    results.textContent='';
    if(picker.mode==='steps'){
      const ctx=W.info(picker.prepared,picker.path,shapeHint).context;
      for(const type of W.addableTypes){
        const d=W.types[type];
        if((type+' '+d.title+' '+d.description+' '+d.category).toLowerCase().includes(q))options.push({...d,key:type,reason:W.reason(type,ctx)});
      }
      options.sort((a,b)=>!!a.reason-!!b.reason);
    }else if(picker.mode==='spell'){
      const matches=W.searchSpells(q);
      options.push(...matches.slice(0,50).map(([id,name]) => ({key:id,title:name,description:'ID '+id})));
      if(matches.length>options.length)results.textContent='Showing '+options.length+' of '+matches.length+' spells. Narrow your search for more.';
    }else{
      const choices=W.settings(model,picker.path,shapeHint,picker.group);
      choices.forEach((d,i)=>{if((d.label+' '+d.key+' '+d.hint+' '+d.group).toLowerCase().includes(q))options.push({key:i,title:d.label,description:d.hint,example:d.group,reason:''});});
    }
    $('#auto-picker-options').innerHTML=options.length?options.map(o=>'<button type="button" class="pa-picker-option" data-auto-pick="'+esc(o.key)+'" '+(o.reason?'disabled':'')+'><span class="pa-option-title"><strong>'+esc(o.title)+'</strong>'+(o.category?'<small>'+esc(o.category)+'</small>':'')+'</span><small>'+esc(o.description)+'</small>'+(o.reason?'<small class="pa-restriction">'+esc(o.reason)+'</small>':o.example?'<small>'+esc(o.example)+'</small>':'')+'</button>').join(''):'<p class="pa-muted">No matches. Try a shorter name.</p>';
  }
  panel.addEventListener('keydown',event=>{
    if(event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const input=event.target;
    if (input.id==='auto-picker-search' || input.id==='auto-copy-node-search') {
      if(event.key!=='ArrowDown' && event.key!=='Enter') return;
      const transfer=input.id==='auto-copy-node-search';
      const first=transfer?$('#auto-copy-node-options input:enabled'):$('#auto-picker-options button:enabled');
      if(!first) return;
      event.preventDefault();
      if(event.key==='ArrowDown')first.focus();
      else if(transfer){
        if(!input.value && transferPicker?.defaultCopy){commitTransfer();return;}
        first.click();
        (transferPosition.disabled?transferSubmit:transferPosition).focus();
      } else first.click();
    } else if(input.hasAttribute('data-auto-pick') && ['ArrowUp','ArrowDown','Home','End'].includes(event.key)){
      const choices=[...panel.querySelectorAll('#auto-picker-options button:enabled')],index=choices.indexOf(input);
      event.preventDefault();
      if(event.key==='Home')choices[0]?.focus();
      else if(event.key==='End')choices.at(-1)?.focus();
      else if(event.key==='ArrowUp' && index===0)$('#auto-picker-search').focus();
      else choices[index+(event.key==='ArrowDown'?1:-1)]?.focus();
    }
  });
  function jumpIssue(i){
    const issue=issueList()[i];if(!issue)return;
    if(issue.kind==='yaml'){
      view='yaml';status();save();
      if(Number.isInteger(issue.from))getEditor().reveal(issue.from,issue.to,raw);else getEditor().focus();
      return;
    }
    view='editor';selection=W.owner(model,issue.path,shapeHint);mobileView='detail';moreOpen.add(W.key(selection)+':More settings');revealSelection();render();save();
    const el=document.getElementById(fieldId(issue.path));if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'center'});}
  }
  function updateYaml(text) {
    raw = text;
    const report=readSource();
    rawError=sourceError(report);
    if(report.model){
      model=report.model;
      selection=W.safeSelection(model,selection,shapeHint);
      message='YAML updated.';
      if(view==='editor'){renderOutline();renderInspector();}
      else {structureStale=true;updateDocumentMeta();}
    }else message='YAML draft retained for repair.';
    save();
    status();
  }
  function shiftYaml(direction) {
    if (view !== 'yaml' || yamlField.disabled) return;
    const {selectionStart,selectionEnd,selectionDirection,scrollTop,scrollLeft} = yamlField;
    const edit = W.shiftYamlIndent(yamlField.value, selectionStart, selectionEnd, direction);
    getEditor().focus();
    if (!edit) {
      indentStatus.textContent = direction === 'outdent' ? 'The block is at its leftmost indentation.' : 'Select a line with content to indent.';
      return;
    }
    checkpoint();
    yamlField.setRangeText(edit.text, edit.from, edit.to, 'preserve');
    yamlField.setSelectionRange(edit.start, edit.end, selectionDirection);
    yamlField.scrollTop = scrollTop;
    yamlField.scrollLeft = scrollLeft;
    updateYaml(yamlField.value);
    editor.setSelection(edit.start,edit.end,selectionDirection);
    indentStatus.textContent = direction === 'indent' ? 'Indented the selected lines.' : 'Outdented the selected lines.';
  }
  yamlField.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (event.key !== ']' && event.key !== '[') return;
    event.preventDefault();
    shiftYaml(event.key === ']' ? 'indent' : 'outdent');
  });
  function parseJSON(text){const value=JSON.parse(text);Y.load(text,{schema:Y.JSON_SCHEMA,json:false});return value;}
  function fieldInput(el){
    const path=JSON.parse(el.dataset.autoValue),p=W.key(path);
    const previous=W.info(model,path.slice(0,-1),shapeHint).value;
    checkpoint('field:'+p);
    try{
      const candidate=A.clone(model),spellId=el.hasAttribute('data-auto-spell-id');
      if(el.hasAttribute('data-auto-activation')){
        if(el.value==='')A.remove(candidate,path);
        else if(A.own(W.activationNames,el.value))A.assign(candidate,path,Number(el.value));
        else throw Error('Choose an Avrae action type.');
      }else{
        const parent=W.info(model,path.slice(0,-1),shapeHint),key=path.at(-1);
        const present=A.own(parent.value,key),before=present?parent.value[key]:parent.fields[key]?.value;
        const reset=!el.value && !(A.required[parent.role]||[]).includes(key) && !el.hasAttribute('data-null-text') && !el.hasAttribute('data-json') && el.type!=='checkbox' && (el.tagName==='SELECT'||!present||el.placeholder==='Avrae default'||parent.role==='action'&&key==='list_display_override');
        let value;
        if (!reset) {
          if(el.type==='checkbox') value=el.checked;
          else if(el.hasAttribute('data-json')) value=parseJSON(el.value);
          else if(el.hasAttribute('data-auto-counter-slot')){
            const slot=el.value.trim();
            if(!slot || /^[+-]?\d+$/.test(slot) && (Number(slot)<1 || Number(slot)>9)){
              throw Error('Enter a spell slot level from 1 to 9 or an Avrae integer expression.');
            }
            value={...before,slot:typeof before.slot==='number' && /^[+-]?\d+$/.test(slot)?Number(slot):slot};
          }
          else if(el.hasAttribute('data-null-text')){
            const fallback=parent.fields[key]?.kind==='number'?parent.fields[key].value:'';
            value=el.value===''?null:A.coerce(el.value,fallback);
          }
          else if(el.hasAttribute('data-auto-expression') && typeof before==='number') {
            value=el.value.trim() && Number.isFinite(Number(el.value))?Number(el.value):el.value;
          } else value=A.coerce(el.value,before);
        }
        if(spellId&&(!/^\d+$/.test(el.value.trim())||!Number.isSafeInteger(value)||value<1))throw Error('Enter a positive whole number for the spell ID.');
        if(reset)A.remove(candidate,path);else A.assign(candidate,path,value);
      }
      const issues=A.validate(candidate);if(issues.errors.length)throw Error(issues.errors[0]);
      model=A.normalizeGrants(candidate);drafts.delete(p);if(!drafts.size)raw=A.stringify(model,Y);el.removeAttribute('aria-invalid');const err=document.getElementById(fieldId(path)+'-error');if(err)err.textContent='';
      if(spellId)document.getElementById(el.id+'-hint').textContent=spellDescription(W.info(model,path,shapeHint).value);
      const parent=W.info(model,path.slice(0,-1),shapeHint);
      const remove=el.closest('.pa-value')?.querySelector('[data-auto-remove-setting]');
      if(remove)remove.hidden=!A.own(parent.value,path.at(-1));
      const restoredChoice=el.hasAttribute('data-json') && W.fieldChoices(parent.role,path.at(-1));
      const checkModeChanged=parent.role==='effect:check' && ['dc','contestAbility'].includes(path.at(-1)) && (previous[path.at(-1)]!=null)!==(parent.value[path.at(-1)]!=null);
      if(restoredChoice || checkModeChanged) {
        const focused=document.activeElement===el, start=el.selectionStart, end=el.selectionEnd;
        renderInspector();
        const current=document.getElementById(fieldId(path));
        if(focused && current){
          current.focus({preventScroll:true});
          if(start!==null && current.setSelectionRange)current.setSelectionRange(start,end);
        }
      }
      message=spellId?'Spell ID updated.':'Setting updated.';
    }catch(e){drafts.set(p,{value:el.value,message:el.hasAttribute('data-json')?'Enter valid JSON. '+e.message:e.message,kind:el.hasAttribute('data-json')?'json':'value'});el.setAttribute('aria-invalid','true');message='Your unfinished edit is retained.';}
    $('#auto-yaml').value=raw;renderOutline();const title=$('#auto-inspector-title');if(title)title.textContent=W.describe(model,selection,shapeHint).title;save();status();
  }
  function setDisclosure(button, open, animate){
    const body=document.getElementById(button.getAttribute('aria-controls'));
    const previous=animations.get(body);
    const useMotion=animate && !matchMedia('(prefers-reduced-motion: reduce)').matches && body.animate;
    const start=useMotion && !body.hidden ? body.getBoundingClientRect().height : 0;
    if(previous){
      animations.delete(body);
      previous.animation.cancel();
      body.style.overflow='';
    }
    button.setAttribute('aria-expanded',String(open));
    if(!useMotion){
      body.hidden=!open;
      return;
    }
    body.hidden=false;
    const animation=body.animate([
      {height:start+'px',opacity:open?.5:1},
      {height:(open?body.scrollHeight:0)+'px',opacity:open?1:.5}
    ],{duration:200,easing:'ease-in-out'});
    body.style.overflow='hidden';
    animations.set(body,{animation});
    animation.onfinish=()=>{
      if(animations.get(body)?.animation!==animation)return;
      body.hidden=!open;
      body.style.overflow='';
      animations.delete(body);
    };
  }
  function syncDisclosures(source){
    for(const button of panel.querySelectorAll('[data-auto-collapse]')){
      const key=button.dataset.autoCollapse;
      if(!source || key===source.dataset.autoCollapse)
        setDisclosure(button,!collapsed.has(key),button===source);
    }
  }
  function toggleDisclosure(button){
    const key=button.dataset.autoCollapse;
    if(collapsed.has(key))collapsed.delete(key);
    else collapsed.add(key);
    syncDisclosures(button);
    save();
  }
  panel.addEventListener('click',ev=>{
    const summary=ev.target.closest('.pa-more > summary,.pa-help > summary');if(!summary||ev.target.closest('button'))return;
    ev.preventDefault();const section=summary.parentElement,body=summary.nextElementSibling,previous=animations.get(body),open=!(previous?previous.open:section.open),start=section.open?body.getBoundingClientRect().height:0;
    if(previous)previous.animation.cancel();section.open=true;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches||!body.animate){section.open=open;animations.delete(body);return;}
    const animation=body.animate([{height:start+'px',opacity:open?.5:1},{height:(open?body.scrollHeight:0)+'px',opacity:open?1:.5}],{duration:200,easing:'ease-in-out'});body.style.overflow='hidden';animations.set(body,{animation,open});animation.onfinish=()=>{section.open=open;body.style.overflow='';animations.delete(body);};
  });
  panel.addEventListener('toggle',ev=>{const el=ev.target;if(el.hasAttribute('data-auto-more')){if(el.open)moreOpen.add(el.dataset.autoMore);else moreOpen.delete(el.dataset.autoMore);}},true);
  document.addEventListener('click',interruptNavigation,{capture:true,signal});
  panel.addEventListener('input',interruptNavigation,true);
  panel.addEventListener('click',async ev=>{
    const b=ev.target.closest('button');if(!b||b.disabled)return;
    try{
      if(b.hasAttribute('data-auto-close')){closeDialog(b.closest('dialog'));return;}
      if(b.hasAttribute('data-auto-edit-expression')){openValueEditor(fieldFor(JSON.parse(b.dataset.autoEditExpression)),null,b);return;}
      if(b.hasAttribute('data-auto-tag-edit')){openValueEditor(fieldFor(JSON.parse(b.dataset.autoTagEdit)),Number(b.dataset.tagIndex),b);return;}
      if(b.hasAttribute('data-auto-tag-remove')){
        const field=fieldFor(JSON.parse(b.dataset.autoTagRemove));
        if(writeTag(field,Number(b.dataset.tagIndex),undefined))focusField(field.path);
        return;
      }
      if(b.hasAttribute('data-auto-select')){openSelection(b);return;}
      if(b.hasAttribute('data-auto-collapse')){toggleDisclosure(b);return;}
      if(b.hasAttribute('data-auto-expand')){
        collapsed=new Set(b.dataset.autoExpand==='all'?[]:W.entries(model,shapeHint).filter(e=>e.path.length).map(e=>W.key(e.path)));
        syncDisclosures();
        save();
        return;
      }
      if(b.hasAttribute('data-auto-view')){
        if(view==='yaml'&&b.dataset.autoView==='editor')acceptGrantDefaults();
        view=b.dataset.autoView;lastEdit='';
        if(view==='editor'&&structureStale)render();else status();
        save();return;
      }
      if(b.id==='auto-back'){navigateWithMotion('back',$('#auto-inspector-title'),returnToWorkflow);return;}
      if(b.id==='auto-open-new'){$('#auto-file-menu').open=false;openDialog($('#auto-new-dialog'),$('#auto-new-dialog input:checked'),fileTrigger);return;}
      if(b.id==='auto-open-examples'){
        fileMenu.open=false;previewExample(true);openDialog($('#auto-examples-dialog'),exampleSelect,fileTrigger);return;
      }
      if(b.id==='auto-load-example'){
        const {item,variant,record}=selectedExample();
        const report=source.inspect(record.source,Y,A,{canonicalize:true});
        if(!report.model)throw Error(sourceError(report));
        const sourceText=record.format==='json'?A.stringify(report.model,Y):report.text;
        const title=item.name+(variant?' · Level '+variant.level:'');
        replaceDocument(report.model,sourceText,W.kind(report.model),title+' loaded.',$('#auto-examples-dialog'));return;
      }
      if(b.id==='auto-import'){$('#auto-file-menu').open=false;$('#auto-file').click();return;}
      if(b.id==='auto-undo'||b.id==='auto-redo'){applyHistory(b.id==='auto-undo'?'undo':'redo');return;}
      if(b.id==='auto-source-find'){getEditor().find();return;}
      if(b.id==='auto-new'){
        const shape=$('#auto-shape').value,next=W.starter($('#auto-new-dialog input[name="auto-template"]:checked').value,shape);
        replaceDocument(next,A.stringify(next,Y),shape,'Starter ready. Select a step to customize it.',$('#auto-new-dialog'));return;
      }
      if(b.id==='auto-discard'||b.id==='auto-source-discard'){checkpoint();rawError='';drafts.clear();raw=A.stringify(model,Y);message='Unfinished edits discarded; last valid values restored.';render();save();return;}
      if(b.id==='auto-simplify'){simplifyYAML();return;}
      if(b.hasAttribute('data-auto-issue')){jumpIssue(Number(b.dataset.autoIssue));return;}
      if(b.id==='auto-copy'){await copyYAML();return;}
      if(b.hasAttribute('data-auto-indent')){shiftYaml(b.dataset.autoIndent);return;}
      if (b.hasAttribute('data-auto-copy-node')) { openTransfer('copy'); return; }
      if (b.hasAttribute('data-auto-move-node')) { openTransfer('move'); return; }
      if (b.hasAttribute('data-auto-grip')) { openTransfer('move',JSON.parse(b.dataset.autoGrip)); return; }
      if (b.id==='auto-transfer-outside') {
        const i=Number(b.value),branch=transferPicker.destinations[i],ownerIndex=transferPicker.source[branch.path.length];
        $('#auto-copy-node-search').value='';
        chooseDestination(i,ownerIndex+1);
        renderTransferOptions();
        transferSubmit.focus();
        return;
      }
      if(b.id==='auto-confirm-copy-node'){commitTransfer();return;}
      if(b.id==='auto-download'){
        if(locked())return;acceptGrantDefaults();const url=URL.createObjectURL(new Blob([raw],{type:'text/yaml'})),a=document.createElement('a');a.href=url;a.download='automation.yaml';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);$('#auto-file-menu').open=false;message='Downloaded automation.yaml.';status();return;
      }
      if(b.hasAttribute('data-auto-add')){const path=JSON.parse(b.dataset.autoAdd);openPicker('steps',path,W.info(model,path,shapeHint).value.length,model,'',b);return;}
      if(b.hasAttribute('data-auto-insert')){if(typeof selection.at(-1)==='number')openPicker('steps',selection.slice(0,-1),selection.at(-1)+(b.dataset.autoInsert==='after'?1:0),model,'',b);return;}
      if (b.hasAttribute('data-auto-start-branch')) {
        const path=JSON.parse(b.dataset.autoStartBranch);
        if (b.hasAttribute('data-auto-branch')) { openPicker('steps',path,0,model,'',b); return; }
        const prepared=A.clone(model);
        A.assign(prepared,path,[]);
        openPicker('steps',path,0,prepared,'',b); return;
      }
      if (b.hasAttribute('data-auto-passive')) { openPicker('settings',selection,undefined,model,'Passive bonuses',b);return; }
      if(b.hasAttribute('data-auto-settings')){openPicker('settings',JSON.parse(b.dataset.autoSettings),undefined,model,'',b);return;}
      if(b.hasAttribute('data-auto-find-spell')){openPicker('spell',JSON.parse(b.dataset.autoFindSpell),undefined,model,'',b);return;}
      if(b.hasAttribute('data-auto-pick')){
        const chosen=picker;if(!chosen)return;if(chosen.model!==model && chosen.mode!=='spell'){$('#auto-picker-results').textContent='The draft changed. Close this chooser and select the item again.';return;}let nextPath=null;
        if(chosen.mode==='spell'){
          const id=Number(b.dataset.autoPick), input=document.getElementById(fieldId(chosen.path));
          if(chosen.model!==model || !input?.hasAttribute('data-auto-spell-id')){
            $('#auto-picker-results').textContent='The draft changed. Close this chooser and open Find spell… again.';return;
          }
          if(!W.spellName(id))return;
          if(input.value!==String(id)||drafts.has(W.key(chosen.path))){
            lastEdit='';input.value=String(id);fieldInput(input);
          }
          closeDialog($('#auto-picker'),false);
          input.focus({preventScroll:true});
        }else if(chosen.mode==='steps'){
          const branch = W.branchInfo(chosen.prepared, chosen.path, shapeHint);
          if(change(()=>W.insert(chosen.prepared,chosen.path,chosen.index,b.dataset.autoPick,shapeHint),'Step added to '+branch.label+'.')){closeDialog($('#auto-picker'),false);focusInspector();const input=$('#auto-structure input:not([type="checkbox"]),#auto-structure textarea,#auto-structure select');input?.focus({preventScroll:true});}
        }else{
          const setting=W.settings(model,chosen.path,shapeHint,chosen.group)[Number(b.dataset.autoPick)];if(!setting)return;nextPath=setting.path;
          if(change(c=>{if(setting.group==='Passive bonuses'&&!A.object(W.info(c,chosen.path,shapeHint).value.effects))A.assign(c,setting.parent,{});A.assign(c,setting.path,A.clone(setting.def.value));return {model:c,selection:chosen.path};},setting.label+' added.')){moreOpen.add(W.key(chosen.path)+':More settings');closeDialog($('#auto-picker'),false);renderInspector();status();const input=document.getElementById(fieldId(nextPath));if(input){input.focus({preventScroll:true});input.scrollIntoView({block:'center'});}else focusInspector();}
        }return;
      }
      if (b.hasAttribute('data-auto-operation')) {
        const op=b.dataset.autoOperation;
        if (change(()=>W.itemOperation(model,selection,op,shapeHint),op==='delete'?'Step deleted.':'Step order updated.') && op!=='delete') {
          const next=$('[data-auto-operation="'+op+'"]:not(:disabled)') || $('[data-auto-operation]:not(:disabled)');
          next?.focus({preventScroll:true});
        }
        return;
      }
      if(b.hasAttribute('data-auto-remove-setting')){const path=JSON.parse(b.dataset.autoRemoveSetting);change(c=>{A.remove(c,path);return {model:c,selection};},W.label(path.at(-1))+' removed.');return;}
      if(b.hasAttribute('data-auto-custom')){
        const p=JSON.parse(b.dataset.autoCustom),name=$('[data-auto-custom-name]').value.trim(),text=$('[data-auto-custom-value]').value;
        try{const owner=W.info(model,p,shapeHint);if(!name||['__proto__','constructor','prototype'].includes(name))throw Error('Choose a nonempty property name.');if(A.own(owner.value,name))throw Error('This property already exists.');if(name==='meta'&&owner.fields.meta)throw Error('Use YAML to edit Before this step data.');const value=parseJSON(text);change(c=>{A.assign(c,[...p,name],value);return {model:c,selection};},'Additional property added.');}catch(e){$('#auto-custom-error').textContent=e.message;}return;
      }
    }catch(e){message=e.message;status();}
  });
  panel.addEventListener('input',ev=>{
    const el=ev.target;if(el.id==='auto-picker-search'){renderPicker();return;}
    if(el.id==='auto-copy-node-search'){renderTransferOptions();return;}
    if(el.id==='auto-yaml'){
      checkpoint('yaml');previousSourceSelection=null;
      indentStatus.textContent = indentHelp;
      updateYaml(el.value);
      return;
    }
    if(el.hasAttribute('data-auto-value')&&el.tagName!=='SELECT'&&el.type!=='checkbox')fieldInput(el);
  });
  panel.addEventListener('focusout',event=>{
    const field=event.target;
    if(field.hasAttribute('data-auto-list-default')&&!field.value)field.value=field.dataset.autoListDefault;
  });
  panel.addEventListener('change',ev=>{
    const el=ev.target;lastEdit='';
    if(el.name==='auto-copy-destination'){chooseDestination(Number(el.value));return;}
    if(el.id==='auto-copy-node-position'){previewPosition();return;}
    if(el.id==='auto-empty-kind'){shapeHint=el.value;render();save();return;}
    if(el.hasAttribute('data-auto-counter-source')){
      const path=JSON.parse(el.dataset.autoCounterSource),before=W.info(model,path,shapeHint).value;
      const next=el.value==='slot'?{slot:'1'}:'Counter';
      el.value=A.object(before)?'slot':'custom';
      if(change(c=>{A.assign(c,path,next);return {model:c,selection};},'Counter source updated.',false))focusField(path);
      return;
    }
    if(el.hasAttribute('data-auto-tag-add') || el.hasAttribute('data-auto-choice')) {
      const field=fieldFor(JSON.parse(el.dataset.autoValue)), value=el.value, spec=field.choice;
      el.value=spec.list?'':selectedChoice(field);
      if(locked() || el.disabled)return;
      if(value===customChoice){openValueEditor(field,null,el);return;}
      if(spec.list) {
        if(W.choiceName(spec,value) && writeTag(field,null,value))focusField(field.path);
      } else if(value==='' || W.choiceName(spec,value)) {
        let stored=value;
        if(value==='')stored=undefined;
        else if(spec.storage==='number' || spec.storage==='expression'&&typeof field.value==='number')stored=Number(value);
        if(stored!==field.value && writeChoice(field,stored))focusField(field.path);
      }
    }
    else if(el.hasAttribute('data-auto-value')&&(el.tagName==='SELECT'||el.type==='checkbox'))fieldInput(el);
    else if(el.hasAttribute('data-auto-target')){const path=JSON.parse(el.dataset.autoTarget);change(c=>{A.assign(c,path,el.value==='position'?1:el.value);return {model:c,selection};},'Target selection updated.');}
  });
  let pendingImport=0;
  $('#auto-file').addEventListener('change',async ev=>{
    const ticket=++pendingImport, initialModel=model,initialRaw=raw,initialDrafts=JSON.stringify([...drafts]), f=ev.target.files[0];
    ev.target.value='';
    if(!f)return;
    if(f.size>1000000){message='Choose YAML below 1 MB.';status();return;}
    try{const text=await f.text();
      if(ticket!==pendingImport)return;
      if(initialModel!==model || initialRaw!==raw || initialDrafts!==JSON.stringify([...drafts])){message='The draft changed while the file was opening. Select the file again to import it.';status();return;}
      checkpoint('',true);drafts.clear();const report=readSource(text,true);
      raw=report.text;rawError=sourceError(report);
      if(report.model){model=report.model;selection=[];shapeHint=W.kind(model);message=report.removed.length?'Automation imported. Empty grants omitted.':'Automation imported.';}
      else message='Imported YAML retained for repair.';
      view='yaml';lastEdit='';render();save();}catch(e){if(ticket!==pendingImport)return;message='Could not read the file: '+e.message;status();}ev.target.value='';
  });
  const surface=panel.parentElement;
  const resize=()=>{
    surface.classList.toggle('pp-mobile',surface.clientWidth<660);
    onResize(Math.ceil(surface.getBoundingClientRect().height)+2);
  };
  panel.addEventListener('keydown',event=>{
    if(event.key.toLowerCase()==='s'&&(event.ctrlKey||event.metaKey)){
      event.preventDefault();
      save();
      onSave();
    }
  });
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
  signal.addEventListener('abort',()=>{
    observer?.disconnect();
    interruptNavigation();
    resetCopy();
    clearTimeout(simplifyTimer);
    pendingImport++;
    editor?.destroy();
  },{once:true});
  render();
  observer?.observe(surface);
  resize();
}
