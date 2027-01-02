import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import { EditOutlined, SlidersOutlined } from "@ant-design/icons";
import {
    Alert,
    Button,
    Empty,
    Input,
    InputNumber,
    Modal,
    Radio,
    Select,
    Space,
    Spin,
    Tag,
} from "antd";
import type { FieldValue, Ticket, TicketCustomField } from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import { fieldApi } from "./FieldApi";
import { FIELD_LABEL } from "./FieldLabels";
import "./Fields.css";

function display(f: TicketCustomField) {
    if (f.value === null) return <span className="fields-muted">Not set</span>;
    if (f.type === "checkbox")
        return <Tag color={f.value ? "green" : "default"}>{f.value ? "Yes" : "No"}</Tag>;
    if (f.type === "select") return <Tag>{String(f.value)}</Tag>;
    return <span className="custom-value-text">{String(f.value)}</span>;
}
function ValueEditor({
    field,
    onClose,
    onSave,
}: {
    field: TicketCustomField;
    onClose: () => void;
    onSave: (v: FieldValue) => Promise<void>;
}) {
    const { t: tr } = useLocale();
    const [value, setValue] = useState<FieldValue>(field.value),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function save(v: FieldValue) {
        setBusy(true);
        setError("");
        try {
            await onSave(v);
            onClose();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={"Edit " + field.name}
            onCancel={busy ? undefined : onClose}
            closable={!busy}
            maskClosable={!busy}
            footer={
                <Space wrap>
                    <Button disabled={busy} onClick={() => void save(null)}>
                        {tr("Clear value")}
                    </Button>
                    <Button disabled={busy} onClick={onClose}>
                        {tr("Cancel")}
                    </Button>
                    <Button type="primary" loading={busy} onClick={() => void save(value)}>
                        {tr("Save value")}
                    </Button>
                </Space>
            }
        >
            {error && <Alert type="error" showIcon title={error} />}
            <div className="value-editor">
                <label>{FIELD_LABEL[field.type]}</label>
                {field.type === "text" ? (
                    <Input.TextArea
                        aria-label={tr("Field value")}
                        value={typeof value === "string" ? value : ""}
                        rows={4}
                        maxLength={2000}
                        disabled={busy}
                        onChange={(e) => setValue(e.target.value)}
                    />
                ) : field.type === "number" ? (
                    <InputNumber
                        aria-label={tr("Field value")}
                        style={{ width: "100%" }}
                        value={typeof value === "number" ? value : null}
                        max={1e12}
                        min={-1e12}
                        disabled={busy}
                        onChange={setValue}
                    />
                ) : field.type === "date" ? (
                    <Input
                        type="date"
                        aria-label={tr("Field value")}
                        value={typeof value === "string" ? value : ""}
                        disabled={busy}
                        onChange={(e) => setValue(e.target.value || null)}
                    />
                ) : field.type === "select" ? (
                    <Select
                        aria-label={tr("Field value")}
                        placeholder={tr("Choose an option")}
                        style={{ width: "100%" }}
                        value={typeof value === "string" ? value : undefined}
                        options={field.options.map((o) => ({ label: o, value: o }))}
                        disabled={busy}
                        onChange={setValue}
                    />
                ) : (
                    <Radio.Group
                        aria-label={tr("Field value")}
                        disabled={busy}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        options={[
                            { value: true, label: tr("Yes") },
                            { value: false, label: tr("No") },
                            { value: null, label: tr("Not set") },
                        ]}
                    />
                )}
            </div>
        </Modal>
    );
}
export function TicketCustomFields({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const [rows, setRows] = useState<TicketCustomField[] | null>(null),
        [error, setError] = useState(""),
        [revision, setRevision] = useState(0),
        [editor, setEditor] = useState<TicketCustomField | null>(null);
    const { workspaces } = useWorkspaces();
    const role = workspaces?.find((s) => s.id === ticket.workspaceId)?.role;
    const live = useLiveRevision();
    useEffect(() => {
        const c = new AbortController();
        fieldApi
            .values(ticket.id, c.signal)
            .then((d) => {
                if (!c.signal.aborted) {
                    setRows(d);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [ticket.id, revision, live]);
    return (
        <section
            className="ticket-extra-panel ticket-custom-fields"
            aria-label={tr("Custom fields")}
        >
            <div className="extra-panel-heading">
                <div>
                    <h2>
                        <SlidersOutlined /> {tr("Custom fields")}
                    </h2>
                </div>
                {(role === "owner" || role === "admin") && (
                    <Link to={"/fields?space=" + ticket.workspaceId}>{tr("Manage fields")}</Link>
                )}
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={() => setRevision((n) => n + 1)}>
                            {tr("Refresh")}
                        </Button>
                    }
                />
            )}
            {!rows && !error && <Spin />}
            {rows &&
                (!rows.length ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={tr("No custom fields configured")}
                    />
                ) : (
                    <div className="ticket-field-list">
                        {rows.map((f) => (
                            <div className="ticket-field-row" key={f.id}>
                                <div className="ticket-field-name">{f.name}</div>
                                <div className="ticket-field-value">{display(f)}</div>
                                {ticket.canEdit && (
                                    <Button
                                        type="text"
                                        icon={<EditOutlined />}
                                        aria-label={"Edit " + f.name}
                                        onClick={() => setEditor(f)}
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                ))}
            {editor && (
                <ValueEditor
                    key={editor.id}
                    field={editor}
                    onClose={() => setEditor(null)}
                    onSave={async (value) =>
                        setRows(await fieldApi.set(ticket.id, editor.id, value))
                    }
                />
            )}
        </section>
    );
}
