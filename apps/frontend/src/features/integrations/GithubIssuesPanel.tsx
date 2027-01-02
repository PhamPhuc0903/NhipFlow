import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Input, Modal, Select, Space, Tag, Typography } from "antd";
import {
    CloudDownloadOutlined,
    CloudUploadOutlined,
    GithubOutlined,
    ReloadOutlined,
    LinkOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import type { Ticket } from "@ticket/shared";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import { integration } from "./IntegrationApi";

type Repo = { id: string; repo: string };
type Settings = { configured: boolean; repos: Repo[] };
type IssueLink = {
    repo: string;
    number: string | null;
    state: "pending" | "synced" | "conflict" | "blocked";
    enabled: boolean;
    localChanged: boolean;
    syncedAt: string | null;
};
type TicketIssue = Settings & { canManage: boolean; link: IssueLink | null };

const issueNumber = (number: string) => /^[1-9][0-9]{0,14}$/.test(number.trim());

export function GithubIssueImport({ space, revision }: { space: string; revision: number }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<Settings>();
    const [repo, setRepo] = useState<string>();
    const [number, setNumber] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState("");
    const [rev, setRev] = useState(0);
    const base = "/spaces/" + space + "/issues";
    useEffect(() => {
        const ctl = new AbortController();
        integration<Settings>(base, "GET", undefined, ctl.signal)
            .then(setData)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, revision, rev]);
    async function submit() {
        setBusy(true);
        setError("");
        setCreated("");
        try {
            const result = await integration<{ ticketId: string }>(base + "/import", "POST", {
                integrationId: repo,
                number: number.trim(),
            });
            setCreated(result.ticketId);
            setNumber("");
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Card
            title={
                <Space>
                    <GithubOutlined /> GitHub Issues
                </Space>
            }
            extra={
                <Button icon={<ReloadOutlined />} onClick={() => setRev((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
            }
        >
            <Typography.Paragraph type="secondary">
                Import an existing issue as a ticket. Title, description and open/closed state stay
                linked. Incoming changes respect ticket permissions and the Space workflow.
            </Typography.Paragraph>
            {error && (
                <Alert className="integration-app-alert" type="error" showIcon message={error} />
            )}
            {data && !data.configured ? (
                <Alert
                    type="info"
                    showIcon
                    message={tr("Issue sync is not configured")}
                    description="Ask your administrator to configure the GitHub App private key and Issues permission."
                />
            ) : (
                <div className="integration-issue-form">
                    <label>
                        {tr("Repository")}
                        <Select
                            aria-label={tr("Issue repository")}
                            value={repo}
                            onChange={setRepo}
                            placeholder={tr("Select an App repository")}
                            disabled={!data?.repos.length || busy}
                            options={data?.repos.map((r) => ({ value: r.id, label: r.repo }))}
                        />
                    </label>
                    <label>
                        {tr("Issue number")}
                        <Input
                            aria-label={tr("Issue number")}
                            placeholder="e.g. 42"
                            value={number}
                            onChange={(e) => setNumber(e.target.value)}
                            inputMode="numeric"
                            maxLength={15}
                            disabled={busy}
                        />
                    </label>
                    <Button
                        type="primary"
                        icon={<CloudDownloadOutlined />}
                        onClick={submit}
                        disabled={
                            !data?.configured ||
                            !data.repos.some((r) => r.id === repo) ||
                            !issueNumber(number)
                        }
                        loading={busy}
                    >
                        {tr("Import issue")}
                    </Button>
                </div>
            )}
            {data?.configured && !data.repos.length && (
                <Typography.Text type="secondary">
                    {tr("Connect a GitHub App repository to this Space first.")}
                </Typography.Text>
            )}
            {created && (
                <Alert
                    className="integration-issue-result"
                    type="success"
                    showIcon
                    message={tr("Issue imported")}
                    action={
                        <Link to={"/spaces/" + space + "/tickets/" + created}>
                            {tr("Open ticket")}
                        </Link>
                    }
                />
            )}
        </Card>
    );
}

export function GithubIssueTicketPanel({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<TicketIssue>();
    const [repo, setRepo] = useState<string>();
    const [number, setNumber] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [rev, setRev] = useState(0);
    const [confirm, setConfirm] = useState<
        "create" | "push" | "forcePush" | "forcePull" | "unlink"
    >();
    const live = useLiveRevision();
    const base = "/tickets/" + ticket.id + "/issue";
    useEffect(() => {
        const ctl = new AbortController();
        integration<TicketIssue>(base, "GET", undefined, ctl.signal)
            .then(setData)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, rev, live, ticket.title, ticket.description, ticket.status]);
    async function change(path: string, method: string, body?: unknown) {
        setBusy(true);
        setError("");
        try {
            await integration(base + path, method, body);
            setNumber("");
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
            setConfirm(undefined);
            setRev((n) => n + 1);
        }
    }
    function accept() {
        if (confirm === "create")
            return change("/create", "POST", { integrationId: repo, confirm: true });
        if (confirm === "unlink") return change("", "DELETE");
        if (confirm)
            return change("/sync", "POST", {
                direction: confirm === "forcePull" ? "pull" : "push",
                force: confirm === "forcePull" || confirm === "forcePush",
                confirm: true,
            });
    }
    const link = data?.link;
    if (!data && !error) return null;
    if (data && !link && !data.canManage) return null;
    const enabled = Boolean(data?.configured && link?.enabled);
    const conflict = link?.state === "conflict";
    const title =
        confirm === "unlink"
            ? "Disconnect this issue?"
            : confirm === "forcePull"
              ? "Replace the ticket with GitHub?"
              : confirm === "forcePush"
                ? "Replace the GitHub issue with this ticket?"
                : confirm === "create"
                  ? "Publish a new GitHub issue?"
                  : "Push ticket changes to GitHub?";
    const description =
        confirm === "unlink"
            ? "This removes only the synchronization link. The GitHub issue and NhipFlow ticket will not be deleted. If creation was pending, first check GitHub for a new issue."
            : confirm === "forcePull"
              ? "This may overwrite local title, description and status. Workflow restrictions still apply."
              : "The title and description will be sent to GitHub and may become public. Review them for sensitive information." +
                (confirm === "forcePush" ? " This also overwrites remote changes." : "");
    return (
        <section
            className="integration-issue-ticket"
            aria-label={tr("GitHub issue synchronization")}
        >
            <div className="integration-issue-heading">
                <Typography.Text strong>
                    <GithubOutlined /> GitHub Issue
                </Typography.Text>
                <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    aria-label={tr("Refresh issue status")}
                    onClick={() => setRev((n) => n + 1)}
                />
            </div>
            {error && <Alert type="error" showIcon message={error} />}
            {link ? (
                <>
                    <Space wrap>
                        <a
                            href={
                                "https://github.com/" +
                                link.repo +
                                (link.number ? "/issues/" + link.number : "/issues")
                            }
                            target="_blank"
                            rel="noreferrer"
                        >
                            {link.repo}
                            {link.number ? " #" + link.number : ""}
                        </a>
                        <Tag
                            color={
                                !link.enabled
                                    ? "default"
                                    : conflict || link.state === "blocked"
                                      ? "orange"
                                      : link.state === "pending" || link.localChanged
                                        ? "blue"
                                        : "green"
                            }
                        >
                            {!link.enabled
                                ? tr("Disconnected")
                                : link.state === "pending"
                                  ? tr("Creation pending")
                                  : conflict
                                    ? tr("Conflict")
                                    : link.state === "blocked"
                                      ? tr("Workflow blocked")
                                      : link.localChanged
                                        ? tr("Local changes")
                                        : tr("Synced")}
                        </Tag>
                    </Space>
                    {link.syncedAt && (
                        <Typography.Text type="secondary">
                            {tr("Last synchronized:")} {dayjs(link.syncedAt).format("MMM D, HH:mm")}
                        </Typography.Text>
                    )}
                    {link.state === "pending" && (
                        <Alert
                            type="warning"
                            showIcon
                            message={tr("Check GitHub before retrying")}
                            description="If an issue was created, enter its number to reconnect without duplicating it."
                        />
                    )}
                    {conflict && (
                        <Alert
                            type="warning"
                            showIcon
                            message={tr("Both versions need review")}
                            description="Open the issue on GitHub, compare it with this ticket, then explicitly choose which version to keep."
                        />
                    )}
                    {link.state === "blocked" && (
                        <Alert
                            type="warning"
                            showIcon
                            message={tr("Workflow blocked the incoming change")}
                            description="Meet the stage requirements, then pull again."
                        />
                    )}
                    {data?.canManage &&
                        (link.number ? (
                            <Space wrap>
                                <Button
                                    icon={<CloudDownloadOutlined />}
                                    disabled={!enabled || busy}
                                    onClick={() => change("/sync", "POST", { direction: "pull" })}
                                >
                                    {tr("Pull from GitHub")}
                                </Button>
                                <Button
                                    icon={<CloudUploadOutlined />}
                                    disabled={!enabled || busy}
                                    onClick={() => setConfirm("push")}
                                >
                                    {tr("Push to GitHub")}
                                </Button>
                            </Space>
                        ) : (
                            <Space.Compact block>
                                <Input
                                    aria-label={tr("Existing issue number")}
                                    placeholder={tr("Issue number")}
                                    value={number}
                                    onChange={(e) => setNumber(e.target.value)}
                                    inputMode="numeric"
                                    maxLength={15}
                                    disabled={busy}
                                />
                                <Button
                                    icon={<LinkOutlined />}
                                    disabled={!enabled || busy || !issueNumber(number)}
                                    onClick={() =>
                                        change("/recover", "POST", { number: number.trim() })
                                    }
                                >
                                    {tr("Reconnect")}
                                </Button>
                            </Space.Compact>
                        ))}
                    {data?.canManage && (
                        <Space wrap>
                            {conflict && link.number && (
                                <>
                                    <Button
                                        size="small"
                                        disabled={!enabled || busy}
                                        onClick={() => setConfirm("forcePull")}
                                    >
                                        {tr("Keep GitHub version")}
                                    </Button>
                                    <Button
                                        size="small"
                                        disabled={!enabled || busy}
                                        onClick={() => setConfirm("forcePush")}
                                    >
                                        {tr("Keep ticket version")}
                                    </Button>
                                </>
                            )}
                            <Button
                                size="small"
                                type="text"
                                danger
                                disabled={busy}
                                onClick={() => setConfirm("unlink")}
                            >
                                {tr("Disconnect issue")}
                            </Button>
                        </Space>
                    )}
                </>
            ) : data?.configured ? (
                <>
                    <Typography.Text type="secondary">
                        {tr("Create an issue or link an existing one.")}
                    </Typography.Text>
                    <Select
                        aria-label={tr("Publish issue repository")}
                        value={repo}
                        onChange={setRepo}
                        options={data.repos.map((r) => ({ value: r.id, label: r.repo }))}
                        placeholder={tr("Select repository")}
                        disabled={busy || !data.repos.length}
                    />
                    <Button
                        icon={<CloudUploadOutlined />}
                        disabled={
                            !data.repos.some((r) => r.id === repo) ||
                            busy ||
                            ticket.status === "completed"
                        }
                        onClick={() => setConfirm("create")}
                    >
                        {tr("Create issue")}
                    </Button>
                    {ticket.status === "completed" && (
                        <Typography.Text type="secondary">
                            Reopen this ticket to create a new issue.
                        </Typography.Text>
                    )}
                    <Space.Compact block>
                        <Input
                            aria-label={tr("Existing issue number")}
                            placeholder={tr("Existing issue number")}
                            value={number}
                            onChange={(e) => setNumber(e.target.value)}
                            inputMode="numeric"
                            maxLength={15}
                            disabled={busy}
                        />
                        <Button
                            icon={<LinkOutlined />}
                            disabled={
                                !data.repos.some((r) => r.id === repo) ||
                                busy ||
                                !issueNumber(number)
                            }
                            onClick={() =>
                                change("/attach", "POST", {
                                    integrationId: repo,
                                    number: number.trim(),
                                })
                            }
                        >
                            {tr("Link issue")}
                        </Button>
                    </Space.Compact>
                    {!data.repos.length && (
                        <Link to={"/integrations?space=" + ticket.workspaceId}>
                            {tr("Connect a GitHub App repository")}
                        </Link>
                    )}
                </>
            ) : (
                <Typography.Text type="secondary">
                    Issue synchronization is not configured. Branch and pull request links still
                    work.
                </Typography.Text>
            )}
            {confirm && (
                <Modal
                    open
                    title={title}
                    onCancel={() => setConfirm(undefined)}
                    onOk={accept}
                    confirmLoading={busy}
                    cancelButtonProps={{ disabled: busy }}
                    closable={!busy}
                    maskClosable={!busy}
                    okText={confirm === "unlink" ? tr("Disconnect") : tr("Confirm")}
                    okButtonProps={{ danger: confirm === "unlink" || confirm.startsWith("force") }}
                >
                    <p>{description}</p>
                </Modal>
            )}
        </section>
    );
}
