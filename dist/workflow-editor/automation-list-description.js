/* Authoring preview of Avrae's Attack.build_str and Automation.build_str.
 * Reference: avrae/avrae nightly 46f54842, cogs5e/models/automation/effects/.
 * Caster-dependent values remain annotations. */
(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create();
  else root.PrestiListDescription = create();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const advantageLabels = {1: ', with advantage', 2: ', with Elven Accuracy', '-1': ', with disadvantage'};
  const mathFunctions = new Set(['abs', 'ceil', 'floor', 'int', 'max', 'min', 'round']);
  const casterFields = /^(?:(?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?:Mod|Save)?|proficiencyBonus|spell|level|armor|hp|[A-Za-z]+Level|caster\.spellbook\.(?:sab|dc|caster_level))$/;
  const markerPattern = /\u0000(\d+)\u0000/g;
  const expressionTokens = /\d+(?:\.\d+)?|[A-Za-z_]\w*(?:\.\w+)*|\*\*|\/\/|[()+*/%,-]/gy;
  const annotationPattern = /(?<!\\)(?:\{\{([^\n]+?)\}\}|(?<!\{)\{([^\n]+?)\})/g;

  function list(items) {
    return Array.isArray(items) ? items : [];
  }
  function titleWords(word) {
    return String(word).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase());
  }
  function abilityNames(value) {
    const names = (Array.isArray(value) ? value : [value]).filter(v => typeof v === 'string').map(titleWords);
    return names.length > 2 ? names.slice(0, -1).join(', ') + ', or ' + names.at(-1) : names.join(' or ');
  }
  function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  function markdown(text) {
    const escaped = text.replace(/\\/g, '\\\\');
    const finalMarker = Object.create(null);
    for (let i = 0; i < escaped.length; i++) {
      const char = escaped[i];
      if ('*`_~|'.includes(char) && char !== escaped[i - 1]) finalMarker[char] = i;
    }
    // Avrae escapes Markdown *as needed* before inserting its italic Variable placeholder.
    return escaped.replace(/^>(?:>>)?\s|\[.+\]\(.+\)|^(\s*)[-*]\s|^#{1,3}\s|[*`_~|]/gm,
      (match, prefix, offset) => {
        if (match.length > 1) return '\\' + match;
        return offset < finalMarker[match] ? '\\' + match : match;
      });
  }

  function arithmetic(source) {
    const compact = source;
    const stack = [];
    let operand = true, last = '', at = 0;
    while (at < compact.length) {
      if (/\s/.test(compact[at])) { at++; continue; }
      expressionTokens.lastIndex = at;
      const match = expressionTokens.exec(compact);
      if (!match) return false;
      const item = match[0];
      at = expressionTokens.lastIndex;
      if (item === '(') {
        if (!operand && !mathFunctions.has(last)) return false;
        stack.push(mathFunctions.has(last));
        operand = true;
      } else if (item === ')') {
        if (operand || !stack.length) return false;
        stack.pop();
      } else if (item === ',') {
        if (operand || !stack.at(-1)) return false;
        operand = true;
      } else if (/^[+*/%-]/.test(item)) {
        if (operand && item !== '+' && item !== '-') return false;
        operand = true;
      } else {
        if (!operand) return false;
        operand = false;
      }
      last = item;
    }
    return !operand && !stack.length;
  }

  function forAction(action, {spellName, spellInfo, abilityName} = {}) {
    const roots = list(action?.automation);
    if (!roots.length) return {text: 'No effects.', dynamic: false, approximate: false};

    const values = new Map();
    const templates = [];
    const templateIds = new Map();
    const active = new Set();
    let visited = 0;
    const defaultBonus = "{{f'{caster.spellbook.sab:+}' if caster.spellbook.sab is not None else '+nan'}}";

    // Only generated substitutions bypass Markdown escaping. Raw user input cannot become a marker.
    function token(text, dynamic = false, approximate = false, initialText = text) {
      const key = JSON.stringify([text, dynamic, approximate, initialText]);
      if (!templateIds.has(key)) {
        templateIds.set(key, templates.length);
        templates.push({text, dynamic, approximate, initialText});
      }
      return '\u0000' + templateIds.get(key) + '\u0000';
    }
    function unknown() { return token('*Variable*', false, true); }
    function clean(value) {
      return String(value ?? '').replace(/\u0000/g, '\uFFFD');
    }
    function literal(value) {
      // Names of counters and legacy effects are literal in Avrae's generator.
      // Do not turn brace-delimited text in them into executable override code.
      return clean(value).replace(annotationPattern, () => unknown());
    }

    // Carry simple numeric expressions and already declared names into a copyable
    // AnnotatedString. Never run imported code, or copy calls that could roll or write.
    function expression(value) {
      const source = clean(value).trim().replace(/\s+/g, ' ');
      if (/^[+-]?\d+$/.test(source) && Number.isSafeInteger(Number(source))) return {number: Number(source)};
      if (values.has(source)) return values.get(source);
      if (!source || source.length > 500 || !arithmetic(source)) return {};
      let valid = true;
      const code = source.replace(/\b[A-Za-z_]\w*(?:\.\w+)*/g, (name, offset) => {
        if (mathFunctions.has(name) && /^\s*\(/.test(source.slice(offset + name.length))) return name;
        const val = values.get(name);
        if (val && (val.code !== undefined || val.number !== undefined)) return '(' + (val.code ?? val.number) + ')';
        if (!casterFields.test(name) || /^\s*\(/.test(source.slice(offset + name.length))) valid = false;
        return name;
      });
      return valid && code.length <= 1000 ? {code} : {};
    }
    function numberText(value, signed = false) {
      if (value.number !== undefined) return (signed && value.number >= 0 ? '+' : '') + String(value.number);
      if (!value.code) return unknown();
      return token(signed ? "{{f'{int(" + value.code + "):+}'}}" : '{{int(' + value.code + ')}}', true);
    }
    function annotation(source, original, isDouble) {
      const bound = values.get(source);
      if (bound?.display !== undefined) return bound.display;
      const x = expression(source);
      if (x.number !== undefined) return String(x.number);
      if (x.code) return token(isDouble ? '{{' + x.code + '}}' : '{' + x.code + '}', true);
      // Avrae preserves an unrecognized single-braced name when its cvar is absent.
      if (!isDouble && /^[A-Za-z]\w*$/.test(source) && !bound) return token(original, true);
      return unknown();
    }
    function annotated(value) {
      const source = clean(value);
      let out = '', end = 0;
      for (const m of source.matchAll(annotationPattern)) {
        out += source.slice(end, m.index) + annotation((m[1] ?? m[2]).trim(), m[0], m[1] !== undefined);
        end = m.index + m[0].length;
        // A short import can repeatedly double a previous named roll's display.
        if (out.length > 24000) return out.slice(0, 24000).replace(/\u0000\d*$/, '') + token('…', false, true);
      }
      return out + source.slice(end);
    }
    function setValue(name, value) {
      if (typeof name === 'string' && name.length <= 200) values.set(name, value);
    }
    function attach(label, children) {
      const result = sequence(children);
      return result ? '. ' + label + ': ' + result : '';
    }
    function attack(e) {
      const bonus = e.attackBonus != null ? numberText(expression(e.attackBonus), true) : token(defaultBonus, true);
      let adv = '';
      if (e.adv) {
        const v = expression(e.adv);
        if (v.number !== undefined) adv = advantageLabels[v.number] || '';
        else if (v.code) {
          const n = 'int(' + v.code + ')';
          adv = token("{{', with advantage' if " + n + " == 1 else ', with Elven Accuracy' if " + n +
            " == 2 else ', with disadvantage' if " + n + " == -1 else ''}}", true);
        } else adv = token('', false, true);
      }
      return bonus + ' to hit' + adv + attach('Hit', e.hit) + attach('Miss', e.miss);
    }
    function check(e) {
      let out = abilityNames(e.ability) + ' Check';
      if (e.dc != null) out = 'DC ' + numberText(expression(e.dc)) + ' ' + out;
      else if (e.contestAbility != null) out += " vs. caster's " + abilityNames(e.contestAbility) + ' Check';
      else return out;
      return out + attach('Fail', e.fail) + attach('Success', e.success);
    }
    function counter(e) {
      const amount = expression(e.amount);
      let verb, qty, charges, slots;
      if (amount.number !== undefined) {
        const n = amount.number;
        verb = n < 0 ? 'restores' : 'uses';
        qty = Math.abs(n);
        charges = qty === 1 ? 'charge' : 'charges';
        slots = qty === 1 ? 'slot' : 'slots';
      } else if (amount.code) {
        const n = 'int(' + amount.code + ')';
        verb = token("{{'restores' if " + n + " < 0 else 'uses'}}", true, false,
          "{{'Restores' if " + n + " < 0 else 'Uses'}}");
        qty = token('{{abs(' + n + ')}}', true);
        charges = token("{{'charge' if abs(" + n + ") == 1 else 'charges'}}", true);
        slots = token("{{'slot' if abs(" + n + ") == 1 else 'slots'}}", true);
      } else {
        verb = 'uses'; qty = unknown(); charges = 'charges'; slots = 'slots';
      }
      setValue('lastCounterRequestedAmount', amount);
      setValue('lastCounterUsedAmount', amount);
      let target;
      if (typeof e.counter === 'string') {
        const name = literal(e.counter);
        setValue('lastCounterName', {display: name});
        target = charges + ' of ' + name;
      } else if (e.counter && typeof e.counter === 'object' && 'slot' in e.counter) {
        setValue('lastCounterName', {display: literal(e.counter.slot)});
        target = 'level ' + numberText(expression(e.counter.slot)) + ' spell ' + slots;
      } else {
        const name = abilityName?.(e.counter?.typeId, e.counter?.id);
        const label = name ? literal(name) : token('Unknown Ability', false, true);
        setValue('lastCounterName', {display: label});
        target = charges + ' of ' + label;
      }
      return verb + ' ' + qty + ' ' + target;
    }
    function cast(e) {
      const info = spellInfo?.(e.id);
      const label = info?.name ?? spellName?.(e.id)?.replace(/ \([^()]+\)$/, '');
      if (!label) return spellName || spellInfo ? 'casts an unknown spell' : 'casts ' + token('an unknown spell', false, true);
      let out = 'casts ' + literal(label);
      if (e.level != null && e.level !== info?.level) {
        out += ' at level ' + (info?.level == null ? token(literal(e.level), false, true) : literal(e.level));
      }
      return out;
    }

    function describe(e) {
      // Legacy meta effects can populate names for later descriptions.
      sequence(e.meta);
      switch (e.type) {
        case 'target': return sequence(e.effects);
        case 'attack': return attack(e);
        case 'save': return 'DC ' + (e.dc ? numberText(expression(e.dc)) : token("{{str(caster.spellbook.dc)}}", true)) +
          ' ' + clean(e.stat).slice(0, 3).toUpperCase() + ' Save' + attach('Fail', e.fail) + attach('Success', e.success);
        case 'check': return check(e);
        case 'condition': {
          const yes = sequence(e.onTrue), no = sequence(e.onFalse);
          if (yes === no) return yes;
          return yes && no ? yes + ' or ' + no : 'maybe ' + (yes || no);
        }
        case 'damage': {
          const amount = annotated(e.damage);
          setValue('lastDamage', {display: amount});
          // A leading runtime value can change damage into healing. A lone
          // numeric annotation can express that distinction in the override.
          const value = typeof e.damage === 'string' && e.damage.match(/^\{\{([^{}]+)\}\}$|^\{([^{}]+)\}$/);
          if (value && amount.startsWith('\u0000')) {
            const n = expression(value[1] ?? value[2]);
            if (n.code) {
              const code = 'int(' + n.code + ')';
              return token("{{str(abs(" + code + ")) + ' healing' if " + code + " < 0 else str(" + code + ") + ' damage'}}", true);
            }
          }
          if (amount.startsWith('\u0000')) return amount + token(' damage', false, true);
          return amount.startsWith('-') ? amount.slice(1).trim() + ' healing' : amount + ' damage';
        }
        case 'temphp': {
          const amount = annotated(e.amount);
          setValue('lastTempHp', {display: amount});
          return amount + ' temp HP';
        }
        case 'ieffect': return 'Effect: ' + literal(e.name);
        case 'ieffect2': return 'Effect: ' + clean(e.name).replace(/\{+.+?\}+/g, () => token('*Variable*'));
        case 'remove_ieffect': return 'Removes triggering effect';
        case 'counter': return counter(e);
        case 'spell': return cast(e);
        case 'roll': {
          const display = annotated(e.dice);
          setValue(e.name, {display, ...expression(display)});
          setValue('lastRoll', {number: 0});
          return '';
        }
        case 'variable': setValue(e.name, expression(e.value)); return '';
        case 'text': return '';
        default: return token(literal(e.type || 'unknown'), false, true);
      }
    }
    function sequence(effects) {
      const parts = [];
      for (const e of list(effects)) {
        if (!e || typeof e !== 'object') continue;
        if (active.has(e) || active.size >= 80 || ++visited > 2000) { parts.push(unknown()); break; }
        active.add(e);
        const str = describe(e);
        active.delete(e);
        if (str) parts.push(str);
      }
      return parts.join(', ');
    }
    const summary = sequence(roots) || roots.map(e => literal(e?.type || 'unknown')).join(', ');
    let dynamic = false, approximate = false;
    const text = markdown(capitalize(summary) + '.').replace(markerPattern, (m, index, offset) => {
      const item = templates[Number(index)];
      dynamic ||= item.dynamic;
      approximate ||= item.approximate;
      return offset === 0 ? item.initialText : item.text;
    });
    return {text, dynamic, approximate};
  }
  return {forAction};
});
