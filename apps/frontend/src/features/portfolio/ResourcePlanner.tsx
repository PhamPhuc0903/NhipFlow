import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Input,
    Popconfirm,
    Skeleton,
    Space,
    Table,
    Tag,
    Typography,
} from "antd";
import {
    LeftOutlined,
    RightOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
} from "@ant-design/icons";
import type { TableColumnsType } from "antd";
import type { PortfolioResources, ResourceAllocation, ResourceRow } from "@ticket/shared";
import dayjs from "dayjs";
import { portfolioApi } from "./PortfolioApi";
import { CapacityEditor, AllocationEditor } from "./PortfolioEditors";
import { dateLabel, formatHours, monday, sum } from "./PortfolioLabels";
import { ticketError } from "../tickets/TicketApi";

const isOver = (r: ResourceRow, i: number) =>
    r.allocated[i] > r.capacity[i] || r.estimated[i] > r.capacity[i];
const overbooked = (r: ResourceRow) => r.capacity.some((_, i) => isOver(r, i));
type Dialog =
    { kind: "capacity"; row: ResourceRow } | { kind: "allocation"; record?: ResourceAllocation };

export function ResourcePlanner({ org }: { org: string }) {
    const { t: tr } = useLocale();
    const [start, setStart] = useState(monday);
    const [data, setData] = useState<PortfolioResources | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [tick, setTick] = useState(0);
    const [search, setSearch] = useState("");
    const [overOnly, setOverOnly] = useState(false);
    const [dialog, setDialog] = useState<Dialog | null>(null);
    const refresh = () => setTick((v) => v + 1);
    useEffect(() => {
        const c = new AbortController();
        portfolioApi
            .resources(org, start, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setData(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [org, start, tick]);
    function changeWeek(date: string) {
        if (date && date !== start) {
            setData(null);
            setError("");
            setStart(date);
        }
    }
    async function remove(a: ResourceAllocation) {
        setBusy(true);
        setError("");
        try {
            await portfolioApi.removeAllocation(org, a.id, a.revision);
            refresh();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const rows =
        data?.rows.filter(
            (r) =>
                r.fullName.toLowerCase().includes(search.trim().toLowerCase()) &&
                (!overOnly || overbooked(r)),
        ) ?? [];
    const cols: TableColumnsType<ResourceRow> = [
        {
            title: "Member",
            key: "member",
            width: 188,
            render: (_, r) => (
                <div className="pf-member">
                    <strong>{r.fullName}</strong>
                    {data?.canManage ? (
                        <Button
                            type="link"
                            size="small"
                            onClick={() => setDialog({ kind: "capacity", row: r })}
                        >
                            {formatHours(r.dailyCapacity)}/day · Edit capacity
                        </Button>
                    ) : (
                        <Typography.Text type="secondary">
                            {formatHours(r.dailyCapacity)}/day
                        </Typography.Text>
                    )}
                </div>
            ),
        },
        {
            title: "Week total",
            key: "total",
            width: 140,
            render: (_, r) => (
                <div className="pf-day">
                    <span>
                        {tr("Allocated")} {formatHours(sum(r.allocated))}
                    </span>
                    <span>
                        {tr("Estimated")} {formatHours(sum(r.estimated))}
                    </span>
                    <Typography.Text type="secondary">
                        {tr("Capacity")} {formatHours(sum(r.capacity))}
                    </Typography.Text>
                    {overbooked(r) && <Tag color="error">{tr("Over capacity")}</Tag>}
                </div>
            ),
        },
        ...(data?.dates ?? []).map((date, i) => ({
            title: (
                <div className="pf-week-header">
                    {dayjs(date).format("ddd")}
                    <small>{dayjs(date).format("DD MMM")}</small>
                </div>
            ),
            key: date,
            width: 124,
            render: (_: unknown, r: ResourceRow) => (
                <div
                    className={
                        "pf-week-cell" +
                        (isOver(r, i) ? " pf-overbook" : "") +
                        (r.capacity[i] === 0 ? " pf-nocapacity" : "")
                    }
                >
                    <span>
                        <b>A</b> {formatHours(r.allocated[i])}
                    </span>
                    <span>
                        <b>E</b> {formatHours(r.estimated[i])}
                    </span>
                    <Typography.Text type="secondary">
                        C {formatHours(r.capacity[i])}
                    </Typography.Text>
                    {isOver(r, i) && <small>{tr("Over capacity")}</small>}
                </div>
            ),
        })),
    ];
    const totals = data?.rows ?? [];
    return (
        <section className="inv-list">
            <Card size="small">
                <div className="inv-toolbar pf-period">
                    <Space wrap>
                        <Button
                            aria-label={tr("Previous week")}
                            icon={<LeftOutlined />}
                            onClick={() =>
                                changeWeek(dayjs(start).subtract(7, "day").format("YYYY-MM-DD"))
                            }
                        />
                        <Input
                            aria-label={tr("Week start")}
                            type="date"
                            value={start}
                            min="2000-01-01"
                            max="2100-12-25"
                            onChange={(e) => changeWeek(e.target.value)}
                        />
                        <Button
                            aria-label={tr("Next week")}
                            icon={<RightOutlined />}
                            onClick={() =>
                                changeWeek(dayjs(start).add(7, "day").format("YYYY-MM-DD"))
                            }
                        />
                        <Button onClick={() => changeWeek(monday())}>{tr("This week")}</Button>
                        <Button
                            icon={<ReloadOutlined />}
                            aria-label={tr("Refresh resources")}
                            onClick={refresh}
                        />
                    </Space>
                    <Typography.Text strong>
                        {dateLabel(start)} –{" "}
                        {dateLabel(dayjs(start).add(6, "day").format("YYYY-MM-DD"))}
                    </Typography.Text>
                </div>
            </Card>
            {error && (
                <Alert
                    showIcon
                    type="error"
                    message={error}
                    action={<Button onClick={refresh}>{tr("Retry")}</Button>}
                />
            )}
            {!data && !error && <Skeleton active />}
            {data && (
                <>
                    <div className="inv-metrics">
                        {[
                            [
                                "Total capacity",
                                formatHours(sum(totals.map((r) => sum(r.capacity)))),
                            ],
                            [
                                "Planned allocations",
                                formatHours(sum(totals.map((r) => sum(r.allocated)))),
                            ],
                            [
                                "Estimated assigned effort",
                                formatHours(sum(totals.map((r) => sum(r.estimated)))),
                            ],
                            ["Members over capacity", totals.filter(overbooked).length],
                        ].map(([name, value]) => (
                            <Card size="small" key={name}>
                                <Typography.Text type="secondary">{name}</Typography.Text>
                                <strong>{value}</strong>
                            </Card>
                        ))}
                    </div>
                    <Alert
                        type="info"
                        showIcon
                        message="Numbers include only Spaces and tickets you can access. A = allocation, E = ticket estimate, C = capacity. Allocation and estimated effort are separate measures; weekends have zero capacity."
                    />
                    <Card
                        title={tr("Weekly resource plan")}
                        size="small"
                        extra={
                            data.spaces.some((s) => s.canManage) && (
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    onClick={() => setDialog({ kind: "allocation" })}
                                >
                                    {tr("New allocation")}
                                </Button>
                            )
                        }
                    >
                        <div className="inv-toolbar inv-list-toolbar">
                            <Input
                                prefix={<SearchOutlined />}
                                aria-label={tr("Search members")}
                                placeholder={tr("Search members")}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                allowClear
                            />
                            <Checkbox
                                checked={overOnly}
                                onChange={(e) => setOverOnly(e.target.checked)}
                            >
                                {tr("Over capacity only")}
                            </Checkbox>
                            <Typography.Text type="secondary">
                                {formatHours(data.unassignedEstimated)} estimated effort without
                                eligible assignees
                            </Typography.Text>
                        </div>
                        <Table<ResourceRow>
                            rowKey="id"
                            size="small"
                            columns={cols}
                            dataSource={rows}
                            scroll={{ x: 1196 }}
                            pagination={{ pageSize: 15, showSizeChanger: false }}
                            locale={{ emptyText: "No matching members" }}
                        />
                    </Card>
                    <Card title={tr("Project allocations")} size="small">
                        <Table<ResourceAllocation>
                            size="middle"
                            rowKey="id"
                            dataSource={data.allocations}
                            scroll={{ x: 900 }}
                            pagination={{ pageSize: 10, showSizeChanger: false }}
                            columns={[
                                { title: tr("Project"), dataIndex: "spaceName", width: 180 },
                                { title: tr("Member"), dataIndex: "fullName" },
                                {
                                    title: tr("Date range"),
                                    render: (_, a) =>
                                        dateLabel(a.startDate) + " – " + dateLabel(a.endDate),
                                },
                                {
                                    title: tr("Daily allocation"),
                                    render: (_, a) => formatHours(a.dailyMinutes),
                                },
                                {
                                    title: tr("Status"),
                                    render: (_, a) => (
                                        <Tag color={a.active ? "success" : "default"}>
                                            {a.active ? tr("Active") : tr("Inactive")}
                                        </Tag>
                                    ),
                                },
                                { title: tr("Note"), dataIndex: "note", ellipsis: true },
                                {
                                    title: "",
                                    render: (_, a) =>
                                        a.canManage && (
                                            <Space wrap>
                                                {a.active && (
                                                    <Button
                                                        type="link"
                                                        size="small"
                                                        onClick={() =>
                                                            setDialog({
                                                                kind: "allocation",
                                                                record: a,
                                                            })
                                                        }
                                                    >
                                                        {tr("Edit")}
                                                    </Button>
                                                )}
                                                <Popconfirm
                                                    title={tr("Remove this allocation?")}
                                                    onConfirm={() => remove(a)}
                                                >
                                                    <Button
                                                        size="small"
                                                        type="text"
                                                        danger
                                                        disabled={busy}
                                                    >
                                                        {tr("Remove")}
                                                    </Button>
                                                </Popconfirm>
                                            </Space>
                                        ),
                                },
                            ]}
                            locale={{ emptyText: "No allocations in this period" }}
                        />
                    </Card>
                    {dialog?.kind === "capacity" && (
                        <CapacityEditor
                            row={dialog.row}
                            close={() => setDialog(null)}
                            save={async (f) => {
                                await portfolioApi.capacity(
                                    org,
                                    dialog.row.id,
                                    f.dailyMinutes,
                                    dialog.row.capacityRevision,
                                );
                                refresh();
                            }}
                        />
                    )}
                    {dialog?.kind === "allocation" && (
                        <AllocationEditor
                            record={dialog.record}
                            start={start}
                            spaces={data.spaces}
                            members={data.rows}
                            close={() => setDialog(null)}
                            save={async (f) => {
                                await portfolioApi.allocation(org, f, dialog.record);
                                refresh();
                            }}
                        />
                    )}
                </>
            )}
        </section>
    );
}
