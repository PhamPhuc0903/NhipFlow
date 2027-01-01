import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountProfile } from "@ticket/shared";
import { AuthContext } from "./AuthContext";
import { authApi, AuthError, errorMessage } from "./AuthApi";

export function AuthProvider({ children }: { children: ReactNode }) {
    const [account, setAccount] = useState<AccountProfile | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const revision = useRef(0);

    const load = useCallback(async (active: () => boolean = () => true) => {
        const current = ++revision.current;
        try {
            const result = await authApi.me();
            if (active() && revision.current === current) {
                setAccount(result);
                setError(null);
            }
        } catch (error) {
            if (!active() || revision.current !== current) return;
            setAccount(null);
            if (!(error instanceof AuthError && error.status === 401))
                setError(errorMessage(error));
        } finally {
            if (active() && revision.current === current) setLoading(false);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        void Promise.resolve().then(() => {
            if (!cancelled) return load(() => !cancelled);
        });
        return () => {
            cancelled = true;
        };
    }, [load]);

    const refresh = async () => {
        setLoading(true);
        setError(null);
        await load();
    };

    const change = (result: AccountProfile | null) => {
        revision.current++;
        setAccount(result);
        setError(null);
        setLoading(false);
    };

    return (
        <AuthContext.Provider
            value={{
                account,
                loading,
                error,
                refresh,
                login: async (identifier, password) => {
                    const result = await authApi.login(identifier, password);
                    if ("mfaRequired" in result) return false;
                    change(result);
                    return true;
                },
                verifyMfa: async (code) => change(await authApi.verifyMfa(code)),
                register: async (data) => change(await authApi.register(data)),
                updateProfile: async (data) => change(await authApi.profile(data)),
                logout: async () => {
                    try {
                        await authApi.logout();
                    } catch (error) {
                        if (!(error instanceof AuthError && error.status === 401)) throw error;
                    }
                    change(null);
                },
                forgetSession: () => change(null),
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}
