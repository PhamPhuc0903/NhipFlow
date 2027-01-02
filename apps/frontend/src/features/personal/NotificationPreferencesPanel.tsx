import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Card, Form, InputNumber, Switch, Typography } from "antd";
import { useEffect, useState } from "react";
import type { NotificationPreferences } from "@ticket/shared";
import { personalApi } from "./PersonalApi";
import { ticketError } from "../tickets/TicketApi";
import "./Personal.css";

export function NotificationPreferencesPanel() {
    const { t: tr } = useLocale();
    const [settings, setSettings] = useState<NotificationPreferences>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [revision, setRevision] = useState(0);
    const [form] = Form.useForm<NotificationPreferences>();
    useEffect(() => {
        const c = new AbortController();
        personalApi
            .preferences(c.signal)
            .then((data) => {
                if (!c.signal.aborted) {
                    setSettings(data);
                    form.setFieldsValue(data);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [revision, form]);
    const enabled = Form.useWatch("emailEnabled", form);
    return (
        <Card title={tr("Notification preferences")}>
            <Typography.Paragraph type="secondary">
                {tr(
                    "Manage email delivery and when due-soon reminders begin. In-app alerts stay available; mute routine alerts individually on a ticket.",
                )}
            </Typography.Paragraph>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        !settings ? (
                            <Button size="small" onClick={() => setRevision((n) => n + 1)}>
                                {tr("Retry")}
                            </Button>
                        ) : undefined
                    }
                />
            )}
            {notice && <Alert type="success" showIcon title={notice} />}
            {settings ? (
                <Form
                    form={form}
                    layout="vertical"
                    initialValues={settings}
                    requiredMark={false}
                    onValuesChange={() => setNotice("")}
                    onFinish={async (values) => {
                        setBusy(true);
                        setError("");
                        setNotice("");
                        try {
                            const data = await personalApi.savePreferences(values);
                            setSettings(data);
                            form.setFieldsValue(data);
                            setNotice("Notification preferences saved.");
                        } catch (e) {
                            setError(ticketError(e));
                        } finally {
                            setBusy(false);
                        }
                    }}
                >
                    <Form.Item
                        label={tr("Email notifications")}
                        name="emailEnabled"
                        valuePropName="checked"
                    >
                        <Switch aria-label={tr("Email notifications")} />
                    </Form.Item>
                    <Form.Item
                        label={tr("Ticket activity, mentions and shares")}
                        name="emailTicketChange"
                        valuePropName="checked"
                    >
                        <Switch disabled={!enabled} aria-label={tr("Email ticket activity")} />
                    </Form.Item>
                    <Form.Item
                        label={tr("Due-soon email reminders")}
                        name="emailDueSoon"
                        valuePropName="checked"
                    >
                        <Switch disabled={!enabled} aria-label={tr("Due-soon email reminders")} />
                    </Form.Item>
                    <Form.Item
                        label={tr("Reminder window (hours)")}
                        name="dueSoonHours"
                        extra="High priority uses 1.5×; urgent uses 2× this window."
                        rules={[{ required: true, type: "number", min: 1, max: 168 }]}
                    >
                        <InputNumber min={1} max={168} precision={0} style={{ width: 160 }} />
                    </Form.Item>
                    <Button type="primary" htmlType="submit" loading={busy}>
                        {tr("Save notification preferences")}
                    </Button>
                </Form>
            ) : (
                !error && (
                    <Typography.Text type="secondary">{tr("Loading preferences…")}</Typography.Text>
                )
            )}
        </Card>
    );
}
