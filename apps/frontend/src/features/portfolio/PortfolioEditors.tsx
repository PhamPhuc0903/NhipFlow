import { useLocale } from "../../i18n/LocaleContext";
import { useState, type ReactNode } from "react";
import { Alert, Form, Input, InputNumber, Modal, Select } from "antd";
import type { FormInstance } from "antd";
import {
    MILESTONE_STATES,
    PORTFOLIO_HEALTH,
    PORTFOLIO_STATES,
    type AllocationFields,
    type GoalFields,
    type MilestoneFields,
    type PortfolioFields,
    type PortfolioMember,
    type PortfolioSpace,
    type ResourceAllocation,
    type ResourceRow,
} from "@ticket/shared";
import { choices } from "./PortfolioLabels";
import dayjs from "dayjs";
import { ticketError } from "../tickets/TicketApi";

type Submit<T> = { close: () => void; save: (value: T) => Promise<void> };
function Editor<T extends object>({
    title,
    form,
    initial,
    children,
    close,
    save,
}: { title: string; form: FormInstance<T>; initial: T; children: ReactNode } & Submit<T>) {
    const { t: tr } = useLocale();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function submit(value: T) {
        setBusy(true);
        setError("");
        try {
            await save(value);
            close();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={title}
            onCancel={() => {
                if (!busy) close();
            }}
            onOk={() => form.submit()}
            okText={tr("Save")}
            confirmLoading={busy}
            maskClosable={!busy}
            destroyOnHidden
        >
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                layout="vertical"
                className="inv-form"
                form={form}
                initialValues={initial}
                onFinish={submit}
                disabled={busy}
            >
                {children}
            </Form>
        </Modal>
    );
}
export function PortfolioEditor({
    record,
    members,
    ...actions
}: { record?: PortfolioFields; members: PortfolioMember[] } & Submit<PortfolioFields>) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<PortfolioFields>();
    const initial: PortfolioFields = record ?? {
        name: "",
        description: "",
        status: "planned",
        health: "on_track",
        leadId: null,
        targetDate: null,
    };
    return (
        <Editor
            title={
                record
                    ? record.status === "archived"
                        ? tr("Restore portfolio")
                        : tr("Edit portfolio")
                    : tr("New portfolio")
            }
            form={form}
            initial={initial}
            {...actions}
        >
            <Form.Item
                name="name"
                label={tr("Portfolio name")}
                rules={[{ required: true, whitespace: true }]}
            >
                <Input maxLength={150} />
            </Form.Item>
            <Form.Item name="description" label={tr("Description (shared with the organization)")}>
                <Input.TextArea rows={3} maxLength={2000} />
            </Form.Item>
            <div className="inv-grid">
                <Form.Item name="status" label={tr("Status")} rules={[{ required: true }]}>
                    <Select
                        options={choices(
                            record
                                ? PORTFOLIO_STATES
                                : PORTFOLIO_STATES.filter((x) => x !== "archived"),
                        )}
                    />
                </Form.Item>
                <Form.Item name="health" label={tr("Health")} rules={[{ required: true }]}>
                    <Select options={choices(PORTFOLIO_HEALTH)} />
                </Form.Item>
                <Form.Item name="leadId" label={tr("Portfolio lead")}>
                    <Select
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        placeholder={tr("Select lead")}
                        options={members.map((m) => ({ value: m.id, label: m.fullName }))}
                    />
                </Form.Item>
                <Form.Item name="targetDate" label={tr("Target date")}>
                    <Input type="date" min="2000-01-01" max="2100-12-31" />
                </Form.Item>
            </div>
        </Editor>
    );
}
export function GoalEditor({ record, ...actions }: { record?: GoalFields } & Submit<GoalFields>) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<GoalFields>();
    return (
        <Editor
            title={record ? tr("Edit goal") : tr("New goal")}
            form={form}
            initial={record ?? { title: "", unit: "%", target: 100, current: 0, targetDate: null }}
            {...actions}
        >
            <Form.Item
                name="title"
                label={tr("Goal title")}
                rules={[{ required: true, whitespace: true }]}
            >
                <Input maxLength={150} />
            </Form.Item>
            <Form.Item
                name="unit"
                label={tr("Measurement unit")}
                rules={[{ required: true, whitespace: true }]}
            >
                <Input placeholder="e.g. %, tickets, sites" maxLength={30} />
            </Form.Item>
            <div className="inv-grid">
                <Form.Item name="target" label={tr("Target value")} rules={[{ required: true }]}>
                    <InputNumber
                        min={0.01}
                        max={1000000000}
                        precision={2}
                        style={{ width: "100%" }}
                    />
                </Form.Item>
                <Form.Item name="current" label={tr("Current value")} rules={[{ required: true }]}>
                    <InputNumber min={0} max={1000000000} precision={2} style={{ width: "100%" }} />
                </Form.Item>
            </div>
            <Form.Item name="targetDate" label={tr("Target date")}>
                <Input type="date" min="2000-01-01" max="2100-12-31" />
            </Form.Item>
        </Editor>
    );
}
export function MilestoneEditor({
    record,
    ...actions
}: { record?: MilestoneFields } & Submit<MilestoneFields>) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<MilestoneFields>();
    return (
        <Editor
            title={record ? tr("Edit milestone") : tr("New milestone")}
            form={form}
            initial={
                record ?? { title: "", status: "planned", dueDate: dayjs().format("YYYY-MM-DD") }
            }
            {...actions}
        >
            <Form.Item
                name="title"
                label={tr("Milestone title")}
                rules={[{ required: true, whitespace: true }]}
            >
                <Input maxLength={150} />
            </Form.Item>
            <Form.Item name="dueDate" label={tr("Due date")} rules={[{ required: true }]}>
                <Input type="date" min="2000-01-01" max="2100-12-31" />
            </Form.Item>
            <Form.Item name="status" label={tr("Status")} rules={[{ required: true }]}>
                <Select options={choices(MILESTONE_STATES)} />
            </Form.Item>
        </Editor>
    );
}
export function CapacityEditor({
    row,
    ...actions
}: { row: ResourceRow } & Submit<{ dailyMinutes: number }>) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<{ dailyMinutes: number }>();
    return (
        <Editor
            title={"Capacity · " + row.fullName}
            form={form}
            initial={{ dailyMinutes: row.dailyCapacity }}
            {...actions}
        >
            <Form.Item
                name="dailyMinutes"
                label={tr("Available minutes per weekday")}
                rules={[{ required: true }]}
            >
                <InputNumber min={0} max={1440} precision={0} step={30} style={{ width: "100%" }} />
            </Form.Item>
            <Alert
                type="info"
                showIcon
                message="Organization capacity is separate from existing per-Space workload capacity. Weekends have zero capacity."
            />
        </Editor>
    );
}
export function AllocationEditor({
    record,
    spaces,
    members,
    start,
    ...actions
}: {
    record?: ResourceAllocation;
    spaces: PortfolioSpace[];
    members: PortfolioMember[];
    start: string;
} & Submit<AllocationFields>) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<AllocationFields>();
    const available = spaces.filter((x) => x.canManage);
    const initial = record ?? {
        spaceId: available[0]?.id ?? "",
        memberId: "",
        startDate: start,
        endDate: dayjs(start).add(6, "day").format("YYYY-MM-DD"),
        dailyMinutes: 240,
        note: "",
    };
    const [selected, setSelected] = useState(initial.spaceId);
    const space = available.find((s) => s.id === selected);
    return (
        <Editor
            title={record ? tr("Edit allocation") : tr("New allocation")}
            form={form}
            initial={initial}
            {...actions}
        >
            <Form.Item name="spaceId" label={tr("Project (Space)")} rules={[{ required: true }]}>
                <Select
                    showSearch
                    optionFilterProp="label"
                    disabled={!!record}
                    options={available.map((s) => ({ value: s.id, label: s.name }))}
                    onChange={(v) => {
                        setSelected(v);
                        form.setFieldValue("memberId", undefined);
                    }}
                />
            </Form.Item>
            <Form.Item name="memberId" label={tr("Member")} rules={[{ required: true }]}>
                <Select
                    disabled={!!record}
                    showSearch
                    optionFilterProp="label"
                    placeholder={tr("Select an active project member")}
                    options={members
                        .filter((m) => space?.memberIds.includes(m.id))
                        .map((m) => ({ value: m.id, label: m.fullName }))}
                />
            </Form.Item>
            <div className="inv-grid">
                <Form.Item name="startDate" label={tr("Start date")} rules={[{ required: true }]}>
                    <Input type="date" min="2000-01-01" max="2100-12-31" />
                </Form.Item>
                <Form.Item name="endDate" label={tr("End date")} rules={[{ required: true }]}>
                    <Input type="date" min="2000-01-01" max="2100-12-31" />
                </Form.Item>
            </div>
            <Form.Item
                name="dailyMinutes"
                label={tr("Allocated minutes per weekday")}
                rules={[{ required: true }]}
            >
                <InputNumber min={1} max={1440} precision={0} step={30} style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item name="note" label={tr("Note (visible to project members)")}>
                <Input.TextArea rows={3} maxLength={500} />
            </Form.Item>
            <Alert
                type="info"
                showIcon
                message="Overlaps within the same project are blocked. Cross-project overbooking is highlighted, not automatically rejected."
            />
        </Editor>
    );
}
