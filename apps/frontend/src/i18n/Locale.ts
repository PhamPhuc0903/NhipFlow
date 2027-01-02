import { vi } from "./vi.ts";

export type Language = "en" | "vi";
export type TranslationValues = Readonly<Record<string, string | number>>;
export type Translator = (key: string, values?: TranslationValues) => string;
export const languageStorageKey = "tm-language-v1";

export function parseLanguage(value: unknown): Language {
    return value === "vi" ? "vi" : "en";
}

export function localeTag(language: Language) {
    return language === "vi" ? "vi-VN" : "en-US";
}

export function translate(language: Language, key: string, values?: TranslationValues): string {
    const message = language === "vi" && Object.hasOwn(vi, key) ? vi[key]! : key;
    return values
        ? message.replace(/\{([\w]+)\}/g, (match, name: string) =>
              Object.hasOwn(values, name) ? String(values[name]) : match,
          )
        : message;
}

export function makeTranslator(language: Language): Translator {
    return (key, values) => translate(language, key, values);
}

export function formatDate(
    language: Language,
    value: Date | number,
    options?: Intl.DateTimeFormatOptions,
) {
    return new Intl.DateTimeFormat(localeTag(language), options).format(value);
}

export function formatNumber(
    language: Language,
    value: number,
    options?: Intl.NumberFormatOptions,
) {
    return new Intl.NumberFormat(localeTag(language), options).format(value);
}

const statuses: Readonly<Record<string, string>> = {
    open: "Open",
    "in progress": "In Progress",
    done: "Done",
    "in review": "In Review",
    completed: "Completed",
};
const defaultStages: Readonly<Record<string, string>> = {
    open: "open",
    in_progress: "in progress",
    done: "done",
    review: "in review",
    completed: "completed",
};

export function displayStatus(status: string, t: Translator) {
    return Object.hasOwn(statuses, status) ? t(statuses[status]!) : status;
}

export function displayPriority(priority: string, t: Translator) {
    const known = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
    return Object.hasOwn(known, priority) ? t(known[priority as keyof typeof known]) : priority;
}

export function displayStage(
    stage: { id: string; category: string; label: string } | null | undefined,
    t: Translator,
    fallback = "open",
) {
    if (!stage) return displayStatus(fallback, t);
    return defaultStages[stage.id] === stage.category && statuses[stage.category] === stage.label
        ? t(stage.label)
        : stage.label;
}
