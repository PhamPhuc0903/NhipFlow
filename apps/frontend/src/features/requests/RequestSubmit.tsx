import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Form, Input, Modal, Select, Tag } from "antd";
import { useState } from "react";
import type { RequestForm } from "@ticket/shared";
import { requestId } from "../personal/PersonalApi";
import { ticketError } from "../tickets/TicketApi";
import { requestApi } from "./RequestApi";

export function RequestSubmit({
    space,
    form,
    canSubmit,
    close,
    done,
}: {
    space: string;
    form: RequestForm;
    canSubmit: boolean;
    close: () => void;
    done: (ticketId: string) => void;
}) {
    const { t: tr } = useLocale();
    const [key] = useState(requestId);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function submit(values: {
        title: string;
        description?: string;
        answers?: Record<string, string>;
    }) {
        if (busy || !canSubmit || !form.enabled) return;
        setBusy(true);
        setError("");
        try {
            const result = await requestApi.submit(space, form.id, {
                requestKey: key,
                revision: form.revision,
                title: values.title,
                description: values.description ?? "",
                answers: Object.fromEntries(
                    Object.entries(values.answers ?? {}).map(([k, v]) => [k, v ?? ""]),
                ),
            });
            done(result.ticketId);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            title={form.name}
            open
            width={560}
            footer={null}
            onCancel={busy ? undefined : close}
            closable={!busy}
            maskClosable={!busy}
        >
            <div className="request-submit-intro">
                <p>{form.description || tr("Complete this form to create a request.")}</p>
                <Tag>
                    {tr("Reviewer:")} {form.reviewerName}
                </Tag>
                <Tag>
                    {form.priority} {tr("priority")}
                </Tag>
            </div>
            <Alert
                className="request-alert"
                type="info"
                showIcon
                message={
                    form.governance?.approverIds.length || form.governance?.sla?.escalationUserId
                        ? "Your answers become a ticket shared with the reviewer, configured approvers and escalation contact (if any). Avoid passwords, access tokens and other secrets."
                        : "Your answers become a ticket shared with the assigned reviewer. Ticket permissions determine who can view the request history."
                }
            />
            {form.governance?.approverIds.length ? (
                <Tag color="gold">
                    {form.governance.approverIds.length} approval step(s) before work starts
                </Tag>
            ) : null}
            {form.governance?.sla && (
                <p className="request-muted">
                    {tr("Response target:")} {form.governance.sla.responseMinutes} min · resolution:{" "}
                    {form.governance.sla.resolutionMinutes} min (
                    {form.governance.sla.calendar ? tr("working hours") : "24/7"})
                </p>
            )}
            {(!canSubmit || !form.enabled) && (
                <Alert
                    className="request-alert"
                    showIcon
                    type="warning"
                    message={
                        !form.enabled
                            ? tr("This form is closed.")
                            : tr("Viewers cannot submit requests.")
                    }
                />
            )}
            {error && <Alert className="request-alert" showIcon type="error" message={error} />}
            <Form
                layout="vertical"
                disabled={busy || !canSubmit || !form.enabled}
                onFinish={submit}
                requiredMark
            >
                <Form.Item
                    name="title"
                    label={tr("Request title")}
                    rules={[{ required: true, whitespace: true, message: tr("Enter a title") }]}
                >
                    <Input maxLength={200} placeholder={tr("Give your request a clear title")} />
                </Form.Item>
                <Form.Item name="description" label={tr("Description")}>
                    <Input.TextArea
                        rows={4}
                        maxLength={4000}
                        placeholder={tr("Describe what you need.")}
                        showCount
                    />
                </Form.Item>
                {form.fields.map((f) => (
                    <Form.Item
                        key={f.id}
                        name={["answers", f.id]}
                        label={f.label}
                        rules={
                            f.required
                                ? [
                                      {
                                          required: true,
                                          whitespace: true,
                                          message: tr("This question is required"),
                                      },
                                  ]
                                : []
                        }
                    >
                        {f.kind === "select" ? (
                            <Select
                                allowClear
                                placeholder={tr("Select an option")}
                                options={f.options.map((o) => ({ value: o, label: o }))}
                            />
                        ) : f.kind === "textarea" ? (
                            <Input.TextArea rows={3} maxLength={1000} />
                        ) : (
                            <Input maxLength={1000} />
                        )}
                    </Form.Item>
                ))}
                <div className="request-modal-actions">
                    <Button disabled={busy} onClick={close}>
                        {tr("Cancel")}
                    </Button>
                    <Button
                        type="primary"
                        htmlType="submit"
                        loading={busy}
                        disabled={!canSubmit || !form.enabled}
                    >
                        {tr("Submit request")}
                    </Button>
                </div>
            </Form>
        </Modal>
    );
}
