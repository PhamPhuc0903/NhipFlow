import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Form, Input, Modal, Select, Space, Tag } from "antd";
import { useEffect, useState } from "react";
import {
    CASE_SEVERITIES,
    type CaseFields,
    type CaseDetail,
    type CaseKind,
    type CaseMember,
    type CaseSeverity,
    type CaseState,
    type Priority,
} from "@ticket/shared";
import { ticketError } from "../tickets/TicketApi";
import { incidentApi } from "./IncidentApi";

import { statusText } from "./IncidentLabels";
const severityColors: Record<CaseSeverity, string> = {
    P1: "red",
    P2: "orange",
    P3: "blue",
    P4: "default",
};
export const SeverityTag = ({ value }: { value: CaseSeverity }) => (
    <Tag color={severityColors[value]}>{value}</Tag>
);
export const StateTag = ({ value }: { value: string }) => (
    <Tag
        color={
            value === "resolved"
                ? "green"
                : value === "monitoring"
                  ? "cyan"
                  : value === "known_error"
                    ? "purple"
                    : value === "open"
                      ? "default"
                      : "processing"
        }
    >
        {statusText(value)}
    </Tag>
);
const severityOptions = CASE_SEVERITIES.map((s, i) => ({
    value: s,
    label: s + " · " + ["Critical", "High", "Medium", "Low"][i],
}));
function memberOptions(members: CaseMember[], id?: string | null, name?: string | null) {
    const choices = members.map((m) => ({ value: m.id, label: m.name }));
    if (id && !choices.some((m) => m.value === id))
        choices.push({ value: id, label: (name ?? "Unknown member") + " (unavailable)" });
    return choices;
}
export function CaseEditor({
    space,
    kind,
    record,
    members,
    user,
    manager,
    close,
    saved,
}: {
    space: string;
    kind: CaseKind;
    record?: CaseDetail;
    members: CaseMember[];
    user: string;
    manager: boolean;
    close: () => void;
    saved: (r: CaseDetail) => void;
}) {
    const { t: tr } = useLocale();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function save(values: CaseFields) {
        setBusy(true);
        setError("");
        try {
            saved(
                await (record
                    ? incidentApi.edit(space, record.id, values, record.revision)
                    : incidentApi.create(space, kind, values)),
            );
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={record ? "Edit " + kind : "New " + kind}
            onCancel={busy ? undefined : close}
            closable={!busy}
            footer={null}
            destroyOnHidden
        >
            <Alert
                type="info"
                showIcon
                message="Record details are visible to Space members. Do not copy private ticket content or credentials here."
            />
            {error && <Alert message={error} type="error" showIcon />}
            <Form
                layout="vertical"
                initialValues={
                    record
                        ? { ...record, ownerId: record.ownerId ?? user }
                        : {
                              severity: "P3",
                              ownerId: user,
                              summary: "",
                              rootCause: "",
                              workaround: "",
                          }
                }
                onFinish={save}
                disabled={busy}
                className="inc-form"
            >
                <Form.Item
                    name="title"
                    label={tr("Title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input
                        maxLength={200}
                        placeholder={
                            kind === "incident"
                                ? "e.g. Customer portal unavailable"
                                : "e.g. Recurring database connection failures"
                        }
                    />
                </Form.Item>
                <Form.Item
                    name="summary"
                    label={kind === "incident" ? tr("Impact / summary") : tr("Problem description")}
                >
                    <Input.TextArea rows={4} maxLength={4000} showCount />
                </Form.Item>
                <div className="inc-form-grid">
                    <Form.Item name="severity" label={tr("Severity")} rules={[{ required: true }]}>
                        <Select options={severityOptions} />
                    </Form.Item>
                    <Form.Item
                        name="ownerId"
                        label={kind === "incident" ? tr("Incident commander") : tr("Problem owner")}
                        rules={[{ required: true }]}
                    >
                        <Select
                            disabled={!manager}
                            options={memberOptions(members, record?.ownerId, record?.ownerName)}
                            showSearch
                            optionFilterProp="label"
                        />
                    </Form.Item>
                </div>
                {kind === "problem" && (
                    <>
                        <Form.Item name="rootCause" label={tr("Root cause")}>
                            <Input.TextArea rows={3} maxLength={4000} />
                        </Form.Item>
                        <Form.Item name="workaround" label={tr("Workaround")}>
                            <Input.TextArea rows={3} maxLength={4000} />
                        </Form.Item>
                    </>
                )}
                <div className="inc-actions">
                    <Button onClick={close} disabled={busy}>
                        {tr("Cancel")}
                    </Button>
                    <Button type="primary" htmlType="submit" loading={busy}>
                        {record ? tr("Save changes") : "Create " + kind}
                    </Button>
                </div>
            </Form>
        </Modal>
    );
}
const allowed = (kind: CaseKind, status: CaseState): CaseState[] => {
    if (status === "resolved") return ["investigating"];
    if (kind === "incident")
        return (["investigating", "identified", "monitoring", "resolved"] as CaseState[]).filter(
            (s) => s !== status,
        );
    if (status === "open") return ["investigating"];
    if (status === "investigating") return ["open", "known_error", "resolved"];
    return ["investigating", "resolved"];
};
export function TransitionDialog({
    space,
    record,
    close,
    saved,
}: {
    space: string;
    record: CaseDetail;
    close: () => void;
    saved: (r: CaseDetail) => void;
}) {
    const { t: tr } = useLocale();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function go(v: { status: CaseState; note: string }) {
        setBusy(true);
        setError("");
        try {
            saved(
                await incidentApi.transition(space, record.id, v.status, v.note, record.revision),
            );
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={record.status === "resolved" ? "Reopen " + record.kind : tr("Change status")}
            onCancel={busy ? undefined : close}
            closable={!busy}
            footer={null}
        >
            <Space>
                {tr("Current status")} <StateTag value={record.status} />
            </Space>
            {record.status === "resolved" && record.publishedAt && (
                <Alert
                    message="Reopening returns the post-mortem to draft; the timeline keeps the publication event."
                    type="warning"
                    showIcon
                />
            )}
            {error && <Alert type="error" message={error} showIcon />}
            <Form
                layout="vertical"
                className="inc-form"
                onFinish={go}
                disabled={busy}
                initialValues={record.status === "resolved" ? { status: "investigating" } : {}}
            >
                <Form.Item name="status" label={tr("New status")} rules={[{ required: true }]}>
                    <Select
                        options={allowed(record.kind, record.status).map((s) => ({
                            value: s,
                            label: statusText(s),
                        }))}
                    />
                </Form.Item>
                <Form.Item
                    name="note"
                    label={tr("Reason / update")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input.TextArea
                        rows={4}
                        maxLength={2000}
                        placeholder={tr("Record what changed and why")}
                    />
                </Form.Item>
                <div className="inc-actions">
                    <Button onClick={close}>{tr("Cancel")}</Button>
                    <Button type="primary" htmlType="submit" loading={busy}>
                        {tr("Confirm transition")}
                    </Button>
                </div>
            </Form>
        </Modal>
    );
}
export function LinkPicker({
    space,
    type,
    onPick,
    disabled,
}: {
    space: string;
    type: "tickets" | "problems";
    onPick: (id: string) => void;
    disabled?: boolean;
}) {
    const { t: tr } = useLocale();
    const [q, setQ] = useState(""),
        [options, setOptions] = useState<{ value: string; label: string }[]>([]),
        [loading, setLoading] = useState(false),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        const timer = setTimeout(() => {
            setLoading(true);
            incidentApi
                .options(space, type, q, c.signal)
                .then((rows) => {
                    if (!c.signal.aborted) {
                        setOptions(
                            rows.map((r) => ({
                                value: r.id,
                                label: r.title + " · " + statusText(r.status),
                            })),
                        );
                        setError("");
                    }
                })
                .catch((e) => {
                    if (!c.signal.aborted) {
                        setOptions([]);
                        setError(ticketError(e));
                    }
                })
                .finally(() => {
                    if (!c.signal.aborted) setLoading(false);
                });
        }, 200);
        return () => {
            clearTimeout(timer);
            c.abort();
        };
    }, [space, type, q]);
    return (
        <>
            <Select
                aria-label={"Search " + type}
                showSearch
                filterOption={false}
                onSearch={setQ}
                value={undefined}
                onChange={onPick}
                options={options}
                loading={loading}
                disabled={disabled}
                style={{ width: "100%" }}
                placeholder={"Search " + type + "…"}
                notFoundContent={loading ? tr("Searching…") : "No matching records"}
            />
            {error && <Alert type="error" message={error} />}
        </>
    );
}
export function FollowupDialog({
    space,
    record,
    members,
    user,
    close,
    saved,
}: {
    space: string;
    record: CaseDetail;
    members: CaseMember[];
    user: string;
    close: () => void;
    saved: () => void;
}) {
    const { t: tr } = useLocale();
    const [key] = useState(() => crypto.randomUUID()),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function create(v: {
        title: string;
        description: string;
        assigneeId: string;
        priority: Priority;
    }) {
        setBusy(true);
        setError("");
        try {
            await incidentApi.followup(space, record.id, { ...v, requestKey: key });
            saved();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={tr("Create follow-up ticket")}
            onCancel={busy ? undefined : close}
            closable={!busy}
            footer={null}
        >
            <Alert
                message="Creates a real task using the Space workflow. The task keeps normal ticket access rules."
                showIcon
                type="info"
            />
            {error && <Alert type="error" message={error} />}
            <Form
                className="inc-form"
                layout="vertical"
                initialValues={{
                    description: "",
                    assigneeId: record.ownerId ?? user,
                    priority: "normal",
                }}
                onFinish={create}
                disabled={busy}
            >
                <Form.Item
                    name="title"
                    label={tr("Action title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={200} placeholder="e.g. Add connection pool alerting" />
                </Form.Item>
                <Form.Item name="description" label={tr("Description")}>
                    <Input.TextArea rows={3} maxLength={4000} />
                </Form.Item>
                <Form.Item name="assigneeId" label={tr("Assignee")} rules={[{ required: true }]}>
                    <Select
                        options={memberOptions(members, record.ownerId, record.ownerName)}
                        showSearch
                        optionFilterProp="label"
                    />
                </Form.Item>
                <Form.Item name="priority" label={tr("Priority")} rules={[{ required: true }]}>
                    <Select
                        options={["low", "normal", "high", "urgent"].map((s) => ({
                            value: s,
                            label: statusText(s),
                        }))}
                    />
                </Form.Item>
                <div className="inc-actions">
                    <Button onClick={close}>{tr("Cancel")}</Button>
                    <Button type="primary" htmlType="submit" loading={busy}>
                        {tr("Create ticket")}
                    </Button>
                </div>
            </Form>
        </Modal>
    );
}
