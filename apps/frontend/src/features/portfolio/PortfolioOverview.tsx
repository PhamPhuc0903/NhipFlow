import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Popconfirm,
    Progress,
    Select,
    Skeleton,
    Space,
    Table,
    Tag,
    Typography,
} from "antd";
import { ArrowLeftOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import {
    PORTFOLIO_STATES,
    type Goal,
    type Milestone,
    type PortfolioDetail,
    type PortfolioEvent,
    type PortfolioIndex,
    type PortfolioSummary,
    type ProjectProgress,
} from "@ticket/shared";
import { portfolioApi } from "./PortfolioApi";
import { GoalEditor, MilestoneEditor, PortfolioEditor } from "./PortfolioEditors";
import { choices, dateLabel, label, pct, stateColors } from "./PortfolioLabels";
import { ticketError } from "../tickets/TicketApi";

function StateTag({ value }: { value: string }) {
    return <Tag color={stateColors[value]}>{label(value)}</Tag>;
}
function ProjectProgressCell({ record }: { record: ProjectProgress }) {
    return (
        <div className="pf-progress">
            <Progress size="small" percent={pct(record.completed, record.total)} showInfo={false} />
            <Typography.Text type="secondary">
                {record.completed}/{record.total} visible tickets completed
            </Typography.Text>
        </div>
    );
}
function PortfolioList({
    org,
    index,
    refresh,
    open,
}: {
    org: string;
    index: PortfolioIndex;
    refresh: () => void;
    open: (id: string) => void;
}) {
    const [search, setSearch] = useState(""),
        [state, setState] = useState("current"),
        [creating, setCreating] = useState(false);
    const rows = index.portfolios.filter(
        (p) =>
            (state === "all" ||
                (state === "current" && p.status !== "archived") ||
                p.status === state) &&
            p.name.toLowerCase().includes(search.trim().toLowerCase()),
    );
    const current = index.portfolios.filter((p) => p.status !== "archived");
    return (
        <section className="inv-list">
            <div className="inv-metrics">
                {[
                    ["Active portfolios", current.filter((p) => p.status === "active").length],
                    [
                        "At risk / off track",
                        current.filter((p) => p.health !== "on_track" && p.status !== "completed")
                            .length,
                    ],
                    [
                        "Goals achieved",
                        current.reduce((s, p) => s + p.achievedGoals, 0) +
                            " / " +
                            current.reduce((s, p) => s + p.goals, 0),
                    ],
                    [
                        "Milestones completed",
                        current.reduce((s, p) => s + p.completedMilestones, 0) +
                            " / " +
                            current.reduce((s, p) => s + p.milestones, 0),
                    ],
                ].map(([name, value]) => (
                    <Card size="small" key={name}>
                        <Typography.Text type="secondary">{name}</Typography.Text>
                        <strong>{value}</strong>
                    </Card>
                ))}
            </div>
            <Card size="small">
                <div className="inv-toolbar inv-list-toolbar">
                    <Input
                        prefix={<SearchOutlined />}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search portfolios"
                        allowClear
                        aria-label="Search portfolios"
                    />
                    <Select
                        value={state}
                        onChange={setState}
                        aria-label="Portfolio status"
                        options={[
                            { value: "current", label: "Current portfolios" },
                            { value: "all", label: "All statuses" },
                            ...choices(PORTFOLIO_STATES),
                        ]}
                    />
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={refresh}
                        aria-label="Refresh portfolios"
                    />
                    {index.canManage && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setCreating(true)}
                        >
                            New portfolio
                        </Button>
                    )}
                </div>
                <Table<PortfolioSummary>
                    rowKey="id"
                    dataSource={rows}
                    scroll={{ x: 950 }}
                    size="middle"
                    pagination={{ pageSize: 12, showSizeChanger: false }}
                    columns={[
                        {
                            title: "Portfolio",
                            key: "name",
                            width: 230,
                            render: (_, p) => (
                                <button className="inv-record" onClick={() => open(p.id)}>
                                    <strong>{p.name}</strong>
                                    <small>{p.leadName ?? "No lead"}</small>
                                </button>
                            ),
                        },
                        {
                            title: "Status",
                            key: "status",
                            render: (_, p) => <StateTag value={p.status} />,
                        },
                        {
                            title: "Health",
                            key: "health",
                            render: (_, p) => <StateTag value={p.health} />,
                        },
                        { title: "Projects", dataIndex: "projects" },
                        {
                            title: "Progress",
                            key: "progress",
                            width: 230,
                            render: (_, p) => <ProjectProgressCell record={p} />,
                        },
                        {
                            title: "Overdue",
                            key: "overdue",
                            render: (_, p) =>
                                p.overdue ? <Tag color="error">{p.overdue}</Tag> : "0",
                        },
                        {
                            title: "Target date",
                            key: "date",
                            render: (_, p) => dateLabel(p.targetDate),
                        },
                    ]}
                    locale={{
                        emptyText: (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    search ? "No matching portfolios" : "No portfolios yet"
                                }
                            />
                        ),
                    }}
                />
            </Card>
            {creating && (
                <PortfolioEditor
                    members={index.members}
                    close={() => setCreating(false)}
                    save={async (f) => {
                        const p = await portfolioApi.create(org, f);
                        refresh();
                        open(p.id);
                    }}
                />
            )}
        </section>
    );
}
type ChildDialog = { kind: "goal"; record?: Goal } | { kind: "milestone"; record?: Milestone };
function DetailView({
    org,
    id,
    index,
    back,
    refresh,
}: {
    org: string;
    id: string;
    index: PortfolioIndex;
    back: () => void;
    refresh: () => void;
}) {
    const [detail, setDetail] = useState<PortfolioDetail | null>(null),
        [error, setError] = useState(""),
        [busy, setBusy] = useState(false),
        [edit, setEdit] = useState(false),
        [child, setChild] = useState<ChildDialog | null>(null),
        [project, setProject] = useState<string | undefined>(),
        [events, setEvents] = useState<PortfolioEvent[]>([]),
        [eventsMore, setEventsMore] = useState(false),
        [page, setPage] = useState(1),
        [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        portfolioApi
            .detail(org, id, c.signal)
            .then((p) => {
                if (!c.signal.aborted) {
                    setDetail(p);
                    setEvents(p.events);
                    setEventsMore(p.eventsMore);
                    setPage(1);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [org, id, tick]);
    function changed(p: PortfolioDetail) {
        setDetail(p);
        setEvents(p.events);
        setEventsMore(p.eventsMore);
        setPage(1);
        setError("");
        refresh();
    }
    async function update(fn: () => Promise<PortfolioDetail>) {
        setBusy(true);
        setError("");
        try {
            changed(await fn());
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function moreEvents() {
        setBusy(true);
        try {
            const r = await portfolioApi.events(org, id, page + 1);
            setEvents((old) => [...old, ...r.items.filter((v) => !old.some((x) => x.id === v.id))]);
            setPage(page + 1);
            setEventsMore(r.hasMore);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    if (!detail)
        return (
            <section>
                <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
                    Back to portfolios
                </Button>
                {error ? (
                    <Alert
                        type="error"
                        showIcon
                        message={error}
                        action={<Button onClick={() => setTick(tick + 1)}>Retry</Button>}
                    />
                ) : (
                    <Skeleton active />
                )}
            </section>
        );
    const p = detail,
        editable = index.canManage && p.status !== "archived";
    const unlinked = index.spaces.filter(
        (s) => s.canManage && !p.projects.some((x) => x.id === s.id),
    );
    return (
        <section className="inv-detail">
            <div className="inv-toolbar">
                <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
                    Back to portfolios
                </Button>
                <Button icon={<ReloadOutlined />} onClick={() => setTick(tick + 1)}>
                    Refresh
                </Button>
            </div>
            {error && (
                <Alert
                    showIcon
                    type="error"
                    message={error}
                    action={<Button onClick={() => setTick(tick + 1)}>Reload</Button>}
                />
            )}
            <Card className="inv-hero">
                <div className="inv-toolbar">
                    <Space wrap>
                        <StateTag value={p.status} />
                        <StateTag value={p.health} />
                    </Space>
                    {index.canManage && (
                        <Button onClick={() => setEdit(true)}>
                            {p.status === "archived" ? "Restore portfolio" : "Edit portfolio"}
                        </Button>
                    )}
                </div>
                <h2>{p.name}</h2>
                <div className="inv-prose">{p.description || "No description"}</div>
                <div className="inv-meta pf-meta">
                    <div>
                        <span>Portfolio lead</span>
                        <b>{p.leadName ?? "Not set"}</b>
                    </div>
                    <div>
                        <span>Target date</span>
                        <b>{dateLabel(p.targetDate)}</b>
                    </div>
                    <div>
                        <span>Visible projects</span>
                        <b>{p.projects.length}</b>
                    </div>
                    <div>
                        <span>Visible overdue tickets</span>
                        <b>{p.overdue}</b>
                    </div>
                </div>
                <div className="pf-overall">
                    <ProjectProgressCell record={p} />
                </div>
            </Card>
            <Card
                size="small"
                title="Projects"
                extra={
                    <Typography.Text type="secondary">{p.projects.length} visible</Typography.Text>
                }
            >
                {editable && (
                    <div className="inv-picker">
                        <Select
                            aria-label="Project to link"
                            placeholder="Select a Space you manage"
                            showSearch
                            optionFilterProp="label"
                            value={project}
                            onChange={setProject}
                            options={unlinked.map((s) => ({ value: s.id, label: s.name }))}
                        />
                        <Button
                            type="primary"
                            disabled={!project}
                            loading={busy}
                            onClick={() => {
                                if (project)
                                    void update(async () => {
                                        const result = await portfolioApi.project(
                                            org,
                                            id,
                                            project,
                                            "add",
                                            p.revision,
                                        );
                                        setProject(undefined);
                                        return result;
                                    });
                            }}
                        >
                            Link project
                        </Button>
                    </div>
                )}
                <Table
                    rowKey="id"
                    dataSource={p.projects}
                    size="middle"
                    scroll={{ x: 620 }}
                    pagination={false}
                    columns={[
                        {
                            title: "Project",
                            key: "name",
                            render: (_, s) => <Link to={"/spaces/" + s.id}>{s.name}</Link>,
                        },
                        {
                            title: "Visible ticket progress",
                            key: "progress",
                            width: 230,
                            render: (_, s) => <ProjectProgressCell record={s} />,
                        },
                        { title: "Overdue", dataIndex: "overdue" },
                        {
                            title: "",
                            key: "actions",
                            render: (_, s) =>
                                editable && s.canManage ? (
                                    <Popconfirm
                                        title="Unlink this project?"
                                        description="Tickets and Space data will not be deleted."
                                        onConfirm={() =>
                                            update(() =>
                                                portfolioApi.project(
                                                    org,
                                                    id,
                                                    s.id,
                                                    "remove",
                                                    p.revision,
                                                ),
                                            )
                                        }
                                    >
                                        <Button type="text" danger disabled={busy}>
                                            Unlink
                                        </Button>
                                    </Popconfirm>
                                ) : null,
                        },
                    ]}
                    locale={{ emptyText: "No visible linked projects" }}
                />
            </Card>
            <div className="pf-detail-grid">
                <Card
                    size="small"
                    title="Goals"
                    extra={
                        editable && (
                            <Button
                                size="small"
                                icon={<PlusOutlined />}
                                onClick={() => setChild({ kind: "goal" })}
                            >
                                New goal
                            </Button>
                        )
                    }
                >
                    <Typography.Text type="secondary">
                        {p.achievedGoals} of {p.goals.length} achieved · Manual progress
                    </Typography.Text>
                    {!p.goals.length && (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No goals yet" />
                    )}
                    {p.goals.map((g) => (
                        <article className="pf-child-row" key={g.id}>
                            <div className="inv-toolbar">
                                <strong>{g.title}</strong>
                                {g.current >= g.target && <Tag color="success">Achieved</Tag>}
                            </div>
                            <Progress
                                percent={pct(g.current, g.target)}
                                size="small"
                                status={g.current >= g.target ? "success" : "normal"}
                            />
                            <div className="inv-toolbar">
                                <Typography.Text>
                                    {g.current.toLocaleString()} / {g.target.toLocaleString()}{" "}
                                    {g.unit}
                                </Typography.Text>
                                <Typography.Text type="secondary">
                                    {dateLabel(g.targetDate)}
                                </Typography.Text>
                            </div>
                            {editable && (
                                <Space wrap>
                                    <Button
                                        type="link"
                                        size="small"
                                        onClick={() => setChild({ kind: "goal", record: g })}
                                    >
                                        Edit goal
                                    </Button>
                                    <Popconfirm
                                        title="Remove this goal?"
                                        onConfirm={() =>
                                            update(() =>
                                                portfolioApi.remove(
                                                    org,
                                                    id,
                                                    "goals",
                                                    g.id,
                                                    p.revision,
                                                ),
                                            )
                                        }
                                    >
                                        <Button size="small" type="text" danger disabled={busy}>
                                            Remove
                                        </Button>
                                    </Popconfirm>
                                </Space>
                            )}
                        </article>
                    ))}
                </Card>
                <Card
                    size="small"
                    title="Milestones"
                    extra={
                        editable && (
                            <Button
                                size="small"
                                icon={<PlusOutlined />}
                                onClick={() => setChild({ kind: "milestone" })}
                            >
                                New milestone
                            </Button>
                        )
                    }
                >
                    <Typography.Text type="secondary">
                        {p.completedMilestones} of {p.milestones.length} complete
                    </Typography.Text>
                    {!p.milestones.length && (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="No milestones yet"
                        />
                    )}
                    {p.milestones.map((m) => (
                        <article className="pf-child-row" key={m.id}>
                            <div className="inv-toolbar">
                                <strong>{m.title}</strong>
                                <StateTag value={m.status} />
                            </div>
                            <Typography.Text type="secondary">
                                Due {dateLabel(m.dueDate)}
                            </Typography.Text>
                            {editable && (
                                <Space wrap>
                                    <Button
                                        type="link"
                                        size="small"
                                        onClick={() => setChild({ kind: "milestone", record: m })}
                                    >
                                        Edit milestone
                                    </Button>
                                    <Popconfirm
                                        title="Remove this milestone?"
                                        onConfirm={() =>
                                            update(() =>
                                                portfolioApi.remove(
                                                    org,
                                                    id,
                                                    "milestones",
                                                    m.id,
                                                    p.revision,
                                                ),
                                            )
                                        }
                                    >
                                        <Button size="small" type="text" danger disabled={busy}>
                                            Remove
                                        </Button>
                                    </Popconfirm>
                                </Space>
                            )}
                        </article>
                    ))}
                </Card>
            </div>
            <Card size="small" title="Activity">
                <div className="inv-events">
                    {events.map((e) => (
                        <article key={e.id}>
                            <div>
                                <strong>{e.event}</strong>
                                <Typography.Text type="secondary">
                                    {e.actorName ?? "Former member"} ·{" "}
                                    {new Date(e.createdAt).toLocaleString()}
                                </Typography.Text>
                            </div>
                        </article>
                    ))}
                </div>
                {eventsMore && (
                    <Button loading={busy} onClick={() => void moreEvents()}>
                        Load more
                    </Button>
                )}
            </Card>
            {edit && (
                <PortfolioEditor
                    record={p}
                    members={index.members}
                    close={() => setEdit(false)}
                    save={async (f) => {
                        changed(await portfolioApi.edit(org, id, f, p.revision));
                    }}
                />
            )}
            {child?.kind === "goal" && (
                <GoalEditor
                    record={child.record}
                    close={() => setChild(null)}
                    save={async (f) => {
                        changed(await portfolioApi.goal(org, id, f, p.revision, child.record?.id));
                    }}
                />
            )}
            {child?.kind === "milestone" && (
                <MilestoneEditor
                    record={child.record}
                    close={() => setChild(null)}
                    save={async (f) => {
                        changed(
                            await portfolioApi.milestone(org, id, f, p.revision, child.record?.id),
                        );
                    }}
                />
            )}
        </section>
    );
}
export function PortfolioOverview({
    org,
    id,
    open,
    back,
}: {
    org: string;
    id: string | null;
    open: (id: string) => void;
    back: () => void;
}) {
    const [index, setIndex] = useState<PortfolioIndex | null>(null),
        [error, setError] = useState(""),
        [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        portfolioApi
            .list(org, c.signal)
            .then((v) => {
                if (!c.signal.aborted) {
                    setIndex(v);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setIndex(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [org, tick]);
    const refresh = () => setTick((v) => v + 1);
    if (!index)
        return error ? (
            <Alert
                type="error"
                showIcon
                message={error}
                action={<Button onClick={refresh}>Retry</Button>}
            />
        ) : (
            <Skeleton active />
        );
    return id ? (
        <DetailView key={id} org={org} id={id} index={index} back={back} refresh={refresh} />
    ) : (
        <PortfolioList org={org} index={index} refresh={refresh} open={open} />
    );
}
