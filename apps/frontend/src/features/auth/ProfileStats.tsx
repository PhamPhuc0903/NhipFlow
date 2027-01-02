import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Card, Checkbox, InputNumber, Progress, Space, Spin, Statistic } from "antd";
import type { AccountStats, NoticePreferences } from "@ticket/shared";
import { useEffect, useState } from "react";
import { request, ticketError } from "../tickets/TicketApi";
export function ProfileStats() {
    const { t: tr } = useLocale();
    const [stats, setStats] = useState<AccountStats | null>(null),
        [prefs, setPrefs] = useState<NoticePreferences | null>(null),
        [error, setError] = useState(""),
        [busy, setBusy] = useState(false),
        [saved, setSaved] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        request<{ data: AccountStats }>("/account-stats", "GET", undefined, c.signal)
            .then((r) => {
                setStats(r.data);
                setPrefs(r.data.preferences);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, []);
    function change(p: Partial<NoticePreferences>) {
        setPrefs((old) => old && { ...old, ...p });
        setSaved(false);
    }
    return (
        <>
            <Card title={tr("Ticket performance")}>
                {error && <Alert type="error" title={error} />}
                {!stats && !error && <Spin />}
                {stats && (
                    <>
                        <div className="tm-stat-grid">
                            <Statistic title={tr("Assigned")} value={stats.assigned} />
                            <Statistic title={tr("Done / completed")} value={stats.done} />
                            <Statistic title={tr("On time")} value={stats.onTime} />
                            <Statistic title={tr("Completed late")} value={stats.late} />
                        </div>
                        <div style={{ marginTop: 16 }}>
                            {tr("Efficiency (on-time completions / assigned)")}
                            <Progress
                                percent={Math.round(stats.efficiency * 10000) / 100}
                                format={(percent) => `${percent ?? 0}%`}
                            />
                        </div>
                    </>
                )}
            </Card>
            {prefs && (
                <Card title={tr("Email notifications")}>
                    <Space direction="vertical" style={{ width: "100%" }}>
                        <Checkbox
                            checked={prefs.emailEnabled}
                            onChange={(e) => change({ emailEnabled: e.target.checked })}
                        >
                            {tr("Enable email notifications")}
                        </Checkbox>
                        <Checkbox
                            disabled={!prefs.emailEnabled}
                            checked={prefs.ticketChanges}
                            onChange={(e) => change({ ticketChanges: e.target.checked })}
                        >
                            {tr("Ticket assignments, updates and shares")}
                        </Checkbox>
                        <Checkbox
                            disabled={!prefs.emailEnabled}
                            checked={prefs.dueSoon}
                            onChange={(e) => change({ dueSoon: e.target.checked })}
                        >
                            {tr("Due soon reminders")}
                        </Checkbox>
                        <label>
                            {tr("Reminder lead time (hours)")}{" "}
                            <InputNumber
                                min={1}
                                max={168}
                                precision={0}
                                value={prefs.dueSoonHours}
                                onChange={(n) => {
                                    if (n !== null) change({ dueSoonHours: n });
                                }}
                            />
                        </label>
                        <Button
                            type="primary"
                            loading={busy}
                            onClick={async () => {
                                setBusy(true);
                                setError("");
                                try {
                                    await request("/account-stats/preferences", "PATCH", prefs);
                                    setSaved(true);
                                } catch (e) {
                                    setError(ticketError(e));
                                } finally {
                                    setBusy(false);
                                }
                            }}
                        >
                            {tr("Save notifications")}
                        </Button>
                        {saved && <Alert type="success" title={tr("Preferences saved")} />}
                    </Space>
                </Card>
            )}
        </>
    );
}
