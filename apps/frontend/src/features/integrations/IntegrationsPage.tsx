import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Spin,
    Switch,
    Table,
    Tabs,
    Tag,
    Typography,
} from "antd";
import { ApiOutlined, GithubOutlined, ReloadOutlined } from "@ant-design/icons";
import { Link, useSearchParams } from "react-router-dom";
import { GithubIssueImport } from "./GithubIssuesPanel";
import { GithubAppPanel } from "./GithubAppPanel";
import dayjs from "dayjs";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import {
    integration,
    type TokenRow,
    type GithubConfig,
    type Secret,
    type Execution,
} from "./IntegrationApi";
import "./Integrations.css";

const formatDate = (s: string | null) => (s ? dayjs(s).format("MMM D, YYYY HH:mm") : "—");
function SecretDialog({ value, onClose }: { value: Secret; onClose: () => void }) {
    return (
        <Modal
            title={value.url ? "Webhook setup" : "Copy your API token"}
            open
            onCancel={onClose}
            onOk={onClose}
            cancelButtonProps={{ style: { display: "none" } }}
            okText="Done"
        >
            <Alert
                type="warning"
                showIcon
                message="This secret is shown only once. Store it safely."
            />
            {value.url && (
                <>
                    <Typography.Text strong>Payload URL</Typography.Text>
                    <Input value={value.url} readOnly onFocus={(e) => e.target.select()} />
                </>
            )}
            <Typography.Text strong>Secret</Typography.Text>
            <Input.TextArea
                value={value.secret}
                readOnly
                autoSize
                onFocus={(e) => e.target.select()}
            />
            {value.url && (
                <p>
                    GitHub → Repository Settings → Webhooks → Add webhook. Use application/json,
                    paste the secret and select Push and Pull requests. A public HTTPS URL is
                    required for external deliveries.
                </p>
            )}
        </Modal>
    );
}

function TokenPanel({ space, viewer }: { space: string; viewer: boolean }) {
    const base = "/spaces/" + space + "/tokens";
    const [items, setItems] = useState<TokenRow[]>();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [rev, setRev] = useState(0);
    const [secret, setSecret] = useState<Secret>();
    const [form] = Form.useForm();
    useEffect(() => {
        const ctl = new AbortController();
        integration<TokenRow[]>(base, "GET", undefined, ctl.signal)
            .then(setItems)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, rev]);
    async function create(values: unknown) {
        setBusy(true);
        setError("");
        try {
            setSecret(await integration<Secret>(base, "POST", values));
            form.resetFields();
            setRev((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function revoke(id: string) {
        setBusy(true);
        setError("");
        try {
            await integration("/tokens/" + id, "DELETE");
            setRev((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="integration-stack">
            <Card
                title={
                    <Space>
                        <ApiOutlined />
                        Create an API token
                    </Space>
                }
            >
                <Typography.Paragraph type="secondary">
                    Connect your scripts using a Space-scoped bearer token. Permissions follow your
                    membership and ticket access.
                </Typography.Paragraph>
                <Form
                    form={form}
                    layout="vertical"
                    initialValues={{ scope: "read", days: 30 }}
                    onFinish={create}
                >
                    <div className="integration-form">
                        <Form.Item
                            name="name"
                            label="Token name"
                            rules={[{ required: true, whitespace: true, max: 100 }]}
                        >
                            <Input placeholder="Reporting script" maxLength={100} />
                        </Form.Item>
                        <Form.Item name="scope" label="Scope">
                            <Select
                                options={[
                                    { value: "read", label: "Read only" },
                                    {
                                        value: "write",
                                        label: "Read + create / move",
                                        disabled: viewer,
                                    },
                                ]}
                            />
                        </Form.Item>
                        <Form.Item name="days" label="Expires in">
                            <Select
                                options={[7, 30, 90].map((d) => ({ value: d, label: d + " days" }))}
                            />
                        </Form.Item>
                        <Button type="primary" htmlType="submit" loading={busy}>
                            Generate token
                        </Button>
                    </div>
                </Form>
            </Card>
            {error && <Alert type="error" showIcon message={error} />}
            <Card
                title="Your tokens"
                extra={
                    <Button icon={<ReloadOutlined />} onClick={() => setRev((n) => n + 1)}>
                        Refresh
                    </Button>
                }
            >
                <Table<TokenRow>
                    rowKey="id"
                    loading={!items && !error}
                    dataSource={items ?? []}
                    pagination={{ pageSize: 8 }}
                    scroll={{ x: 780 }}
                    columns={[
                        { title: "Name", dataIndex: "name" },
                        {
                            title: "Scope",
                            dataIndex: "scope",
                            render: (v) => (
                                <Tag color={v === "write" ? "geekblue" : undefined}>{v}</Tag>
                            ),
                        },
                        { title: "Expires", dataIndex: "expiresAt", render: formatDate },
                        { title: "Last used", dataIndex: "lastUsedAt", render: formatDate },
                        {
                            title: "Status",
                            render: (_, r) =>
                                r.revokedAt ? (
                                    <Tag>Revoked</Tag>
                                ) : dayjs(r.expiresAt).isBefore(dayjs()) ? (
                                    <Tag>Expired</Tag>
                                ) : (
                                    <Tag color="green">Active</Tag>
                                ),
                        },
                        {
                            title: "",
                            render: (_, r) => (
                                <Button
                                    danger
                                    disabled={busy || !!r.revokedAt}
                                    onClick={() =>
                                        Modal.confirm({
                                            title: "Revoke this token?",
                                            content: "Calls using the token will stop working.",
                                            onOk: () => revoke(r.id),
                                        })
                                    }
                                >
                                    Revoke
                                </Button>
                            ),
                        },
                    ]}
                />
            </Card>
            <Card title="API quick start">
                <Typography.Paragraph type="secondary">
                    GET returns up to 100 visible tickets. Send nextCursor as the after query
                    parameter for the next page. POST creates a ticket; PATCH on a ticket ID changes
                    status. Delete and assignment changes are not exposed.
                </Typography.Paragraph>
                <Typography.Paragraph code copyable className="integration-code">
                    {'curl -H "Authorization: Bearer YOUR_TOKEN" "' +
                        window.location.origin +
                        "/api/v1/spaces/" +
                        space +
                        '/tickets"'}
                </Typography.Paragraph>
            </Card>
            {secret && <SecretDialog value={secret} onClose={() => setSecret(undefined)} />}
        </div>
    );
}
function GithubPanel({ space }: { space: string }) {
    const base = "/spaces/" + space + "/github";
    const [data, setData] = useState<GithubConfig>();
    const [rev, setRev] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [secret, setSecret] = useState<Secret>();
    const [form] = Form.useForm();
    useEffect(() => {
        const ctl = new AbortController();
        integration<GithubConfig>(base, "GET", undefined, ctl.signal)
            .then(setData)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [base, rev]);
    async function mutate(path: string, method: string, body?: unknown, showSecret = false) {
        setBusy(true);
        setError("");
        try {
            const result = await integration<Secret>(path, method, body);
            if (showSecret) {
                setSecret(result);
                form.resetFields();
            }
            setRev((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="integration-stack">
            {error && <Alert type="error" showIcon message={error} />}
            {data && !data.configured && (
                <Alert
                    type="warning"
                    showIcon
                    message="Manual GitHub webhooks are not configured on this server"
                    description="Ask your server administrator to set TM_INTEGRATIONS_KEY."
                />
            )}
            <GithubAppPanel space={space} onConnected={() => setRev((n) => n + 1)} />
            <GithubIssueImport key={space} space={space} revision={rev} />
            <Card
                title={
                    <Space>
                        <GithubOutlined />
                        Manual webhook connection
                    </Space>
                }
            >
                <Typography.Paragraph type="secondary">
                    Link tickets to branches, commits and pull requests using the ticket's GitHub
                    key. Automated status changes are optional.
                </Typography.Paragraph>
                <Form
                    form={form}
                    layout="vertical"
                    initialValues={{ autoStatus: false }}
                    onFinish={(v) => mutate(base, "POST", v, true)}
                >
                    <div className="integration-form integration-github-form">
                        <Form.Item name="repo" label="Repository" rules={[{ required: true }]}>
                            <Input placeholder="owner/repository" />
                        </Form.Item>
                        <Form.Item
                            label="Auto-update status"
                            name="autoStatus"
                            valuePropName="checked"
                        >
                            <Switch />
                        </Form.Item>
                        <Button
                            type="primary"
                            htmlType="submit"
                            disabled={!data?.configured}
                            loading={busy}
                        >
                            Connect
                        </Button>
                    </div>
                </Form>
            </Card>
            <Card
                title="Connected repositories"
                extra={
                    <Button icon={<ReloadOutlined />} onClick={() => setRev((n) => n + 1)}>
                        Refresh
                    </Button>
                }
            >
                {!data && !error ? (
                    <Spin />
                ) : !data?.repos.length ? (
                    <Empty description="No repositories connected" />
                ) : (
                    data.repos.map((repo) => (
                        <div className="integration-repo" key={repo.id}>
                            <div>
                                <a
                                    href={"https://github.com/" + repo.repo}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    <Typography.Text strong>{repo.repo}</Typography.Text>
                                </a>{" "}
                                <Tag>{repo.mode === "app" ? "GitHub App" : "Webhook"}</Tag>
                                <Tag
                                    color={
                                        repo.revoked
                                            ? "red"
                                            : !repo.enabled
                                              ? "default"
                                              : repo.lastDeliveryAt
                                                ? "green"
                                                : "gold"
                                    }
                                >
                                    {repo.revoked
                                        ? "Reauthorize required"
                                        : !repo.enabled
                                          ? "Disabled"
                                          : repo.lastDeliveryAt
                                            ? "Webhook verified"
                                            : "Awaiting delivery"}
                                </Tag>
                                {repo.lastDeliveryAt && (
                                    <div>
                                        <Typography.Text type="secondary">
                                            Last delivery: {formatDate(repo.lastDeliveryAt)}
                                        </Typography.Text>
                                    </div>
                                )}
                                {repo.url && (
                                    <Typography.Paragraph
                                        type="secondary"
                                        copyable
                                        className="integration-code"
                                    >
                                        {repo.url}
                                    </Typography.Paragraph>
                                )}
                                <a
                                    href={
                                        "https://github.com/" +
                                        repo.repo +
                                        "/settings/" +
                                        (repo.mode === "app" ? "installations" : "hooks")
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Manage on GitHub
                                </a>
                            </div>
                            <Space wrap>
                                <span>
                                    Enabled{" "}
                                    <Switch
                                        size="small"
                                        checked={repo.enabled}
                                        disabled={busy || repo.revoked}
                                        onChange={(enabled) =>
                                            mutate("/github/" + repo.id, "PATCH", { enabled })
                                        }
                                    />
                                </span>
                                <span>
                                    Auto status{" "}
                                    <Switch
                                        size="small"
                                        checked={repo.autoStatus}
                                        disabled={busy}
                                        onChange={(autoStatus) =>
                                            mutate("/github/" + repo.id, "PATCH", { autoStatus })
                                        }
                                    />
                                </span>
                                {repo.mode !== "app" && (
                                    <Button
                                        disabled={busy}
                                        onClick={() =>
                                            Modal.confirm({
                                                title: "Rotate webhook secret?",
                                                content:
                                                    "Update the secret in GitHub after rotation.",
                                                onOk: () =>
                                                    mutate(
                                                        "/github/" + repo.id + "/rotate",
                                                        "POST",
                                                        {},
                                                        true,
                                                    ),
                                            })
                                        }
                                    >
                                        Rotate secret
                                    </Button>
                                )}
                                <Button
                                    danger
                                    disabled={busy}
                                    onClick={() =>
                                        Modal.confirm({
                                            title: "Remove repository?",
                                            content:
                                                "All ticket links and delivery history for this repository will be removed.",
                                            onOk: () => mutate("/github/" + repo.id, "DELETE"),
                                        })
                                    }
                                >
                                    Remove
                                </Button>
                            </Space>
                        </div>
                    ))
                )}
            </Card>
            <Card title="Recent webhook deliveries">
                <Table
                    rowKey={(r) => r.repo + r.id}
                    dataSource={data?.deliveries ?? []}
                    pagination={{ pageSize: 8 }}
                    scroll={{ x: 650 }}
                    columns={[
                        { title: "Repository", dataIndex: "repo" },
                        { title: "Event", dataIndex: "event" },
                        { title: "Matched", dataIndex: "matched" },
                        { title: "Moved", dataIndex: "moved" },
                        { title: "Received", dataIndex: "createdAt", render: formatDate },
                    ]}
                />
            </Card>
            {secret && <SecretDialog value={secret} onClose={() => setSecret(undefined)} />}
        </div>
    );
}
function History({ space }: { space: string }) {
    const [rows, setRows] = useState<Execution[]>();
    const [error, setError] = useState("");
    const [rev, setRev] = useState(0);
    useEffect(() => {
        const ctl = new AbortController();
        integration<Execution[]>("/spaces/" + space + "/executions", "GET", undefined, ctl.signal)
            .then(setRows)
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [space, rev]);
    return (
        <Card
            title="Latest 100 rule executions"
            extra={
                <Space>
                    <Link to="/workflows">Manage rules</Link>
                    <Button icon={<ReloadOutlined />} onClick={() => setRev((n) => n + 1)}>
                        Refresh
                    </Button>
                </Space>
            }
        >
            {error && <Alert type="error" message={error} />}
            <Table
                rowKey="id"
                dataSource={rows ?? []}
                loading={!rows && !error}
                pagination={{ pageSize: 10 }}
                scroll={{ x: 780 }}
                columns={[
                    { title: "Rule", dataIndex: "rule" },
                    {
                        title: "Ticket",
                        render: (_, r) => (
                            <Link to={"/tasks/tickets/" + r.ticketId}>{r.title}</Link>
                        ),
                    },
                    {
                        title: "Trigger",
                        dataIndex: "triggerType",
                        render: (v) => v.replaceAll("_", " "),
                    },
                    { title: "Action", dataIndex: "action" },
                    {
                        title: "Result",
                        dataIndex: "result",
                        render: (v) => (
                            <Tag
                                color={
                                    v === "applied"
                                        ? "green"
                                        : v.startsWith("skipped")
                                          ? "gold"
                                          : undefined
                                }
                            >
                                {v.replaceAll("_", " ")}
                            </Tag>
                        ),
                    },
                    { title: "Time", dataIndex: "createdAt", render: formatDate },
                ]}
            />
        </Card>
    );
}

export default function IntegrationsPage() {
    const { workspaces, error } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const [spaceId, setSpace] = useState(() => params.get("space") ?? "");
    const [githubNotice, setGithubNotice] = useState(() => params.get("githubApp") ?? "");
    useEffect(() => {
        if (!params.has("githubApp")) return;
        const next = new URLSearchParams(params);
        next.delete("githubApp");
        setParams(next, { replace: true });
    }, [params, setParams]);
    const space = workspaces?.find((w) => w.id === spaceId) ?? workspaces?.[0];
    const manager = space?.role === "owner" || space?.role === "admin";
    return (
        <section className="integration-page">
            <div className="tm-page-heading">
                <div>
                    <h1>Integrations</h1>
                    <p className="tm-page-subtitle">
                        Connect development activity, manage API access and inspect automation runs.
                    </p>
                </div>
                <Select
                    aria-label="Select Space"
                    style={{ minWidth: 200 }}
                    value={space?.id}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    onChange={setSpace}
                    placeholder="Select Space"
                />
            </div>
            {error && <Alert type="error" message={error} />}
            {githubNotice && (
                <Alert
                    type={githubNotice === "authorized" ? "success" : "warning"}
                    message={
                        githubNotice === "authorized"
                            ? "GitHub authorized. Select a repository to finish connecting."
                            : "GitHub authorization failed or expired. Try again."
                    }
                    closable
                    onClose={() => setGithubNotice("")}
                    className="integration-app-alert"
                />
            )}
            {!workspaces && !error ? (
                <Spin />
            ) : !space ? (
                <Empty description="Join or create a Space first" />
            ) : (
                <Tabs
                    key={space.id}
                    defaultActiveKey={manager ? "github" : "tokens"}
                    items={[
                        ...(manager
                            ? [
                                  {
                                      key: "github",
                                      label: "GitHub",
                                      children: <GithubPanel space={space.id} />,
                                  },
                                  {
                                      key: "automation",
                                      label: "Automation history",
                                      children: <History space={space.id} />,
                                  },
                              ]
                            : []),
                        {
                            key: "tokens",
                            label: "API tokens",
                            children: (
                                <TokenPanel space={space.id} viewer={space.role === "viewer"} />
                            ),
                        },
                    ]}
                />
            )}
        </section>
    );
}
