/* Presti automation model. Independently implemented from Avrae's published schema. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PrestiAutomation=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k), object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),clone=v=>JSON.parse(JSON.stringify(v));
const f=(kind,value,choices)=>({kind,value,choices});
const text=v=>f('string',v??''),expr=v=>f('expression',v??''),bool=()=>f('boolean',false),effects=()=>f('effects',[]),strings=()=>f('strings',[]);
const schema={
 action:{name:text('New action'),_v:f('number',2),automation:effects(),proper:bool(),verb:text(),phrase:text(),thumb:text(),criton:expr(),extra_crit_damage:expr(),activation_type:f('number',0),list_display_override:text()},
 attackInteraction:{attack:f('action',{_v:2,name:'New action',automation:[]}),defaultDC:expr(),defaultAttackBonus:expr(),defaultCastingMod:expr()},
 button:{label:text('New button'),automation:effects(),verb:text(),style:expr('1'),defaultDC:expr(),defaultAttackBonus:expr(),defaultCastingMod:expr()},
 passive:{},
 'effect:target':{target:f('target','all'),effects:effects(),sortBy:f('string','hp_asc',['hp_asc','hp_desc'])},
 'effect:attack':{attackBonus:expr(),adv:expr(),hit:effects(),miss:effects()},
 'effect:save':{stat:f('string','dex',['str','dex','con','int','wis','cha']),dc:expr(),adv:expr(),fail:effects(),success:effects()},
 'effect:damage':{damage:text('1d6'),overheal:bool(),higher:f('object',{}),cantripScale:bool(),fixedValue:bool()},
 'effect:temphp':{amount:text('1d6'),higher:f('object',{}),cantripScale:bool()},
 'effect:roll':{dice:text('1d20'),name:text('roll'),higher:f('object',{}),cantripScale:bool(),hidden:bool(),displayName:text(),fixedValue:bool()},
 'effect:text':{text:text(),title:text()},
 'effect:variable':{name:text('value'),value:expr('0'),higher:f('object',{}),onError:expr()},
 'effect:condition':{condition:expr('True'),onTrue:effects(),onFalse:effects(),errorBehaviour:f('string','false',['true','false','both','neither','raise'])},
 'effect:counter':{counter:f('union','Counter'),amount:expr('1'),allowOverflow:bool(),errorBehaviour:f('string','warn',['warn','raise','ignore']),fixedValue:bool()},
 'effect:spell':{id:f('number',0),level:f('number',1),dc:expr(),attackBonus:expr(),castingMod:expr(),parent:text()},
 'effect:check':{ability:f('union','athletics'),contestAbility:f('union','athletics'),dc:expr(),contestTie:f('string','neither',['fail','success','neither']),adv:expr(),success:effects(),fail:effects()},
 'effect:ieffect':{name:text('Effect'),duration:expr('1'),effects:text(),end:bool(),conc:bool(),desc:text(),stacking:bool(),save_as:text(),parent:text(),hidden:bool()},
 'effect:ieffect2':{name:text('Effect'),duration:expr('1'),effects:f('passive',{}),attacks:f('attacks',[]),buttons:f('buttons',[]),end:bool(),conc:bool(),desc:text(),stacking:bool(),save_as:text(),parent:text(),target_self:bool(),tick_on_caster:bool(),hidden:bool()},
 'effect:remove_ieffect':{removeParent:f('string','if_no_children',['always','if_no_children'])}
};
for(const k of ['attack_advantage','to_hit_bonus','damage_bonus','magical_damage','silvered_damage','ac_value','ac_bonus','max_hp_value','max_hp_bonus','save_bonus','check_bonus','dc_bonus'])schema.passive[k]=expr();
for(const [key,value] of Object.entries({attack_advantage:'0',magical_damage:'1',silvered_damage:'1'}))schema.passive[key]=expr(value);
for(const k of ['resistances','immunities','vulnerabilities','ignored_resistances','save_adv','save_dis','check_adv','check_dis'])schema.passive[k]=strings();
for(const [role,fields]of Object.entries(schema))if(role.startsWith('effect:'))fields.meta=effects();

// Verified Avrae fallback values, from automation/effects and sheet/attack.py at
// 46f54842. Editor seeds are separate. An absent spell level, for example, uses
// the spell's base level and does not mean level 1.
const interactionDefaults = {defaultDC:[null], defaultAttackBonus:[null], defaultCastingMod:[null]};
const initiativeDefaults = {
  end:[false], conc:[false], desc:[null,''], stacking:[false],
  save_as:[null], parent:[null], hidden:[false]
};
const runtimeDefaults = {
  action: {
    proper:[false], verb:[null,''], criton:[null], phrase:[null], thumb:[null],
    extra_crit_damage:[null], activation_type:[null], list_display_override:[null,'']
  },
  attackInteraction: interactionDefaults,
  button: {...interactionDefaults, verb:[null], style:[null,1,'1']},
  'effect:target': {sortBy:[null,'']},
  'effect:attack': {attackBonus:[null], adv:[null,0,'0']},
  'effect:save': {dc:[null], adv:[null,0]},
  'effect:damage': {overheal:[false], higher:[null,{}], cantripScale:[null,false], fixedValue:[null,false]},
  'effect:temphp': {higher:[null,{}], cantripScale:[null,false]},
  'effect:roll': {hidden:[false], higher:[null,{}], cantripScale:[null,false], displayName:[null,''], fixedValue:[null,false]},
  'effect:text': {title:[null,'','Effect']},
  'effect:variable': {onError:[null], higher:[null,{}]},
  'effect:condition': {errorBehaviour:['false']},
  'effect:counter': {allowOverflow:[false], errorBehaviour:['warn'], fixedValue:[null,false]},
  'effect:spell': {level:[null], dc:[null], attackBonus:[null], castingMod:[null], parent:[null]},
  'effect:check': {contestAbility:[null], dc:[null], contestTie:[null,'fail'], adv:[null,0], success:[null,[]], fail:[null,[]]},
  'effect:ieffect': initiativeDefaults,
  'effect:ieffect2': {
    ...initiativeDefaults, duration:[null], effects:[null], attacks:[null,[]], buttons:[null,[]],
    target_self:[false], tick_on_caster:[false]
  },
  'effect:remove_ieffect': {removeParent:[null]},
  passive: Object.fromEntries(Object.entries(schema.passive).map(([key,field])=>[
    key, field.kind==='strings' ? [null,[]] : [null]
  ]))
};
for(const [role,fields] of Object.entries(runtimeDefaults)) {
  for(const [key,defaults] of Object.entries(fields)) {
    if(defaults.includes(null)) schema[role][key].nullable=true;
  }
  if(role.startsWith('effect:')) schema[role].meta.nullable=true;
}
const TYPES=Object.keys(schema).filter(k=>k.startsWith('effect:')).map(k=>k.slice(7));
const required={action:['name','automation'],attackInteraction:['attack'],button:['label','automation'],'effect:target':['target','effects'],'effect:attack':['hit','miss'],'effect:save':['stat','fail','success'],'effect:damage':['damage'],'effect:temphp':['amount'],'effect:roll':['dice','name'],'effect:text':['text'],'effect:variable':['name','value'],'effect:condition':['condition','onTrue','onFalse'],'effect:counter':['counter','amount'],'effect:spell':['id'],'effect:check':['ability'],'effect:ieffect':['name','duration','effects'],'effect:ieffect2':['name']};
const fresh=(button=false,interaction=false)=>({button,interaction,spell:false,ancestors:[]});
function rootRole(v){if(Array.isArray(v))return v.length&&v.every(x=>object(x)&&Array.isArray(x.automation)&&typeof x.name==='string')?'actions':'effects';if(object(v)&&Array.isArray(v.automation)&&typeof v.name==='string')return 'action';if(object(v)&&typeof v.type==='string')return 'effect:'+v.type;throw Error('Use an action object, a list of actions, or an automation effect array.');}
function infer(v){return Array.isArray(v)?'array':object(v)?'object':typeof v;}
function itemRole(role,v){return ({effects:'effect',actions:'action',attacks:'attackInteraction',buttons:'button',strings:'string'})[role]||infer(v);}
function childContext(role, key, node, context) {
 if (role === 'action' && key === 'automation') return fresh(false, context.interaction);
 if (role === 'button' && key === 'automation') return fresh(true, true);
 if (role === 'attackInteraction' && key === 'attack') return fresh(false, true);
 if (key !== 'meta' && role.startsWith('effect:') && schema[role]?.[key]?.kind === 'effects') {
  return {...context, ancestors:[...context.ancestors, node.type]};
 }
 return context;
}
function info(root,path=[]){let value=root,role=rootRole(root),context=fresh();for(const key of path){if(value==null||!own(value,key))throw Error('This field no longer exists.');if(Array.isArray(value))role=itemRole(role,value[key]);else{
 context=childContext(role,key,value,context);
 role=schema[role]?.[key]?.kind||infer(value[key]);
 }value=value[key];if(role==='effect')role='effect:'+value?.type;}
 return {value,role,context,fields:schema[role]||{}};}
function allowedTypes(context){const targeted=context.ancestors.includes('target');return TYPES.filter(t=>t==='target'?!targeted:['attack','save','damage','temphp','ieffect2','check'].includes(t)?targeted:t==='remove_ieffect'?context.interaction:t==='spell'?!context.ancestors.length&&!context.spell:true);}
function targetChoices(context){return context.button?['self',...(context.interaction?['parent','children']:[])]:['all','self',...(context.interaction?['parent','children']:[]),'position'];}
function newEffect(type,context=fresh()){if(!TYPES.includes(type))throw Error('Unknown effect type.');const seeds={target:{target:context.button?'self':'all',effects:[]},attack:{hit:[],miss:[]},save:{stat:'dex',fail:[],success:[]},damage:{damage:'1d6'},temphp:{amount:'1d6'},roll:{dice:'1d20',name:'roll'},text:{text:''},variable:{name:'value',value:'0'},condition:{condition:'True',onTrue:[],onFalse:[]},counter:{counter:'Counter',amount:'1'},spell:{id:0},check:{ability:'athletics'},ieffect:{name:'Effect',duration:'1',effects:''},ieffect2:{name:'Effect'}};return {type,...clone(seeds[type]||{})};}
function validate(model) {
 const errors = [], warnings = [], issues = [], seen = new Set();
 function report(severity, message, path, anchor = 'value') {
  const id = JSON.stringify([severity, path, message]);
  if (seen.has(id)) return;
  seen.add(id);
  (severity === 'error' ? errors : warnings).push(message);
  issues.push({ severity, message, path, anchor });
 }
 try {
  rootRole(model);
 } catch(error) {
  if (object(model) && (own(model, 'name') || own(model, 'automation'))) {
   if (typeof model.name !== 'string') report('error', 'Automation needs a text name.', ['name']);
   if (!Array.isArray(model.automation)) report('error', 'Automation needs an automation list.', ['automation']);
  } else if (object(model) && own(model, 'type')) {
   report('error', 'Automation needs a text effect type.', ['type']);
  } else {
   report('error', error.message, []);
  }
  return { errors, warnings, issues };
 }
 const stack = new Set();
 let count = 0;
 function walk(value, path, depth) {
  const error = (message, location = path, anchor) => report('error', message, location, anchor);
  const warning = (message, location) => report('warning', message, location);
  if (depth > 60 || ++count > 12000) {
   if (!errors.includes('Automation exceeds the editor’s supported nesting or size.')) error('Automation exceeds the editor’s supported nesting or size.');
   return;
  }
  if (value && typeof value === 'object') {
   if (stack.has(value)) { error('Cyclic YAML aliases cannot be represented as automation.'); return; }
   stack.add(value);
  }
  const { role, fields } = info(model, path);
  const label = path.length ? path.join('.') : 'Automation';
  if (['effects','actions','attacks','buttons','strings'].includes(role) && !Array.isArray(value)) error(label+' must be a list.');
  if (role.startsWith('effect:')) {
   if (!object(value) || typeof value.type !== 'string' || !value.type) error(label+' needs an effect type.', [...path,'type']);
   else if (!own(schema, role)) warning(label+': unknown effect '+value.type+' is preserved.', [...path,'type']);
  }
  if (role === 'effect:check' && object(value) && value.dc != null && value.contestAbility != null) {
   warning(label+' configures both DC and contest ability. Remove one before using this check.', [...path,'contestAbility']);
  }
  if (role === 'action' && !object(value)) error(label+' needs a name and an automation list.');
  if (role === 'attackInteraction' && !object(value)) error(label+' needs an attack object.');
  if (role === 'button' && !object(value)) error(label+' needs a label and an automation list.');
  if (object(value)) {
   for (const key of required[role] || []) {
    if (!own(value, key)) error(label+' needs '+key+'.', [...path,key]);
   }
   for (const [key, child] of Object.entries(value)) {
    const def = own(fields, key) ? fields[key] : null, childPath = [...path,key];
    if (child === null && def?.nullable) continue;
    if (def) {
     const k = def.kind, name = childPath.join('.');
     if (['effects','attacks','buttons','strings'].includes(k) && !Array.isArray(child)) error(name+' must be a list.', childPath);
     if (['passive','action','object'].includes(k) && !object(child)) error(name+' must be an object.', childPath);
     if (k === 'number' && (typeof child !== 'number' || !Number.isFinite(child))) error(name+' must be a number.', childPath);
     if (k === 'boolean' && typeof child !== 'boolean') error(name+' must be true or false.', childPath);
     if (k === 'expression' && !['number','string'].includes(typeof child)) error(name+' must be an expression string or a number.', childPath);
     if (k === 'string' && typeof child !== 'string' && !(role === 'effect:text' && key === 'text' && object(child))) error(name+' must be text.', childPath);
     if (k === 'target' && typeof child !== 'number' && typeof child !== 'string') error(name+' must be a target name or position.', childPath);
    }
    walk(child, childPath, depth + 1);
   }
  } else if (Array.isArray(value)) {
   for (const [i, item] of value.entries()) {
    const itemPath = [...path,i];
    if (role === 'effects' && (!object(item) || typeof item.type !== 'string')) {
     error(label+'['+i+'] needs an effect object.', object(item) ? [...itemPath, 'type'] : itemPath);
     continue;
    }
    if (role === 'strings' && typeof item !== 'string') error(label+'['+i+'] must be text.', itemPath);
    walk(item, itemPath, depth + 1);
   }
  } else if (typeof value === 'number' && !Number.isFinite(value)) error(label+' must be finite.');
  if (value && typeof value === 'object') stack.delete(value);
 }
 walk(model, [], 0);
 return { errors, warnings, issues };
}
  // Walk recognized nodes only. An unrelated property can hold an object that
  // looks like an effect without being part of the automation.
  function matchingPaths(model, matches, includeRequired = false) {
    const output = [];
    function walk(value, role, path) {
      if (role === 'effect') role = 'effect:' + value?.type;
      if (Array.isArray(value)) {
        const itemRole = { effects: 'effect', actions: 'action', attacks: 'attackInteraction', buttons: 'button' }[role];
        if (itemRole) value.forEach((item, i) => walk(item, itemRole, [...path, i]));
        return;
      }
      if (!object(value) || !Object.hasOwn(schema, role)) return;
      for (const [key, field] of Object.entries(schema[role])) {
        if (!Object.hasOwn(value, key)) continue;
        const child = value[key];
        if ((includeRequired || !(required[role] || []).includes(key)) && matches(role, key, child)) {
          output.push([...path, key]);
        } else if (['effects', 'attacks', 'buttons', 'action', 'passive'].includes(field.kind)) {
          walk(child, field.kind, [...path, key]);
        }
      }
    }
    walk(model, rootRole(model), []);
    return output;
  }

  function legacyTargetPaths(model) {
    return matchingPaths(model, (role,key,value)=>role==='effect:target' && key==='target' && value==='each', true);
  }

  function normalizeTargets(model, paths = legacyTargetPaths(model)) {
    if (!paths.length) return model;
    const result = clone(model);
    for (const path of paths) assign(result, path, 'all');
    return result;
  }

  function emptyGrantPaths(model) {
    return matchingPaths(model, (role,key,value)=>role==='effect:ieffect2'
      && (key==='buttons' || key==='attacks') && matchesDefault(runtimeDefaults[role][key],value));
  }

  function matchesDefault(defaults,value) {
    return defaults?.some(defaultValue=>{
      if(Array.isArray(defaultValue)) return Array.isArray(value) && value.length===0;
      if(object(defaultValue)) return object(value) && Object.keys(value).length===0;
      return value===defaultValue;
    }) || false;
  }

  function defaultValuePaths(model) {
    return matchingPaths(model, (role,key,value)=>{
      if(role.startsWith('effect:') && key==='meta') return value===null || Array.isArray(value) && !value.length;
      if(role==='effect:ieffect2' && key==='effects' && object(value)) {
        return Object.entries(value).every(([field,setting])=>own(runtimeDefaults.passive,field)
          && matchesDefault(runtimeDefaults.passive[field],setting));
      }
      return matchesDefault(runtimeDefaults[role]?.[key],value);
    });
  }

  // Takes paths in a validated, acyclic automation. Clone first so an anchored
  // field shared with data outside the automation keeps its original values.
  function omitFields(model, removed) {
    if (!removed.length) return model;
    const result = clone(model);
    for (const path of removed) remove(result, path);
    return result;
  }
  function normalizeGrants(model, removed = emptyGrantPaths(model)) {
    return omitFields(model, removed);
  }

function parse(text,yaml){if(text.length>1000000)throw Error('Choose YAML below 1 MB.');const value=yaml.load(text,{schema:yaml.JSON_SCHEMA,json:false,maxAliases:50});const result=validate(value);if(result.errors.length)throw Error(result.errors[0]);return normalizeGrants(normalizeTargets(clone(value)));}
function stringify(model,yaml){const result=validate(model);if(result.errors.length)throw Error(result.errors[0]);return yaml.dump(normalizeGrants(normalizeTargets(model)),{schema:yaml.JSON_SCHEMA,noRefs:true,lineWidth:100,noCompatMode:true});}
function assign(root,path,value){if(!path.length)return value;const parent=info(root,path.slice(0,-1)).value;Object.defineProperty(parent,path.at(-1),{value,writable:true,enumerable:true,configurable:true});return root;}
function remove(root,path){if(!path.length)throw Error('Use New document to replace the root.');const parent=info(root,path.slice(0,-1)).value;if(Array.isArray(parent))parent.splice(path.at(-1),1);else delete parent[path.at(-1)];return root;}
function reorder(root,path,from,to){const array=info(root,path).value;if(!Array.isArray(array)||to<0||to>=array.length)return root;array.splice(to,0,array.splice(from,1)[0]);return root;}
function coerce(text,previous){if(typeof previous==='string')return text;if(typeof previous==='number'){if(!text.trim()||!Number.isFinite(Number(text)))throw Error('Enter a finite number.');return Number(text);}if(previous===null){const v=JSON.parse(text);if(v&&typeof v==='object')throw Error('Use YAML to change this field into a collection.');return v;}return text;}
function seed(shape='action'){const action={_v:2,name:'New action',automation:[newEffect('target')]};return shape==='actions'?[action]:shape==='effects'?[newEffect('target')]:action;}
return {schema,required,TYPES,clone,own,object,rootRole,info,childContext,allowedTypes,targetChoices,newEffect,validate,normalizeGrants,legacyTargetPaths,normalizeTargets,emptyGrantPaths,defaultValuePaths,omitFields,parse,stringify,assign,remove,reorder,coerce,seed,fresh};
});
