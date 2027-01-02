import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
    ReloadOutlined,
    SlidersOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Spin,
    Tag,
} from "antd";
import { FIELD_TYPES, type CustomField, type FieldInput, type TaskWorkspace } from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import { fieldApi } from "./FieldApi";
import { FIELD_LABEL, FIELD_HELP } from "./FieldLabels";
import "../attachments/Attachments.css";
import "./Fields.css";

function FieldEditor({
    space,
    field,
    onClose,
    onSaved,
}: {
    space: string;
    field?: CustomField;
    onClose: () => void;
    onSaved: (data: CustomField[]) => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<{
        name: string;
        type: FieldInput["type"];
        options?: string[];
        additional?: string[];
    }>();
    const type = Form.useWatch("type", form),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    return (
        <Modal
            title={field ? tr("Edit custom field") : tr("New custom field")}
            open
            onCancel={busy ? undefined : onClose}
            maskClosable={!busy}
            closable={!busy}
            okText={field ? tr("Save changes") : tr("Create field")}
            confirmLoading={busy}
            onOk={() => form.submit()}
        >
            {error && <Alert showIcon type="error" title={error} />}
            <Form
                form={form}
                layout="vertical"
                disabled={busy}
                initialValues={field ?? { name: "", type: "text", options: [] }}
                onFinish={async (v) => {
                    setBusy(true);
                    setError("");
                    try {
                        const options =
                            v.type === "select"
                                ? field
                                    ? [...field.options, ...(v.additional ?? [])]
                                    : (v.options ?? [])
                                : [];
                        onSaved(
                            await fieldApi.save(
                                space,
                                { name: v.name, type: v.type, options },
                                field?.id,
                            ),
                        );
                    } catch (e) {
                        setError(ticketError(e));
                    } finally {
                        setBusy(false);
                    }
                }}
            >
                <Form.Item
                    label={tr("Field name")}
                    name="name"
                    rules={[{ required: true, whitespace: true, message: tr("Enter a name") }]}
                >
                    <Input maxLength={80} placeholder="e.g. Customer, Story points" />
                </Form.Item>
                <Form.Item
                    label={tr("Field type")}
                    name="type"
                    rules={[{ required: true }]}
                    extra={
                        field
                            ? "Type is fixed to protect existing values."
                            : type
                              ? FIELD_HELP[type]
                              : undefined
                    }
                >
                    <Select
                        disabled={!!field || busy}
                        options={FIELD_TYPES.map((t) => ({ value: t, label: FIELD_LABEL[t] }))}
                    />
                </Form.Item>
                {type === "select" &&
                    (field ? (
                        <>
                            <p className="fields-muted">
                                {tr("Existing options (kept unchanged)")}
                            </p>
                            <div className="fields-options">
                                {field.options.map((o) => (
                                    <Tag key={o}>{o}</Tag>
                                ))}
                            </div>
                            <Form.Item label={tr("Additional options")} name="additional">
                                <Select
                                    mode="tags"
                                    tokenSeparators={[","]}
                                    maxCount={30 - field.options.length}
                                    placeholder={tr("Add a choice")}
                                />
                            </Form.Item>
                        </>
                    ) : (
                        <Form.Item
                            name="options"
                            label={tr("Options")}
                            rules={[
                                {
                                    required: true,
                                    type: "array",
                                    min: 1,
                                    message: tr("Add at least one option"),
                                },
                            ]}
                        >
                            <Select
                                mode="tags"
                                maxCount={30}
                                tokenSeparators={[","]}
                                placeholder={tr("Type a choice and press Enter")}
                            />
                        </Form.Item>
                    ))}
            </Form>
        </Modal>
    );
}
function SpaceFields({ space }: { space: TaskWorkspace }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<CustomField[] | null>(null),
        [error, setError] = useState(""),
        [revision, setRevision] = useState(0);
    const [editor, setEditor] = useState<{ field?: CustomField } | null>(null),
        [busy, setBusy] = useState(false);
    const manage = space.role === "owner" || space.role === "admin";
    const live = useLiveRevision();
    useEffect(() => {
        if (busy) return;
        const c = new AbortController();
        fieldApi
            .definitions(space.id, c.signal)
            .then((d) => {
                if (!c.signal.aborted) {
                    setData(d);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space.id, revision, live, busy]);
    return (
        <>
            <div className="fields-toolbar">
                <div>
                    <h2>{tr("Field definitions")}</h2>
                    <p className="fields-muted">
                        {data?.length ?? 0} of 30 fields · All tickets in this Space
                    </p>
                </div>
                <Space wrap>
                    <Button
                        icon={<ReloadOutlined />}
                        aria-label={tr("Refresh fields")}
                        onClick={() => setRevision((n) => n + 1)}
                    />
                    {manage && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            disabled={!data || data.length >= 30 || busy}
                            onClick={() => setEditor({})}
                        >
                            {tr("New field")}
                        </Button>
                    )}
                </Space>
            </div>
            {error && <Alert type="error" showIcon title={error} />}
            {!data && !error && <Spin />}
            {data &&
                (!data.length ? (
                    <Card>
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={tr("No custom fields in this Space")}
                        >
                            {manage && (
                                <Button onClick={() => setEditor({})}>
                                    {tr("Create a field")}
                                </Button>
                            )}
                        </Empty>
                    </Card>
                ) : (
                    <div className="fields-definition-list">
                        {data.map((f) => (
                            <Card key={f.id} className="fields-definition">
                                <div className="fields-definition-row">
                                    <span className="extra-file-icon">
                                        <SlidersOutlined />
                                    </span>
                                    <div className="fields-definition-info">
                                        <h3>{f.name}</h3>
                                        <span className="fields-muted">{FIELD_LABEL[f.type]}</span>
                                        <div className="fields-options">
                                            {f.options.map((o) => (
                                                <Tag key={o}>{o}</Tag>
                                            ))}
                                        </div>
                                    </div>
                                    {manage && (
                                        <Space size={2}>
                                            <Button
                                                type="text"
                                                icon={<EditOutlined />}
                                                aria-label={"Edit " + f.name}
                                                disabled={busy}
                                                onClick={() => setEditor({ field: f })}
                                            />
                                            <Popconfirm
                                                title={tr("Delete this custom field?")}
                                                description="All values for this field in this Space will be permanently removed."
                                                okText={tr("Delete")}
                                                okButtonProps={{ danger: true }}
                                                onConfirm={async () => {
                                                    setBusy(true);
                                                    setError("");
                                                    try {
                                                        setData(
                                                            await fieldApi.remove(space.id, f.id),
                                                        );
                                                    } catch (e) {
                                                        setError(ticketError(e));
                                                    } finally {
                                                        setBusy(false);
                                                    }
                                                }}
                                                disabled={busy}
                                            >
                                                <Button
                                                    danger
                                                    type="text"
                                                    icon={<DeleteOutlined />}
                                                    aria-label={"Delete " + f.name}
                                                    disabled={busy}
                                                />
                                            </Popconfirm>
                                        </Space>
                                    )}
                                </div>
                            </Card>
                        ))}
                    </div>
                ))}
            {editor && (
                <FieldEditor
                    key={editor.field?.id ?? "new"}
                    space={space.id}
                    field={editor.field}
                    onClose={() => setEditor(null)}
                    onSaved={(d) => {
                        setData(d);
                        setEditor(null);
                        setError("");
                    }}
                />
            )}
        </>
    );
}
export default function FieldsPage() {
    const { t: tr } = useLocale();
    const { workspaces, error } = useWorkspaces(),
        [params, setParams] = useSearchParams();
    const selected = params.get("space"),
        space = selected ? workspaces?.find((s) => s.id === selected) : workspaces?.[0];
    return (
        <div className="tm-feature-page fields-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Custom Fields")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Define the information your team needs on each ticket.")}
                    </p>
                </div>
                <Select
                    aria-label={tr("Custom field space")}
                    className="fields-space-select"
                    value={space?.id}
                    options={(workspaces ?? []).map((s) => ({ value: s.id, label: s.name }))}
                    placeholder={tr("Choose a Space")}
                    onChange={(id) => setParams({ space: id })}
                />
            </div>
            {error && <Alert showIcon type="error" title={error} />}
            {!workspaces && !error && <Spin />}
            {space ? (
                <SpaceFields key={space.id} space={space} />
            ) : (
                workspaces && (
                    <Card>
                        <Empty
                            description={
                                workspaces.length
                                    ? tr("Choose an available Space")
                                    : tr("Create a Space first")
                            }
                        >
                            <Link to="/spaces">{tr("Go to Spaces")}</Link>
                        </Empty>
                    </Card>
                )
            )}
        </div>
    );
}
