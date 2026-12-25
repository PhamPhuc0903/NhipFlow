import { day, HttpError } from "../../http";

export function bodyRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new HttpError(400, "Invalid request body");
    }
    return value as Record<string, unknown>;
}

export function text(value: unknown, label: string, max: number) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
        throw new HttpError(400, "Invalid " + label);
    }
    return value.trim();
}

export function email(value: unknown) {
    const result = text(value, "email", 255).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new HttpError(400, "Invalid email");
    return result;
}

export function username(value: unknown) {
    const result = text(value, "username", 32);
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(result)) {
        throw new HttpError(
            400,
            "Username must contain 3–32 letters, numbers, dots, hyphens or underscores.",
        );
    }
    return result;
}

export function password(value: unknown, newPassword = true) {
    if (typeof value !== "string" || value.length > 128 || value.length < (newPassword ? 12 : 1)) {
        throw new HttpError(
            400,
            newPassword ? "Password must contain 12–128 characters." : "Invalid password",
        );
    }
    return value;
}

export function birthday(value: unknown) {
    if (value === null || value === "") return null;
    const date = day(value, "date of birth");
    if (date >= new Date().toISOString().slice(0, 10))
        throw new HttpError(400, "Date of birth must be in the past");
    return date;
}

export function nation(value: unknown) {
    if (value === null || value === "") return null;
    return text(value, "nation", 100);
}
