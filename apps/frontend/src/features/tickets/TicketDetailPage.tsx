import { Alert, Button, Form, Input, InputNumber, Select, Spin, Tag } from "antd";
import type { Ticket, UpdateTicketInput, WorkspaceMember } from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AssigneeSelect } from "./AssigneeSelect";
import { ticketApi, ticketError } from "./TicketApi";
import { TicketStatus } from "./TicketStatus";
import "../tasks/Tasks.css";

function TicketEditor({ ticket, members }: { ticket: Ticket; members: WorkspaceMember[] }) {
    const [form] = Form.useForm<UpdateTicketInput>();
    const [current, setCurrent] = useState(ticket);
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
    async function save(values: UpdateTicketInput) {
        setSaving(true);
        setFeedback(null);
        try {
            const patch = current.canEdit
                ? { ...values, endDate: values.endDate || null }
                : { status: values.status };
            const saved = await ticketApi.update(current.id, patch);
            setCurrent(saved);
            setFeedback({ error: false, message: "Ticket saved." });
        } catch (err) {
            setFeedback({ error: true, message: ticketError(err) });
        } finally {
            setSaving(false);
        }
    }
    return (
        <div className="ticket-detail-panel">
            <div className="ticket-detail-title">
                <h1>Ticket detail</h1>
                {!current.canMove && <Tag>Read only</Tag>}
            </div>
            {feedback && (
                <Alert
                    type={feedback.error ? "error" : "success"}
                    showIcon
                    title={feedback.message}
                />
            )}
            <Form
                form={form}
                layout="vertical"
                initialValues={{
                    title: ticket.title,
                    description: ticket.description,
                    status: ticket.status,
                    priority: ticket.priority,
                    estimate: ticket.estimate,
                    endDate: ticket.endDate,
                    assignees: ticket.assignees,
                }}
                onFinish={save}
            >
                <Form.Item
                    label="Title"
                    name="title"
                    rules={[{ required: true, whitespace: true, message: "Enter a ticket title" }]}
                >
                    <Input maxLength={450} disabled={!current.canEdit || saving} />
                </Form.Item>
                <Form.Item label="Description" name="description">
                    <Input.TextArea
                        rows={5}
                        disabled={!current.canEdit || saving}
                        maxLength={12000}
                    />
                </Form.Item>
                <div className="ticket-detail-grid">
                    <Form.Item label="Status" name="status">
                        <TicketStatus disabled={!current.canMove || saving} />
                    </Form.Item>
                    <Form.Item label="Priority" name="priority">
                        <Select
                            disabled={!current.canEdit || saving}
                            options={["low", "normal", "high", "urgent"].map((p) => ({
                                value: p,
                                label: p.charAt(0).toUpperCase() + p.slice(1),
                            }))}
                        />
                    </Form.Item>
                    <Form.Item label="Estimate (hours)" name="estimate">
                        <InputNumber
                            min={0}
                            disabled={!current.canEdit || saving}
                            style={{ width: "100%" }}
                        />
                    </Form.Item>
                    <Form.Item label="Deadline" name="endDate">
                        <Input type="date" disabled={!current.canEdit || saving} />
                    </Form.Item>
                </div>
                <Form.Item label="Assignees" name="assignees">
                    <AssigneeSelect members={members} disabled={!current.canEdit || saving} />
                </Form.Item>
                <div className="ticket-detail-actions">
                    <Link to="/tasks">
                        <Button>Back to tasks</Button>
                    </Link>
                    {current.canMove && (
                        <Button type="primary" htmlType="submit" loading={saving}>
                            Save changes
                        </Button>
                    )}
                </div>
            </Form>
        </div>
    );
}
export default function TicketDetailPage() {
    const { id } = useParams();
    const [data, setData] = useState<{ ticket: Ticket; members: WorkspaceMember[] } | null>(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        if (!id) return;
        const controller = new AbortController();
        ticketApi
            .get(id, controller.signal)
            .then(async (ticket) => {
                const members =
                    ticket.canMove || ticket.canEdit
                        ? await ticketApi.members(ticket.workspaceId, controller.signal)
                        : [];
                if (!controller.signal.aborted) {
                    setData({ ticket, members });
                    setError("");
                }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [id, retry]);
    return (
        <section className="tasks-page">
            {error ? (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={() => setRetry((n) => n + 1)}>Retry</Button>}
                />
            ) : data?.ticket.id === id && data ? (
                <TicketEditor key={data.ticket.id} ticket={data.ticket} members={data.members} />
            ) : (
                <Spin className="tasks-loading" />
            )}
        </section>
    );
}
