import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import dayjs from "dayjs";
import "dayjs/locale/vi";
import { LocaleContext } from "./LocaleContext";
import {
    languageStorageKey,
    localeTag,
    makeTranslator,
    parseLanguage,
    type Language,
} from "./Locale";

function initial(): Language {
    try {
        return parseLanguage(localStorage.getItem(languageStorageKey));
    } catch {
        return "en";
    }
}

// Initialize before React renders date values on the first paint.
dayjs.locale(initial());

export function LocaleProvider({ children }: { children: ReactNode }) {
    const [language, setStoredLanguage] = useState(initial);
    const setLanguage = useCallback((next: Language) => {
        dayjs.locale(next);
        setStoredLanguage(next);
    }, []);
    const value = useMemo(
        () => ({ language, setLanguage, t: makeTranslator(language), locale: localeTag(language) }),
        [language, setLanguage],
    );
    useLayoutEffect(() => {
        document.documentElement.lang = language;
        // Use the chosen locale in new Day.js instances (including Ant Design pickers).
        dayjs.locale(language);
        try {
            localStorage.setItem(languageStorageKey, language);
        } catch {
            // Language still applies in memory if browser storage is blocked.
        }
    }, [language]);
    useEffect(() => {
        function changed(event: StorageEvent) {
            if (event.key === languageStorageKey) setLanguage(parseLanguage(event.newValue));
        }
        window.addEventListener("storage", changed);
        return () => window.removeEventListener("storage", changed);
    }, [setLanguage]);
    return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
