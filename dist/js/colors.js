export const accentPresets = [
    ["Gold", "#d7a766"], ["Ruby", "#e56573"], ["Terracotta", "#df8658"],
    ["Jade", "#58bd9c"], ["Sky", "#65a9e9"], ["Amethyst", "#a88ce9"],
    ["Rose", "#db83b7"], ["Silver", "#a9b1cc"],
];

export function accentSwatches(current, onSelect) {
    const element = document.createElement("div");
    element.className = "accent-swatches";
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", "Preset embed accents");
    const swatches = accentPresets.map(([name, color]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.title = name;
        button.setAttribute("aria-label", name);
        button.style.setProperty("--swatch", color);
        button.addEventListener("click", () => onSelect(color));
        element.append(button);
        return [color, button];
    });
    function update(value) {
        const color = String(value ?? "").toLowerCase();
        for (const [hex, button] of swatches) button.setAttribute("aria-pressed", String(hex === color));
    }
    update(current);
    return {element, update};
}
