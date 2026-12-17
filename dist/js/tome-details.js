import {localTomeDetails, spellTomeKey} from "./store.js";
import {embedImageURL} from "./chat.js";

function el(tag, text, cls) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (cls) result.className = cls;
  return result;
}

function button(label, onClick, cls) {
  const result = el("button", label, cls);
  result.type = "button";
  result.onclick = onClick;
  return result;
}

function addField(form, label, value, maxLength, tag = "input") {
  const wrapper = el("label", null, "form-field");
  const input = el(tag);
  input.value = value == null ? "" : String(value);
  if (maxLength != null) input.maxLength = maxLength;
  wrapper.append(el("span", label), input);
  form.append(wrapper);
  return input;
}

export function editTomeDetails(root, app, label, onSave) {
  const key = spellTomeKey({tomeName: label});
  const current = app.state.spellTomeDetails[key] ?? {};
  const dialog = el("dialog");
  dialog.setAttribute("aria-label", `Edit details for ${label}`);
  const form = el("form", null, "form-stack");
  form.append(el("h2", label));
  const description = addField(form, "Tome description", current.description, 4000, "textarea");
  description.rows = 5;
  const image = addField(form, "Tome thumbnail URL", current.image);
  const warning = el("p");
  warning.setAttribute("role", "status");
  const save = el("button", "Save tome details", "primary");
  const actions = el("div", null, "toolbar");
  actions.append(button("Cancel", () => dialog.close()), save);
  form.append(warning, actions);
  form.onsubmit = async event => {
    event.preventDefault();
    const previous = app.state.spellTomeDetails;
    save.disabled = true;
    let next;
    try {
      const details = localTomeDetails(description.value, image.value);
      if (details.image && !embedImageURL(details.image)) throw new Error("Enter a browser-loadable thumbnail URL.");
      next = {...previous, [key]: details};
      if (!details.description && !details.image) delete next[key];
      app.state.spellTomeDetails = next;
      await app.save();
    } catch (error) {
      if (next && app.state.spellTomeDetails === next) app.state.spellTomeDetails = previous;
      save.disabled = false;
      warning.textContent = error.message;
      return;
    }
    dialog.close();
    onSave?.();
  };
  dialog.append(form);
  root.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), {once: true});
  dialog.showModal();
  description.focus();
}
