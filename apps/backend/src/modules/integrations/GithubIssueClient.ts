import { createPrivateKey, sign } from "node:crypto";
import { HttpError } from "../../http";
import { githubAppConfig, githubNumber, githubRecord, githubRepoName } from "./GithubAppConfig";

export type IssueRepository = {
    repo: string;
    installationId: string;
    repositoryId: string;
};
export type IssueFields = { title: string; body: string; state: "open" | "closed" };
export type RemoteIssue = IssueFields & { id: string; number: string; updated: string };

function key() {
    const raw = process.env.GITHUB_APP_PRIVATE_KEY_BASE64?.trim();
    if (!raw) return null;
    try {
        const k = createPrivateKey(Buffer.from(raw, "base64").toString("utf8"));
        return k.asymmetricKeyType === "rsa" ? k : null;
    } catch {
        return null;
    }
}

export function githubIssuesConfigured() {
    return githubAppConfig().configured && Boolean(key());
}

function jwt() {
    const config = githubAppConfig(),
        privateKey = key();
    if (!config.configured || !privateKey)
        throw new HttpError(503, "GitHub Issues is not configured on this server");
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned =
        encode({ alg: "RS256", typ: "JWT" }) +
        "." +
        encode({ iat: now - 60, exp: now + 540, iss: config.clientId });
    return (
        unsigned + "." + sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url")
    );
}

async function api(token: string, path: string, method = "GET", body?: unknown) {
    let response: Response;
    try {
        response = await fetch("https://api.github.com" + path, {
            method,
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: "Bearer " + token,
                "X-GitHub-Api-Version": "2026-03-10",
                "User-Agent": "NhipFlow-GitHub-App",
                "Content-Type": "application/json",
            },
            signal: AbortSignal.timeout(8_000),
            redirect: "error",
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new HttpError(502, "GitHub did not respond. Check GitHub before retrying a write.");
    }
    if (response.status === 401 || response.status === 403 || response.status === 404)
        throw new HttpError(
            409,
            "GitHub issue or repository is unavailable. Check installation access and Issues permissions.",
        );
    if (response.status === 410) throw new HttpError(409, "Issues are disabled in this repository");
    if (response.status === 422)
        throw new HttpError(409, "GitHub rejected the issue data or rate limited the request");
    if (!response.ok)
        throw new HttpError(502, "GitHub request failed. Check GitHub before retrying a write.");
    return githubRecord(await response.json());
}

export function parseRemoteIssue(raw: unknown): RemoteIssue {
    const issue = githubRecord(raw);
    const id = githubNumber(issue.id),
        number = githubNumber(issue.number);
    const title = typeof issue.title === "string" ? issue.title.trim() : "";
    const body = issue.body === null ? "" : issue.body;
    const updated = typeof issue.updated_at === "string" ? Date.parse(issue.updated_at) : NaN;
    if (
        issue.pull_request ||
        !id ||
        !number ||
        !title ||
        [...title].length > 500 ||
        typeof body !== "string" ||
        Buffer.byteLength(body) > 65535 ||
        (issue.state !== "open" && issue.state !== "closed") ||
        !Number.isFinite(updated)
    )
        throw new HttpError(
            409,
            "Unsupported GitHub Issue (pull request, invalid fields or oversized description)",
        );
    return {
        id,
        number,
        title,
        body,
        state: issue.state,
        updated: new Date(updated).toISOString(),
    };
}

export async function issueClient(repo: IssueRepository) {
    const config = await api(
        jwt(),
        "/app/installations/" + repo.installationId + "/access_tokens",
        "POST",
        {
            repository_ids: [Number(repo.repositoryId)],
            permissions: { issues: "write" },
        },
    );
    const token = config.token;
    if (typeof token !== "string" || githubRecord(config.permissions).issues !== "write")
        throw new HttpError(409, "Approve Issues read/write permission for the GitHub App");
    // A repository ID scoped token prevents writes to another repo, even if a name is reused.
    const current = await api(token, "/repos/" + repo.repo);
    if (
        githubNumber(current.id) !== repo.repositoryId ||
        githubRepoName(current.full_name) !== repo.repo ||
        current.archived === true ||
        current.disabled === true ||
        current.has_issues === false
    )
        throw new HttpError(
            409,
            "Repository changed or Issues are disabled. Reconnect it in Integrations.",
        );
    const path = "/repos/" + repo.repo + "/issues";
    return {
        read: async (number: string) => parseRemoteIssue(await api(token, path + "/" + number)),
        create: async (data: IssueFields) => {
            const created = parseRemoteIssue(
                await api(token, path, "POST", { title: data.title, body: data.body }),
            );
            return created;
        },
        update: async (number: string, data: Partial<IssueFields>) =>
            parseRemoteIssue(await api(token, path + "/" + number, "PATCH", data)),
    };
}
