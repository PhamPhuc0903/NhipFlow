export type Density = "comfortable" | "compact";
export type DisplayPreferences = { density: Density; singleKeyShortcuts: boolean };

export const displayStorageKey = "tm-display-v1";
export const defaultDisplayPreferences: DisplayPreferences = {
    density: "comfortable",
    singleKeyShortcuts: true,
};

export function parseDisplayPreferences(raw: string | null): DisplayPreferences {
    try {
        const data: unknown = JSON.parse(raw ?? "null");
        if (data && typeof data === "object") {
            const record = data as Record<string, unknown>;
            return {
                density: record.density === "compact" ? "compact" : "comfortable",
                singleKeyShortcuts: record.singleKeyShortcuts !== false,
            };
        }
    } catch {
        // Use safe defaults if the browser preference is corrupt.
    }
    return { ...defaultDisplayPreferences };
}

export function effectiveDensity(density: Density, compactSupported: boolean): Density {
    return compactSupported ? density : "comfortable";
}

export type ShortcutAction =
    "search" | "create" | "help" | "/my-work" | "/notifications" | "/chat" | "/tasks";

export function resolveShortcut(
    event: {
        key: string;
        ctrlKey?: boolean;
        metaKey?: boolean;
        altKey?: boolean;
        shiftKey?: boolean;
        repeat?: boolean;
        isComposing?: boolean;
        defaultPrevented?: boolean;
    },
    state: {
        enabled: boolean;
        interactive: boolean;
        dialogOpen: boolean;
        paletteOpen: boolean;
        leaderAt: number | null;
        now: number;
    },
): { action?: ShortcutAction; leaderAt: number | null } {
    if (event.defaultPrevented || event.repeat || event.isComposing) return { leaderAt: null };
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === "k") {
        return {
            action: !state.dialogOpen || state.paletteOpen ? "search" : undefined,
            leaderAt: null,
        };
    }
    if (
        !state.enabled ||
        state.interactive ||
        state.dialogOpen ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.shiftKey && event.key !== "?")
    )
        return { leaderAt: null };
    if (state.leaderAt !== null && state.now - state.leaderAt < 1200) {
        const paths: Record<string, ShortcutAction> = {
            m: "/my-work",
            i: "/notifications",
            c: "/chat",
            t: "/tasks",
        };
        return { action: paths[key], leaderAt: key === "g" ? state.now : null };
    }
    if (key === "g") return { leaderAt: state.now };
    if (key === "c") return { action: "create", leaderAt: null };
    if (key === "?") return { action: "help", leaderAt: null };
    return { leaderAt: null };
}
