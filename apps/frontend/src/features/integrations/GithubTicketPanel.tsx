import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Select, Space, Tag, Typography } from "antd";
import { GithubOutlined, BranchesOutlined, LinkOutlined } from "@ant-design/icons";
import type { Ticket } from "@ticket/shared";
import { integration, type TicketIntegration } from "./IntegrationApi";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import "./Integrations.css";

export function GithubTicketPanel({ ticket }: { ticket: Ticket }) {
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
    return (
        <Card
            className="integration-ticket"
            size="small"
            title={
                <Space>
                    <GithubOutlined />
                    Development
                </Space>
            }
        >
            {error && <Alert type="error" message={error} />}
            <Typography.Text type="secondary">Ticket key</Typography.Text>
            <Typography.Paragraph copyable className="integration-code">
                {"TM-" + ticket.id}
            </Typography.Paragraph>
            {ticket.canEdit && available.length > 0 && (
                <Space.Compact block>
                    <Select
                        value={repo}
                        aria-label="Repository"
                        placeholder="Link a repository"
                        onChange={setRepo}
                        options={available.map((r) => ({ value: r.id, label: r.repo }))}
                        style={{ flex: 1 }}
                    />
                    <Button
                        aria-label="Link repository"
                        icon={<LinkOutlined />}
                        disabled={!repo}
                        loading={busy}
                        onClick={() => repo && change(repo, "PUT")}
                    >
                        Link
                    </Button>
                </Space.Compact>
            )}
            {linked.map((r) => (
                <div className="integration-artifact" key={r.id}>
                    <Space>
                        <GithubOutlined />
                        {r.repo}
                        {!r.enabled && <Tag>Disabled</Tag>}
                    </Space>
                    {ticket.canEdit && (
                        <Button
                            size="small"
                            type="link"
                            disabled={busy}
                            onClick={() => change(r.id, "DELETE")}
                        >
                            Unlink
                        </Button>
                    )}
                </div>
            ))}
            {!linked.length ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No linked repositories" />
            ) : (
                <Typography.Paragraph type="secondary">
                    Include the key in a branch, commit message or pull request to link development
                    activity.
                </Typography.Paragraph>
            )}
            {data?.artifacts.map((a) => (
                <div className="integration-artifact" key={a.repo + a.kind + a.ref}>
                    <a href={a.url} target="_blank" rel="noreferrer">
                        <BranchesOutlined /> {a.kind === "pull_request" ? "#" + a.ref + " " : ""}
                        {a.title}
                    </a>
                    <Tag>{a.state}</Tag>
                </div>
            ))}
        </Card>
    );
}
