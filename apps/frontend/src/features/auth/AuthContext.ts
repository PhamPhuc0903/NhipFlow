import { createContext, useContext } from "react";
import type { AccountProfile, ProfileUpdate, Registration } from "@ticket/shared";

export interface AuthState {
    account: AccountProfile | null;
    loading: boolean;
    error: string | null;
    refresh: () => Promise<void>;
    login: (identifier: string, password: string) => Promise<boolean>;
    verifyMfa: (code: string) => Promise<void>;
    register: (data: Registration) => Promise<void>;
    updateProfile: (data: ProfileUpdate) => Promise<void>;
    logout: () => Promise<void>;
    forgetSession: () => void;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth() {
    const auth = useContext(AuthContext);
    if (!auth) throw new Error("AuthProvider is required");
    return auth;
}
