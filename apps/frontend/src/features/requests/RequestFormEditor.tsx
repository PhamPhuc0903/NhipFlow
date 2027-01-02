import { useLocale } from "../../i18n/LocaleContext";
import {
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    PlusOutlined,
} from "@ant-design/icons";
import { Alert, Button, Checkbox, Form, Input, Modal, Select, Space, Switch, Tag } from "antd";
import { useEffect, useState } from "react";
import {
    PRIORITIES,
    type ManagedMember,
    type RequestField,
    type RequestForm,
    type RequestFormInput,
    type RequestGovernancePolicy,
} from "@ticket/shared";
import { requestId } from "../personal/PersonalApi";
import { spaceApi } from "../spaces/SpaceApi";
import { ticketError } from "../tickets/TicketApi";
import { RequestGovernanceEditor } from "./RequestGovernanceEditor";
import { requestApi } from "./RequestApi";

export function RequestFormEditor({
    space,
    initial,
    currentUser,
    close,
    saved,
}: {
    space: string;
    initial?: RequestForm;
    currentUser: string;
    close: () => void;
    saved: (form: RequestForm) => void;
}) {
    const { t: tr } = useLocale();
    const [governance, setGovernance] = useState<RequestGovernancePolicy>(
        initial?.governance ?? { approverIds: [], sla: null },
    );
    const [fields, setFields] = useState<RequestField[]>(initial?.fields ?? []);
    const [members, setMembers] = useState<ManagedMember[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        spaceApi
            .members(space, c.signal)
            .then((m) => {
                if (!c.signal.aborted) setMembers(m.filter((x) => x.role !== "viewer"));
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, retry]);
    function patch(id: string, data: Partial<RequestField>) {
        setFields((old) => old.map((f) => (f.id === id ? { ...f, ...data } : f)));
    }
    function move(index: number, delta: number) {
        setFields((old) => {
            const next = [...old],
                to = index + delta;
            if (to >= 0 && to < next.length) [next[index], next[to]] = [next[to], next[index]];
            return next;
        });
    }
    async function submit(values: Omit<RequestFormInput, "fields">) {
        if (busy) return;
        setError("");
        setBusy(true);
        try {
            const body = { ...values, fields, governance };
            saved(
                initial
                    ? await requestApi.edit(space, initial.id, {
                          ...body,
                          revision: initial.revision,
                      })
                    : await requestApi.create(space, body),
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
            width={720}
            title={initial ? tr("Edit request form") : tr("New request form")}
            onCancel={busy ? undefined : close}
            closable={!busy}
            maskClosable={!busy}
            footer={null}
        >
            <Form
                layout="vertical"
                disabled={busy}
                initialValues={
                    initial ?? {
                        name: "",
                        description: "",
                        reviewerId: currentUser,
                        priority: "normal",
                        enabled: false,
                    }
                }
                onFinish={submit}
                requiredMark="optional"
            >
                {error && (
                    <Alert
                        type="error"
                        showIcon
                        message={error}
                        className="request-alert"
                        action={
                            !members ? (
                                <Button size="small" onClick={() => setRetry((n) => n + 1)}>
                                    {tr("Retry")}
                                </Button>
                            ) : undefined
                        }
                    />
                )}
                <Form.Item
                    name="name"
                    label={tr("Form name")}
                    rules={[{ required: true, whitespace: true, message: tr("Enter a form name") }]}
                >
                    <Input maxLength={120} placeholder="e.g. IT support request" />
                </Form.Item>
                <Form.Item name="description" label={tr("Instructions")}>
                    <Input.TextArea
                        rows={2}
                        maxLength={1000}
                        placeholder={tr("Tell people when to use this form.")}
                    />
                </Form.Item>
                <div className="request-editor-columns">
                    <Form.Item
                        name="reviewerId"
                        label={tr("Intake reviewer")}
                        rules={[{ required: true, message: tr("Choose a reviewer") }]}
                    >
                        <Select
                            loading={!members}
                            options={members?.map((m) => ({
                                value: m.id,
                                label: m.fullName + " · " + m.role,
                            }))}
                            showSearch
                            optionFilterProp="label"
                        />
                    </Form.Item>
                    <Form.Item
                        name="priority"
                        label={tr("Default priority")}
                        rules={[{ required: true }]}
                    >
                        <Select
                            options={PRIORITIES.map((p) => ({
                                value: p,
                                label: p[0].toUpperCase() + p.slice(1),
                            }))}
                        />
                    </Form.Item>
                </div>
                <Alert
                    type="info"
                    showIcon
                    message="Each submission creates a ticket assigned to this reviewer with edit access. Other members do not get access automatically."
                    className="request-alert"
                />
                <div className="request-section-head">
                    <div>
                        <h3>{tr("Questions")}</h3>
                        <p>{tr("Title and description are included automatically.")}</p>
                    </div>
                    <Tag>{fields.length}/10</Tag>
                </div>
                {fields.map((field, index) => (
                    <div className="request-question" key={field.id}>
                        <div className="request-question-head">
                            <span>
                                {tr("Question")} {index + 1}
                            </span>
                            <Space size={2}>
                                <Button
                                    type="text"
                                    icon={<ArrowUpOutlined />}
                                    aria-label={tr("Move question up")}
                                    disabled={index === 0}
                                    onClick={() => move(index, -1)}
                                />
                                <Button
                                    type="text"
                                    icon={<ArrowDownOutlined />}
                                    aria-label={tr("Move question down")}
                                    disabled={index === fields.length - 1}
                                    onClick={() => move(index, 1)}
                                />
                                <Button
                                    type="text"
                                    danger
                                    icon={<DeleteOutlined />}
                                    aria-label={tr("Remove question")}
                                    onClick={() =>
                                        setFields((old) => old.filter((f) => f.id !== field.id))
                                    }
                                />
                            </Space>
                        </div>
                        <div className="request-editor-columns">
                            <Input
                                aria-label={"Question " + (index + 1) + " label"}
                                placeholder={tr("Question label")}
                                maxLength={80}
                                value={field.label}
                                onChange={(e) => patch(field.id, { label: e.target.value })}
                            />
                            <Select
                                aria-label={"Question " + (index + 1) + " type"}
                                value={field.kind}
                                options={[
                                    { value: "text", label: tr("Short text") },
                                    { value: "textarea", label: tr("Long text") },
                                    { value: "select", label: tr("Single choice") },
                                ]}
                                onChange={(kind) =>
                                    patch(field.id, {
                                        kind,
                                        options: kind === "select" ? ["Option 1", "Option 2"] : [],
                                    })
                                }
                            />
                        </div>
                        {field.kind === "select" && (
                            <div className="request-choice-options">
                                <span>{tr("Choices")}</span>
                                {field.options.map((option, i) => (
                                    <div className="request-option" key={i}>
                                        <Input
                                            aria-label={"Choice " + (i + 1)}
                                            maxLength={80}
                                            value={option}
                                            onChange={(e) =>
                                                patch(field.id, {
                                                    options: field.options.map((o, n) =>
                                                        i === n ? e.target.value : o,
                                                    ),
                                                })
                                            }
                                        />
                                        <Button
                                            type="text"
                                            icon={<DeleteOutlined />}
                                            aria-label={"Remove choice " + (i + 1)}
                                            disabled={field.options.length <= 1}
                                            onClick={() =>
                                                patch(field.id, {
                                                    options: field.options.filter(
                                                        (_, n) => n !== i,
                                                    ),
                                                })
                                            }
                                        />
                                    </div>
                                ))}
                                <Button
                                    size="small"
                                    type="dashed"
                                    disabled={field.options.length >= 12}
                                    icon={<PlusOutlined />}
                                    onClick={() =>
                                        patch(field.id, { options: [...field.options, ""] })
                                    }
                                >
                                    {tr("Add choice")}
                                </Button>
                            </div>
                        )}
                        <Checkbox
                            checked={field.required}
                            onChange={(e) => patch(field.id, { required: e.target.checked })}
                        >
                            {tr("Required")}
                        </Checkbox>
                    </div>
                ))}
                <Button
                    icon={<PlusOutlined />}
                    type="dashed"
                    block
                    disabled={fields.length >= 10}
                    onClick={() =>
                        setFields((old) => [
                            ...old,
                            {
                                id: requestId(),
                                label: "",
                                kind: "text",
                                required: false,
                                options: [],
                            },
                        ])
                    }
                >
                    {tr("Add question")}
                </Button>
                <RequestGovernanceEditor
                    value={governance}
                    onChange={setGovernance}
                    members={members}
                    disabled={busy}
                />
                <div className="request-publish">
                    <div>
                        <strong>{tr("Accept requests")}</strong>
                        <p>{tr("Turn off to stop new submissions without deleting history.")}</p>
                    </div>
                    <Form.Item name="enabled" valuePropName="checked" noStyle>
                        <Switch aria-label={tr("Accept requests")} />
                    </Form.Item>
                </div>
                <div className="request-modal-actions">
                    <Button onClick={close} disabled={busy}>
                        {tr("Cancel")}
                    </Button>
                    <Button type="primary" htmlType="submit" loading={busy} disabled={!members}>
                        {tr("Save form")}
                    </Button>
                </div>
            </Form>
        </Modal>
    );
}
