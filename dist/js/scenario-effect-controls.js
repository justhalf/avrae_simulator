function liveControls(state) {
  return (state?.combatants ?? []).flatMap(actor => actor.components ?? [])
    .filter(control => !control.disabled && control.id?.startsWith("ie:"));
}

export function describeEffectControl(state, componentId) {
  const match = /^ie:([^:]+):([^:]+):(\d+)$/.exec(componentId);
  if (!match) return null;
  const [, actorId, effectId, rawIndex] = match;
  const actor = state?.combatants?.find(row => row.id === actorId);
  const component = actor?.components?.find(row => row.id === componentId && !row.disabled);
  const effect = actor?.details?.effects?.find(row => row.id === effectId);
  if (!component || !effect) return null;
  const ref = effect.parent;
  const parentActor = ref && state.combatants.find(row => row.id === ref.combatant_id);
  const parentEffect = parentActor?.details?.effects?.find(row => row.id === ref.effect_id);
  return {actorName: actor.name, characterId: actor.characterId ?? null, effectName: effect.name,
    parentActorName: parentActor?.name ?? null, parentEffectName: parentEffect?.name ?? null,
    index: Number(rawIndex), label: component.label};
}

export function validEffectControl(value) {
  return value === null || Boolean(value &&
    ["actorName", "effectName", "label"].every(key => typeof value[key] === "string" && value[key].length <= 1000) &&
    ["characterId", "parentActorName", "parentEffectName"].every(key =>
      value[key] === null || typeof value[key] === "string" && value[key].length <= 1000) &&
    Number.isSafeInteger(value.index) && value.index >= 0);
}

export function resolveEffectControl(state, command) {
  const controls = liveControls(state);
  if (Object.hasOwn(command, "effectControl")) {
    const expected = command.effectControl;
    if (!expected || !validEffectControl(expected)) return null;
    const matches = controls.filter(control => {
      const actual = describeEffectControl(state, control.id);
      return actual && Object.keys(actual).every(key => actual[key] === expected[key]);
    });
    const exact = matches.find(control => control.id === command.componentId);
    return exact ?? (matches.length === 1 ? matches[0] : null);
  }
  // Legacy recordings have no stable owner/effect information. Preserve only
  // exact or unambiguous live matches; historical messages may retain dead controls.
  const exact = controls.find(control => control.id === command.componentId);
  if (exact) return exact;
  const matches = controls.filter(control => control.label === command.text);
  return matches.length === 1 ? matches[0] : null;
}
