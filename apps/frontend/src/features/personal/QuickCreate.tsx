import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, DatePicker, Form, Input, Modal, Select } from "antd";
import type { CreateTicketInput, Priority, WorkspaceMember } from "@ticket/shared";
import type { Dayjs } from "dayjs";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { priorities } from "../tickets/TicketStatuses";

type Draft = {
    workspaceId: string;
    title: string;
    description?: string;
    priority: Priority;
    assignees?: string[];
    due?: Dayjs;
};
export function QuickCreate({
    onClose,
    onCreated,
    preferredSpaceId,
}: {
    onClose: () => void;
    onCreated?: () => void;
    preferredSpaceId?: string;
}) {
    const { t: tr } = useLocale();
    const { workspaces, error: spacesError } = useWorkspaces();
    const { pathname } = useLocation();
    const writable = (workspaces ?? []).filter((s) => s.role !== "viewer");
    const initial =
        writable.find((s) => s.id === preferredSpaceId)?.id ??
        writable.find(
            (s) => pathname.startsWith("/spaces/" + s.id + "/") || pathname === "/spaces/" + s.id,
        )?.id ??
        writable[0]?.id;
    const [form] = Form.useForm<Draft>();
    const selected = Form.useWatch("workspaceId", form);
    const [members, setMembers] = useState<{ space: string; rows: WorkspaceMember[] }>();
    const [memberError, setMemberError] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const navigate = useNavigate();
    useEffect(() => {
        if (!selected) return;
        const c = new AbortController();
        ticketApi
            .members(selected, c.signal)
            .then((rows) => {
                if (!c.signal.aborted) {
                    setMembers({ space: selected, rows });
                    setMemberError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setMembers(undefined);
                    setMemberError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [selected]);
    async function submit(values: Draft) {
        setBusy(true);
        setError("");
        try {
            const input: CreateTicketInput = {
                workspaceId: values.workspaceId,
                title: values.title.trim(),
                description: values.description?.trim() || null,
                priority: values.priority,
                assignees: values.assignees ?? [],
                endDate: values.due?.format("YYYY-MM-DD") ?? null,
                status: "open",
            };
            const ticket = await ticketApi.create(input);
            onCreated?.();
            onClose();
            navigate("/tasks/tickets/" + ticket.id);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={tr("Create ticket")}
            onCancel={() => {
                if (!busy) onClose();
            }}
            footer={null}
            width={540}
            destroyOnHidden
        >
            {spacesError && <Alert type="error" showIcon title={spacesError} />}
            {!workspaces ? (
                !spacesError && <Alert type="info" title={tr("Loading Spaces…")} />
            ) : !writable.length ? (
                !spacesError && (
                    <Alert
                        type="info"
                        title={tr("Join or create a Space with write access first.")}
                        action={
                            <Link to="/spaces" onClick={onClose}>
                                {tr("Go to Spaces")}
                            </Link>
                        }
                    />
                )
            ) : (
                <Form
                    form={form}
                    layout="vertical"
                    initialValues={{ workspaceId: initial, priority: "normal" }}
                    requiredMark={false}
                    onFinish={submit}
                >
                    {error && <Alert type="error" showIcon title={error} />}
                    <Form.Item name="workspaceId" label={tr("Space")} rules={[{ required: true }]}>
                        <Select
                            options={writable.map((s) => ({ value: s.id, label: s.name }))}
                            onChange={() => {
                                form.setFieldValue("assignees", []);
                                setMemberError("");
                            }}
                        />
                    </Form.Item>
                    <Form.Item
                        name="title"
                        label={tr("Title")}
                        rules={[{ required: true, whitespace: true, max: 450 }]}
                    >
                        <Input
                            autoFocus
                            placeholder={tr("What needs to be done?")}
                            maxLength={450}
                        />
                    </Form.Item>
                    <Form.Item name="description" label={tr("Description")}>
                        <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={12000} />
                    </Form.Item>
                    <Form.Item
                        name="assignees"
                        label={tr("Assignees")}
                        extra={memberError || undefined}
                    >
                        <Select
                            mode="multiple"
                            allowClear
                            loading={!!selected && members?.space !== selected && !memberError}
                            options={
                                members && members.space === selected
                                    ? members.rows.map((m) => ({ value: m.id, label: m.fullName }))
                                    : []
                            }
                            optionFilterProp="label"
                            placeholder={tr("Unassigned")}
                        />
                    </Form.Item>
                    <Form.Item name="priority" label={tr("Priority")}>
                        <Select
                            options={priorities.map((p) => ({
                                value: p.value,
                                label: tr(p.label),
                            }))}
                        />
                    </Form.Item>
                    <Form.Item name="due" label={tr("Due date")}>
                        <DatePicker style={{ width: "100%" }} />
                    </Form.Item>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                        <Button onClick={onClose} disabled={busy}>
                            {tr("Cancel")}
                        </Button>
                        <Button type="primary" htmlType="submit" loading={busy}>
                            {tr("Create & open")}
                        </Button>
                    </div>
                </Form>
            )}
        </Modal>
    );
}
