import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Card, Empty, Segmented, Space } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useMemo, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import type { PersonalEvent, Ticket } from "@ticket/shared";
import { PersonalEventModal } from "./PersonalEventModal";
import { ScheduleCalendar } from "./ScheduleCalendar";
import { ScheduleDayDrawer } from "./ScheduleDayDrawer";
import { ScheduleTicketModal } from "./ScheduleTicketModal";
import { eventsOnDay, parseCalendarDay, scheduleTicketPath } from "./ScheduleModel";
import { GoogleImportButton } from "./GoogleImportButton";
import { useSchedule } from "./useSchedule";

export default function SchedulePage() {
    const { t: tr, language } = useLocale();
    const [params, setParams] = useSearchParams();
    const selectedDay = parseCalendarDay(params.get("day"));
    const [monthDate, setMonthDate] = useState(
        () => selectedDay ?? parseCalendarDay((params.get("month") ?? "") + "-01") ?? dayjs(),
    );
    const google = params.get("google");
    const date = (selectedDay ?? monthDate).locale(language);
    const [view, setView] = useState<"month" | "week" | "day">("month");
    const [eventDraft, setEventDraft] = useState<{ day: string; event?: PersonalEvent } | null>(
        null,
    );
    const editEvent = (event: PersonalEvent) => setEventDraft({ day: event.startDate, event });
    const [draftDay, setDraftDay] = useState<string | null>(null);
    const { events, loading, error, retry } = useSchedule(date.format("YYYY-MM"));

    const { query, setQuery } = useOutletContext<{
        query: string;
        setQuery: (value: string) => void;
    }>();
    const keyword = query.trim().toLocaleLowerCase("vi");
    const filtered = useMemo(
        () =>
            keyword
                ? events.filter((event) =>
                      (event.title + " " + event.extendedProps.workspaceName)
                          .toLocaleLowerCase("vi")
                          .includes(keyword),
                  )
                : events,
        [events, keyword],
    );

    function openDay(day: Dayjs) {
        setMonthDate(day);
        setParams({ day: day.format("YYYY-MM-DD") }, { replace: true });
    }

    function closeDay() {
        setMonthDate(date);
        setParams({}, { replace: true });
    }

    function changeMonth(next: Dayjs) {
        setMonthDate(next);
        setParams({}, { replace: true });
    }

    function created(ticket: Ticket) {
        // A changed date may move the new ticket outside the original calendar tile.
        const first = ticket.startDate ?? ticket.endDate!;
        const last = ticket.endDate ?? ticket.startDate!;
        const target = draftDay && first <= draftDay && draftDay <= last ? draftDay : first;
        setDraftDay(null);
        setQuery("");
        openDay(dayjs(target));
        retry();
    }

    return (
        <section className="schedule-page" aria-label={tr("Schedule")} aria-busy={loading}>
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Schedule")}</h1>
                    <p className="tm-page-subtitle">{tr("Plan deadlines and personal events.")}</p>
                </div>
            </div>
            {google && (
                <Alert
                    showIcon
                    closable
                    type={google === "imported" ? "success" : "warning"}
                    title={
                        google === "imported"
                            ? tr("{count} new Google events imported. Existing copies were kept.", {
                                  count: Math.max(0, Number(params.get("count")) || 0),
                              })
                            : google === "cancelled"
                              ? tr("Calendar import was cancelled.")
                              : tr("Calendar import could not be completed. Please try again.")
                    }
                    onClose={() => {
                        const next = new URLSearchParams(params);
                        next.delete("google");
                        next.delete("month");
                        next.delete("count");
                        setParams(next, { replace: true });
                    }}
                />
            )}
            {error && (
                <Alert
                    type="warning"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={retry}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {keyword && !loading && !error && !filtered.length && (
                <Alert
                    type="info"
                    showIcon
                    title={tr("No tickets match your search this month.")}
                />
            )}
            <div className="tm-page-toolbar">
                <Segmented<"month" | "week" | "day">
                    aria-label={tr("Schedule view")}
                    value={view}
                    onChange={setView}
                    options={[
                        { label: tr("Month"), value: "month" },
                        { label: tr("Week"), value: "week" },
                        { label: tr("Day"), value: "day" },
                    ]}
                />
                <Space wrap>
                    <GoogleImportButton month={date.format("YYYY-MM")} />
                    <Button
                        type="primary"
                        onClick={() => setEventDraft({ day: date.format("YYYY-MM-DD") })}
                    >
                        {tr("New event")}
                    </Button>
                </Space>
            </div>
            {view === "month" ? (
                <ScheduleCalendar
                    date={date}
                    onChange={changeMonth}
                    onDay={openDay}
                    onAdd={(day) => setDraftDay(day.format("YYYY-MM-DD"))}
                    events={filtered}
                    loading={loading}
                    onEditEvent={editEvent}
                />
            ) : (
                <div className="tm-agenda">
                    <div className="schedule-toolbar">
                        <Button onClick={() => changeMonth(dayjs())}>{tr("Today")}</Button>
                        <Button
                            aria-label={"Previous " + view}
                            onClick={() => changeMonth(date.subtract(1, view))}
                        >
                            ‹
                        </Button>
                        <Button
                            aria-label={"Next " + view}
                            onClick={() => changeMonth(date.add(1, view))}
                        >
                            ›
                        </Button>
                        <strong>
                            {view === "day"
                                ? date.format(
                                      dayjs.locale() === "vi" ? "D MMMM, YYYY" : "MMMM D, YYYY",
                                  )
                                : date
                                      .startOf("week")
                                      .format(dayjs.locale() === "vi" ? "D MMM" : "MMM D") +
                                  " – " +
                                  date
                                      .endOf("week")
                                      .format(
                                          dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY",
                                      )}
                        </strong>
                        <Button
                            type="primary"
                            onClick={() => setDraftDay(date.format("YYYY-MM-DD"))}
                        >
                            {tr("New ticket")}
                        </Button>
                    </div>
                    {Array.from({ length: view === "week" ? 7 : 1 }, (_, i) =>
                        view === "week" ? date.startOf("week").add(i, "day") : date,
                    ).map((d) => {
                        const key = d.format("YYYY-MM-DD"),
                            items = eventsOnDay(filtered, key);
                        return (
                            <Card
                                size="small"
                                key={key}
                                title={d.format(
                                    dayjs.locale() === "vi" ? "ddd, D MMM" : "ddd, MMM D",
                                )}
                                extra={
                                    <Space>
                                        <Button size="small" onClick={() => setDraftDay(key)}>
                                            {tr("+ Ticket")}
                                        </Button>
                                        <Button
                                            size="small"
                                            onClick={() => setEventDraft({ day: key })}
                                        >
                                            {tr("+ Event")}
                                        </Button>
                                    </Space>
                                }
                            >
                                {!items.length && !loading && (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description={tr("No scheduled items")}
                                    />
                                )}
                                {items.map((e) =>
                                    e.event ? (
                                        <Button
                                            key={e.id}
                                            type="link"
                                            onClick={() => editEvent(e.event!)}
                                        >
                                            {e.event.allDay ? tr("All day") : e.event.startTime} ·{" "}
                                            {e.title}
                                        </Button>
                                    ) : (
                                        <div key={e.id} className="tm-agenda-ticket">
                                            <Link to={scheduleTicketPath(e.id, key)}>
                                                {e.title}
                                            </Link>
                                            <span>{e.extendedProps.workspaceName}</span>
                                        </div>
                                    ),
                                )}
                            </Card>
                        );
                    })}
                </div>
            )}
            {selectedDay && (
                <ScheduleDayDrawer
                    day={selectedDay}
                    events={eventsOnDay(filtered, selectedDay.format("YYYY-MM-DD"))}
                    loading={loading}
                    error={error}
                    onClose={closeDay}
                    onAdd={() => setDraftDay(selectedDay.format("YYYY-MM-DD"))}
                    onAddEvent={() => setEventDraft({ day: selectedDay.format("YYYY-MM-DD") })}
                    onEditEvent={editEvent}
                />
            )}
            {eventDraft && (
                <PersonalEventModal
                    day={eventDraft.day}
                    event={eventDraft.event}
                    onClose={() => setEventDraft(null)}
                    onSaved={() => {
                        setEventDraft(null);
                        retry();
                    }}
                />
            )}
            {draftDay && (
                <ScheduleTicketModal
                    key={draftDay}
                    day={draftDay}
                    onClose={() => setDraftDay(null)}
                    onCreated={created}
                />
            )}
        </section>
    );
}
