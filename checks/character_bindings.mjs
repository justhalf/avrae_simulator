import assert from "node:assert/strict";
import {activateCharacter, characterBindings, normalizeCharacterOwnership, setCharacterOwner, updateCharacterBinding, scenarioCharacterBindings, updateScenarioCharacterBinding} from "../dist/js/character-ownership.js";
import {chatContext} from "../dist/js/chat.js";

const state = {users: [{id:"p", characterId:"a"}, {id:"q", characterId:"q1"}],
    characters:[{id:"a",ownerId:"p"}, {id:"b",ownerId:"p"}, {id:"c",ownerId:"p"}, {id:"q1",ownerId:"q"}],
    servers:[{id:"s1"},{id:"s2"}], channels:[{id:"ch1",serverId:"s1"},{id:"ch2",serverId:"s1"},
        {id:"ch3",serverId:"s2"},{id:"copy",serverId:"s1",characterScope:"copy"}],
    sessions:{copy:{activeCharacters:{p:"c"}}}};
const set = (s,c,scope,characterId) => updateCharacterBinding(state,"p",s,c,{scope,characterId});
const selected = (serverId,channelId,userId="p") =>
    chatContext({state:{...state,selection:{serverId,channelId,userId}}}).characterId;
assert.equal(set("s1","ch1","server","b"), true);
assert.equal(set("s1","ch1","channel","c"), true);
assert.equal(set("s2","ch3","server","c"), true);
assert.equal(selected("s1","ch1"),"c");
assert.equal(selected("s1","ch2"),"b");
assert.equal(selected("s1","copy"),"c");
assert.equal(set("s1","copy","resetall",null), false);
assert.equal(set("s1","ch2","channel","q1"), false);
assert.equal(selected("s1","ch1","q"),"q1");
activateCharacter(state,"p","b");
assert.equal(selected("s1","ch1"),"c");
assert.equal(selected(null,null),"b");
assert.equal(set("s1","ch1","resetall",null), true);
assert.deepEqual(characterBindings(state,"p","s1","ch1"),{channel:null,server:null,global:"b"});
assert.equal(selected("s2","ch3"),"c");
setCharacterOwner(state,"c","q");
assert.equal(selected("s2","ch3"),"b");
setCharacterOwner(state,"c","p");
assert.equal(selected("s2","ch3"),"b");

const copySession = state.sessions.copy;
const scopeInCopy = (scope, characterId) => updateScenarioCharacterBinding(state, "p", copySession, {scope, characterId});
assert.equal(scopeInCopy("server","c"),true);
assert.equal(scopeInCopy("channel","a"),true);
assert.equal(scopeInCopy("channel","q1"),false);
assert.equal(selected("s1","copy"),"a");
assert.equal(selected("s1","ch1"),"b");
assert.equal(selected("s1","copy","q"),"q1");
assert.equal(scopeInCopy("channel",null),true);
assert.equal(scenarioCharacterBindings(state,"p",copySession).server,"c");
assert.equal(scopeInCopy("resetall",null),true);
assert.equal(selected("s1","copy"),"c");
assert.equal(selected("s1","ch1"),"b");

// Removing a channel, moving a sheet, or restoring a stale backup must not resurrect a binding.
assert.equal(set("s1", "ch1", "channel", "a"), true);
assert.equal(set("s1", "ch2", "server", "b"), true);
assert.equal(set("s2", "ch3", "channel", "c"), true);
const prior = state.users[0].scopedCharacters;
state.channels = state.channels.filter(row => row.id !== "ch1");
state.servers = state.servers.filter(row => row.id !== "s2");
assert.equal(normalizeCharacterOwnership(state), true);
assert.deepEqual({...state.users[0].scopedCharacters}, {s1: {characterId: "b", channels: {}}});
assert.equal(prior.s1.channels.ch1, "a");
assert.equal(prior.s2.channels.ch3, "c");
assert.equal(normalizeCharacterOwnership(state), false);
state.users[0].scopedCharacters.s1.channels = {ch2: "q1", copy: "a", deleted: "c"};
assert.equal(normalizeCharacterOwnership(state), true);
assert.deepEqual(state.users[0].scopedCharacters.s1.channels, {});
state.characters = state.characters.filter(row => row.id !== "b");
assert.equal(normalizeCharacterOwnership(state), true);
assert.equal(state.users[0].characterId, null);
assert.deepEqual(Object.keys(state.users[0].scopedCharacters), []);
console.log("PASS character_bindings");
