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
    Skeleton,
    Space,
    Tag,
    message,
} from "antd";
import { useEffect, useState } from "react";
import { MailOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import type { PortalInvite, PortalTemplate } from "@ticket/shared";
import { communicationApi } from "./CommunicationApi";
import { portalDate } from "./PortalApi";
import { ticketError } from "../tickets/TicketApi";

export function CommunicationAdmin({ space }: { space: string }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<{ items: PortalInvite[]; mailConfigured: boolean } | null>(
        null,
    );
    const [templates, setTemplates] = useState<PortalTemplate[] | null>(null);
    const [tick, setTick] = useState(0),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const [editing, setEditing] = useState<PortalTemplate | "new" | null>(null);
    const [form] = Form.useForm<{ email: string }>();
    useEffect(() => {
        const c = new AbortController();
        Promise.all([
            communicationApi.invites(space, c.signal),
            communicationApi.templates(space, c.signal),
        ])
            .then(([a, b]) => {
                if (!c.signal.aborted) {
                    setData(a);
                    setTemplates(b);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, tick]);
    async function run(fn: () => Promise<unknown>, after?: () => void, success = "Saved") {
        if (busy) return;
        setBusy(true);
        try {
            await fn();
            after?.();
            message.success(success);
        } catch (e) {
            message.error(ticketError(e));
        } finally {
            setBusy(false);
            setTick((n) => n + 1);
        }
    }
    if (error)
        return (
            <Alert
                type="error"
                message={error}
                action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>}
            />
        );
    if (!data || !templates) return <Skeleton active />;
    return (
        <div className="portal-communication-admin">
            <Card
                title={tr("Email invitations")}
                extra={
                    <Button icon={<ReloadOutlined />} onClick={() => setTick((n) => n + 1)}>
                        {tr("Refresh")}
                    </Button>
                }
            >
                <p>
                    Invite customers by email. They must sign in with the recipient address and
                    accept within seven days. This never grants workspace membership.
                </p>
                {!data.mailConfigured && (
                    <Alert
                        type="warning"
                        showIcon
                        message="Email delivery is not configured. You can still grant access to registered accounts under Customers."
                    />
                )}
                <Form
                    form={form}
                    className="portal-invite"
                    onFinish={({ email }) =>
                        void run(
                            () => communicationApi.invite(space, email),
                            () => form.resetFields(),
                            "Invitation sent to email provider",
                        )
                    }
                >
                    <Form.Item
                        name="email"
                        rules={[{ required: true, type: "email" }]}
                        style={{ flex: 1, margin: 0 }}
                    >
                        <Input
                            aria-label={tr("Invite email address")}
                            placeholder="customer@example.com"
                            maxLength={255}
                        />
                    </Form.Item>
                    <Button
                        type="primary"
                        htmlType="submit"
                        icon={<MailOutlined />}
                        loading={busy}
                        disabled={!data.mailConfigured}
                    >
                        {tr("Send invitation")}
                    </Button>
                </Form>
                {data.items.map((i) => (
                    <div className="portal-admin-row" key={i.id}>
                        <div>
                            <strong>{i.email}</strong>
                            <p>
                                {tr("Expires")} {portalDate(i.expiresAt)}
                            </p>
                        </div>
                        <Space wrap>
                            <Tag
                                color={
                                    i.state === "accepted"
                                        ? "green"
                                        : i.state === "pending"
                                          ? "gold"
                                          : "default"
                                }
                            >
                                {i.state}
                            </Tag>
                            {i.state === "pending" && (
                                <Popconfirm
                                    title={tr("Revoke this invitation?")}
                                    onConfirm={() =>
                                        run(() => communicationApi.revoke(space, i.id))
                                    }
                                >
                                    <Button danger disabled={busy}>
                                        {tr("Revoke")}
                                    </Button>
                                </Popconfirm>
                            )}
                        </Space>
                    </div>
                ))}
                {!data.items.length && (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={tr("No email invitations")}
                    />
                )}
            </Card>
            <Card
                title={tr("Saved replies")}
                extra={
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => setEditing("new")}
                    >
                        {tr("New reply")}
                    </Button>
                }
            >
                <p>
                    Reusable messages for the support team. Agents can edit them before sending
                    publicly.
                </p>
                {templates.map((t) => (
                    <div className="portal-admin-row" key={t.id}>
                        <div>
                            <strong>{t.title}</strong>
                            <p className="portal-template-preview">{t.body}</p>
                        </div>
                        <Space>
                            <Button onClick={() => setEditing(t)}>{tr("Edit")}</Button>
                            <Popconfirm
                                title={tr("Delete saved reply?")}
                                onConfirm={() =>
                                    run(() => communicationApi.deleteTemplate(space, t.id))
                                }
                            >
                                <Button danger disabled={busy}>
                                    {tr("Delete")}
                                </Button>
                            </Popconfirm>
                        </Space>
                    </div>
                ))}
                {!templates.length && (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={tr("Create a reply for common questions")}
                    />
                )}
            </Card>
            {editing && (
                <Modal
                    open
                    title={editing === "new" ? tr("New saved reply") : tr("Edit saved reply")}
                    footer={null}
                    onCancel={busy ? undefined : () => setEditing(null)}
                    closable={!busy}
                >
                    <Form
                        layout="vertical"
                        disabled={busy}
                        initialValues={editing === "new" ? {} : editing}
                        onFinish={(values: { title: string; body: string }) =>
                            void run(
                                () =>
                                    communicationApi.saveTemplate(
                                        space,
                                        values,
                                        editing === "new" ? undefined : editing,
                                    ),
                                () => setEditing(null),
                            )
                        }
                    >
                        <Form.Item
                            name="title"
                            label={tr("Name")}
                            rules={[{ required: true, whitespace: true }]}
                        >
                            <Input maxLength={100} />
                        </Form.Item>
                        <Form.Item
                            name="body"
                            label={tr("Reply")}
                            rules={[{ required: true, whitespace: true }]}
                        >
                            <Input.TextArea rows={6} maxLength={4000} showCount />
                        </Form.Item>
                        <Button type="primary" htmlType="submit" loading={busy} block>
                            {tr("Save reply")}
                        </Button>
                    </Form>
                </Modal>
            )}
        </div>
    );
}
