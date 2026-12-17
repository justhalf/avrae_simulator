// Common Discord shortcuts used in chat, roll results and bundled automations.
const emoji = {
    x: "❌", white_check_mark: "✅", heavy_check_mark: "✔️", ballot_box_with_check: "☑️",
    negative_squared_cross_mark: "❎", heavy_multiplication_x: "✖️", o: "⭕", no_entry: "⛔",
    no_entry_sign: "🚫", warning: "⚠️", information_source: "ℹ️", stop_sign: "🛑",
    question: "❓", grey_question: "❔", exclamation: "❗", heavy_exclamation_mark: "❗",
    grey_exclamation: "❕", bangbang: "‼️", interrobang: "⁉️", "100": "💯",
    heavy_plus_sign: "➕", heavy_minus_sign: "➖", heavy_division_sign: "➗",
    arrow_up: "⬆️", arrow_down: "⬇️", arrow_left: "⬅️", arrow_right: "➡️",
    red_circle: "🔴", orange_circle: "🟠", yellow_circle: "🟡", green_circle: "🟢",
    blue_circle: "🔵", large_blue_circle: "🔵", purple_circle: "🟣", brown_circle: "🟤",
    white_circle: "⚪", black_circle: "⚫", white_large_square: "⬜", black_large_square: "⬛",
    heart: "❤️", red_heart: "❤️", orange_heart: "🧡", yellow_heart: "💛", green_heart: "💚",
    blue_heart: "💙", purple_heart: "💜", black_heart: "🖤", white_heart: "🤍", broken_heart: "💔",
    thumbsup: "👍", "+1": "👍", thumbsdown: "👎", "-1": "👎", ok_hand: "👌", wave: "👋",
    clap: "👏", raised_hands: "🙌", pray: "🙏", muscle: "💪", eyes: "👀", point_right: "👉",
    smile: "😄", smiley: "😃", grin: "😁", grinning: "😀", joy: "😂", laughing: "😆",
    wink: "😉", blush: "😊", sweat_smile: "😅", heart_eyes: "😍", sunglasses: "😎",
    thinking: "🤔", thinking_face: "🤔", rofl: "🤣", cry: "😢", sob: "😭", angry: "😠",
    rage: "😡", scream: "😱", slightly_smiling_face: "🙂", upside_down_face: "🙃",
    game_die: "🎲", dart: "🎯", crossed_swords: "⚔️", shield: "🛡️", dagger: "🗡️",
    bow_and_arrow: "🏹", skull: "💀", skull_and_crossbones: "☠️", ghost: "👻", dragon: "🐉",
    fire: "🔥", snowflake: "❄️", zap: "⚡", droplet: "💧", boom: "💥", collision: "💥",
    sparkles: "✨", star: "⭐", star2: "🌟", bulb: "💡", tada: "🎉", trophy: "🏆",
    crown: "👑", gem: "💎", coin: "🪙", moneybag: "💰", scroll: "📜", book: "📖",
    hourglass: "⌛", hourglass_flowing_sand: "⏳", lock: "🔒", unlock: "🔓", key: "🔑",
};

export const emojiNames = Object.keys(emoji).sort();

export function displayEmoji(value) {
    // Consume code, URLs, and Discord custom emoji intact before looking for shortcuts.
    const tokens = /```[\s\S]*?```|(`+)[^\n]+?\1(?!`)|\]\(https?:\/\/[^)\n]+\)|https?:\/\/[^\s<>]+|<a?:\w+:\d+>|\\:|:([\w+-]+):/gi;
    return String(value ?? "").replace(tokens, (token, _ticks, name) => {
        if (token === "\\:") return ":";
        if (!name) return token;
        const key = name.toLowerCase();
        return Object.hasOwn(emoji, key) ? emoji[key] : token;
    });
}
