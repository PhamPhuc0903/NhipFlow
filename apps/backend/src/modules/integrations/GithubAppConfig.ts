import { HttpError } from "../../http";

export function githubAppConfig() {
    const slug = process.env.GITHUB_APP_SLUG?.trim() ?? "";
    const clientId = process.env.GITHUB_APP_CLIENT_ID?.trim() ?? "";
    const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET?.trim() ?? "";
    const webhookSecret = process.env.GITHUB_APP_WEBHOOK_SECRET?.trim() ?? "";
    return {
        slug,
        clientId,
        clientSecret,
        webhookSecret,
        configured:
            /^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug) &&
            Boolean(clientId && clientSecret) &&
            webhookSecret.length >= 32,
    };
}

export function requireGithubApp() {
    const config = githubAppConfig();
    if (!config.configured) throw new HttpError(503, "GitHub App is not configured on this server");
    return config;
}

export const githubNumber = (value: unknown): string | null => {
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
    if (typeof value === "string" && /^[1-9][0-9]{0,14}$/.test(value)) return value;
    return null;
};

export function githubRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

export function githubRepoName(value: unknown) {
    if (
        typeof value !== "string" ||
        !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(value) ||
        [".", ".."].includes(value.split("/")[1])
    )
        throw new HttpError(400, "Enter a GitHub repository as owner/name");
    return value.toLowerCase();
}
