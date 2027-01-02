import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Segmented,
    Select,
    Skeleton,
    Space,
    Switch,
    Tag,
    message,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import type { ManagedPortalArticle, PortalAdmin, TaskWorkspace } from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import { portalApi } from "./PortalApi";
import { CommunicationAdmin } from "./CommunicationAdmin";
import { ServiceOperationsPanel } from "./ServiceOperationsPanel";
import { ServiceRoutingPanel } from "./ServiceRoutingPanel";
import "./Portal.css";

type ArticleInput = Omit<ManagedPortalArticle, "id" | "revision">;
function ArticleEditor({
    space,
    article,
    done,
    close,
}: {
    space: string;
    article?: ManagedPortalArticle;
    done: () => void;
    close: () => void;
}) {
    const { t: tr } = useLocale();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function save(values: ArticleInput) {
        setBusy(true);
        setError("");
        try {
            await portalApi.saveArticle(space, values, article);
            done();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={article ? tr("Edit article") : tr("New help article")}
            footer={null}
            onCancel={busy ? undefined : close}
            closable={!busy}
        >
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                layout="vertical"
                initialValues={article ?? { published: false }}
                onFinish={save}
                disabled={busy}
            >
                <Form.Item
                    name="title"
                    label={tr("Title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={160} />
                </Form.Item>
                <Form.Item
                    name="category"
                    label={tr("Category")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={80} />
                </Form.Item>
                <Form.Item
                    name="body"
                    label={tr("Article content")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input.TextArea rows={8} maxLength={12000} showCount />
                </Form.Item>
                <Form.Item
                    name="published"
                    label={tr("Publish to customers")}
                    valuePropName="checked"
                >
                    <Switch />
                </Form.Item>
                <Button type="primary" loading={busy} htmlType="submit" block>
                    {tr("Save article")}
                </Button>
            </Form>
        </Modal>
    );
}
function Desk({ space, initialTab }: { space: TaskWorkspace; initialTab: string }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<PortalAdmin | null>(null);
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);
    const [tab, setTab] = useState(initialTab);
    const [handle, setHandle] = useState("");
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<ManagedPortalArticle | "new" | null>(null);
    useEffect(() => {
        const c = new AbortController();
        portalApi
            .admin(space.id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setData(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space.id, tick]);
    async function run(fn: () => Promise<unknown>, after?: () => void) {
        if (busy) return;
        setBusy(true);
        try {
            await fn();
            after?.();
            setTick((n) => n + 1);
            message.success(tr("Saved"));
        } catch (e) {
            message.error(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const stats = data?.stats;
    return (
        <div className="portal-admin">
            <div className="portal-admin-head">
                <div>
                    <h1>{tr("Service desk")}</h1>
                    <p>
                        {tr(
                            "Manage customer access, publish services and monitor customer satisfaction.",
                        )}
                    </p>
                </div>
                <Space wrap>
                    <Link to={"/portal?space=" + space.id}>
                        <Button>{tr("Customer portal")}</Button>
                    </Link>
                    <Button icon={<ReloadOutlined />} onClick={() => setTick((n) => n + 1)}>
                        {tr("Refresh")}
                    </Button>
                </Space>
            </div>
            {error ? (
                <Alert type="error" message={error} />
            ) : !data ? (
                <Skeleton active />
            ) : (
                <>
                    {tab !== "Operations" && tab !== "Routing" && (
                        <div className="portal-stats">
                            {[
                                ["Visible requests", stats?.requests],
                                ["Resolved", stats?.resolved],
                                ["CSAT (out of 5)", stats?.averageRating?.toFixed(2) ?? "—"],
                                ["Ratings received", stats?.ratings],
                                ["SLA met", stats?.resolutionMet],
                                ["SLA missed", stats?.resolutionMissed],
                            ].map(([label, value]) => (
                                <Card key={label}>
                                    <p>{label}</p>
                                    <strong>{value}</strong>
                                </Card>
                            ))}
                        </div>
                    )}
                    <Segmented
                        options={[
                            "Catalog",
                            "Operations",
                            "Routing",
                            "Customers",
                            "Knowledge base",
                            "Communication",
                        ]}
                        value={tab}
                        onChange={setTab}
                    />
                    {tab === "Catalog" ? (
                        <Card
                            title={tr("Published services")}
                            extra={
                                <Link to={"/requests?space=" + space.id}>{tr("Manage forms")}</Link>
                            }
                        >
                            <Alert
                                type="info"
                                showIcon
                                message="Only enabled forms explicitly published here appear in the customer portal. Changes to published forms are visible immediately."
                            />
                            {data.forms.map((f) => (
                                <div className="portal-admin-row" key={f.id}>
                                    <div>
                                        <strong>{f.name}</strong>
                                        <p>{f.enabled ? tr("Accepting requests") : tr("Closed")}</p>
                                    </div>
                                    <Space>
                                        <Tag color={f.published ? "green" : "default"}>
                                            {f.published ? tr("Published") : tr("Not published")}
                                        </Tag>
                                        <Switch
                                            aria-label={"Publish " + f.name}
                                            checked={f.published}
                                            disabled={busy || (!f.enabled && !f.published)}
                                            onChange={(published) =>
                                                void run(() =>
                                                    portalApi.publish(space.id, f.id, published),
                                                )
                                            }
                                        />
                                    </Space>
                                </div>
                            ))}
                            {!data.forms.length && (
                                <Empty description={tr("Create a request form first")} />
                            )}
                        </Card>
                    ) : tab === "Customers" ? (
                        <Card title={tr("Customer access")}>
                            <Alert
                                type="info"
                                showIcon
                                message="Customers need a registered NhipFlow account. Portal access does not grant Space membership or ticket permissions."
                            />
                            <div className="portal-invite">
                                <Input
                                    aria-label={tr("Customer username or email")}
                                    placeholder={tr("Registered username or email")}
                                    value={handle}
                                    onChange={(e) => setHandle(e.target.value)}
                                />
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    loading={busy}
                                    disabled={!handle.trim()}
                                    onClick={() =>
                                        void run(
                                            () => portalApi.invite(space.id, handle),
                                            () => setHandle(""),
                                        )
                                    }
                                >
                                    {tr("Grant access")}
                                </Button>
                            </div>
                            {data.customers.map((c) => (
                                <div className="portal-admin-row" key={c.id}>
                                    <div>
                                        <strong>{c.name}</strong>
                                        <p>@{c.username}</p>
                                    </div>
                                    <Space>
                                        <Tag color={c.enabled ? "green" : "default"}>
                                            {c.enabled ? tr("Active") : tr("Revoked")}
                                        </Tag>
                                        {c.enabled ? (
                                            <Popconfirm
                                                title={tr("Revoke portal access?")}
                                                description="They will no longer see this service desk or its requests."
                                                onConfirm={() =>
                                                    run(() =>
                                                        portalApi.customer(space.id, c.id, false),
                                                    )
                                                }
                                            >
                                                <Button danger disabled={busy}>
                                                    {tr("Revoke")}
                                                </Button>
                                            </Popconfirm>
                                        ) : (
                                            <Button
                                                disabled={busy}
                                                onClick={() =>
                                                    void run(() =>
                                                        portalApi.customer(space.id, c.id, true),
                                                    )
                                                }
                                            >
                                                {tr("Restore")}
                                            </Button>
                                        )}
                                    </Space>
                                </div>
                            ))}
                            {!data.customers.length && (
                                <Empty description={tr("No customers added")} />
                            )}
                        </Card>
                    ) : tab === "Operations" ? (
                        <ServiceOperationsPanel space={space.id} forms={data.forms} />
                    ) : tab === "Routing" ? (
                        <ServiceRoutingPanel space={space.id} />
                    ) : tab === "Communication" ? (
                        <CommunicationAdmin space={space.id} />
                    ) : (
                        <Card
                            title={tr("Knowledge base")}
                            extra={
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    onClick={() => setEditing("new")}
                                >
                                    {tr("New article")}
                                </Button>
                            }
                        >
                            {data.articles.map((a) => (
                                <div className="portal-admin-row" key={a.id}>
                                    <div>
                                        <strong>{a.title}</strong>
                                        <p>{a.category}</p>
                                    </div>
                                    <Space>
                                        <Tag color={a.published ? "green" : "default"}>
                                            {a.published ? tr("Published") : tr("Draft")}
                                        </Tag>
                                        <Button onClick={() => setEditing(a)}>{tr("Edit")}</Button>
                                    </Space>
                                </div>
                            ))}
                            {!data.articles.length && (
                                <Empty description={tr("Write your first help article")} />
                            )}
                        </Card>
                    )}
                </>
            )}
            {editing && (
                <ArticleEditor
                    space={space.id}
                    article={editing === "new" ? undefined : editing}
                    close={() => setEditing(null)}
                    done={() => {
                        setEditing(null);
                        setTick((n) => n + 1);
                    }}
                />
            )}
        </div>
    );
}
export default function ServiceDeskPage() {
    const { t: tr } = useLocale();
    const { workspaces, error } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const id = params.get("space");
    const initialTab = params.get("tab") === "knowledge" ? "Knowledge base" : "Catalog";
    const options = workspaces?.filter((w) => w.role === "owner" || w.role === "admin") ?? [];
    const space = options.find((w) => w.id === id) ?? (!id ? options[0] : undefined);
    return (
        <section className="portal-admin-page">
            <div className="portal-space-selector">
                <Select
                    aria-label={tr("Manage service desk space")}
                    placeholder={tr("Select Space")}
                    value={space?.id}
                    options={options.map((w) => ({ label: w.name, value: w.id }))}
                    onChange={(v) =>
                        setParams({
                            space: v,
                            ...(params.get("tab") === "knowledge" ? { tab: "knowledge" } : {}),
                        })
                    }
                />
            </div>
            {error ? (
                <Alert type="error" message={error} />
            ) : !workspaces ? (
                <Skeleton active />
            ) : space ? (
                <Desk key={space.id + initialTab} space={space} initialTab={initialTab} />
            ) : (
                <Card>
                    <Empty description="Only Space owners and administrators can manage service desks" />
                    <Link to="/portal">{tr("Open customer portal")}</Link>
                </Card>
            )}
        </section>
    );
}
