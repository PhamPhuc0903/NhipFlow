import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Select, Space, Tag, Typography } from "antd";
import {
    GithubOutlined,
    BranchesOutlined,
    LinkOutlined,
    PullRequestOutlined,
    CheckCircleOutlined,
    CodeOutlined,
    CommentOutlined,
} from "@ant-design/icons";
import type { Ticket } from "@ticket/shared";
import { GithubIssueTicketPanel } from "./GithubIssuesPanel";
import { integration, type TicketIntegration } from "./IntegrationApi";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import "./Integrations.css";
import dayjs from "dayjs";

export function GithubTicketPanel({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const base = "/tickets/" + ticket.id;
    const [data, setData] = useState<TicketIntegration>();
    const [repo, setRepo] = useState<string>();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [rev, setRev] = useState(0);
    const live = useLiveRevision();
    useEffect(() => {
        const ctl = new AbortController();
        integration<TicketIntegration>(base, "GET", undefined, ctl.signal)
            .then(setData)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, rev, live]);
    async function change(id: string, method: string) {
        setBusy(true);
        setError("");
        try {
            await integration(base + "/repos/" + id, method);
            setRepo(undefined);
            setRev((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    if (!data && !error) return null;
    const linked = data?.repos.filter((r) => r.linkId) ?? [];
    const available = data?.repos.filter((r) => r.enabled && !r.linkId) ?? [];
    const key = "TM-" + ticket.id;
    const branch = "feature/" + key;
    const groups = [
        { title: tr("Branches"), kinds: ["branch"], icon: <BranchesOutlined /> },
        { title: "Commits", kinds: ["commit"], icon: <CodeOutlined /> },
        {
            title: tr("Pull requests & reviews"),
            kinds: ["pull_request", "review"],
            icon: <PullRequestOutlined />,
        },
        {
            title: tr("CI / CD checks"),
            kinds: ["check_run", "workflow_run"],
            icon: <CheckCircleOutlined />,
        },
    ];
    const stateColor = (state: string) =>
        ["success", "merged", "approved", "pushed", "active"].includes(state)
            ? "green"
            : [
                    "failure",
                    "changes_requested",
                    "timed_out",
                    "action_required",
                    "startup_failure",
                ].includes(state)
              ? "red"
              : ["open", "in_progress", "queued", "requested", "pending", "waiting"].includes(state)
                ? "blue"
                : undefined;
    return (
        <Card
            className="integration-ticket"
            size="small"
            title={
                <Space>
                    <GithubOutlined />
                    {tr("Development")}
                </Space>
            }
        >
            {error && <Alert type="error" message={error} />}
            <GithubIssueTicketPanel key={ticket.id} ticket={ticket} />
            <Typography.Text type="secondary">{tr("Ticket key")}</Typography.Text>
            <Typography.Paragraph copyable className="integration-code">
                {key}
            </Typography.Paragraph>
            {ticket.canEdit && available.length > 0 && (
                <Space.Compact block>
                    <Select
                        value={repo}
                        aria-label={tr("Repository")}
                        placeholder={tr("Link a repository")}
                        onChange={setRepo}
                        options={available.map((r) => ({ value: r.id, label: r.repo }))}
                        style={{ flex: 1 }}
                    />
                    <Button
                        aria-label={tr("Link repository")}
                        icon={<LinkOutlined />}
                        disabled={!repo}
                        loading={busy}
                        onClick={() => repo && change(repo, "PUT")}
                    >
                        {tr("Link")}
                    </Button>
                </Space.Compact>
            )}
            {linked.map((r) => (
                <div className="integration-artifact" key={r.id}>
                    <Space>
                        <GithubOutlined />
                        <a href={"https://github.com/" + r.repo} target="_blank" rel="noreferrer">
                            {r.repo}
                        </a>
                        {r.mode === "app" && <Tag>App</Tag>}
                        {!r.enabled && <Tag>{tr("Disabled")}</Tag>}
                    </Space>
                    {ticket.canEdit && (
                        <Button
                            size="small"
                            type="link"
                            disabled={busy}
                            onClick={() => change(r.id, "DELETE")}
                        >
                            {tr("Unlink")}
                        </Button>
                    )}
                </div>
            ))}
            {!linked.length ? (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={tr("No linked repositories")}
                />
            ) : (
                <div className="integration-dev-group">
                    <Typography.Text type="secondary">
                        {tr("Create a branch in your repository")}
                    </Typography.Text>
                    <Typography.Paragraph copyable code className="integration-code">
                        {"git switch -c " + branch}
                    </Typography.Paragraph>
                    <Typography.Text type="secondary">
                        Use the ticket key in a branch or PR title to automatically link activity.
                    </Typography.Text>
                    {linked
                        .filter((r) => r.enabled)
                        .map((r) => (
                            <div key={r.id}>
                                <Button
                                    type="link"
                                    size="small"
                                    href={
                                        "https://github.com/" +
                                        r.repo +
                                        "/compare/" +
                                        encodeURIComponent(branch) +
                                        "?expand=1"
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    icon={<PullRequestOutlined />}
                                >
                                    {tr("Open PR in")} {r.repo}
                                </Button>
                            </div>
                        ))}
                </div>
            )}
            {groups.map((group) => {
                const artifacts = data?.artifacts.filter((a) => group.kinds.includes(a.kind)) ?? [];
                if (!artifacts.length) return null;
                return (
                    <div className="integration-dev-group" key={group.title}>
                        <Typography.Text strong>
                            {group.icon} {group.title} ({artifacts.length})
                        </Typography.Text>
                        {artifacts.map((a) => (
                            <div className="integration-artifact" key={a.repo + a.kind + a.ref}>
                                <div className="integration-artifact-main">
                                    <a href={a.url} target="_blank" rel="noreferrer">
                                        {a.kind === "review" && <CommentOutlined />}{" "}
                                        {a.kind === "pull_request" ? "#" + a.ref + " " : ""}
                                        {a.title}
                                    </a>
                                    <Typography.Text
                                        type="secondary"
                                        style={{ display: "block", fontSize: 12 }}
                                    >
                                        {a.repo} · {dayjs(a.updatedAt).format("MMM D, HH:mm")}
                                    </Typography.Text>
                                </div>
                                <Tag color={stateColor(a.state)}>
                                    {a.state.replaceAll("_", " ")}
                                </Tag>
                            </div>
                        ))}
                    </div>
                );
            })}
        </Card>
    );
}
