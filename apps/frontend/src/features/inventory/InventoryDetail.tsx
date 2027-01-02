import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Segmented,
    Select,
    Skeleton,
    Space,
    Tag,
    Typography,
    message,
} from "antd";
import { ArrowLeftOutlined, EditOutlined, LinkOutlined, ToolOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import type {
    CaseMember,
    InventoryDetail as Detail,
    InventoryState,
    InventorySummary,
    InventoryEvent,
} from "@ticket/shared";
import { inventoryApi } from "./InventoryApi";
import {
    Criticality,
    InventoryEditor,
    InventoryPicker,
    InventoryStatus,
} from "./InventoryControls";
import { label } from "./InventoryLabels";
import { ticketError } from "../tickets/TicketApi";

function RecordRows({
    rows,
    open,
    remove,
}: {
    rows: InventorySummary[];
    open: (r: InventorySummary) => void;
    remove?: (r: InventorySummary) => void;
}) {
    const { t: tr } = useLocale();
    return rows.length ? (
        <div className="inv-rows">
            {rows.map((r) => (
                <div className="inv-row" key={r.id}>
                    <button className="inv-record" onClick={() => open(r)}>
                        <small>
                            {r.code} · {label(r.kind)}
                        </small>
                        <strong>{r.name}</strong>
                    </button>
                    <InventoryStatus value={r.status} />
                    <Criticality value={r.criticality} />
                    {remove && (
                        <Popconfirm
                            title={tr("Remove this dependency?")}
                            onConfirm={() => remove(r)}
                        >
                            <Button size="small" danger type="text">
                                {tr("Remove")}
                            </Button>
                        </Popconfirm>
                    )}
                </div>
            ))}
        </div>
    ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr("No records")} />
    );
}
function ActionDialog({
    record,
    manager,
    mode,
    busy,
    close,
    save,
}: {
    record: Detail;
    manager: boolean;
    mode: "status" | "maintenance";
    busy: boolean;
    close: () => void;
    save: (v: { status: InventoryState; note: string; nextDue: string | null }) => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<{ status: InventoryState; note: string; nextDue: string | null }>();
    const choices: Record<InventoryState, InventoryState[]> = {
        planned: ["active", "retired"],
        active: ["maintenance", "retired"],
        maintenance: ["active", "retired"],
        retired: manager ? ["planned"] : [],
    };
    return (
        <Modal
            open
            title={mode === "status" ? tr("Change lifecycle status") : tr("Log maintenance")}
            onCancel={close}
            onOk={() => form.submit()}
            confirmLoading={busy}
            okText={tr("Save")}
        >
            <Form
                layout="vertical"
                form={form}
                disabled={busy}
                onFinish={save}
                initialValues={{ nextDue: record.maintenanceDue ?? "", note: "" }}
            >
                {mode === "status" && (
                    <Form.Item label={tr("Next status")} name="status" rules={[{ required: true }]}>
                        <Select
                            options={choices[record.status]
                                .filter((v) => v !== "retired" || manager)
                                .map((v) => ({ value: v, label: label(v) }))}
                        />
                    </Form.Item>
                )}
                {mode === "status" && record.dependedOnBy.length > 0 && (
                    <Alert
                        type="warning"
                        showIcon
                        message="Other records depend on this item. Retirement retains those dependencies; review the impact before changing status."
                    />
                )}
                <Form.Item
                    name="note"
                    label={
                        mode === "status" ? tr("Reason") : tr("Maintenance performed / findings")
                    }
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input.TextArea rows={4} maxLength={mode === "status" ? 2000 : 4000} />
                </Form.Item>
                {mode === "maintenance" && (
                    <Form.Item label={tr("Next maintenance (optional)")} name="nextDue">
                        <Input type="date" min="1900-01-01" max="9999-12-31" />
                    </Form.Item>
                )}
            </Form>
        </Modal>
    );
}
export function InventoryDetail({
    space,
    id,
    members,
    manager,
    user,
    open,
    back,
}: {
    space: string;
    id: string;
    members: CaseMember[];
    manager: boolean;
    user: string;
    open: (r: InventorySummary) => void;
    back: () => void;
}) {
    const { t: tr, locale } = useLocale();
    const [record, setRecord] = useState<Detail | null>(null),
        [err, setErr] = useState(""),
        [tick, setTick] = useState(0),
        [loading, setLoading] = useState(true),
        [busy, setBusy] = useState(false);
    const [tab, setTab] = useState("Overview"),
        [dialog, setDialog] = useState<"edit" | "status" | "maintenance" | null>(null);
    const [events, setEvents] = useState<InventoryEvent[]>([]),
        [more, setMore] = useState(false),
        [page, setPage] = useState(1);
    function apply(r: Detail) {
        setRecord(r);
        setEvents(r.events);
        setMore(r.eventsMore);
        setPage(1);
    }
    useEffect(() => {
        const c = new AbortController();
        inventoryApi
            .detail(space, id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setRecord(r);
                    setEvents(r.events);
                    setMore(r.eventsMore);
                    setPage(1);
                    setErr("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setErr(ticketError(e));
                    setRecord(null);
                }
            })
            .finally(() => {
                if (!c.signal.aborted) setLoading(false);
            });
        return () => c.abort();
    }, [space, id, tick]);
    async function run(action: () => Promise<Detail>) {
        setBusy(true);
        setErr("");
        try {
            apply(await action());
            setDialog(null);
            message.success(tr("Saved"));
        } catch (e) {
            setErr(ticketError(e));
            message.error(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    if (!record)
        return (
            <Card>
                <Button icon={<ArrowLeftOutlined />} onClick={back}>
                    {tr("Back to inventory")}
                </Button>
                {loading ? (
                    <Skeleton active />
                ) : (
                    <Alert
                        type="error"
                        showIcon
                        message={err || tr("Record not found")}
                        action={
                            <Button
                                onClick={() => {
                                    setLoading(true);
                                    setTick((n) => n + 1);
                                }}
                            >
                                {tr("Retry")}
                            </Button>
                        }
                    />
                )}
            </Card>
        );
    const r = record,
        write = r.canWrite && r.status !== "retired";
    return (
        <section className="inv-detail">
            <Card className="inv-hero">
                <div className="inv-toolbar">
                    <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
                        {tr("Back to inventory")}
                    </Button>
                    <Space wrap>
                        <Button onClick={() => setTick((n) => n + 1)} disabled={busy}>
                            {tr("Refresh")}
                        </Button>
                        {write && (
                            <>
                                <Button
                                    icon={<EditOutlined />}
                                    disabled={busy}
                                    onClick={() => setDialog("edit")}
                                >
                                    {tr("Edit")}
                                </Button>
                                <Button
                                    icon={<ToolOutlined />}
                                    disabled={busy}
                                    onClick={() => setDialog("maintenance")}
                                >
                                    {tr("Log maintenance")}
                                </Button>
                            </>
                        )}
                        {r.canWrite && (r.status !== "retired" || manager) && (
                            <Button
                                type="primary"
                                disabled={busy}
                                onClick={() => setDialog("status")}
                            >
                                {r.status === "retired" ? tr("Restore") : tr("Change status")}
                            </Button>
                        )}
                    </Space>
                </div>
                <Space wrap>
                    <Typography.Text type="secondary">
                        {r.code} · {label(r.kind)} / {label(r.category)}
                    </Typography.Text>
                    <InventoryStatus value={r.status} />
                    <Criticality value={r.criticality} />
                </Space>
                <h2>{r.name}</h2>
                <Link
                    to={
                        "/changes?" +
                        new URLSearchParams({ space, relatedType: "inventory", relatedId: r.id })
                    }
                >
                    {tr("Related changes")}
                </Link>
                <div className="inv-meta">
                    <div>
                        <span>{tr("Owner / custodian")}</span>
                        <strong>{r.ownerName ?? tr("Unassigned")}</strong>
                    </div>
                    <div>
                        <span>{r.kind === "asset" ? tr("Location") : tr("Environment")}</span>
                        <strong>{r.location || "—"}</strong>
                    </div>
                    <div>
                        <span>{tr("Next maintenance")}</span>
                        <strong>{r.maintenanceDue ?? tr("Not scheduled")}</strong>
                    </div>
                    {r.kind === "asset" && (
                        <div>
                            <span>{tr("Warranty expires")}</span>
                            <strong>{r.warrantyUntil ?? tr("Not recorded")}</strong>
                        </div>
                    )}
                    <div>
                        <span>{tr("Last updated")}</span>
                        <strong>{new Date(r.updatedAt).toLocaleString(locale)}</strong>
                    </div>
                </div>
                {r.status === "retired" && (
                    <Alert
                        className="inv-notice"
                        type="info"
                        message="Retired. History and links are retained; restore to edit."
                        showIcon
                    />
                )}
            </Card>
            {err && (
                <Alert
                    type="error"
                    showIcon
                    message={err}
                    action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Reload")}</Button>}
                />
            )}
            <Segmented
                options={["Overview", "Dependencies", "Linked work", "Activity"]}
                value={tab}
                onChange={setTab}
            />
            {tab === "Overview" && (
                <div className="inv-columns">
                    <Card title={tr("Description")}>
                        <div className="inv-prose">{r.description || tr("No description.")}</div>
                    </Card>
                    {r.kind === "asset" && (
                        <Card title={tr("Asset information")}>
                            <div className="inv-meta">
                                <div>
                                    <span>{tr("Vendor")}</span>
                                    <strong>{r.vendor || "—"}</strong>
                                </div>
                                <div>
                                    <span>{tr("Model / product")}</span>
                                    <strong>{r.model || "—"}</strong>
                                </div>
                                <div>
                                    <span>{tr("Serial / reference")}</span>
                                    <strong>{r.serial || "—"}</strong>
                                </div>
                            </div>
                        </Card>
                    )}
                    <Card title={tr("Dependency summary")}>
                        <div className="inv-meta">
                            <div>
                                <span>{tr("Depends on")}</span>
                                <strong>{r.dependsOn.length}</strong>
                            </div>
                            <div>
                                <span>{tr("Direct dependents")}</span>
                                <strong>{r.dependedOnBy.length}</strong>
                            </div>
                            <div>
                                <span>{tr("Potentially affected")}</span>
                                <strong>{r.impactTotal}</strong>
                            </div>
                            <div>
                                <span>{tr("Visible work links")}</span>
                                <strong>{r.links.length}</strong>
                            </div>
                        </div>
                        <Button type="link" onClick={() => setTab("Dependencies")}>
                            {tr("View dependencies")}
                        </Button>
                    </Card>
                </div>
            )}
            {tab === "Dependencies" && (
                <>
                    <Card title={tr("Depends on")} extra={<Tag>{r.dependsOn.length}</Tag>}>
                        <Typography.Paragraph type="secondary">
                            Resources this record needs to operate. Dependencies are directional.
                        </Typography.Paragraph>
                        {write && (
                            <InventoryPicker
                                space={space}
                                type="inventory"
                                exclude={[r.id, ...r.dependsOn.map((d) => d.id)]}
                                disabled={busy}
                                onPick={(d) =>
                                    void run(() => inventoryApi.dependency(space, id, d.id))
                                }
                            />
                        )}
                        <RecordRows
                            rows={r.dependsOn}
                            open={open}
                            remove={
                                write && !busy
                                    ? (d) =>
                                          void run(() =>
                                              inventoryApi.dependency(space, id, d.id, true),
                                          )
                                    : undefined
                            }
                        />
                    </Card>
                    <Card title={tr("Direct dependents")}>
                        <RecordRows rows={r.dependedOnBy} open={open} />
                    </Card>
                    <Card title={"Potential impact · " + r.impactTotal}>
                        <Alert
                            type="info"
                            showIcon
                            message="Downstream records reachable through dependencies (excluding retired records from the result). This is a relationship estimate, not live outage detection."
                        />
                        <RecordRows rows={r.impact} open={open} />
                        {r.impactTotal > r.impact.length && (
                            <Typography.Text type="secondary">
                                Showing the first {r.impact.length} records.
                            </Typography.Text>
                        )}
                    </Card>
                </>
            )}
            {tab === "Linked work" && (
                <Card title={tr("Tickets, incidents and problems")} extra={<LinkOutlined />}>
                    <Typography.Paragraph type="secondary">
                        Links do not change permissions or workflow states. Private tickets are
                        shown only to authorized users.
                    </Typography.Paragraph>
                    {write && (
                        <div className="inv-columns">
                            <div>
                                <Typography.Text strong>{tr("Link ticket")}</Typography.Text>
                                <InventoryPicker
                                    type="tickets"
                                    space={space}
                                    disabled={busy}
                                    exclude={r.links.map((l) => l.id)}
                                    onPick={(l) =>
                                        void run(() => inventoryApi.link(space, id, "ticket", l.id))
                                    }
                                />
                            </div>
                            <div>
                                <Typography.Text strong>
                                    {tr("Link incident or problem")}
                                </Typography.Text>
                                <InventoryPicker
                                    type="cases"
                                    space={space}
                                    disabled={busy}
                                    exclude={r.links.map((l) => l.id)}
                                    onPick={(l) =>
                                        void run(() => inventoryApi.link(space, id, "case", l.id))
                                    }
                                />
                            </div>
                        </div>
                    )}
                    {r.links.length ? (
                        <div className="inv-rows">
                            {r.links.map((l) => (
                                <div className="inv-row" key={l.kind + l.id}>
                                    <Link
                                        to={
                                            l.kind === "ticket"
                                                ? "/spaces/" + space + "/tickets/" + l.id
                                                : "/incidents?" +
                                                  new URLSearchParams({
                                                      space,
                                                      kind: l.kind,
                                                      case: l.id,
                                                  })
                                        }
                                    >
                                        {l.title}
                                    </Link>
                                    <Tag>{label(l.kind)}</Tag>
                                    <Tag>{label(l.status)}</Tag>
                                    {write && (
                                        <Popconfirm
                                            title={tr(
                                                "Remove link? The original work item will stay.",
                                            )}
                                            onConfirm={() =>
                                                run(() =>
                                                    inventoryApi.link(
                                                        space,
                                                        id,
                                                        l.kind === "ticket" ? "ticket" : "case",
                                                        l.id,
                                                        true,
                                                    ),
                                                )
                                            }
                                        >
                                            <Button danger type="text" size="small" disabled={busy}>
                                                {tr("Unlink")}
                                            </Button>
                                        </Popconfirm>
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={tr("No visible linked work")}
                        />
                    )}
                </Card>
            )}
            {tab === "Activity" && (
                <Card title={tr("Lifecycle and maintenance history")}>
                    <div className="inv-events">
                        {events.map((e) => (
                            <article key={e.id}>
                                <div>
                                    <b>{label(e.kind)}</b>
                                    <Typography.Text type="secondary">
                                        {e.actorName ?? tr("Former member")} ·{" "}
                                        {new Date(e.createdAt).toLocaleString(locale)}
                                    </Typography.Text>
                                </div>
                                <p>{e.body}</p>
                            </article>
                        ))}
                    </div>
                    {more && (
                        <Button
                            loading={busy}
                            onClick={async () => {
                                setBusy(true);
                                try {
                                    const next = await inventoryApi.events(space, id, page + 1);
                                    setEvents((prev) => [
                                        ...new Map(
                                            [...prev, ...next.items].map((e) => [e.id, e]),
                                        ).values(),
                                    ]);
                                    setMore(next.hasMore);
                                    setPage((p) => p + 1);
                                } catch (e) {
                                    setErr(ticketError(e));
                                } finally {
                                    setBusy(false);
                                }
                            }}
                        >
                            {tr("Load older events")}
                        </Button>
                    )}
                </Card>
            )}
            {dialog === "edit" && (
                <InventoryEditor
                    space={space}
                    kind={r.kind}
                    members={members}
                    manager={manager}
                    user={user}
                    record={r}
                    close={() => setDialog(null)}
                    saved={(updated) => {
                        apply(updated);
                        setDialog(null);
                        message.success(tr("Saved"));
                    }}
                />
            )}
            {(dialog === "status" || dialog === "maintenance") && (
                <ActionDialog
                    record={r}
                    manager={manager}
                    busy={busy}
                    mode={dialog}
                    close={() => {
                        if (!busy) setDialog(null);
                    }}
                    save={(v) =>
                        void run(() =>
                            dialog === "status"
                                ? inventoryApi.status(space, id, v.status, v.note, r.revision)
                                : inventoryApi.maintenance(
                                      space,
                                      id,
                                      v.note,
                                      v.nextDue || null,
                                      r.revision,
                                  ),
                        )
                    }
                />
            )}
        </section>
    );
}
