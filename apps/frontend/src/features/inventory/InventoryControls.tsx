import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Form, Input, Modal, Select, Tag } from "antd";
import {
    ASSET_CATEGORIES,
    SERVICE_CATEGORIES,
    INVENTORY_CRITICALITIES,
    type InventoryKind,
    type InventoryDetail,
    type InventoryFields,
    type InventoryState,
    type CaseMember,
} from "@ticket/shared";
import { inventoryApi, type InventoryOption } from "./InventoryApi";
import { label } from "./InventoryLabels";
import { ticketError } from "../tickets/TicketApi";

export function InventoryStatus({ value }: { value: InventoryState }) {
    return (
        <Tag
            color={
                { planned: "default", active: "green", maintenance: "gold", retired: "default" }[
                    value
                ]
            }
        >
            {label(value)}
        </Tag>
    );
}
export function Criticality({ value }: { value: string }) {
    return (
        <Tag color={{ low: "default", normal: "blue", high: "orange", critical: "red" }[value]}>
            {label(value)}
        </Tag>
    );
}
export function InventoryEditor({
    space,
    kind,
    members,
    manager,
    user,
    record,
    close,
    saved,
}: {
    space: string;
    kind: InventoryKind;
    members: CaseMember[];
    manager: boolean;
    user: string;
    record?: InventoryDetail;
    close: () => void;
    saved: (r: InventoryDetail) => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<InventoryFields & { code: string }>();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const init = record
        ? {
              ...record,
              ownerId: record.ownerId ?? undefined,
              warrantyUntil: record.warrantyUntil ?? "",
              maintenanceDue: record.maintenanceDue ?? "",
          }
        : {
              code: "",
              name: "",
              category: kind === "asset" ? "hardware" : "application",
              description: "",
              ownerId: user,
              criticality: "normal",
              location: "",
              vendor: "",
              model: "",
              serial: "",
              warrantyUntil: "",
              maintenanceDue: "",
          };
    async function submit(v: InventoryFields & { code: string }) {
        setBusy(true);
        setError("");
        try {
            const f = {
                ...v,
                warrantyUntil: v.warrantyUntil || null,
                maintenanceDue: v.maintenanceDue || null,
            };
            saved(
                record
                    ? await inventoryApi.edit(space, record.id, f, record.revision)
                    : await inventoryApi.create(space, kind, v.code, f),
            );
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            title={record ? "Edit " + kind : "New " + kind}
            open
            onCancel={close}
            cancelButtonProps={{ disabled: busy }}
            onOk={() => form.submit()}
            confirmLoading={busy}
            okText={record ? tr("Save changes") : "Create " + kind}
            destroyOnHidden
            width={680}
        >
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                form={form}
                layout="vertical"
                initialValues={init}
                onFinish={submit}
                disabled={busy}
                className="inv-form"
            >
                <div className="inv-grid">
                    <Form.Item
                        name="code"
                        label={tr("Inventory code")}
                        rules={[
                            {
                                required: true,
                                pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/,
                                message: "Letters, numbers, dots, dashes or underscores",
                            },
                        ]}
                    >
                        <Input disabled={!!record} maxLength={40} placeholder="APP-001" />
                    </Form.Item>
                    <Form.Item
                        name="name"
                        label={tr("Name")}
                        rules={[{ required: true, whitespace: true }]}
                    >
                        <Input maxLength={200} />
                    </Form.Item>
                    <Form.Item name="category" label={tr("Category")} rules={[{ required: true }]}>
                        <Select
                            options={(kind === "asset" ? ASSET_CATEGORIES : SERVICE_CATEGORIES).map(
                                (v) => ({ value: v, label: label(v) }),
                            )}
                        />
                    </Form.Item>
                    <Form.Item
                        name="criticality"
                        label={tr("Criticality")}
                        rules={[{ required: true }]}
                    >
                        <Select
                            options={INVENTORY_CRITICALITIES.map((v) => ({
                                value: v,
                                label: label(v),
                            }))}
                        />
                    </Form.Item>
                    <Form.Item
                        name="ownerId"
                        label={tr("Owner / custodian")}
                        rules={[{ required: true }]}
                    >
                        <Select
                            showSearch
                            optionFilterProp="label"
                            disabled={!!record && !manager}
                            options={members.map((m) => ({ value: m.id, label: m.name }))}
                        />
                    </Form.Item>
                    <Form.Item
                        name="location"
                        label={kind === "asset" ? tr("Location") : tr("Environment / location")}
                    >
                        <Input maxLength={200} />
                    </Form.Item>
                    {kind === "asset" && (
                        <>
                            <Form.Item name="vendor" label={tr("Vendor")}>
                                <Input maxLength={120} />
                            </Form.Item>
                            <Form.Item name="model" label={tr("Model / product")}>
                                <Input maxLength={120} />
                            </Form.Item>
                            <Form.Item
                                name="serial"
                                label={tr("Serial / reference (not a license key)")}
                            >
                                <Input maxLength={120} />
                            </Form.Item>
                            <Form.Item name="warrantyUntil" label={tr("Warranty expires")}>
                                <Input type="date" min="1900-01-01" max="9999-12-31" />
                            </Form.Item>
                        </>
                    )}
                    <Form.Item name="maintenanceDue" label={tr("Next maintenance")}>
                        <Input type="date" min="1900-01-01" max="9999-12-31" />
                    </Form.Item>
                </div>
                <Form.Item name="description" label={tr("Description")}>
                    <Input.TextArea rows={3} maxLength={4000} showCount />
                </Form.Item>
                <Alert
                    type="info"
                    showIcon
                    message="Visible to Space members. Do not store passwords, access tokens or license keys."
                />
            </Form>
        </Modal>
    );
}
export function InventoryPicker({
    space,
    type,
    exclude = [],
    disabled,
    onPick,
}: {
    space: string;
    type: "inventory" | "tickets" | "cases";
    exclude?: string[];
    disabled?: boolean;
    onPick: (v: InventoryOption) => void;
}) {
    const { t: tr } = useLocale();
    const [q, setQ] = useState(""),
        [rows, setRows] = useState<InventoryOption[]>([]),
        [error, setError] = useState(""),
        [loading, setLoading] = useState(true),
        [chosen, setChosen] = useState<string>();
    useEffect(() => {
        const c = new AbortController();
        const timer = setTimeout(() => {
            setLoading(true);
            inventoryApi
                .options(space, type, q, c.signal)
                .then((r) => {
                    if (!c.signal.aborted) {
                        setRows(r);
                        setError("");
                    }
                })
                .catch((e) => {
                    if (!c.signal.aborted) {
                        setRows([]);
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
        <div className="inv-picker">
            <Select
                aria-label={"Search " + type}
                showSearch
                filterOption={false}
                onSearch={setQ}
                onChange={setChosen}
                value={chosen}
                placeholder={
                    "Find " +
                    (type === "inventory"
                        ? "asset or service"
                        : type === "cases"
                          ? "incident or problem"
                          : "ticket") +
                    "…"
                }
                allowClear
                loading={loading}
                disabled={disabled}
                options={rows
                    .filter((r) => !exclude.includes(r.id))
                    .map((r) => ({ value: r.id, label: r.title + " · " + label(r.kind) }))}
            />
            <Button
                disabled={disabled || !chosen || exclude.includes(chosen)}
                onClick={() => {
                    const r = rows.find((v) => v.id === chosen);
                    if (r) {
                        onPick(r);
                        setChosen(undefined);
                        setQ("");
                    }
                }}
            >
                {tr("Link")}
            </Button>
            {error && <Alert type="error" message={error} />}
        </div>
    );
}
