import assert from "node:assert/strict";
import {refreshClickedEffectCard} from "../dist/js/chat.js";

const old = {id:"ie:a:old:0", label:"Aster: Old"};
const keep = {id:"ie:b:current:0", label:"Beryl: Keep"};
const next = {id:"ie:a:new:0", label:"Aster: New"};
const chooser = {id:"choose:1:0", label:"Another control"};
const card = {id:"card", type:"reply", at:1, content:"Original status", components:[old, keep, chooser]};
const items = () => structuredClone([card, {...card, id:"untouched"}]);
const history = items();
assert.equal(refreshClickedEffectCard(history,"missing",old.id,{mode:"all"}),-1);
assert.deepEqual(history,items());
assert.equal(refreshClickedEffectCard(history,"card",old.id,{mode:"replace",components:[next,keep]}),0);
assert.deepEqual(history[0],{...card,components:[chooser,next,keep]});
assert.deepEqual(history[1],{...card,id:"untouched"});
for (const [refresh, expected] of [
  [{mode:"button",componentId:old.id},[keep,chooser]],
  [{mode:"actor",actorId:"a"},[keep,chooser]],
  [{mode:"all"},[chooser]],
]) {
  const history = items();
  assert.equal(refreshClickedEffectCard(history,"card",old.id,refresh),0);
  assert.deepEqual(history[0].components,expected);
  assert.deepEqual(history[1],{...card,id:"untouched"});
}
console.log("PASS expired_effect_cards");
