import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    CheckSquareOutlined,
    ClockCircleOutlined,
    DeleteOutlined,
    EditOutlined,
    LinkOutlined,
    PlusOutlined,
    WarningOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Checkbox,
    Empty,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Progress,
    Select,
    Space,
    Spin,
    Tag,
} from "antd";
import type { ChecklistItem, Ticket, TicketExecution } from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { agileApi } from "./AgileApi";
import "./Agile.css";

function duration(minutes: number) {
    return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
export function TicketExecutionPanel({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const id = ticket.id;
    const { account } = useAuth();
    const [data, setData] = useState<TicketExecution | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    const [newItem, setNewItem] = useState("");
    const [rename, setRename] = useState<ChecklistItem | null>(null);
    const [log, setLog] = useState<{ date: string; minutes: number | null; note: string } | null>(
        null,
    );
    const [selecting, setSelecting] = useState(false);
    const [candidates, setCandidates] = useState<Ticket[]>([]);
    const [blocker, setBlocker] = useState<string>();
    const live = useLiveRevision();
    useEffect(() => {
        if (busy) return;
        const c = new AbortController();
        agileApi
            .execution(id, c.signal)
            .then((value) => {
                if (!c.signal.aborted) {
                    setData(value);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [id, reload, live, busy]);
    useEffect(() => {
        if (!selecting) return;
        const c = new AbortController();
        ticketApi
            .list(ticket.workspaceId, c.signal)
            .then((rows) => {
                if (!c.signal.aborted) setCandidates(rows.filter((t) => t.id !== id));
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [id, ticket.workspaceId, selecting]);
    async function run(action: () => Promise<TicketExecution>) {
        if (busy) return false;
        setBusy(true);
        setError("");
        try {
            setData(await action());
            return true;
        } catch (e) {
            setError(ticketError(e));
            return false;
        } finally {
            setBusy(false);
        }
    }
    const checklist = data?.checklist ?? [],
        logs = data?.worklogs ?? [],
        blockers = data?.blockers ?? [],
        blocking = data?.blocking ?? [];
    const complete = checklist.filter((c) => c.done).length,
        logged = logs.reduce((s, l) => s + l.minutes, 0),
        estimate = Math.round((ticket.estimate ?? 0) * 60);
    const waiting = blockers.filter((t) => t.status !== "completed");
    const options = candidates
        .filter((t) => !blockers.some((b) => b.id === t.id))
        .map((t) => ({ label: t.title, value: t.id }));
    return (
        <div className="ticket-execution">
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={() => setReload((n) => n + 1)}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {!data && !error ? (
                <Spin />
            ) : (
                data && (
                    <>
                        <section className="execution-section">
                            <div className="execution-heading">
                                <h2>
                                    <CheckSquareOutlined /> {tr("Checklist")}
                                </h2>
                                <span>
                                    {complete}/{checklist.length} {tr("complete")}
                                </span>
                            </div>
                            {checklist.length > 0 && (
                                <Progress
                                    percent={Math.round((complete / checklist.length) * 100)}
                                    size="small"
                                    showInfo={false}
                                />
                            )}
                            {checklist.map((item) => (
                                <div className="execution-check-row" key={item.id}>
                                    <Checkbox
                                        checked={item.done}
                                        disabled={busy || !ticket.canMove}
                                        onChange={(e) =>
                                            void run(() =>
                                                agileApi.updateItem(id, item.id, {
                                                    done: e.target.checked,
                                                }),
                                            )
                                        }
                                    >
                                        <span className={item.done ? "checked" : ""}>
                                            {item.title}
                                        </span>
                                    </Checkbox>
                                    {ticket.canEdit && (
                                        <Space size={2}>
                                            <Button
                                                size="small"
                                                type="text"
                                                icon={<EditOutlined />}
                                                title={tr("Rename item")}
                                                aria-label={"Rename " + item.title}
                                                disabled={busy}
                                                onClick={() => setRename(item)}
                                            />
                                            <Popconfirm
                                                title={tr("Remove checklist item?")}
                                                onConfirm={() =>
                                                    void run(() => agileApi.deleteItem(id, item.id))
                                                }
                                            >
                                                <Button
                                                    size="small"
                                                    type="text"
                                                    danger
                                                    icon={<DeleteOutlined />}
                                                    aria-label={"Remove " + item.title}
                                                    disabled={busy}
                                                />
                                            </Popconfirm>
                                        </Space>
                                    )}
                                </div>
                            ))}
                            {!checklist.length && (
                                <p className="agile-help">
                                    {tr("Break this ticket into actionable steps.")}
                                </p>
                            )}
                            {ticket.canEdit && (
                                <form
                                    className="execution-inline-form"
                                    onSubmit={async (e) => {
                                        e.preventDefault();
                                        if (
                                            newItem.trim() &&
                                            (await run(() => agileApi.addItem(id, newItem.trim())))
                                        )
                                            setNewItem("");
                                    }}
                                >
                                    <Input
                                        aria-label={tr("New checklist item")}
                                        placeholder={tr("Add a checklist item")}
                                        value={newItem}
                                        maxLength={500}
                                        onChange={(e) => setNewItem(e.target.value)}
                                        disabled={busy}
                                    />
                                    <Button
                                        htmlType="submit"
                                        icon={<PlusOutlined />}
                                        disabled={busy || !newItem.trim()}
                                    >
                                        {tr("Add")}
                                    </Button>
                                </form>
                            )}
                        </section>
                        <section className="execution-section">
                            <div className="execution-heading">
                                <h2>
                                    <LinkOutlined /> {tr("Dependencies")}
                                </h2>
                                {ticket.canEdit && (
                                    <Button
                                        size="small"
                                        icon={<PlusOutlined />}
                                        disabled={busy}
                                        onClick={() => {
                                            setBlocker(undefined);
                                            setSelecting(true);
                                        }}
                                    >
                                        {tr("Add blocker")}
                                    </Button>
                                )}
                            </div>
                            {waiting.length > 0 && (
                                <Alert
                                    type="warning"
                                    showIcon
                                    icon={<WarningOutlined />}
                                    title={
                                        "Waiting on " +
                                        waiting.length +
                                        " unfinished " +
                                        (waiting.length === 1 ? "ticket" : "tickets")
                                    }
                                    description={tr(
                                        "Dependencies flag blocked work. Status changes remain available.",
                                    )}
                                />
                            )}
                            {blockers.length > 0 && (
                                <strong className="execution-subtitle">{tr("Waiting on")}</strong>
                            )}
                            {blockers.map((b) => (
                                <div className="execution-dependency" key={b.id}>
                                    <Link to={"/tasks/tickets/" + b.id}>{b.title}</Link>
                                    <Tag color={b.status === "completed" ? "green" : "orange"}>
                                        {b.status}
                                    </Tag>
                                    {ticket.canEdit && (
                                        <Popconfirm
                                            title={tr("Remove this dependency?")}
                                            onConfirm={() =>
                                                void run(() => agileApi.deleteDependency(id, b.id))
                                            }
                                        >
                                            <Button
                                                type="text"
                                                size="small"
                                                icon={<DeleteOutlined />}
                                                aria-label={"Remove dependency " + b.title}
                                                disabled={busy}
                                            />
                                        </Popconfirm>
                                    )}
                                </div>
                            ))}
                            {blocking.length > 0 && (
                                <strong className="execution-subtitle">{tr("Blocking")}</strong>
                            )}
                            {blocking.map((b) => (
                                <div className="execution-dependency" key={b.id}>
                                    <Link to={"/tasks/tickets/" + b.id}>{b.title}</Link>
                                    <Tag>{b.status}</Tag>
                                </div>
                            ))}
                            {!blockers.length && !blocking.length && (
                                <p className="agile-help">{tr("No visible dependencies.")}</p>
                            )}
                        </section>
                        <section className="execution-section">
                            <div className="execution-heading">
                                <h2>
                                    <ClockCircleOutlined /> {tr("Time tracking")}
                                </h2>
                                {ticket.canMove && (
                                    <Button
                                        size="small"
                                        icon={<PlusOutlined />}
                                        disabled={busy}
                                        onClick={() =>
                                            setLog({
                                                date: dayjs().format("YYYY-MM-DD"),
                                                minutes: 30,
                                                note: "",
                                            })
                                        }
                                    >
                                        {tr("Log time")}
                                    </Button>
                                )}
                            </div>
                            <div className="execution-time-stats">
                                <div>
                                    <small>{tr("Logged")}</small>
                                    <strong>{duration(logged)}</strong>
                                </div>
                                <div>
                                    <small>{tr("Estimate")}</small>
                                    <strong>{estimate ? duration(estimate) : tr("Not set")}</strong>
                                </div>
                                {estimate > 0 && (
                                    <div>
                                        <small>
                                            {logged > estimate
                                                ? tr("Over estimate")
                                                : tr("Remaining")}
                                        </small>
                                        <strong>{duration(Math.abs(estimate - logged))}</strong>
                                    </div>
                                )}
                            </div>
                            {estimate > 0 && (
                                <Progress
                                    percent={Math.min(100, Math.round((logged / estimate) * 100))}
                                    status={logged > estimate ? "exception" : "normal"}
                                    format={() => Math.round((logged / estimate) * 100) + "%"}
                                />
                            )}
                            {logs.map((l) => (
                                <div className="execution-log" key={l.id}>
                                    <div>
                                        <strong>{l.name}</strong>
                                        <small>
                                            {dayjs(l.date).format(
                                                dayjs.locale() === "vi"
                                                    ? "DD/MM/YYYY"
                                                    : "MMM D, YYYY",
                                            )}
                                            {l.note && " · " + l.note}
                                        </small>
                                    </div>
                                    <strong>{duration(l.minutes)}</strong>
                                    {ticket.canMove && l.userId === account?.id && (
                                        <Popconfirm
                                            title={tr("Delete this time entry?")}
                                            onConfirm={() =>
                                                void run(() => agileApi.deleteLog(id, l.id))
                                            }
                                        >
                                            <Button
                                                danger
                                                size="small"
                                                type="text"
                                                aria-label={"Delete log " + l.date}
                                                icon={<DeleteOutlined />}
                                                disabled={busy}
                                            />
                                        </Popconfirm>
                                    )}
                                </div>
                            ))}
                            {!logs.length && (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No time logged yet")}
                                />
                            )}
                        </section>
                    </>
                )
            )}
            <Modal
                title={tr("Rename checklist item")}
                open={Boolean(rename)}
                onCancel={() => setRename(null)}
                confirmLoading={busy}
                okButtonProps={{ disabled: !rename?.title.trim() }}
                onOk={async () => {
                    if (
                        rename &&
                        (await run(() =>
                            agileApi.updateItem(id, rename.id, { title: rename.title.trim() }),
                        ))
                    )
                        setRename(null);
                }}
            >
                <Input
                    aria-label={tr("Checklist item title")}
                    value={rename?.title ?? ""}
                    maxLength={500}
                    onChange={(e) => setRename((old) => old && { ...old, title: e.target.value })}
                />
                {error && <Alert type="error" title={error} />}
            </Modal>
            <Modal
                title={tr("Add dependency")}
                open={selecting}
                onCancel={() => setSelecting(false)}
                confirmLoading={busy}
                okText={tr("Add blocker")}
                okButtonProps={{ disabled: !blocker }}
                onOk={async () => {
                    if (blocker && (await run(() => agileApi.addDependency(id, blocker))))
                        setSelecting(false);
                }}
            >
                <div className="agile-form">
                    <p>{tr("This ticket is waiting for the selected ticket in the same Space.")}</p>
                    <Select
                        showSearch
                        optionFilterProp="label"
                        aria-label={tr("Blocking ticket")}
                        placeholder={tr("Find a ticket")}
                        value={blocker}
                        options={options}
                        onChange={setBlocker}
                    />
                    {error && <Alert type="error" title={error} />}
                </div>
            </Modal>
            <Modal
                title={tr("Log time")}
                open={Boolean(log)}
                onCancel={() => setLog(null)}
                confirmLoading={busy}
                okText={tr("Save time")}
                okButtonProps={{
                    disabled: !log?.date || !log.minutes || log.minutes > 1440 || log.minutes < 1,
                }}
                onOk={async () => {
                    if (
                        log &&
                        log.minutes &&
                        (await run(() => agileApi.log(id, { ...log, minutes: log.minutes! })))
                    )
                        setLog(null);
                }}
            >
                {log && (
                    <div className="agile-form">
                        <label>
                            {tr("Work date")}
                            <Input
                                type="date"
                                aria-label={tr("Work date")}
                                value={log.date}
                                max={dayjs().format("YYYY-MM-DD")}
                                onChange={(e) => setLog({ ...log, date: e.target.value })}
                            />
                        </label>
                        <label>
                            {tr("Minutes")}
                            <InputNumber
                                aria-label={tr("Minutes worked")}
                                value={log.minutes}
                                min={1}
                                max={1440}
                                precision={0}
                                onChange={(minutes) => setLog({ ...log, minutes })}
                            />
                        </label>
                        <label>
                            {tr("Note")}
                            <Input.TextArea
                                aria-label={tr("Work note")}
                                value={log.note}
                                maxLength={1000}
                                rows={3}
                                onChange={(e) => setLog({ ...log, note: e.target.value })}
                            />
                        </label>
                        {error && <Alert type="error" title={error} />}
                    </div>
                )}
            </Modal>
        </div>
    );
}
