import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Avatar,
    Button,
    Card,
    Drawer,
    Empty,
    InputNumber,
    Modal,
    Select,
    Skeleton,
    Space,
    Tag,
} from "antd";
import {
    CalendarOutlined,
    LeftOutlined,
    RightOutlined,
    ReloadOutlined,
    SettingOutlined,
    TeamOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import dayjs from "dayjs";
import {
    calendarDay,
    calendarIndex,
    workday,
    type WorkloadData,
    type WorkloadRow,
} from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { useLiveRevision } from "../realtime/LiveStore";
import { request, ticketError } from "../tickets/TicketApi";
import { getStatusAppearance } from "../tickets/TicketStatuses";
import "./Workload.css";

function monday() {
    const today = dayjs();
    return today.subtract((today.day() + 6) % 7, "day").format("YYYY-MM-DD");
}
const hours = (minutes: number) =>
    minutes > 0 && minutes < 3
        ? "<0.1h"
        : Number((minutes / 60).toFixed(1)).toLocaleString(
              dayjs.locale() === "vi" ? "vi-VN" : "en-US",
          ) + "h";
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

export default function WorkloadPage() {
    const { t: tr } = useLocale();
    const { workspaces, error: workspaceError, reload } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const requested = params.get("space");
    const workspace = requested ? workspaces?.find((w) => w.id === requested) : workspaces?.[0];
    const spaceId = workspace?.id;
    const [start, setStart] = useState(monday);
    const [snapshot, setSnapshot] = useState<{ key: string; value: WorkloadData } | null>(null);
    const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const live = useLiveRevision();
    const key = spaceId + ":" + start + ":" + attempt;
    const data = snapshot?.key === key && failure?.key !== key ? snapshot.value : null;
    const error = failure?.key === key ? failure.message : "";
    const [selected, setSelected] = useState<{ id: string; space: string; start: string } | null>(
        null,
    );
    function selectRow(id: string) {
        if (spaceId) setSelected({ id, space: spaceId, start });
    }
    const [capacity, setCapacity] = useState<{
        id: string;
        space: string;
        name: string;
        hours: number | null;
    } | null>(null);
    const [saving, setSaving] = useState(false);
    const [capacityError, setCapacityError] = useState("");
    const rows = data ? [...data.rows, data.unassigned] : [];
    const detail =
        selected?.space === spaceId && selected?.start === start
            ? rows.find((r) => (r.member?.id ?? "unassigned") === selected.id)
            : undefined;
    const totalCapacity = data ? sum(data.rows.map((r) => r.dailyCapacity * 5)) : 0;
    const overloaded =
        data?.rows.filter((r) =>
            r.days.some(
                (v, i) => v > (workday(calendarIndex(data.dates[i])) ? r.dailyCapacity : 0) + 0.001,
            ),
        ).length ?? 0;
    useEffect(() => {
        if (!spaceId) return;
        const controller = new AbortController();
        request<{ data: WorkloadData }>(
            `/experience/workload/${spaceId}?start=${start}`,
            "GET",
            undefined,
            controller.signal,
        )
            .then(({ data }) => {
                if (!controller.signal.aborted) {
                    setSnapshot({ key, value: data });
                    setFailure(null);
                }
            })
            .catch((e) => {
                if (!controller.signal.aborted) setFailure({ key, message: ticketError(e) });
            });
        return () => controller.abort();
    }, [spaceId, start, key, live]);
    function changeStart(next: string) {
        setStart(next);
        setSelected(null);
    }
    const chooseSpace = (id: string) => {
        setParams({ space: id });
        setSelected(null);
        setCapacity(null);
    };
    async function saveCapacity() {
        if (
            !capacity ||
            capacity.hours === null ||
            !spaceId ||
            capacity.space !== spaceId ||
            !data?.canManage
        )
            return;
        setSaving(true);
        setCapacityError("");
        try {
            await request(`/experience/workload/${spaceId}/capacity/${capacity.id}`, "PUT", {
                dailyMinutes: Math.round(capacity.hours * 60),
            });
            setCapacity(null);
            setAttempt((n) => n + 1);
        } catch (e) {
            setCapacityError(ticketError(e));
        } finally {
            setSaving(false);
        }
    }
    function renderRow(row: WorkloadRow) {
        const id = row.member?.id ?? "unassigned";
        const assigned = Boolean(row.member);
        const total = sum(row.days);
        const capacityTotal = row.dailyCapacity * 5;
        const incomplete = row.tickets.filter((t) => t.issue).length;
        return (
            <tr key={id}>
                <th scope="row">
                    <div className="workload-member">
                        <Avatar
                            src={row.member?.avatarUrl || undefined}
                            icon={!assigned ? <TeamOutlined /> : undefined}
                        >
                            {row.member?.fullName[0]?.toUpperCase()}
                        </Avatar>
                        <div className="workload-member-text">
                            <button
                                type="button"
                                className="workload-text-button"
                                onClick={() => selectRow(id)}
                            >
                                {row.member?.fullName ?? tr("Unassigned")}
                            </button>
                            <small>
                                {row.tickets.length} {tr("ticket")}
                                {row.tickets.length !== 1 ? "s" : ""}
                                {incomplete > 0 && ` · ${incomplete} need planning`}
                            </small>
                        </div>
                        {assigned && data?.canManage && (
                            <Button
                                size="small"
                                type="text"
                                icon={<SettingOutlined />}
                                aria-label={`Edit capacity for ${row.member!.fullName}`}
                                onClick={() => {
                                    setCapacity({
                                        id,
                                        space: spaceId!,
                                        name: row.member!.fullName,
                                        hours: row.dailyCapacity / 60,
                                    });
                                    setCapacityError("");
                                }}
                            />
                        )}
                    </div>
                </th>
                {row.days.map((minutes, i) => {
                    const weekend = !workday(calendarIndex(data!.dates[i]));
                    const limit = weekend ? 0 : row.dailyCapacity;
                    const above = minutes > limit + 0.001;
                    return (
                        <td key={data!.dates[i]} className={weekend ? "workload-weekend" : ""}>
                            <button
                                type="button"
                                className={`workload-cell ${minutes > 0 ? (assigned ? (above ? "over" : "planned") : "unallocated") : "idle"}`}
                                title={
                                    assigned
                                        ? `${hours(minutes)} planned / ${hours(limit)} capacity`
                                        : `${hours(minutes)} unassigned`
                                }
                                onClick={() => selectRow(id)}
                            >
                                <b>{minutes ? hours(minutes) : "—"}</b>
                                {assigned && !weekend && (
                                    <small>
                                        {hours(limit)} {tr("capacity")}
                                    </small>
                                )}
                                {assigned && above && <small>{tr("Over capacity")}</small>}
                            </button>
                        </td>
                    );
                })}
                <td className="workload-total">
                    <strong>{hours(total)}</strong>
                    {assigned && (
                        <small>
                            {tr("of")} {hours(capacityTotal)}
                        </small>
                    )}
                </td>
            </tr>
        );
    }
    return (
        <section className="tm-feature-page workload">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Workload")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Plan weekly effort and balance assignments within a space.")}
                    </p>
                </div>
                <Select
                    aria-label={tr("Workload space")}
                    placeholder={tr("Select space")}
                    value={spaceId}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    onChange={chooseSpace}
                    className="workload-space-select"
                />
            </div>
            {workspace && <SpaceNavigation space={workspace} active="workload" />}
            {workspaceError && (
                <Alert
                    type="error"
                    title={workspaceError}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {!workspaces && !workspaceError && <Skeleton active />}
            {workspaces && !workspace && !workspaceError ? (
                <Empty
                    description={
                        requested
                            ? tr("This space is unavailable. Select another space.")
                            : tr("Create a space to plan workload.")
                    }
                >
                    <Link to="/spaces">
                        <Button>{tr("Manage spaces")}</Button>
                    </Link>
                </Empty>
            ) : null}
            {workspace && (
                <>
                    <div className="workload-toolbar">
                        <Space wrap>
                            <Button onClick={() => changeStart(monday())}>{tr("This week")}</Button>
                            <Button
                                aria-label={tr("Previous week")}
                                icon={<LeftOutlined />}
                                onClick={() => changeStart(calendarDay(calendarIndex(start) - 7))}
                            />
                            <Button
                                aria-label={tr("Next week")}
                                icon={<RightOutlined />}
                                onClick={() => changeStart(calendarDay(calendarIndex(start) + 7))}
                            />
                            <strong>
                                <CalendarOutlined />{" "}
                                {dayjs(start).format(
                                    dayjs(start).year() !== dayjs(start).add(6, "day").year()
                                        ? "MMM D, YYYY"
                                        : "MMM D",
                                )}{" "}
                                –{" "}
                                {dayjs(start)
                                    .add(6, "day")
                                    .format(dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY")}
                            </strong>
                        </Space>
                        <Button icon={<ReloadOutlined />} onClick={() => setAttempt((n) => n + 1)}>
                            {tr("Refresh")}
                        </Button>
                    </div>
                    {error && (
                        <Alert
                            type="error"
                            showIcon
                            title={error}
                            action={
                                <Button onClick={() => setAttempt((n) => n + 1)}>
                                    {tr("Retry")}
                                </Button>
                            }
                        />
                    )}
                    {!data && !error && <Skeleton active />}
                    {data && (
                        <>
                            <div className="workload-metrics">
                                {[
                                    [
                                        "Assigned effort",
                                        hours(
                                            data.totals.plannedMinutes - sum(data.unassigned.days),
                                        ),
                                        "Visible, dated estimates",
                                    ],
                                    ["Team capacity", hours(totalCapacity), "Monday–Friday"],
                                    [
                                        "Overloaded members",
                                        overloaded,
                                        "At least one day above capacity",
                                    ],
                                    [
                                        "Needs planning",
                                        data.totals.unplannedTickets,
                                        "Missing date or estimate",
                                    ],
                                ].map(([name, value, note]) => (
                                    <Card key={name}>
                                        <small>{name}</small>
                                        <strong>{value}</strong>
                                        <small>{note}</small>
                                    </Card>
                                ))}
                            </div>
                            <Card
                                title={tr("Weekly allocation")}
                                className="workload-table-card"
                                extra={
                                    <span className="workload-legend">
                                        <span>
                                            <i className="planned" /> {tr("Planned")}
                                        </span>
                                        <span>
                                            <i className="over" /> {tr("Over capacity")}
                                        </span>
                                    </span>
                                }
                            >
                                <div
                                    className="workload-table-scroll"
                                    tabIndex={0}
                                    aria-label={tr("Scrollable member workload table")}
                                >
                                    <table className="workload-table">
                                        <thead>
                                            <tr>
                                                <th scope="col">{tr("Member")}</th>
                                                {data.dates.map((date) => (
                                                    <th
                                                        scope="col"
                                                        key={date}
                                                        className={
                                                            !workday(calendarIndex(date))
                                                                ? "workload-weekend"
                                                                : ""
                                                        }
                                                    >
                                                        <small>{dayjs(date).format("ddd")}</small>
                                                        <strong>
                                                            {dayjs(date).format(
                                                                dayjs.locale() === "vi"
                                                                    ? "D MMM"
                                                                    : "MMM D",
                                                            )}
                                                        </strong>
                                                    </th>
                                                ))}
                                                <th scope="col">{tr("Total")}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {data.rows.map(renderRow)}
                                            {renderRow(data.unassigned)}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="workload-footnote">
                                    Estimates are divided across working days and active assignees.
                                    Completed tickets are excluded. Undated work appears in every
                                    week. Only tickets you can access are counted.
                                </div>
                            </Card>
                            <div className="workload-note">
                                <TeamOutlined />
                                <span>
                                    {data.totals.unassignedTickets} visible ticket
                                    {data.totals.unassignedTickets !== 1 ? "s" : ""} without an
                                    active assignee in this view.
                                </span>
                                <Button type="link" onClick={() => selectRow("unassigned")}>
                                    {tr("Review unassigned")}
                                </Button>
                            </div>
                        </>
                    )}
                </>
            )}
            <Drawer
                open={Boolean(detail)}
                onClose={() => setSelected(null)}
                title={detail?.member?.fullName ?? tr("Unassigned tickets")}
                size={480}
            >
                {detail && (
                    <>
                        <p className="workload-detail-summary">
                            {hours(sum(detail.days))} planned this week · {detail.tickets.length}{" "}
                            visible ticket{detail.tickets.length !== 1 ? "s" : ""}
                        </p>
                        {!detail.tickets.length && (
                            <Empty description={tr("No tickets in this view")} />
                        )}
                        {detail.tickets.map((t) => (
                            <Link
                                key={t.id}
                                to={"/tasks/tickets/" + t.id}
                                className="workload-ticket-detail"
                                onClick={() => setSelected(null)}
                            >
                                <strong>{t.title}</strong>
                                <Tag style={getStatusAppearance(t.status)}>{t.status}</Tag>
                                <small>
                                    {t.startDate ?? t.endDate ?? tr("No date")}
                                    {t.startDate && t.endDate && t.endDate !== t.startDate
                                        ? " – " + t.endDate
                                        : ""}
                                </small>
                                {t.issue ? (
                                    <Tag color="gold">
                                        {t.issue === "both"
                                            ? tr("Missing date and estimate")
                                            : t.issue === "undated"
                                              ? tr("Missing date")
                                              : tr("Missing estimate")}
                                    </Tag>
                                ) : (
                                    <span>
                                        {hours(t.minutes)} this week / {hours(t.estimateMinutes!)}{" "}
                                        {tr("total ticket effort")}
                                    </span>
                                )}
                            </Link>
                        ))}
                    </>
                )}
            </Drawer>
            <Modal
                open={Boolean(capacity && capacity.space === spaceId)}
                title={`Weekday capacity · ${capacity?.name ?? ""}`}
                onCancel={() => {
                    if (!saving) setCapacity(null);
                }}
                onOk={saveCapacity}
                okText={tr("Save capacity")}
                confirmLoading={saving}
                okButtonProps={{
                    disabled:
                        capacity?.hours == null ||
                        capacity.hours < 0 ||
                        capacity.hours > 24 ||
                        !data?.canManage,
                }}
                destroyOnHidden
            >
                <p>
                    Set available hours per working day for this Space. Weekend capacity is zero;
                    use 0 for an unavailable member.
                </p>
                {capacityError && <Alert type="error" title={capacityError} />}
                <label htmlFor="capacity-hours">{tr("Hours per weekday")}</label>
                <InputNumber
                    id="capacity-hours"
                    min={0}
                    max={24}
                    step={0.25}
                    value={capacity?.hours}
                    onChange={(v) => setCapacity((c) => (c ? { ...c, hours: v } : null))}
                    style={{ width: "100%", marginTop: 8 }}
                />
            </Modal>
        </section>
    );
}
