import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Collapse,
    Form,
    Input,
    Popconfirm,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tag,
    Typography,
} from "antd";
import { SafetyCertificateOutlined } from "@ant-design/icons";
import { request, ticketError } from "../tickets/TicketApi";
import "../auth/Security.css";

type Policy = {
    apiMode: "allow" | "read_only" | "disabled";
    tokenMaxDays: number;
    verifiedEmailRequired: boolean;
    allowedDomain: string | null;
    retentionDays: number;
    revision: number;
};
type Token = {
    id: string;
    name: string;
    scope: string;
    spaceName: string;
    ownerName: string;
    expiresAt: string;
    lastUsedAt: string | null;
    ageAllowed: number;
};
type Audit = {
    id: string;
    action: string;
    actorName: string | null;
    createdAt: string;
    details: Record<string, unknown>;
};
type Overview = {
    role: string;
    policy: Policy;
    counts: { members: number; mfaEnabled: number };
    tokens: Token[];
    events: Audit[];
};
const titles: Record<string, string> = {
    organization_created: "Organization created",
    organization_renamed: "Organization renamed",
    member_added: "Member added",
    member_removed: "Member removed",
    member_role_changed: "Member role changed",
    space_adopted: "Space adopted",
    policy_changed: "Security policy changed",
    token_created: "API token created",
    token_revoked: "API token revoked",
    audit_purged: "Old audit events purged",
};
export function GovernancePanel({ organizationId }: { organizationId: string }) {
    const [data, setData] = useState<Overview>();
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const [form] = Form.useForm<Policy>();
    const [refresh, setRefresh] = useState(0);
    const path = "/governance/" + organizationId;
    useEffect(() => {
        const ctl = new AbortController();
        request<{ data: Overview }>(path, "GET", undefined, ctl.signal)
            .then(({ data: r }) => {
                if (!ctl.signal.aborted) {
                    setData(r);
                    form.setFieldsValue(r.policy);
                    setError("");
                }
            })
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [path, refresh, form]);
    async function run(action: () => Promise<unknown>, msg: string) {
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await action();
            setNotice(msg);
            setRefresh((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const owner = data?.role === "owner";
    return (
        <Card
            className="governance-card"
            size="small"
            title={
                <Space>
                    <SafetyCertificateOutlined /> Security & governance
                </Space>
            }
            extra={
                <Button size="small" onClick={() => setRefresh((n) => n + 1)}>
                    Refresh
                </Button>
            }
        >
            {error && <Alert type="error" title={error} showIcon />}
            {notice && <Alert type="success" title={notice} showIcon />}
            {data && (
                <div className="governance-panel">
                    <div className="governance-summary">
                        <Statistic title="Active members" value={data.counts.members} />
                        <Statistic
                            title="Authenticator enabled"
                            value={data.counts.mfaEnabled}
                            suffix={"/ " + data.counts.members}
                        />
                        <Statistic title="Unexpired API tokens listed" value={data.tokens.length} />
                    </div>
                    <Typography.Text type="secondary">
                        Policies apply to managed Spaces only. Independent Spaces, Google and GitHub
                        integrations are not affected. New member restrictions do not remove
                        existing members.
                    </Typography.Text>
                    <Form
                        name="organization-governance-policy"
                        form={form}
                        layout="vertical"
                        disabled={!owner || busy}
                        onFinish={(values) =>
                            run(
                                () =>
                                    request(path + "/policy", "PUT", {
                                        ...values,
                                        allowedDomain: values.allowedDomain?.trim() || null,
                                        revision: data.policy.revision,
                                    }),
                                "Policy updated.",
                            )
                        }
                    >
                        <div className="governance-policy">
                            <Form.Item name="apiMode" label="Public ticket API access">
                                <Select
                                    options={[
                                        { label: "Allow read & write", value: "allow" },
                                        { label: "Read only", value: "read_only" },
                                        { label: "Disabled", value: "disabled" },
                                    ]}
                                />
                            </Form.Item>
                            <Form.Item name="tokenMaxDays" label="Maximum token age">
                                <Select
                                    options={[7, 30, 90].map((n) => ({
                                        label: n + " days",
                                        value: n,
                                    }))}
                                />
                            </Form.Item>
                            <Form.Item
                                name="allowedDomain"
                                label="Allowed email domain (optional)"
                                extra="Exact domain for new members, also requires verified email."
                            >
                                <Input placeholder="example.com" maxLength={253} />
                            </Form.Item>
                            <Form.Item name="retentionDays" label="Governance log retention">
                                <Select
                                    options={[90, 180, 365].map((n) => ({
                                        label: n + " days",
                                        value: n,
                                    }))}
                                />
                            </Form.Item>
                            <Form.Item
                                name="verifiedEmailRequired"
                                label="Require verified email for new members"
                                valuePropName="checked"
                            >
                                <Switch />
                            </Form.Item>
                        </div>
                        {owner && (
                            <Button htmlType="submit" type="primary" loading={busy}>
                                Save policy
                            </Button>
                        )}
                    </Form>
                    <Collapse
                        items={[
                            {
                                key: "tokens",
                                label: "API token inventory",
                                children: (
                                    <>
                                        <Typography.Paragraph type="secondary">
                                            Up to 200 unexpired tokens. Restricted tokens can become
                                            usable again when policy is relaxed; revoke permanently
                                            when necessary.
                                        </Typography.Paragraph>
                                        <Table<Token>
                                            size="small"
                                            rowKey="id"
                                            dataSource={data.tokens}
                                            pagination={{ pageSize: 5 }}
                                            scroll={{ x: 650 }}
                                            columns={[
                                                {
                                                    title: "Token",
                                                    dataIndex: "name",
                                                    render: (_, t) => (
                                                        <>
                                                            <Typography.Text strong>
                                                                {t.name}
                                                            </Typography.Text>
                                                            <Typography.Paragraph type="secondary">
                                                                {t.spaceName} · {t.ownerName}
                                                            </Typography.Paragraph>
                                                        </>
                                                    ),
                                                },
                                                {
                                                    title: "Scope",
                                                    dataIndex: "scope",
                                                    render: (s) => <Tag>{s}</Tag>,
                                                },
                                                { title: "Expires", dataIndex: "expiresAt" },
                                                {
                                                    title: "Policy",
                                                    render: (_, t) => (
                                                        <Tag
                                                            color={
                                                                data.policy.apiMode ===
                                                                    "disabled" || !t.ageAllowed
                                                                    ? "red"
                                                                    : data.policy.apiMode ===
                                                                            "read_only" &&
                                                                        t.scope === "write"
                                                                      ? "gold"
                                                                      : "green"
                                                            }
                                                        >
                                                            {data.policy.apiMode === "disabled" ||
                                                            !t.ageAllowed
                                                                ? "Restricted"
                                                                : data.policy.apiMode ===
                                                                        "read_only" &&
                                                                    t.scope === "write"
                                                                  ? "Read only"
                                                                  : "Allowed"}
                                                        </Tag>
                                                    ),
                                                },
                                                ...(owner
                                                    ? [
                                                          {
                                                              title: "Action",
                                                              render: (_: unknown, t: Token) => (
                                                                  <Popconfirm
                                                                      title="Permanently revoke this API token?"
                                                                      onConfirm={() =>
                                                                          run(
                                                                              () =>
                                                                                  request(
                                                                                      path +
                                                                                          "/tokens/" +
                                                                                          t.id,
                                                                                      "DELETE",
                                                                                  ),
                                                                              "Token revoked.",
                                                                          )
                                                                      }
                                                                  >
                                                                      <Button
                                                                          danger
                                                                          size="small"
                                                                          disabled={busy}
                                                                      >
                                                                          Revoke
                                                                      </Button>
                                                                  </Popconfirm>
                                                              ),
                                                          },
                                                      ]
                                                    : []),
                                            ]}
                                        />
                                    </>
                                ),
                            },
                            {
                                key: "audit",
                                label: "Governance audit log",
                                children: (
                                    <>
                                        <Typography.Paragraph type="secondary">
                                            Most recent 100 events. Retention is applied only when
                                            the owner explicitly purges old events.
                                        </Typography.Paragraph>
                                        <Table<Audit>
                                            size="small"
                                            rowKey="id"
                                            dataSource={data.events}
                                            pagination={{ pageSize: 5 }}
                                            scroll={{ x: 590 }}
                                            expandable={{
                                                expandedRowRender: (e) => (
                                                    <pre
                                                        style={{
                                                            whiteSpace: "pre-wrap",
                                                            overflowWrap: "anywhere",
                                                        }}
                                                    >
                                                        {JSON.stringify(e.details, null, 2)}
                                                    </pre>
                                                ),
                                            }}
                                            columns={[
                                                {
                                                    title: "Event",
                                                    dataIndex: "action",
                                                    render: (a) => titles[a] ?? a,
                                                },
                                                {
                                                    title: "Actor",
                                                    dataIndex: "actorName",
                                                    render: (n) => n ?? "Former member",
                                                },
                                                { title: "Date", dataIndex: "createdAt" },
                                            ]}
                                        />
                                        {owner && (
                                            <Popconfirm
                                                title={
                                                    "Purge events older than " +
                                                    data.policy.retentionDays +
                                                    " days?"
                                                }
                                                description="Deletes up to 10,000 old events permanently."
                                                onConfirm={() =>
                                                    run(
                                                        () =>
                                                            request(path + "/purge", "POST", {
                                                                confirm: true,
                                                            }),
                                                        "Retention cleanup completed.",
                                                    )
                                                }
                                            >
                                                <Button danger disabled={busy}>
                                                    Purge old events
                                                </Button>
                                            </Popconfirm>
                                        )}
                                    </>
                                ),
                            },
                        ]}
                    />
                </div>
            )}
        </Card>
    );
}
