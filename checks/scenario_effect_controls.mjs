import assert from "node:assert/strict";
import {describeEffectControl, resolveEffectControl} from "../dist/js/scenario-effect-controls.js";

function actor(name, actorId, effectId, characterId, extra = []) {
  const effects = [{name:"Test Ward", id:effectId, parent:null}, ...extra];
  return {id:actorId, name, characterId, details:{effects}, components:effects.flatMap(e =>
    [0,1].map(index => ({id:`ie:${actorId}:${e.id}:${index}`,label:"Collect"})))};
}
const original = {combatants:[actor("Aster","a","ea","sheetA"),actor("Beryl","b","eb","sheetB")]};
const replay = {combatants:[actor("Beryl","b2","eb2","sheetB"),
    actor("Aster","a2","ea2","sheetA",[{name:"Other Ward",id:"other",parent:null}])]};
const clicked = {componentId:"ie:a:ea:1",text:"Collect"};
const recorded = {...clicked,effectControl:describeEffectControl(original,clicked.componentId)};
assert.equal(resolveEffectControl(replay,recorded)?.id,"ie:a2:ea2:1");
assert.equal(resolveEffectControl(replay,{...recorded,effectControl:{...recorded.effectControl,actorName:"Renamed"}}),null);
assert.equal(resolveEffectControl(replay,{...recorded,effectControl:null}),null);
assert.equal(resolveEffectControl(replay,clicked),null);
assert.equal(resolveEffectControl(original,clicked)?.id,clicked.componentId);
assert.equal(describeEffectControl(original,"ie:a:dead:1"),null);
console.log("PASS scenario_effect_controls");
