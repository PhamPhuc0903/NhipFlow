import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    CalendarOutlined,
    EditOutlined,
    LeftOutlined,
    RightOutlined,
    ReloadOutlined,
    SearchOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Checkbox,
    Empty,
    Input,
    Modal,
    Pagination,
    Select,
    Space,
    Spin,
    Tag,
    Tooltip,
} from "antd";
import {
    calendarDay,
    calendarIndex,
    timelineSpan,
    STATUSES,
    type Status,
    type Ticket,
    type TimelineData,
    type TimelineEdge,
} from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { boardStatuses, getStatusColor, getStatusAppearance } from "../tickets/TicketStatuses";
import { timelineApi } from "./TimelineApi";
import "./Timeline.css";

type Span = NonNullable<ReturnType<typeof timelineSpan>>;
type Row = { ticket: Ticket; span: Span };
const ROW_HEIGHT = 56,
    HEADER_HEIGHT = 66,
    PAGE_SIZE = 50;
const fmt = (d: string) => dayjs(d).format(dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY");
function DatesModal({
    ticket,
    onClose,
    onSaved,
}: {
    ticket: Ticket;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { t: tr } = useLocale();
    const [start, setStart] = useState(ticket.startDate ?? ""),
        [end, setEnd] = useState(ticket.endDate ?? ""),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const invalid = !!start && !!end && start > end;
    return (
        <Modal
            title={tr("Schedule ticket")}
            open
            onCancel={busy ? undefined : onClose}
            closable={!busy}
            maskClosable={!busy}
            okText={tr("Save dates")}
            confirmLoading={busy}
            okButtonProps={{ disabled: invalid || !ticket.canEdit }}
            onOk={async () => {
                setBusy(true);
                setError("");
                try {
                    await ticketApi.update(ticket.id, {
                        startDate: start || null,
                        endDate: end || null,
                    });
                    onSaved();
                } catch (e) {
                    setError(ticketError(e));
                } finally {
                    setBusy(false);
                }
            }}
        >
            <p className="timeline-edit-title">{ticket.title}</p>
            {error && <Alert type="error" showIcon title={error} />}
            <div className="timeline-date-form">
                <label>
                    {tr("Start date")}
                    <Input
                        type="date"
                        aria-label={tr("Timeline start date")}
                        value={start}
                        disabled={busy}
                        onChange={(e) => setStart(e.target.value)}
                    />
                </label>
                <label>
                    {tr("Due date")}
                    <Input
                        type="date"
                        aria-label={tr("Timeline due date")}
                        value={end}
                        disabled={busy}
                        onChange={(e) => setEnd(e.target.value)}
                    />
                </label>
            </div>
            {invalid && (
                <Alert
                    showIcon
                    type="error"
                    title={tr("Start must be on or before the due date.")}
                />
            )}
            <p className="timeline-muted">
                One date displays as a milestone. Clear both to unschedule.
            </p>
        </Modal>
    );
}
function TimelineChart({
    rows,
    first,
    days,
    today,
    edges,
    showLinks,
    onEdit,
}: {
    rows: Row[];
    first: string;
    days: number;
    today: string;
    edges: TimelineEdge[];
    showLinks: boolean;
    onEdit: (t: Ticket) => void;
}) {
    const { t: tr } = useLocale();
    const width = days <= 14 ? 52 : days <= 35 ? 31 : 19;
    const chartWidth = width * days,
        dates = Array.from({ length: days }, (_, i) => calendarDay(calendarIndex(first) + i));
    const months: { label: string; days: number }[] = [];
    for (const d of dates) {
        const label = dayjs(d).format("MMMM YYYY");
        if (months.at(-1)?.label === label) months[months.length - 1].days++;
        else months.push({ label, days: 1 });
    }
    const todayIndex = calendarIndex(today) - calendarIndex(first);
    const index = new Map(rows.map((r, i) => [r.ticket.id, { ...r, i }]));
    const links = showLinks
        ? edges.flatMap((e) => {
              const a = index.get(e.blockerId),
                  b = index.get(e.ticketId);
              if (!a || !b || a.span.clippedEnd || b.span.clippedStart) return [];
              const x1 = (a.span.end + (a.span.milestone ? 0.5 : 1)) * width - 3,
                  x2 = (b.span.start + (b.span.milestone ? 0.5 : 0)) * width + 3;
              const y1 = a.i * ROW_HEIGHT + ROW_HEIGHT / 2,
                  y2 = b.i * ROW_HEIGHT + ROW_HEIGHT / 2;
              const turn = Math.min(chartWidth - 5, Math.max(5, x1 + 13));
              return [
                  { key: e.blockerId + e.ticketId, d: `M ${x1} ${y1} H ${turn} V ${y2} H ${x2}` },
              ];
          })
        : [];
    return (
        <div
            className="timeline-scroller"
            tabIndex={0}
            aria-label={tr("Scrollable Gantt timeline")}
        >
            <div
                className="timeline-grid"
                style={
                    {
                        "--timeline-day": width + "px",
                        "--timeline-width": chartWidth + "px",
                        "--timeline-row": ROW_HEIGHT + "px",
                        "--timeline-header": HEADER_HEIGHT + "px",
                    } as CSSProperties
                }
            >
                <div className="timeline-label timeline-label-head">
                    {tr("Ticket")} <span>{rows.length}</span>
                </div>
                <div className="timeline-header">
                    <div className="timeline-months">
                        {months.map((m) => (
                            <div key={m.label} style={{ width: m.days * width }}>
                                {m.label}
                            </div>
                        ))}
                    </div>
                    <div className="timeline-days">
                        {dates.map((d) => (
                            <div
                                key={d}
                                className={
                                    (d === today ? "timeline-today-day " : "") +
                                    ([0, 6].includes(dayjs(d).day()) ? "timeline-weekend" : "")
                                }
                                title={fmt(d)}
                            >
                                {days > 35 ? (
                                    dayjs(d).day() === 1 || d === first ? (
                                        dayjs(d).format("D")
                                    ) : (
                                        "·"
                                    )
                                ) : (
                                    <>
                                        <small>{dayjs(d).format("dd")}</small>
                                        <strong>{dayjs(d).format("D")}</strong>
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
                {rows.map(({ ticket: t, span }) => (
                    <div className="timeline-grid-row" key={t.id}>
                        <div className="timeline-label timeline-task-label">
                            <div className="timeline-task-info">
                                <Link to={"/tasks/tickets/" + t.id} title={t.title}>
                                    {t.title}
                                </Link>
                                <span>
                                    <i
                                        style={{
                                            background: getStatusColor(t.status, t.workflowStage),
                                        }}
                                    />
                                    {t.workspaceName}
                                    {t.blocked ? " · Blocked" : ""}
                                </span>
                            </div>
                            {t.canEdit && (
                                <Tooltip title={tr("Edit dates")}>
                                    <Button
                                        size="small"
                                        type="text"
                                        icon={<EditOutlined />}
                                        aria-label={"Schedule " + t.title}
                                        onClick={() => onEdit(t)}
                                    />
                                </Tooltip>
                            )}
                        </div>
                        <div className="timeline-track">
                            <Tooltip
                                title={
                                    t.title +
                                    " · " +
                                    (t.startDate ? fmt(t.startDate) : "No start") +
                                    " → " +
                                    (t.endDate ? fmt(t.endDate) : "No due date")
                                }
                            >
                                {span.milestone ? (
                                    <Link
                                        aria-label={t.title + " milestone"}
                                        to={"/tasks/tickets/" + t.id}
                                        className="timeline-milestone"
                                        style={{
                                            left: (span.start + 0.5) * width,
                                            background: getStatusColor(t.status, t.workflowStage),
                                        }}
                                    />
                                ) : (
                                    <Link
                                        to={"/tasks/tickets/" + t.id}
                                        className={
                                            "timeline-bar" +
                                            (span.clippedStart ? " clipped-start" : "") +
                                            (span.clippedEnd ? " clipped-end" : "")
                                        }
                                        style={{
                                            left: span.start * width + 3,
                                            width: Math.max(
                                                10,
                                                (span.end - span.start + 1) * width - 6,
                                            ),
                                            ...getStatusAppearance(t.status, t.workflowStage),
                                            borderColor: getStatusColor(t.status, t.workflowStage),
                                        }}
                                    >
                                        <span>{t.title}</span>
                                    </Link>
                                )}
                            </Tooltip>
                        </div>
                    </div>
                ))}
                {!!rows.length && (
                    <svg
                        aria-hidden="true"
                        className="timeline-overlay"
                        width={chartWidth}
                        height={rows.length * ROW_HEIGHT}
                        viewBox={`0 0 ${chartWidth} ${rows.length * ROW_HEIGHT}`}
                    >
                        <defs>
                            <marker
                                id="timeline-arrowhead"
                                markerWidth="6"
                                markerHeight="6"
                                refX="5"
                                refY="3"
                                orient="auto"
                            >
                                <path d="M 0 0 L 6 3 L 0 6 z" fill="#7f8da0" />
                            </marker>
                        </defs>
                        {todayIndex >= 0 && todayIndex < days && (
                            <line
                                x1={(todayIndex + 0.5) * width}
                                y1={0}
                                x2={(todayIndex + 0.5) * width}
                                y2={rows.length * ROW_HEIGHT}
                                stroke="#db5b59"
                                strokeWidth="1.5"
                                strokeDasharray="4 4"
                            />
                        )}
                        {links.map((link) => (
                            <path
                                key={link.key}
                                d={link.d}
                                stroke="#7f8da0"
                                strokeWidth="1.3"
                                fill="none"
                                markerEnd="url(#timeline-arrowhead)"
                                opacity=".8"
                            />
                        ))}
                    </svg>
                )}
            </div>
        </div>
    );
}
function TimelineView({ space }: { space?: string }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<TimelineData | null>(null),
        [error, setError] = useState(""),
        [revision, setRevision] = useState(0);
    const [first, setFirst] = useState<string | null>(null),
        [days, setDays] = useState(35),
        [query, setQuery] = useState(""),
        [status, setStatus] = useState<Status | "all">("all"),
        [mine, setMine] = useState(false),
        [showLinks, setShowLinks] = useState(true),
        [page, setPage] = useState(1),
        [unscheduledPage, setUnscheduledPage] = useState(1),
        [editor, setEditor] = useState<Ticket | null>(null);
    const { account } = useAuth();
    const live = useLiveRevision();
    useEffect(() => {
        const c = new AbortController();
        timelineApi
            .list(space, c.signal)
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
    }, [space, revision, live]);
    const today = data?.today ?? dayjs().format("YYYY-MM-DD"),
        from = first ?? calendarDay(calendarIndex(today) - 3),
        to = calendarDay(calendarIndex(from) + days - 1);
    const filtered = (data?.tickets ?? []).filter(
        (t) =>
            (status === "all" || t.status === status) &&
            (!mine || (!!account && t.assignees.includes(account.id))) &&
            (!query.trim() ||
                t.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),
    );
    const unscheduled = filtered.filter((t) => !t.startDate && !t.endDate);
    const rows = filtered
        .flatMap((t) => {
            const span = timelineSpan(t, from, days);
            return span ? [{ ticket: t, span }] : [];
        })
        .sort(
            (a, b) => a.span.start - b.span.start || a.ticket.title.localeCompare(b.ticket.title),
        );
    const current = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE))),
        uPage = Math.min(unscheduledPage, Math.max(1, Math.ceil(unscheduled.length / 20)));
    const resetPage = () => {
        setPage(1);
        setUnscheduledPage(1);
    };
    const jump = (value: string) => {
        const n = calendarIndex(value);
        if (
            !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) ||
            !Number.isFinite(n) ||
            n < calendarIndex("1000-01-01") ||
            n > calendarIndex("9999-09-30")
        )
            return;
        setFirst(value);
        resetPage();
    };
    const shift = (delta: number) => jump(calendarDay(calendarIndex(from) + delta * days));
    return (
        <>
            <div className="timeline-toolbar">
                <Space wrap size={6}>
                    <Button
                        icon={<LeftOutlined />}
                        aria-label={tr("Previous timeline range")}
                        onClick={() => shift(-1)}
                    />
                    <Button
                        onClick={() => {
                            setFirst(null);
                            resetPage();
                        }}
                    >
                        {tr("Today")}
                    </Button>
                    <Button
                        icon={<RightOutlined />}
                        aria-label={tr("Next timeline range")}
                        onClick={() => shift(1)}
                    />
                    <strong className="timeline-range">
                        {dayjs(from).format(dayjs.locale() === "vi" ? "D MMM" : "MMM D")} –{" "}
                        {fmt(to)}
                    </strong>
                    <Input
                        type="date"
                        aria-label={tr("Jump to timeline date")}
                        min="1000-01-01"
                        max="9999-09-30"
                        value={from}
                        onChange={(e) => {
                            jump(e.target.value);
                        }}
                    />
                </Space>
                <Space size={6} wrap>
                    <Select
                        aria-label={tr("Timeline zoom")}
                        value={days}
                        options={[
                            { value: 14, label: tr("2 weeks") },
                            { value: 35, label: tr("5 weeks") },
                            { value: 84, label: tr("12 weeks") },
                        ]}
                        onChange={(value) => {
                            setDays(value);
                            resetPage();
                        }}
                    />
                    <Button
                        icon={<ReloadOutlined />}
                        aria-label={tr("Refresh timeline")}
                        onClick={() => setRevision((n) => n + 1)}
                    />
                </Space>
            </div>
            <div className="timeline-filters">
                <Input
                    allowClear
                    prefix={<SearchOutlined />}
                    aria-label={tr("Search timeline tickets")}
                    placeholder={tr("Search tickets")}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        resetPage();
                    }}
                />
                <Select
                    aria-label={tr("Timeline status")}
                    value={status}
                    options={[
                        { value: "all", label: tr("All statuses") },
                        ...STATUSES.map((value) => ({
                            value,
                            label: boardStatuses.find((s) => s.value === value)?.label ?? value,
                        })),
                    ]}
                    onChange={(v) => {
                        setStatus(v);
                        resetPage();
                    }}
                />
                <Checkbox
                    checked={mine}
                    onChange={(e) => {
                        setMine(e.target.checked);
                        resetPage();
                    }}
                >
                    {tr("Assigned to me")}
                </Checkbox>
                <Checkbox checked={showLinks} onChange={(e) => setShowLinks(e.target.checked)}>
                    {tr("Dependencies")}
                </Checkbox>
            </div>
            {error && <Alert showIcon type="error" title={error} />}
            {!data && !error && <Spin />}
            {data && (
                <>
                    <div className="timeline-summary">
                        <strong>{rows.length} in range</strong>
                        <span>
                            {filtered.length - rows.length - unscheduled.length} outside range ·{" "}
                            {unscheduled.length} {tr("unscheduled")}
                        </span>
                        <span className="timeline-legend">
                            <i /> Today · ◆ Milestone
                        </span>
                    </div>
                    {rows.length ? (
                        <TimelineChart
                            rows={rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}
                            first={from}
                            days={days}
                            today={today}
                            edges={data.dependencies}
                            showLinks={showLinks}
                            onEdit={setEditor}
                        />
                    ) : (
                        <div className="timeline-empty">
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={tr("No scheduled tickets in this date range")}
                            />
                        </div>
                    )}
                    {rows.length > PAGE_SIZE && (
                        <Pagination
                            current={current}
                            total={rows.length}
                            pageSize={PAGE_SIZE}
                            showSizeChanger={false}
                            onChange={setPage}
                        />
                    )}
                    <section className="timeline-unscheduled">
                        <h2>
                            {tr("Unscheduled")} <span>{unscheduled.length}</span>
                        </h2>
                        {unscheduled.length ? (
                            <div className="timeline-unscheduled-list">
                                {unscheduled.slice((uPage - 1) * 20, uPage * 20).map((t) => (
                                    <div key={t.id} className="timeline-unscheduled-row">
                                        <div>
                                            <Link to={"/tasks/tickets/" + t.id}>{t.title}</Link>
                                            <small>{t.workspaceName}</small>
                                        </div>
                                        <Tag>{displayStage(t.workflowStage, tr, t.status)}</Tag>
                                        {t.canEdit && (
                                            <Button
                                                size="small"
                                                icon={<CalendarOutlined />}
                                                aria-label={"Schedule " + t.title}
                                                onClick={() => setEditor(t)}
                                            >
                                                {tr("Schedule")}
                                            </Button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="timeline-muted">
                                All matching tickets have at least one planned date.
                            </p>
                        )}
                        {unscheduled.length > 20 && (
                            <Pagination
                                size="small"
                                current={uPage}
                                total={unscheduled.length}
                                pageSize={20}
                                showSizeChanger={false}
                                onChange={setUnscheduledPage}
                            />
                        )}
                    </section>
                </>
            )}
            {editor && (
                <DatesModal
                    key={editor.id}
                    ticket={editor}
                    onClose={() => setEditor(null)}
                    onSaved={() => {
                        setEditor(null);
                        setRevision((n) => n + 1);
                    }}
                />
            )}
        </>
    );
}
export default function TimelinePage() {
    const { t: tr } = useLocale();
    const { workspaces, error } = useWorkspaces(),
        [params, setParams] = useSearchParams();
    const space = params.get("space") ?? "all";
    const valid = space === "all" || workspaces?.some((s) => s.id === space);
    return (
        <div className="tm-feature-page timeline-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Timeline")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Plan ticket dates and visualize dependencies across your projects.")}
                    </p>
                </div>
                <Select
                    aria-label={tr("Timeline space")}
                    className="timeline-space"
                    value={space}
                    options={[
                        { value: "all", label: tr("All spaces") },
                        ...(workspaces ?? []).map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    onChange={(value) => setParams(value === "all" ? {} : { space: value })}
                />
            </div>
            {error && <Alert showIcon type="error" title={error} />}
            {valid ? (
                <TimelineView key={space} space={space === "all" ? undefined : space} />
            ) : workspaces ? (
                <Empty description={tr("Space unavailable. Choose another Space.")} />
            ) : (
                <Spin />
            )}
        </div>
    );
}
