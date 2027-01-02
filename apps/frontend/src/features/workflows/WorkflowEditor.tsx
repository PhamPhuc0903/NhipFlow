import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Form, Input, InputNumber, Modal, Select } from "antd";
import {
    CADENCES,
    PRIORITIES,
    STATUSES,
    type AutomationRule,
    type RecurringTask,
    type TicketTemplate,
    type WorkflowTicketDraft,
    type WorkspaceMember,
} from "@ticket/shared";
import { useState } from "react";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { workflowApi, type WorkflowKind } from "./WorkflowApi";
import { pretty } from "./WorkflowLabels";

export type EditorMode = WorkflowKind | "use";
export type WorkflowRecord = TicketTemplate | RecurringTask | AutomationRule;

const blankDraft: WorkflowTicketDraft = {
    title: "",
    description: null,
    priority: "normal",
    estimate: null,
    tags: [],
    assignees: [],
};
const required = [{ required: true, whitespace: true, message: "Required" }];
const opts = (values: readonly string[]) =>
    values.map((value) => ({ value, label: pretty(value) }));

function DraftFields({ members, selected }: { members: WorkspaceMember[]; selected: string[] }) {
    const { t: tr } = useLocale();
    const options = [
        ...members.map((m) => ({ value: m.id, label: m.fullName })),
        ...selected
            .filter((id) => !members.some((m) => m.id === id))
            .map((id) => ({ value: id, label: tr("Former member (remove before saving)") })),
    ];
    return (
        <>
            <Form.Item name={["draft", "title"]} label={tr("Ticket title")} rules={required}>
                <Input maxLength={450} placeholder="e.g. Review weekly project progress" />
            </Form.Item>
            <Form.Item name={["draft", "description"]} label={tr("Description")}>
                <Input.TextArea
                    rows={3}
                    maxLength={12000}
                    placeholder={tr("Context, requirements and acceptance criteria")}
                />
            </Form.Item>
            <div className="workflow-form-grid">
                <Form.Item
                    name={["draft", "priority"]}
                    label={tr("Priority")}
                    rules={[{ required: true }]}
                >
                    <Select options={opts(PRIORITIES)} />
                </Form.Item>
                <Form.Item name={["draft", "estimate"]} label={tr("Estimate (hours)")}>
                    <InputNumber min={0} max={9999} precision={2} style={{ width: "100%" }} />
                </Form.Item>
            </div>
            <Form.Item name={["draft", "assignees"]} label={tr("Assignees")}>
                <Select
                    mode="multiple"
                    options={options}
                    showSearch
                    optionFilterProp="label"
                    placeholder={tr("Select members")}
                    maxCount={50}
                />
            </Form.Item>
            <Form.Item name={["draft", "tags"]} label={tr("Tags")}>
                <Select
                    mode="tags"
                    tokenSeparators={[","]}
                    maxCount={12}
                    placeholder={tr("Add tags")}
                />
            </Form.Item>
        </>
    );
}

export function WorkflowEditor({
    mode,
    item,
    space,
    today,
    templates,
    members,
    onClose,
    onSaved,
    onTicket,
}: {
    mode: EditorMode;
    item?: WorkflowRecord;
    space: string;
    today: string;
    templates: TicketTemplate[];
    members: WorkspaceMember[];
    onClose: () => void;
    onSaved: () => void;
    onTicket: (id: string) => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const trigger = Form.useWatch("trigger", form);
    const actionKind = Form.useWatch(["action", "kind"], form);
    const assignees = Form.useWatch(["draft", "assignees"], form) ?? [];
    const isRule = mode === "rules",
        isRecurring = mode === "recurring";
    const initial =
        item ??
        (isRule
            ? {
                  name: "",
                  trigger: "created",
                  targetStatus: null,
                  action: { kind: "priority", priority: "high", days: 2 },
              }
            : {
                  name: "",
                  draft: blankDraft,
                  ...(isRecurring ? { cadence: "weekly", nextDate: today, dueDays: null } : {}),
              });
    const label = isRule ? "automation rule" : isRecurring ? "recurring task" : "template";
    async function save(values: Record<string, unknown>) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            if (mode === "use") {
                const created = await ticketApi.create({
                    ...(values.draft as WorkflowTicketDraft),
                    workspaceId: space,
                    status: "open",
                });
                onTicket(created.id);
                return;
            }
            const body =
                mode === "recurring" && item && "revision" in item
                    ? { ...values, revision: item.revision }
                    : values;
            await workflowApi.save(space, mode, body, item?.id);
            onSaved();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Modal
            title={
                mode === "use"
                    ? tr("Create ticket from template")
                    : (item ? "Edit " : "New ") + label
            }
            open
            onCancel={busy ? undefined : onClose}
            closable={!busy}
            maskClosable={!busy}
            footer={[
                <Button key="cancel" disabled={busy} onClick={onClose}>
                    {tr("Cancel")}
                </Button>,
                <Button key="save" type="primary" loading={busy} onClick={() => form.submit()}>
                    {mode === "use"
                        ? tr("Create ticket")
                        : item
                          ? tr("Save changes")
                          : "Create " + label}
                </Button>,
            ]}
            width={580}
        >
            {error && (
                <Alert showIcon type="error" message={error} className="workflow-editor-alert" />
            )}
            <Form
                form={form}
                layout="vertical"
                initialValues={initial}
                onFinish={save}
                disabled={busy}
                autoComplete="off"
            >
                {mode !== "use" && (
                    <Form.Item name="name" label={pretty(label) + " name"} rules={required}>
                        <Input
                            maxLength={80}
                            placeholder={isRule ? "e.g. Prioritize reviews" : "e.g. Weekly review"}
                        />
                    </Form.Item>
                )}
                {isRule ? (
                    <>
                        <Form.Item name="trigger" label={tr("When")} rules={[{ required: true }]}>
                            <Select
                                options={[
                                    { value: "created", label: tr("Ticket is created") },
                                    {
                                        value: "status_changed",
                                        label: tr("Ticket enters a status"),
                                    },
                                ]}
                                onChange={() => form.setFieldValue("targetStatus", null)}
                            />
                        </Form.Item>
                        <Form.Item
                            name="targetStatus"
                            label={
                                trigger === "status_changed"
                                    ? tr("Target status")
                                    : tr("Initial status (optional)")
                            }
                            rules={
                                trigger === "status_changed"
                                    ? [{ required: true, message: tr("Select a status") }]
                                    : []
                            }
                        >
                            <Select
                                allowClear={trigger !== "status_changed"}
                                placeholder={tr("Any status")}
                                options={opts(STATUSES)}
                            />
                        </Form.Item>
                        <Form.Item name="conditionPriority" label="Only if priority is (optional)">
                            <Select
                                allowClear
                                placeholder={tr("Any priority")}
                                options={opts(PRIORITIES)}
                            />
                        </Form.Item>
                        <Form.Item
                            name={["action", "kind"]}
                            label={tr("Then")}
                            rules={[{ required: true }]}
                        >
                            <Select
                                options={[
                                    { value: "priority", label: tr("Set priority") },
                                    { value: "due", label: tr("Set due date if missing") },
                                ]}
                            />
                        </Form.Item>
                        {actionKind === "due" ? (
                            <Form.Item
                                name={["action", "days"]}
                                label={tr("Days until due")}
                                initialValue={2}
                                rules={[{ required: true, message: tr("Enter 0–365 days") }]}
                            >
                                <InputNumber
                                    min={0}
                                    max={365}
                                    precision={0}
                                    style={{ width: "100%" }}
                                />
                            </Form.Item>
                        ) : (
                            <Form.Item
                                name={["action", "priority"]}
                                label={tr("Priority")}
                                initialValue="high"
                                rules={[{ required: true }]}
                            >
                                <Select options={opts(PRIORITIES)} />
                            </Form.Item>
                        )}
                        <Alert
                            type="info"
                            showIcon
                            message="Rules run on authorized ticket edits. Existing deadlines are never overwritten."
                        />
                    </>
                ) : (
                    <>
                        {isRecurring && !!templates.length && (
                            <Form.Item label={tr("Copy a template (optional)")}>
                                <Select
                                    aria-label={tr("Copy a template (optional)")}
                                    placeholder={tr("Choose a template")}
                                    options={templates.map((t) => ({ value: t.id, label: t.name }))}
                                    onChange={(id) => {
                                        const template = templates.find((t) => t.id === id);
                                        if (template) form.setFieldValue("draft", template.draft);
                                    }}
                                />
                            </Form.Item>
                        )}
                        <DraftFields members={members} selected={assignees} />
                        {isRecurring && (
                            <>
                                <div className="workflow-form-grid">
                                    <Form.Item
                                        name="cadence"
                                        label={tr("Repeat")}
                                        rules={[{ required: true }]}
                                    >
                                        <Select options={opts(CADENCES)} />
                                    </Form.Item>
                                    <Form.Item
                                        name="nextDate"
                                        label={tr("Next occurrence")}
                                        rules={[{ required: true, message: tr("Enter a date") }]}
                                    >
                                        <Input
                                            type="date"
                                            min={
                                                item && "nextDate" in item && item.nextDate < today
                                                    ? item.nextDate
                                                    : today
                                            }
                                        />
                                    </Form.Item>
                                </div>
                                <Form.Item
                                    name="dueDays"
                                    label={tr("Due in (days, optional)")}
                                    extra="Leave blank for no deadline. 0 = due on the creation date."
                                >
                                    <InputNumber
                                        min={0}
                                        max={365}
                                        precision={0}
                                        placeholder={tr("No deadline")}
                                        style={{ width: "100%" }}
                                    />
                                </Form.Item>
                                <Alert
                                    type="info"
                                    showIcon
                                    message="Runs automatically from your account. A missed schedule creates one recovery ticket, not a backlog."
                                />
                            </>
                        )}
                    </>
                )}
            </Form>
        </Modal>
    );
}
