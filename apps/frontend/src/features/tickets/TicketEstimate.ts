export function estimateText(hours: number | null | undefined) {
    if (hours == null) return "";
    const minutes = Math.round(hours * 60);
    if (minutes < 60) return minutes + "m";
    return Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + (minutes % 60) + "m" : "");
}

export function parseEstimate(input: string) {
    const text = input.trim().toLowerCase();
    if (!text) return null;
    const match = /^(?:(\d+)\s*h\s*(?:(\d+)\s*m)?|(\d+)\s*m?)$/.exec(text);
    if (!match) throw new Error("Use an estimate such as 30m, 2h or 1h 30m.");
    const minutes = match[1] ? Number(match[1]) * 60 + Number(match[2] ?? 0) : Number(match[3]);
    if (!Number.isSafeInteger(minutes) || minutes > 4294967295)
        throw new Error("Estimate is too large.");
    return minutes / 60;
}
