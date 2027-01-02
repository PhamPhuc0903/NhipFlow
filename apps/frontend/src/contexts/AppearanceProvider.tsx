import { useLayoutEffect, useState, type ReactNode } from "react";
import { ConfigProvider } from "antd";
import { AppearanceContext, type Appearance } from "./AppearanceContext";
import { getThemeConfig } from "../config/theme";

const storageKey = "tm-appearance";
function initial(): Appearance {
    try {
        const saved = localStorage.getItem(storageKey);
        if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
        /* Browser storage may be unavailable. */
    }
    return "system";
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
    const [appearance, setAppearance] = useState<Appearance>(initial);
    const [systemDark, setSystemDark] = useState(
        () => matchMedia("(prefers-color-scheme: dark)").matches,
    );
    const dark = appearance === "dark" || (appearance === "system" && systemDark);
    useLayoutEffect(() => {
        const query = matchMedia("(prefers-color-scheme: dark)");
        const change = () => setSystemDark(query.matches);
        query.addEventListener("change", change);
        return () => query.removeEventListener("change", change);
    }, []);
    useLayoutEffect(() => {
        document.documentElement.dataset.theme = dark ? "dark" : "light";
        document.documentElement.style.colorScheme = dark ? "dark" : "light";
        try {
            localStorage.setItem(storageKey, appearance);
        } catch {
            /* Preference is still applied in memory. */
        }
    }, [appearance, dark]);
    return (
        <AppearanceContext.Provider value={{ appearance, setAppearance, dark }}>
            <ConfigProvider
                theme={{
                    ...getThemeConfig(dark ? "dark" : "light"),
                    cssVar: { key: "ticket-management" },
                }}
            >
                {children}
            </ConfigProvider>
        </AppearanceContext.Provider>
    );
}
