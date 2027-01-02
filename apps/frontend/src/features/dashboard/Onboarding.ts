export type SetupPreference = "auto" | "open" | "dismissed";

type SetupSpace = {
    id: string;
    role: "owner" | "admin" | "member" | "viewer";
};

export function setupStorageKey(accountId: string) {
    return "tm-setup-v1:" + accountId;
}

export function parseSetupPreference(raw: string | null): SetupPreference {
    return raw === "open" || raw === "dismissed" ? raw : "auto";
}

export function showSetupGuide(preference: SetupPreference, ready: boolean, ticketCount: number) {
    return ready && (preference === "open" || (preference === "auto" && ticketCount === 0));
}

export function setupProgress(spaces: readonly SetupSpace[], ticketCount: number) {
    const writable = spaces.find((s) => s.role !== "viewer");
    const manageable = spaces.find((s) => s.role === "owner" || s.role === "admin");
    const hasSpace = spaces.length > 0;
    const hasTicket = ticketCount > 0;
    return {
        hasSpace,
        hasTicket,
        completed: Number(hasSpace) + Number(hasTicket),
        writableSpaceId: writable?.id,
        manageableSpaceId: manageable?.id,
    };
}
