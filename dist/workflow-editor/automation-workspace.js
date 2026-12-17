/* Read-only descriptions and safe authoring operations for the automation workspace. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./automation-core.js'), require('./automation-spells.json').spells);
  else root.PrestiAutomationWorkspace=factory(root.PrestiAutomation, JSON.parse(document.getElementById('automation-spell-data').textContent).spells);
})(typeof globalThis!=='undefined'?globalThis:this,function(A,spells){
  'use strict';
  const types={
    target:{title:'Choose targets',category:'Targeting',description:'Choose who receives the steps inside this group.',example:'All chosen targets → attack or damage'},
    attack:{title:'Attack roll',category:'Rolls and outcomes',description:'Roll an attack, then follow the Hit or Miss branch.',example:'Attack bonus +6 → on hit, deal damage'},
    save:{title:'Saving throw',category:'Rolls and outcomes',description:'Ask each target for a saving throw.',example:'Dexterity save, DC 14'},
    damage:{title:'Deal damage',category:'Rolls and outcomes',description:'Roll damage against the current target.',example:'2d6[cold]'},
    temphp:{title:'Temporary HP',category:'Rolls and outcomes',description:'Give temporary hit points to the current target.',example:'1d6 + 3'},
    roll:{title:'Roll dice',category:'Rolls and outcomes',description:'Roll and name a value for later steps.',example:'Roll 2d6 and store as damageRoll'},
    check:{title:'Ability check',category:'Rolls and outcomes',description:'Resolve an ability check or contest.',example:'Athletics check, DC 15'},
    text:{title:'Display text',category:'Messages',description:'Show a message when this branch runs.',example:'The target is covered in frost.'},
    variable:{title:'Set variable',category:'Logic and resources',description:'Name an expression result for later steps.',example:'Set stacks to 1'},
    condition:{title:'Condition',category:'Logic and resources',description:'Run different steps when an expression is true or false.',example:'If stacks > 0 → True / False'},
    counter:{title:'Use counter',category:'Logic and resources',description:'Change a custom counter or spell slot.',example:'Use 1 charge'},
    spell:{title:'Cast spell',category:'Combat effects',description:'Run a referenced spell automation.',example:'Use a spell ID and casting level'},
    ieffect2:{title:'Apply initiative effect',category:'Combat effects',description:'Add combat bonuses, granted actions or buttons.',example:'Apply Chilled for 2 rounds'},
    ieffect:{title:'Legacy initiative effect',category:'Advanced',description:'Edit an older initiative-effect format.',example:'Preserves imported legacy effect text'},
    remove_ieffect:{title:'Remove initiative effect',category:'Combat effects',description:'Remove the effect owning this granted interaction.',example:'Remove this effect after use'}
  };
  const addableTypes = Object.keys(types).filter(type => type !== 'ieffect');
  const activationNames = Object.freeze({
    1:'Action',
    2:'No Action',
    3:'Bonus Action',
    4:'Reaction',
    6:'Minute',
    7:'Hour',
    8:'Special',
    9:'Legendary Action',
    10:'Mythic Action',
    11:'Lair Action',
  });
  const spellNames = new Map(spells);
  // Stable YAML keys from Avrae's dashboard and engine. Labels are presentation only.
  const abilities = {str:'Strength', dex:'Dexterity', con:'Constitution', int:'Intelligence', wis:'Wisdom', cha:'Charisma'};
  const skills = ['acrobatics','animalHandling','arcana','athletics','deception','history','initiative','insight',
    'intimidation','investigation','medicine','nature','perception','performance','persuasion','religion',
    'sleightOfHand','stealth','survival', ...Object.values(abilities).map(name => name.toLowerCase())];
  const skillNames = Object.fromEntries(skills.map(key => [key,
    key === 'sleightOfHand' ? 'Sleight of Hand' : key === 'animalHandling' ? 'Animal Handling' : key[0].toUpperCase()+key.slice(1)]));
  const damageTypes = ['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder'];
  const damageNames = Object.fromEntries(damageTypes.map(type => [type,type[0].toUpperCase()+type.slice(1)]));
  const rollAdvantage = {'-1':'Disadvantage','0':'Normal roll','1':'Advantage'};
  const attackAdvantage = {...rollAdvantage, '2':'Elven Accuracy'};
  const flags = {'0':'False','1':'True'};
  const scalar = (names, defaultLabel, storage='string') => ({names, defaultLabel, storage});
  const tags = (names, addLabel, custom=true) => ({names, addLabel, custom, list:true});
  const damageTags = tags(damageNames,'Add damage type…');
  const saveTags = tags({all:'All saves',...abilities},'Add save…');
  const checkTags = tags({all:'All checks',...skillNames},'Add check…');
  const skillTags = tags(skillNames,'Add ability or skill…',false);
  const attackChoice = scalar(attackAdvantage,'Normal roll','expression');
  const rollChoice = scalar(rollAdvantage,'Normal roll','number');
  const flagChoice = scalar(flags,'False','expression');
  const choicesByRole = {
    'effect:attack':{adv:attackChoice},
    'effect:save':{stat:scalar(abilities),adv:rollChoice},
    'effect:check':{ability:skillTags,contestAbility:skillTags,adv:rollChoice,
      contestTie:scalar({fail:'Caster wins',success:'Target wins',neither:'Run neither branch'},'Caster wins')},
    'effect:target':{sortBy:scalar({hp_asc:'Lowest HP first',hp_desc:'Highest HP first'},'Command target order')},
    'effect:condition':{errorBehaviour:scalar({'true':'Run the true branch','false':'Run the false branch',both:'Run both branches',neither:'Skip both branches',raise:'Stop with an error'},'Run the false branch')},
    'effect:counter':{errorBehaviour:scalar({warn:'Show a warning and continue',raise:'Stop with an error',ignore:'Continue silently'},'Show a warning and continue')},
    'effect:remove_ieffect':{removeParent:scalar({always:'Always remove the parent',if_no_children:'Remove if no children remain'},'Keep the parent')},
    button:{style:scalar({'1':'Primary · Blurple','2':'Secondary · Grey','3':'Success · Green','4':'Danger · Red'},'Primary · Blurple','expression')},
    passive:{attack_advantage:attackChoice,magical_damage:flagChoice,silvered_damage:flagChoice,
      resistances:damageTags,immunities:damageTags,vulnerabilities:damageTags,ignored_resistances:damageTags,
      save_adv:saveTags,save_dis:saveTags,check_adv:checkTags,check_dis:checkTags}
  };
  function fieldChoices(role,key) {
    const fields=Object.hasOwn(choicesByRole,role) && choicesByRole[role];
    return fields && Object.hasOwn(fields,key) ? fields[key] : undefined;
  }
  function choiceName(spec,value) {
    return (typeof value==='string' || typeof value==='number') && Object.hasOwn(spec.names,value)
      ? spec.names[value] : undefined;
  }
  // A check accepts either a skill string or a list. Preserve one-item lists on edit.
  function editTag(model,path,index,replacement) {
    const parent=info(model,path.slice(0,-1)), key=path.at(-1), spec=fieldChoices(parent.role,key);
    if (!spec?.list) throw Error('Choose a list of field values.');
    const previous=parent.value[key], values=Array.isArray(previous)?[...previous]:previous==null?[]:[previous];
    if (index!==null && (!Number.isInteger(index)||index<0||index>=values.length)) throw Error('This entry has changed.');
    if (replacement!==undefined && (typeof replacement!=='string'||!replacement.trim()||!spec.custom&&!choiceName(spec,replacement))) {
      throw Error(spec.custom?'Enter a value.':'Choose a listed ability or skill.');
    }
    if (index===null && replacement===undefined) throw Error('Choose a new entry.');
    if (index===null) values.push(replacement);
    else if(replacement===undefined) values.splice(index,1);
    else values[index]=replacement;
    if (!spec.custom && !values.length) {
      if((A.required[parent.role]||[]).includes(key)) throw Error('Keep at least one ability or skill.');
      return A.remove(model,path);
    }
    return A.assign(model,path,!spec.custom && !Array.isArray(previous) && values.length===1?values[0]:values);
  }
  const spellName = id => spellNames.get(id);
  const spellSearchText = text => text.toLowerCase().replace(/’/g, "'");
  function searchSpells(query) {
    const search = spellSearchText(query).trim();
    if (!search) return spells;
    if (/^\d+$/.test(search)) {
      const id = Number(search), name = spellName(id);
      return name ? [[id, name]] : [];
    }
    const terms = search.split(/\s+/);
    const matches = spells.filter(([id, name]) => {
      const text = spellSearchText(name);
      return terms.every(term => text.includes(term) || String(id) === term);
    });
    const startsWithSearch = ([, name]) => Number(spellSearchText(name).startsWith(terms[0]));
    return matches.sort((first, second) => startsWithSearch(second) - startsWithSearch(first));
  }
  const labels={_v:'Automation version',name:'Name',label:'Button label',automation:'Steps',target:'Targets',effects:'Steps',attackBonus:'Attack bonus',adv:'Advantage',hit:'On hit',miss:'On miss',fail:'On failure',success:'On success',stat:'Saving throw',dc:'DC',damage:'Damage',amount:'Amount',dice:'Dice',text:'Message',title:'Message title',value:'Value',condition:'Condition',counter:'Counter',ability:'Ability',contestAbility:'Contest ability',duration:'Duration',attacks:'Granted actions',buttons:'Buttons · on click',onTrue:'If true',onFalse:'If false',meta:'Before this step',proper:'Proper name',verb:'Verb',phrase:'Flavor text',thumb:'Thumbnail URL',criton:'Critical threshold',extra_crit_damage:'Extra critical damage',activation_type:'Action type',list_display_override:'List description',sortBy:'Target order',higher:'Higher-level scaling',cantripScale:'Scale with cantrip level',fixedValue:'Use fixed value',overheal:'Allow overhealing',displayName:'Display name',onError:'Value on error',errorBehaviour:'On error',level:'Spell level',castingMod:'Casting modifier',parent:'Parent effect',conc:'Requires concentration',end:'Tick at end of turn',tick_on_caster:'Tick on caster turn',target_self:'Apply to self',hidden:'Hidden',desc:'Description',stacking:'Allow stacking',save_as:'Save effect reference as',defaultDC:'Default DC',defaultAttackBonus:'Default attack bonus',defaultCastingMod:'Default casting modifier',style:'Button style',removeParent:'Remove parent effect',contestTie:'On tied contest'};
  Object.assign(labels,{attack_advantage:'Attack advantage',magical_damage:'Magical damage',silvered_damage:'Silvered damage',
    save_adv:'Saving throw advantage',save_dis:'Saving throw disadvantage',check_adv:'Ability check advantage',
    check_dis:'Ability check disadvantage',ignored_resistances:'Ignored resistances'});
  const hints={
    name:'A short name you can recognize in Avrae.',label:'The text players see on the button.',
    target:'Choose which command targets receive the steps in this group.',
    attackBonus:'Leave this setting absent to use the normal attack bonus. Example: 6 or an Avrae expression.',
    dc:'The saving throw or check difficulty. Example: 14 or an Avrae expression.',
    damage:'Dice and damage types. Example: 2d6[cold] or 1d8 + 3[slashing].',
    amount:'A number, dice or expression. Example: 1d6 + 3.',dice:'Dice to roll. Example: 2d6 or 1d20 + 4.',
    condition:'An Avrae expression that chooses the True or False branch.',
    value:'A value or Avrae expression. It is evaluated by Avrae when the action runs.',
    text:'Text shown when this step runs. Avrae placeholders are preserved.',
    counter:'The counter name, spell-slot reference or imported counter object.',
    duration:'Duration in rounds or an Avrae expression. Example: 2.',
    _v:'The automation schema version. Existing values are preserved.',
    higher:'A JSON object mapping casting levels to additional dice.',
    effects:'Passive combat bonuses; these are separate from steps run immediately.',
    ability:'An ability/skill name or an imported list of choices.',
    defaultDC:'Used by this granted interaction when no other DC is provided.'
  };
  const structuralKinds=new Set(['effects','actions','attacks','buttons']);
  const grantKeys = ['attacks', 'buttons'];
  const branchLabels = {
    actions: ['Actions', 'Add action'],
    automation: ['Steps', 'Add top-level step'],
    effects: ['For these targets', 'Add step for these targets'],
    hit: ['On hit', 'Add step on hit'],
    miss: ['On miss', 'Add step on miss'],
    fail: ['On failure', 'Add step on failure'],
    success: ['On success', 'Add step on success'],
    onTrue: ['If true', 'Add step if true'],
    onFalse: ['If false', 'Add step if false'],
    meta: ['Before this step', null],
    attacks: ['Granted actions', 'Add granted action'],
    buttons: ['Buttons · on click', 'Add button'],
  };
  const common=new Set(['name','activation_type','label','target','attackBonus','stat','dc','damage','amount','dice','text','title','value','condition','counter','ability','contestAbility','duration','id','level']);
  const commonFields={
    action:['name','activation_type','verb','phrase','thumb','list_display_override'],
    attackInteraction:['defaultDC','defaultAttackBonus','defaultCastingMod'],
    button:['label','verb','style','defaultDC','defaultAttackBonus','defaultCastingMod'],
    'effect:target':['target','sortBy'], 'effect:attack':['attackBonus','adv'], 'effect:save':['stat','dc','adv'],
    'effect:damage':['damage','fixedValue','cantripScale'], 'effect:temphp':['amount','cantripScale'],
    'effect:roll':['dice','name','displayName','hidden'], 'effect:text':['text','title'],
    'effect:variable':['name','value','onError'], 'effect:condition':['condition','errorBehaviour'],
    'effect:counter':['counter','amount','allowOverflow','errorBehaviour'],
    'effect:spell':['id','level','dc','attackBonus','castingMod'],
    'effect:check':['ability','dc','contestAbility','adv'],
    'effect:ieffect':['name','duration','effects','desc'],
    'effect:ieffect2':['name','duration','desc','conc','end','tick_on_caster'],
    'effect:remove_ieffect':['removeParent']
  };
  const intFields={
    'effect:attack':['attackBonus','adv'], 'effect:save':['dc'], 'effect:check':['dc'],
    'effect:variable':['value','onError'], 'effect:condition':['condition'], 'effect:counter':['amount'],
    'effect:spell':['dc','attackBonus','castingMod'], 'effect:ieffect':['duration'], 'effect:ieffect2':['duration'],
    attackInteraction:['defaultDC','defaultAttackBonus','defaultCastingMod'],
    button:['style','defaultDC','defaultAttackBonus','defaultCastingMod'],
    passive:['attack_advantage','magical_damage','silvered_damage','ac_value','ac_bonus','max_hp_value','max_hp_bonus','dc_bonus']
  };
  const annotatedFields={
    action:['list_display_override'], button:['label','verb'], 'effect:damage':['damage'],
    'effect:temphp':['amount'], 'effect:roll':['dice'], 'effect:text':['text'],
    'effect:ieffect':['effects','desc'], 'effect:ieffect2':['name','desc'],
    passive:['to_hit_bonus','damage_bonus','save_bonus','check_bonus']
  };
  function fieldType(role,key,value) {
    if (intFields[role]?.includes(key)) return 'IntExpression';
    if (annotatedFields[role]?.includes(key) && !(role==='effect:text' && A.object(value))) return 'AnnotatedString';
    if (role==='passive' && A.schema.passive[key]?.kind==='strings') return 'List of AnnotatedString';
    if (role==='effect:variable' && key==='higher') return 'Map of IntExpression';
    if (role==='effect:counter' && key==='counter' && A.object(value) && A.own(value,'slot')) return 'slot: IntExpression';
    return '';
  }
  function visibleKeys(role,obj) {
    const names=commonFields[role] || [];
    return role==='effect:check' && obj.contestAbility!=null ? [...names,'contestTie'] : names;
  }
  function emptyGrant(data, key) {
    if (data.role !== 'effect:ieffect2' || !grantKeys.includes(key)) return false;
    const value = data.value[key];
    return value == null || (Array.isArray(value) && value.length === 0);
  }
  function extraBranches(data) {
    if (data.role==='effect:ieffect2') return grantKeys.filter(key => emptyGrant(data, key));
    if (data.role==='effect:check' && (data.value.dc!=null || data.value.contestAbility!=null)) {
      return ['success','fail'].filter(k=>!Array.isArray(data.value[k]));
    }
    return [];
  }
  const key=p=>JSON.stringify(p),same=(a,b)=>key(a)===key(b),prefix=(a,b)=>a.length<=b.length&&a.every((v,i)=>v===b[i]);
  const label=k=>labels[k]||String(k).replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
  function kind(model,hint=''){const r=A.rootRole(model);return Array.isArray(model)&&!model.length&&hint==='actions'?'actions':r;}
  function info(model,path=[],hint=''){const r=A.info(model,path);if(!path.length)r.role=kind(model,hint);return r;}
  function shorten(v,length=70){let s=typeof v==='string'?v:JSON.stringify(v);s=String(s??'').replace(/\s+/g,' ').trim();return s.length>length?s.slice(0,length-1)+'…':s;}
  const targetName=v=>({all:'All chosen targets',each:'All chosen targets',self:'Self',parent:'Parent effect target',children:'Child effect targets'})[v]||(typeof v==='number'?'Target position '+v:String(v));
  function branchInfo(model, path, hint = '') {
    const last = path.at(-1);
    if (grantKeys.includes(last)) {
      const owner = info(model, path.slice(0, -1), hint);
      if (emptyGrant(owner, last)) {
        const [label, addLabel] = branchLabels[last];
        return {path, role:last, context:owner.context, label, addLabel, count:0, emptyGrant:true};
      }
    }
    const {role, context, value} = info(model, path, hint);
    if (!structuralKinds.has(role) || !Array.isArray(value)) throw Error('Choose an automation branch.');
    const key = path.at(-1) ?? (role === 'actions' ? 'actions' : 'automation');
    let labels = branchLabels[key];
    if (path.at(-1) === 'automation') {
      const parent = path.slice(0, -1);
      if (path.at(-2) === 'attack') labels = ['When this action is used', 'Add step to granted action'];
      else if (info(model, parent, hint).role === 'button') labels = ['On click', 'Add step on click'];
    }
    const [label, addLabel] = labels;
    return {path, role, context, label, addLabel, count:value.length};
  }
  function describe(model,path=[],hint=''){
    const {value:v,role,context}=info(model,path,hint);let title,summary,icon='•';
    if(Array.isArray(v)){
      title = path.length
        ? (structuralKinds.has(role) ? branchInfo(model, path, hint).label : label(path.at(-1)))
        : (role === 'actions' ? 'Action list' : 'Automation');
      summary = v.length+' '+(role==='actions'?'actions':'steps');
    }
    else if(role==='action'){title=v.name||'Unnamed action';summary=(v.automation?.length||0)+' steps';icon='A';}
    else if(role==='attackInteraction'){title=v.attack?.name||'Granted action';summary='Granted action · runs when used';icon='A';}
    else if(role==='button'){title=v.label||'Unnamed button';summary='Button callback · runs on click';icon='↳';}
    else if(role.startsWith('effect:')){
      const t=v?.type;title=types[t]?.title||'Unknown step: '+t;icon=({target:'◎',attack:'↗',save:'◇',damage:'−',condition:'?',ieffect2:'✧',text:'T'})[t]||'•';
      summary=t==='target'?targetName(v.target):t==='attack'?(v.attackBonus!=null?'Bonus '+v.attackBonus:'Normal attack bonus'):t==='save'?label(({str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'})[v.stat]||v.stat)+(v.dc!=null?' · DC '+v.dc:' · normal DC'):t==='damage'?v.damage:t==='temphp'?v.amount+' temporary HP':t==='roll'?v.dice+' → '+v.name:t==='variable'?v.name+' = '+v.value:t==='condition'?v.condition:t==='text'?v.text:t==='counter'?shorten(v.counter)+' · '+v.amount:t==='check'?[v.ability].flat().map(skill=>choiceName(skillTags,skill)??skill).join(' or ')+(v.dc!=null?' · DC '+v.dc:''):t==='spell'?(spellName(v.id)||(v.id?'Spell '+v.id:'Choose a spell'))+(v.level?' · level '+v.level:''):t==='ieffect2'||t==='ieffect'?v.name+(v.duration!=null?' · '+v.duration+' rounds':''):t==='remove_ieffect'?'Remove the owning effect':'Imported data is preserved';
      if (['attack','save','check'].includes(t) && v.adv!=null) {
        summary+=' · '+(choiceName(fieldChoices(role,'adv'),v.adv) ?? String(v.adv));
      }
    }else{title=label(path.at(-1)||'Settings');summary='Additional settings';}
    return {path,title,summary:shorten(summary),icon,role,context,description:types[v?.type]?.description||(role==='button'?'Runs only when this button is pressed.':role==='attackInteraction'?'This action has its own targeting context when used.':role==='action'?'Name the action, then build its steps in the workflow.':'Select a step to edit its settings.')};
  }
  function branches(model,path=[],hint=''){
    if (path.includes('meta')) return [];
    const d=info(model,path,hint),v=d.value;
    if(Array.isArray(v)&&structuralKinds.has(d.role))return [branchInfo(model, path, hint)];
    if(!A.object(v))return [];
    if(d.role==='attackInteraction')return [branchInfo(model, [...path, 'attack', 'automation'], hint)];
    const out=[];
    for (const [key, definition] of Object.entries(d.fields)) {
      if (key !== 'meta' && structuralKinds.has(definition.kind) && Array.isArray(v[key]) && !emptyGrant(d, key)) {
        out.push(branchInfo(model, [...path, key], hint));
      }
    }
    return out;
  }
  function entries(model,hint=''){
    const result=[],seen=new Set();
    function visit(path,parent=null){if(seen.has(key(path)))return;seen.add(key(path));const d=describe(model,path,hint);result.push({...d,parent});for(const branch of branches(model,path,hint)){const arr=info(model,branch.path,hint).value;arr.forEach((_,i)=>visit([...branch.path,i],path));}}
    visit([]);return result;
  }
  function safeSelection(model,path=[],hint=''){
    let p=Array.isArray(path)?[...path]:[];
    const imported = p.indexOf('meta');
    if (imported !== -1) p = p.slice(0, imported);
    for(;;){try{const v=info(model,p,hint).value;if(v&&typeof v==='object')return p;}catch{}if(!p.length)return [];p.pop();}
  }
  function owner(model,path=[],hint=''){return entries(model,hint).filter(e=>prefix(e.path,path)).sort((a,b)=>b.path.length-a.path.length)[0]?.path||[];}
  function trail(model,path=[],hint=''){
    const out=[{path:[],label:describe(model,[],hint).title}];
    for (let i = 1; i <= path.length; i++) {
      const part = path.slice(0, i);
      const {role, value} = info(model, part, hint);
      if (role === 'action' && part.at(-1) === 'attack') continue;
      if (Array.isArray(value) && structuralKinds.has(role)) {
        out.push({path:part, label:branchInfo(model, part, hint).label});
      } else if ((A.object(value) && ['action','button','attackInteraction'].includes(role)) || role.startsWith('effect:')) {
        out.push({path:part, label:describe(model, part, hint).title});
      }
    }
    return out;
  }
  function fields(model,path=[],hint=''){
    const d=info(model,path,hint),out=[];
    if(!A.object(d.value))return out;
    function collect(obj,p,role,group){const schema=A.schema[role]||{};if(role==='attackInteraction')collect(obj.attack,[...p,'attack'],'action','');
      const shown=visibleKeys(role,obj);
      const values=[...shown.map(k=>[k,obj[k]]),...Object.entries(obj).filter(([k])=>!shown.includes(k))];
      for(const [k,v]of values){
      const def=schema[k];if(k==='type'||structuralKinds.has(def?.kind)&&(v!==null || grantKeys.includes(def.kind)))continue;
      if(role==='attackInteraction'&&k==='attack')continue;
      if(def?.kind==='passive'&&A.object(v)){for(const [pk,pv]of Object.entries(v))out.push(descriptor([...p,k,pk],pk,pv,A.schema.passive[pk],'passive','Passive bonuses'));continue;}
      out.push(descriptor([...p,k],k,v,def,role,group));
    }}
    function descriptor(p,k,v,def,role,group){
      const choice=fieldChoices(role,k);
      const choiceHint=choice?.list && !choice.custom ? 'Avrae uses the highest applicable skill modifier.' : '';
      return {choice,role,present:v!==undefined,typeHint:fieldType(role,k,v),path:p,key:k,value:v,def,kind:def?.kind||typeof v,label:def?.kind==='passive'?'Passive bonuses':role==='effect:ieffect'&&k==='effects'?'Effect arguments':role==='effect:spell'&&k==='id'?'Spell ID':label(k),hint:choiceHint || (choice ? '' : hints[k]||(def?.kind==='expression'?'A number or an Avrae expression.':v&&typeof v==='object'?'Edit this value as JSON; its structure and scalar types are preserved.':'')),required:(A.required[role]||[]).includes(k),group:group||((visibleKeys(role,{}).includes(k)||common.has(k)||k==='contestTie')?'Essentials':def?'More settings':'Additional data'),known:!!def};}
    collect(d.value,path,d.role,'');return out;
  }
  function settings(model,path=[],hint='',group=''){
    const d=info(model,path,hint);if(!A.object(d.value))return [];
    const out=[];const collect=(p,obj,role,group='')=>{for(const [k,def]of Object.entries(A.schema[role]||{}))if(k!=='meta'&&!visibleKeys(role,obj).includes(k)&&!extraBranches({role,value:obj}).includes(k)&&!(role==='effect:ieffect2' && k==='effects')&&!(role==='effect:check' && ['contestTie','success','fail'].includes(k))&&!A.own(obj,k))out.push({path:[...p,k],parent:p,key:k,label:def.kind==='passive'?'Passive bonuses':role==='effect:ieffect'&&k==='effects'?'Effect arguments':label(k),hint:hints[k]||(structuralKinds.has(def.kind)?'Add a '+label(k).toLowerCase()+' branch.':'Optional '+label(k).toLowerCase()+'.'),def,group});};
    if (group === 'Passive bonuses') {
      if (d.role === 'effect:ieffect2') collect([...path,'effects'], d.value.effects || {}, 'passive', group);
    } else {
      collect(path, d.value, d.role);
      if (d.role === 'attackInteraction') collect([...path,'attack'], d.value.attack, 'action', 'Action');
    }
    return out;
  }
  function reason(type,context){if(A.allowedTypes(context).includes(type))return '';if(type==='target')return 'Already inside a Choose targets step.';if(type==='remove_ieffect')return 'Available inside a granted action or button.';if(type==='spell')return 'Available at the start of an action context.';return 'Add inside a Choose targets step.';}
  function starter(template='blank',shape='action'){
    const target=A.newEffect('target');
    if(template==='attack'){target.effects=[{type:'attack',hit:[{type:'damage',damage:'1d8 + 3[slashing]'}],miss:[]}];}
    if(template==='save'){target.effects=[{type:'save',stat:'dex',dc:'14',fail:[{type:'damage',damage:'2d6[cold]'}],success:[]}];}
    const action={_v:2,name:template==='attack'?'Weapon attack':template==='save'?'Frost burst':'New action',automation:[target]};
    return shape==='actions'?[action]:shape==='effects'?action.automation:action;
  }
  function insert(model,path,index,type,hint=''){
    if (path.includes('meta')) throw Error('Edit imported Before this step data in YAML.');
    const next=A.clone(model), d=branchInfo(next,path,hint);
    if (d.emptyGrant) A.assign(next, path, []);
    const arr=info(next,path,hint).value;
    if(!Number.isInteger(index)||index<0||index>arr.length)throw Error('Choose a position in this sequence.');
    let value;
    if(d.role==='effects'){
      if (!addableTypes.includes(type)) throw Error('Choose a supported step. Use Apply initiative effect for new initiative effects.');
      const why=reason(type,d.context);if(why)throw Error(why);value=A.newEffect(type,d.context);
    }
    else if(d.role==='actions')value=starter();
    else if(d.role==='attacks')value={attack:starter()};
    else value={label:'New button',automation:[]};
    arr.splice(index,0,value);return {model:next,selection:[...path,index]};
  }
  function itemOperation(model,path,operation,hint=''){
    if(!path.length||typeof path.at(-1)!=='number')throw Error('Select a step in a sequence.');
    const parent=path.slice(0,-1),i=path.at(-1);
    if(operation==='duplicate')return transferNode(model,path,parent,i+1,'copy',hint);
    const next=A.clone(model),array=info(next,parent,hint).value;
    if(!Array.isArray(array)||i<0||i>=array.length)throw Error('This step no longer exists.');
    if (operation==='delete') {
      array.splice(i,1);
      const cleaned = A.normalizeGrants(next);
      const selected = array.length ? [...parent,Math.min(i,array.length-1)] : parent;
      return {model:cleaned, selection:safeSelection(cleaned, selected, hint)};
    }
    const to=i+(operation==='up'?-1:operation==='down'?1:0);if(to===i||to<0||to>=array.length)throw Error('That move is outside this sequence.');
    array.splice(to,0,array.splice(i,1)[0]);return {model:next,selection:[...parent,to]};
  }
  function transferSource(model, path, hint) {
    if (path.includes('meta')) throw Error('Edit imported Before this step data in YAML.');
    if (typeof path.at(-1) !== 'number') throw Error('Select a step or action to transfer.');
    const parent = info(model, path.slice(0, -1), hint);
    if (!structuralKinds.has(parent.role) || !Array.isArray(parent.value)) {
      throw Error('Select an item from the workflow to transfer.');
    }
    return {role:parent.role, node:info(model, path, hint).value};
  }
  function placementIssue(node, sequence, context) {
    if (sequence === 'attacks') {
      return placementIssue(node.attack, 'actions', A.childContext('attackInteraction', 'attack', node, context));
    }
    let role = sequence === 'actions' ? 'action' : 'button';
    if (sequence === 'effects') {
      role = 'effect:'+node.type;
      if (A.TYPES.includes(node.type)) {
        const issue = reason(node.type, context);
        if (issue) return types[node.type].title+' — '+issue;
      }
      if (node.type === 'target') {
        const target = typeof node.target === 'number' ? 'position' : node.target;
        if (!A.targetChoices(context).includes(target)) {
          return targetName(node.target)+' is unavailable in this branch.';
        }
      }
    }
    for (const [property, definition] of Object.entries(A.schema[role] || {})) {
      if (!structuralKinds.has(definition.kind) || !Array.isArray(node[property])) continue;
      const nextContext = A.childContext(role, property, node, context);
      for (const child of node[property]) {
        const issue = placementIssue(child, definition.kind, nextContext);
        if (issue) return issue;
      }
    }
    return '';
  }
  const insideSource = 'This branch is inside the item being transferred.';
  const unchangedPosition = 'The item is already at this position.';
  function transferDestinations(model, path, mode, hint = '') {
    const source = transferSource(model, path, hint);
    const parent = path.slice(0, -1);
    const issuesByContext = new Map();
    return entries(model, hint).flatMap(entry => {
      const destinations = branches(model, entry.path, hint);
      if (entry.role === 'effect:ieffect2' && grantKeys.includes(source.role)) {
        const grant = branchInfo(model, [...entry.path, source.role], hint);
        if (grant.emptyGrant) destinations.push(grant);
      }
      return destinations;
    })
      .filter(branch => branch.role === source.role)
      .map(branch => {
        if (prefix(path, branch.path)) return {...branch, reason:insideSource};
        if (mode === 'move' && same(parent, branch.path) && info(model, parent, hint).value.length === 1) {
          return {...branch, reason:'The item is already the only one in this branch.'};
        }
        const scope = JSON.stringify(branch.context);
        if (!issuesByContext.has(scope)) issuesByContext.set(scope, placementIssue(source.node, source.role, branch.context));
        return {...branch, reason:issuesByContext.get(scope)};
      });
  }
  function transferNode(model, path, destination, gap, mode, hint = '') {
    if (!['copy','move'].includes(mode)) throw Error('Choose Copy or Move.');
    if (destination.includes('meta')) throw Error('Edit imported Before this step data in YAML.');
    const source = transferSource(model, path, hint);
    const target = branchInfo(model, destination, hint);
    if (target.role !== source.role) throw Error('Choose a branch that accepts this item.');
    if (prefix(path, destination)) throw Error(insideSource);
    if (!Number.isInteger(gap) || gap < 0 || gap > target.count) throw Error('Choose a position in the branch.');
    const issue = placementIssue(source.node, source.role, target.context);
    if (issue) throw Error(issue);
    const parent = path.slice(0, -1), from = path.at(-1);
    const sameList = same(parent, destination);
    if (mode === 'move' && sameList && (gap === from || gap === from + 1)) throw Error(unchangedPosition);
    const next = A.clone(model);
    // Capture the destination list before removing a source that may precede its owner.
    if (target.emptyGrant) A.assign(next, destination, []);
    const list = info(next, destination, hint).value;
    const finalPath = [...destination];
    let index = gap;
    let item;
    if (mode === 'move') {
      [item] = info(next, parent, hint).value.splice(from, 1);
      if (sameList && from < gap) index--;
      if (prefix(parent, destination) && destination[parent.length] > from) finalPath[parent.length]--;
    } else item = A.clone(source.node);
    list.splice(index, 0, item);
    return {model:A.normalizeGrants(next), selection:[...finalPath, index]};
  }
  const copyDestinations = (model, path, hint) => transferDestinations(model, path, 'copy', hint);
  const copyNode = (model, path, destination, gap, hint) => transferNode(model, path, destination, gap, 'copy', hint);
  const leadingSpaces = line => /^ */.exec(line)[0].length;
  function shiftYamlIndent(text, start, end, direction) {
    const hasSelection = start !== end;
    const from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    // A range ending at the start of a line only covers the preceding lines.
    const last = hasSelection && text[end - 1] === '\n' ? end - 1 : end;
    const newline = text.indexOf('\n', last);
    const to = newline === -1 ? text.length : newline;
    const block = text.slice(from, to);
    const lines = block.split('\n');
    let amount = 2;
    if (direction === 'outdent') {
      const content = lines.filter(line => line.trim().length);
      for (const line of content.length ? content : lines) amount = Math.min(amount, leadingSpaces(line));
      if (!amount) return null;
    }
    const shifted = lines.map(line => {
      if (direction === 'outdent') return line.slice(Math.min(amount, leadingSpaces(line)));
      return line || !hasSelection ? '  '+line : line;
    }).join('\n');
    if (shifted === block) return null;
    if (hasSelection) return {from, to, text:shifted, start:from, end:from + shifted.length};
    const caret = from + Math.max(0, start - from + (direction === 'outdent' ? -amount : amount));
    return {from, to, text:shifted, start:caret, end:caret};
  }
  return {types,addableTypes,activationNames,spellName,searchSpells,fieldChoices,choiceName,editTag,label,hints,key,same,prefix,kind,info,describe,branchInfo,branches,entries,safeSelection,owner,trail,fields,settings,extraBranches,fieldType,reason,starter,insert,itemOperation,transferDestinations,transferNode,copyDestinations,copyNode,shiftYamlIndent,shorten,targetName,structuralKinds};
});
