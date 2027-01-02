import { useLocale } from "../../i18n/LocaleContext";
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
    const { t: tr } = useLocale();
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
                    <SafetyCertificateOutlined /> {tr("Security & governance")}
                </Space>
            }
            extra={
                <Button size="small" onClick={() => setRefresh((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
            }
        >
            {error && <Alert type="error" title={error} showIcon />}
            {notice && <Alert type="success" title={notice} showIcon />}
            {data && (
                <div className="governance-panel">
                    <div className="governance-summary">
                        <Statistic title={tr("Active members")} value={data.counts.members} />
                        <Statistic
                            title={tr("Authenticator enabled")}
                            value={data.counts.mfaEnabled}
                            suffix={"/ " + data.counts.members}
                        />
                        <Statistic
                            title={tr("Unexpired API tokens listed")}
                            value={data.tokens.length}
                        />
                    </div>
                    <Typography.Text type="secondary">
                        {tr(
                            "Policies apply to managed Spaces only. Independent Spaces, Google and GitHub integrations are not affected. New member restrictions do not remove existing members.",
                        )}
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
                            <Form.Item name="apiMode" label={tr("Public ticket API access")}>
                                <Select
                                    options={[
                                        { label: tr("Allow read & write"), value: "allow" },
                                        { label: tr("Read only"), value: "read_only" },
                                        { label: tr("Disabled"), value: "disabled" },
                                    ]}
                                />
                            </Form.Item>
                            <Form.Item name="tokenMaxDays" label={tr("Maximum token age")}>
                                <Select
                                    options={[7, 30, 90].map((n) => ({
                                        label: n + " days",
                                        value: n,
                                    }))}
                                />
                            </Form.Item>
                            <Form.Item
                                name="allowedDomain"
                                label={tr("Allowed email domain (optional)")}
                                extra="Exact domain for new members, also requires verified email."
                            >
                                <Input placeholder="example.com" maxLength={253} />
                            </Form.Item>
                            <Form.Item name="retentionDays" label={tr("Governance log retention")}>
                                <Select
                                    options={[90, 180, 365].map((n) => ({
                                        label: n + " days",
                                        value: n,
                                    }))}
                                />
                            </Form.Item>
                            <Form.Item
                                name="verifiedEmailRequired"
                                label={tr("Require verified email for new members")}
                                valuePropName="checked"
                            >
                                <Switch />
                            </Form.Item>
                        </div>
                        {owner && (
                            <Button htmlType="submit" type="primary" loading={busy}>
                                {tr("Save policy")}
                            </Button>
                        )}
                    </Form>
                    <Collapse
                        items={[
                            {
                                key: "tokens",
                                label: tr("API token inventory"),
                                children: (
                                    <>
                                        <Typography.Paragraph type="secondary">
                                            {tr(
                                                "Up to 200 unexpired tokens. Restricted tokens can become usable again when policy is relaxed; revoke permanently when necessary.",
                                            )}
                                        </Typography.Paragraph>
                                        <Table<Token>
                                            size="small"
                                            rowKey="id"
                                            dataSource={data.tokens}
                                            pagination={{ pageSize: 5 }}
                                            scroll={{ x: 650 }}
                                            columns={[
                                                {
                                                    title: tr("Token"),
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
                                                    title: tr("Scope"),
                                                    dataIndex: "scope",
                                                    render: (s) => <Tag>{s}</Tag>,
                                                },
                                                { title: tr("Expires"), dataIndex: "expiresAt" },
                                                {
                                                    title: tr("Policy"),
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
                                                                ? tr("Restricted")
                                                                : data.policy.apiMode ===
                                                                        "read_only" &&
                                                                    t.scope === "write"
                                                                  ? tr("Read only")
                                                                  : tr("Allowed")}
                                                        </Tag>
                                                    ),
                                                },
                                                ...(owner
                                                    ? [
                                                          {
                                                              title: tr("Action"),
                                                              render: (_: unknown, t: Token) => (
                                                                  <Popconfirm
                                                                      title={tr(
                                                                          "Permanently revoke this API token?",
                                                                      )}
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
                                                                          {tr("Revoke")}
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
                                label: tr("Governance audit log"),
                                children: (
                                    <>
                                        <Typography.Paragraph type="secondary">
                                            {tr(
                                                "Most recent 100 events. Retention is applied only when the owner explicitly purges old events.",
                                            )}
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
                                                    title: tr("Event"),
                                                    dataIndex: "action",
                                                    render: (a) => titles[a] ?? a,
                                                },
                                                {
                                                    title: tr("Actor"),
                                                    dataIndex: "actorName",
                                                    render: (n) => n ?? "Former member",
                                                },
                                                { title: tr("Date"), dataIndex: "createdAt" },
                                            ]}
                                        />
                                        {owner && (
                                            <Popconfirm
                                                title={
                                                    "Purge events older than " +
                                                    data.policy.retentionDays +
                                                    " days?"
                                                }
                                                description={tr(
                                                    "Deletes up to 10,000 old events permanently.",
                                                )}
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
                                                    {tr("Purge old events")}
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
