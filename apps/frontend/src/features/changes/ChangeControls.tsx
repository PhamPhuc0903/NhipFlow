import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, DatePicker, Form, Input, Modal, Select, Tag } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import {
    CHANGE_TYPES,
    CHANGE_RISKS,
    type CaseMember,
    type ReleaseDetail,
    type ChangeLinkType,
} from "@ticket/shared";
import { changeApi, type Kind, type Detail } from "./ChangeApi";
import { inventoryApi, type InventoryOption } from "../inventory/InventoryApi";
import { ticketError } from "../tickets/TicketApi";
import { label, options } from "./ChangeLabels";
export function Status({ value }: { value: string }) {
    const colors: Record<string, string> = {
        review: "gold",
        approved: "cyan",
        scheduled: "blue",
        implementing: "processing",
        completed: "green",
        success: "green",
        failure: "red",
        rollback: "orange",
        failed: "red",
        rejected: "red",
        rolled_back: "orange",
        ready: "blue",
        staged: "cyan",
        deployed: "green",
        high: "orange",
        critical: "red",
        medium: "gold",
        low: "green",
    };
    return <Tag color={colors[value]}>{label(value)}</Tag>;
}
type Values = {
    title: string;
    ownerId: string;
    description?: string;
    type?: string;
    risk?: string;
    implementation?: string;
    validation?: string;
    rollback?: string;
    window?: [Dayjs, Dayjs];
    version?: string;
    notes?: string;
    repository?: string;
    commit?: string;
    planned?: Dayjs;
};
export function Editor({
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
    kind: Kind;
    record?: Detail;
    members: CaseMember[];
    user: string;
    manager: boolean;
    close: () => void;
    saved: (r: Detail) => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<Values>(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const c = record && "risk" in record ? record : undefined,
        r = record && "version" in record ? record : undefined;
    const init: Values = {
        title: record?.title ?? "",
        ownerId: record?.ownerId ?? user,
        type: c?.type ?? "normal",
        risk: c?.risk ?? "medium",
        description: c?.description ?? "",
        implementation: c?.implementation ?? "",
        validation: c?.validation ?? "",
        rollback: c?.rollback ?? "",
        window:
            c?.startMs != null && c.endMs != null ? [dayjs(c.startMs), dayjs(c.endMs)] : undefined,
        version: r?.version ?? "",
        notes: r?.notes ?? "",
        repository: r?.repository ?? "",
        commit: r?.commit ?? "",
        planned: r?.plannedMs != null ? dayjs(r.plannedMs) : undefined,
    };
    async function submit(v: Values) {
        setBusy(true);
        setError("");
        try {
            const body =
                kind === "change"
                    ? {
                          title: v.title,
                          ownerId: v.ownerId,
                          type: v.type,
                          risk: v.risk,
                          description: v.description ?? "",
                          implementation: v.implementation ?? "",
                          validation: v.validation ?? "",
                          rollback: v.rollback ?? "",
                          startMs: v.window?.[0]?.valueOf() ?? null,
                          endMs: v.window?.[1]?.valueOf() ?? null,
                          revision: record?.revision,
                      }
                    : {
                          title: v.title,
                          ownerId: v.ownerId,
                          version: v.version,
                          notes: v.notes ?? "",
                          repository: v.repository || null,
                          commit: v.commit ?? "",
                          plannedMs: v.planned?.valueOf() ?? null,
                          revision: record?.revision,
                      };
            saved(await changeApi.save(space, kind, record?.id, body));
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={(record ? "Edit " : "New ") + kind}
            width={680}
            onCancel={close}
            onOk={() => form.submit()}
            okText={record ? tr("Save draft") : tr("Create draft")}
            confirmLoading={busy}
        >
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                layout="vertical"
                form={form}
                initialValues={init}
                onFinish={submit}
                className="inv-form"
            >
                <Form.Item
                    name="title"
                    label={tr("Title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={200} />
                </Form.Item>
                <Form.Item name="ownerId" label={tr("Owner")} rules={[{ required: true }]}>
                    <Select
                        showSearch
                        optionFilterProp="label"
                        disabled={!manager}
                        options={members
                            .filter((m) => manager || m.id === user)
                            .map((m) => ({ value: m.id, label: m.name }))}
                    />
                </Form.Item>
                {kind === "change" ? (
                    <>
                        <div className="inv-grid">
                            <Form.Item
                                name="type"
                                label={tr("Change type")}
                                rules={[{ required: true }]}
                            >
                                <Select options={options(CHANGE_TYPES)} />
                            </Form.Item>
                            <Form.Item name="risk" label={tr("Risk")} rules={[{ required: true }]}>
                                <Select options={options(CHANGE_RISKS)} />
                            </Form.Item>
                        </div>
                        <Form.Item name="window" label={tr("Planned window (local time)")}>
                            <DatePicker.RangePicker
                                showTime
                                format="YYYY-MM-DD HH:mm"
                                style={{ width: "100%" }}
                            />
                        </Form.Item>
                        {(
                            [
                                ["description", "Description / impact"],
                                ["implementation", "Implementation plan"],
                                ["validation", "Validation plan"],
                                ["rollback", "Rollback plan"],
                            ] as const
                        ).map(([name, title]) => (
                            <Form.Item key={name} name={name} label={title}>
                                <Input.TextArea rows={3} maxLength={4000} />
                            </Form.Item>
                        ))}
                        <Alert
                            type="info"
                            message="Complete all plans and the window before submitting for approval. Do not enter secrets or confidential ticket content."
                            showIcon
                        />
                    </>
                ) : (
                    <>
                        <Form.Item
                            name="version"
                            label={tr("Version / tag")}
                            rules={[{ required: true }]}
                        >
                            <Input placeholder="v1.2.0" maxLength={80} />
                        </Form.Item>
                        <Form.Item
                            name="repository"
                            label={tr("Connected GitHub repository (optional)")}
                        >
                            <Input placeholder="owner/repository" maxLength={150} />
                        </Form.Item>
                        <Form.Item name="commit" label={tr("Full Git commit SHA")}>
                            <Input maxLength={40} />
                        </Form.Item>
                        <Form.Item name="planned" label={tr("Planned release (local time)")}>
                            <DatePicker
                                showTime
                                format="YYYY-MM-DD HH:mm"
                                style={{ width: "100%" }}
                            />
                        </Form.Item>
                        <Form.Item name="notes" label={tr("Release notes")}>
                            <Input.TextArea rows={5} maxLength={8000} />
                        </Form.Item>
                        <Alert
                            type="info"
                            message="Release contents and commit are frozen after approval. This records deployments; it does not trigger CI/CD."
                            showIcon
                        />
                    </>
                )}
            </Form>
        </Modal>
    );
}
export function RecordPicker({
    space,
    type,
    exclude,
    onPick,
    busy,
}: {
    space: string;
    type: ChangeLinkType | "change";
    exclude: string[];
    onPick: (id: string) => void;
    busy: boolean;
}) {
    const { t: tr } = useLocale();
    const [q, setQ] = useState(""),
        [items, setItems] = useState<InventoryOption[]>([]),
        [selected, setSelected] = useState<string>(),
        [loading, setLoading] = useState(false),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        const timer = setTimeout(
            () => {
                setLoading(true);
                setError("");
                const load =
                    type === "change"
                        ? changeApi
                              .list(
                                  space,
                                  "change",
                                  new URLSearchParams({ q, status: "scheduled" }),
                                  c.signal,
                              )
                              .then((r) =>
                                  r.items.map((x) => ({
                                      id: x.id,
                                      title: x.title,
                                      status: x.status,
                                      kind: "change",
                                  })),
                              )
                        : inventoryApi.options(
                              space,
                              type === "ticket"
                                  ? "tickets"
                                  : type === "case"
                                    ? "cases"
                                    : "inventory",
                              q,
                              c.signal,
                          );
                load.then((r) => {
                    if (!c.signal.aborted) setItems(r);
                })
                    .catch((e) => {
                        if (!c.signal.aborted) {
                            setItems([]);
                            setError(ticketError(e));
                        }
                    })
                    .finally(() => {
                        if (!c.signal.aborted) setLoading(false);
                    });
            },
            q ? 220 : 0,
        );
        return () => {
            clearTimeout(timer);
            c.abort();
        };
    }, [space, type, q]);
    return (
        <>
            {error && <Alert type="error" message={error} />}
            <div className="inv-picker">
                <Select
                    aria-label={"Search " + type}
                    value={selected}
                    onChange={setSelected}
                    showSearch
                    filterOption={false}
                    onSearch={setQ}
                    loading={loading}
                    placeholder={"Search " + type + "…"}
                    options={items
                        .filter((x) => !exclude.includes(x.id))
                        .map((x) => ({ value: x.id, label: x.title + " · " + label(x.status) }))}
                />
                <Button
                    disabled={!selected || exclude.includes(selected)}
                    loading={busy}
                    onClick={() => {
                        if (selected) {
                            onPick(selected);
                            setSelected(undefined);
                        }
                    }}
                >
                    {tr("Link")}
                </Button>
            </div>
        </>
    );
}
export function ConfirmAction({
    title,
    release,
    environment,
    close,
    save,
    busy,
}: {
    title: string;
    release?: ReleaseDetail;
    environment?: "staging" | "production" | "rollback";
    close: () => void;
    save: (v: { note: string; outcome?: string; runId?: string }) => void;
    busy: boolean;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<{ note: string; outcome?: string; runId?: string }>();
    return (
        <Modal
            title={title}
            open
            onCancel={close}
            onOk={() => form.submit()}
            confirmLoading={busy}
            okText={tr("Confirm")}
        >
            {environment && (
                <Alert
                    showIcon
                    type="warning"
                    message={tr("Manual deployment record")}
                    description={
                        "Confirm the actual CI/CD result for " +
                        (release?.commit ?? "this commit") +
                        ". This action does not run or verify a deployment."
                    }
                />
            )}
            <Form
                form={form}
                initialValues={{ outcome: "success" }}
                layout="vertical"
                onFinish={save}
                className="inv-form"
            >
                {environment && environment !== "rollback" && (
                    <Form.Item name="outcome" label={tr("Result")}>
                        <Select options={options(["success", "failure"])} />
                    </Form.Item>
                )}
                {environment && release?.repository && (
                    <Form.Item
                        name="runId"
                        label="GitHub Actions run ID (optional)"
                        rules={[{ pattern: /^\d{1,30}$/, message: tr("Enter numeric run ID") }]}
                    >
                        <Input maxLength={30} />
                    </Form.Item>
                )}
                <Form.Item
                    name="note"
                    label={tr("Reason / evidence")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input.TextArea rows={4} maxLength={2000} />
                </Form.Item>
            </Form>
        </Modal>
    );
}
