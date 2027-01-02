import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Empty, Select, Space, Tag, Typography } from "antd";
import { GithubOutlined, ReloadOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { integration, type GithubAppState } from "./IntegrationApi";
import { ticketError } from "../tickets/TicketApi";

export function GithubAppPanel({ space, onConnected }: { space: string; onConnected: () => void }) {
    const { t: tr } = useLocale();
    const base = "/spaces/" + space + "/github-app";
    const [data, setData] = useState<GithubAppState>();
    const [rev, setRev] = useState(0);
    const [selected, setSelected] = useState<string>();
    const [autoStatus, setAutoStatus] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    useEffect(() => {
        const ctl = new AbortController();
        integration<GithubAppState>(base, "GET", undefined, ctl.signal)
            .then((result) => {
                if (!ctl.signal.aborted) {
                    setData(result);
                    setError("");
                }
            })
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, rev]);
    async function authorize() {
        setBusy(true);
        setError("");
        try {
            const result = await integration<{ url: string }>(base + "/authorize", "POST");
            const url = new URL(result.url);
            if (url.origin !== "https://github.com" || url.pathname !== "/login/oauth/authorize")
                throw new Error("Unexpected GitHub authorization URL");
            window.location.assign(url.toString());
        } catch (e) {
            setError(ticketError(e));
            setBusy(false);
        }
    }
    async function connect() {
        const repo = data?.repos.find((r) => r.installationId + ":" + r.repositoryId === selected);
        if (!repo) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await integration(base + "/connect", "POST", {
                installationId: repo.installationId,
                repositoryId: repo.repositoryId,
                autoStatus,
            });
            setNotice(
                repo.repo +
                    " connected. Make a push or open a pull request to verify webhook delivery.",
            );
            setSelected(undefined);
            onConnected();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function forget() {
        setBusy(true);
        try {
            await integration(base + "/authorization", "DELETE");
            setSelected(undefined);
            setRev((v) => v + 1);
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
                    <GithubOutlined />
                    GitHub App <Tag color="blue">{tr("Recommended")}</Tag>
                </Space>
            }
            extra={
                <Button
                    type="text"
                    aria-label={tr("Refresh GitHub App")}
                    icon={<ReloadOutlined />}
                    onClick={() => setRev((v) => v + 1)}
                />
            }
        >
            {error && (
                <Alert type="error" showIcon message={error} className="integration-app-alert" />
            )}
            {notice && (
                <Alert type="success" showIcon message={notice} className="integration-app-alert" />
            )}
            {data && !data.configured ? (
                <Alert
                    type="info"
                    showIcon
                    message={tr("GitHub App is not configured on this server")}
                    description="A server administrator can enable secure repository selection. The manual webhook connection below remains available."
                />
            ) : (
                <>
                    <Typography.Paragraph type="secondary">
                        Install the GitHub App on selected repositories, authorize your GitHub
                        account and choose a repository you administer. NhipFlow receives
                        development and CI events without asking you to paste a personal access
                        token.
                    </Typography.Paragraph>
                    <Space wrap className="integration-app-actions">
                        {data?.installUrl && (
                            <Button
                                href={data.installUrl}
                                target="_blank"
                                rel="noreferrer"
                                icon={<GithubOutlined />}
                            >
                                {tr("1. Install on GitHub")}
                            </Button>
                        )}
                        <Button
                            type="primary"
                            icon={<SafetyCertificateOutlined />}
                            disabled={!data?.configured}
                            loading={busy}
                            onClick={authorize}
                        >
                            2. {data?.login ? tr("Authorize again") : tr("Authorize GitHub")}
                        </Button>
                        {data?.login && <Tag color="green">@{data.login}</Tag>}
                        {data?.login && (
                            <Button type="link" disabled={busy} onClick={forget}>
                                {tr("Clear authorization")}
                            </Button>
                        )}
                    </Space>
                    {data?.login && (
                        <div className="integration-app-select">
                            {data.truncated && (
                                <Alert
                                    type="warning"
                                    showIcon
                                    message="Only the first 10 installations and 300 repositories per installation are loaded."
                                />
                            )}
                            {data.repos.length === 0 ? (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr(
                                        "No administrative repositories available. Install the App and authorize again.",
                                    )}
                                />
                            ) : (
                                <>
                                    <Typography.Text strong>
                                        {tr("3. Select a repository")}
                                    </Typography.Text>
                                    <Select
                                        showSearch
                                        optionFilterProp="label"
                                        aria-label={tr("GitHub App repository")}
                                        placeholder={tr("Choose a repository")}
                                        value={selected}
                                        onChange={setSelected}
                                        options={data.repos.map((r) => ({
                                            value: r.installationId + ":" + r.repositoryId,
                                            label: r.repo + (r.private ? " · Private" : ""),
                                        }))}
                                    />
                                    <Checkbox
                                        checked={autoStatus}
                                        onChange={(e) => setAutoStatus(e.target.checked)}
                                    >
                                        {tr("Auto-update ticket status from push and PR events")}
                                    </Checkbox>
                                    <Typography.Text type="secondary">
                                        Connecting an existing manual repository upgrades it without
                                        losing ticket links. Repository activity is visible to users
                                        who can view the linked ticket. Authorization expires after
                                        10 minutes.
                                    </Typography.Text>
                                    <Button
                                        type="primary"
                                        loading={busy}
                                        disabled={!selected}
                                        onClick={connect}
                                    >
                                        {tr("Connect selected repository")}
                                    </Button>
                                </>
                            )}
                        </div>
                    )}
                </>
            )}
        </Card>
    );
}
