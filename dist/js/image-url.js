export function externalHttpURL(value) {
    if (typeof value !== "string" || /[\s\x00-\x1f\x7f\\]/u.test(value)) return false;
    try {
        const parsed = new URL(value);
        return ["http:", "https:"].includes(parsed.protocol) && Boolean(parsed.hostname)
            && !parsed.username && !parsed.password;
    } catch {
        return false;
    }
}
