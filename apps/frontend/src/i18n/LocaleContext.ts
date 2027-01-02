import { createContext, useContext } from "react";
import type { Language, Translator } from "./Locale";

export interface LocaleValue {
    language: Language;
    setLanguage: (language: Language) => void;
    t: Translator;
    locale: string;
}

export const LocaleContext = createContext<LocaleValue | null>(null);

export function useLocale() {
    const value = useContext(LocaleContext);
    if (!value) throw new Error("LocaleProvider is required");
    return value;
}
