import type { AccountProfile, ProfileUpdate, Registration } from "@ticket/shared";

const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api/auth";

export class AuthError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch(base + path, {
        method,
        credentials: "include",
        headers:
            method === "GET"
                ? undefined
                : {
                      "Content-Type": "application/json",
                      "X-TM-Request": "auth",
                  },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new AuthError(response.status, result?.message ?? "Unable to complete the request.");
    }
    if (response.status === 204) return undefined as T;
    return response.json();
}

export type ActiveSession = {
    id: string;
    userAgent: string | null;
    isCurrent: boolean;
    createdAt: string;
    expiresAt: string;
    lastSeenAt: string;
    ipAddress: string | null;
};

export type SecurityEvent = {
    id: string;
    action: string;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: string;
};
export type AccountSecurity = {
    enabled: boolean;
    configured: boolean;
    recoveryRemaining: number;
    events: SecurityEvent[];
};

export const authApi = {
    security: () => request<{ data: AccountSecurity }>("/security").then((r) => r.data),
    startMfa: (password: string) =>
        request<{ data: { secret: string } }>("/security/setup", "POST", { password }).then(
            (r) => r.data,
        ),
    enableMfa: (code: string) =>
        request<{ data: { codes: string[] } }>("/security/enable", "POST", { code }).then(
            (r) => r.data,
        ),
    changeMfa: (action: "disable" | "rotate-recovery", password: string, code: string) =>
        request<{ data: { codes: string[] } }>("/security/" + action, "POST", {
            password,
            code,
        }).then((r) => r.data),
    verifyMfa: (code: string) => request<AccountProfile>("/security/verify", "POST", { code }),
    sessions: () => request<{ data: ActiveSession[] }>("/sessions"),
    revokeSession: (id: string) => request<{ success: boolean }>("/sessions/" + id, "DELETE"),
    revokeOtherSessions: () =>
        request<{ data: { count: number } }>("/sessions/revoke-others", "POST"),
    me: () => request<AccountProfile>("/me"),
    login: (identifier: string, password: string) =>
        request<AccountProfile | { mfaRequired: true }>("/login", "POST", { identifier, password }),
    register: (data: Registration) => request<AccountProfile>("/register", "POST", data),
    logout: () => request<void>("/logout", "POST"),
    profile: (data: ProfileUpdate) => request<AccountProfile>("/profile", "PATCH", data),
    forgot: (email: string) => request<{ message: string }>("/forgot-password", "POST", { email }),
    reset: (token: string, password: string) =>
        request<void>("/reset-password", "POST", { token, password }),
    changePassword: (currentPassword: string, password: string) =>
        request<void>("/change-password", "POST", { currentPassword, password }),
};

export function errorMessage(error: unknown) {
    return error instanceof AuthError
        ? error.message
        : "Could not connect to the server. Please try again.";
}
