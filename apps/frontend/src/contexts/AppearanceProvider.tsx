import { useLayoutEffect, useState, type ReactNode } from "react";
import { ConfigProvider } from "antd";
import enUS from "antd/locale/en_US";
import viVN from "antd/locale/vi_VN";
import { useLocale } from "../i18n/LocaleContext";
import { AppearanceContext, type Appearance } from "./AppearanceContext";
import { getThemeConfig } from "../config/theme";
import {
    defaultDisplayPreferences,
    displayStorageKey,
    effectiveDensity,
    parseDisplayPreferences,
} from "../config/DisplayPreferences";
import { useMediaQuery } from "../hooks/useMediaQuery";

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
    const { language } = useLocale();
    const [display, setDisplay] = useState(() => {
        try {
            return parseDisplayPreferences(localStorage.getItem(displayStorageKey));
        } catch {
            return { ...defaultDisplayPreferences };
        }
    });
    const compactSupported = useMediaQuery("(min-width: 768px) and (pointer: fine)");
    const density = effectiveDensity(display.density, compactSupported);
    useLayoutEffect(() => {
        document.documentElement.dataset.density = display.density;
        try {
            localStorage.setItem(displayStorageKey, JSON.stringify(display));
        } catch {
            // Use the selected preference in memory.
        }
    }, [display]);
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
        <AppearanceContext.Provider
            value={{
                appearance,
                setAppearance,
                dark,
                density: display.density,
                setDensity: (value) => setDisplay((current) => ({ ...current, density: value })),
                singleKeyShortcuts: display.singleKeyShortcuts,
                setSingleKeyShortcuts: (enabled) =>
                    setDisplay((current) => ({ ...current, singleKeyShortcuts: enabled })),
            }}
        >
            <ConfigProvider
                locale={language === "vi" ? viVN : enUS}
                theme={{
                    ...getThemeConfig(dark ? "dark" : "light", density),
                    cssVar: { key: "ticket-management" },
                }}
            >
                {children}
            </ConfigProvider>
        </AppearanceContext.Provider>
    );
}
