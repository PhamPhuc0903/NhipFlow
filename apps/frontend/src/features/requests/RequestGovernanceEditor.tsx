import { useLocale } from "../../i18n/LocaleContext";
import {
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    PlusOutlined,
} from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, InputNumber, Select, Space, Switch } from "antd";
import type {
    BusinessCalendar,
    ManagedMember,
    RequestGovernancePolicy,
    RequestSlaPolicy,
} from "@ticket/shared";

const workdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => ({
    label,
    value: i + 1,
}));
const defaultCalendar = (): BusinessCalendar => ({
    offsetMinutes: Math.min(
        840,
        Math.max(-720, Math.round(-new Date().getTimezoneOffset() / 15) * 15),
    ),
    weekdays: [1, 2, 3, 4, 5],
    startMinute: 9 * 60,
    endMinute: 17 * 60,
    holidays: [],
});
const defaultSla = (): RequestSlaPolicy => ({
    responseMinutes: 240,
    resolutionMinutes: 480,
    warningMinutes: 60,
    calendar: null,
    escalationUserId: null,
});
const clock = (m: number) =>
    String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const minute = (s: string) => s.split(":").reduce((h, m) => h * 60 + Number(m), 0);
const offsets = Array.from({ length: 105 }, (_, i) => -720 + i * 15).map((value) => ({
    value,
    label: "UTC" + (value < 0 ? "−" : "+") + clock(Math.abs(value)),
}));

export function RequestGovernanceEditor({
    value,
    onChange,
    members,
    disabled,
}: {
    value: RequestGovernancePolicy;
    onChange: (p: RequestGovernancePolicy) => void;
    members: ManagedMember[] | null;
    disabled: boolean;
}) {
    const { t: tr } = useLocale();
    const options =
        members?.map((m) => ({ value: m.id, label: m.fullName + " · " + m.role })) ?? [];
    const approve = (ids: string[]) => onChange({ ...value, approverIds: ids });
    function move(i: number, n: number) {
        const ids = [...value.approverIds];
        [ids[i], ids[n]] = [ids[n], ids[i]];
        approve(ids);
    }
    function sla(patch: Partial<RequestSlaPolicy>) {
        if (value.sla) onChange({ ...value, sla: { ...value.sla, ...patch } });
    }
    function cal(patch: Partial<BusinessCalendar>) {
        if (value.sla?.calendar) sla({ calendar: { ...value.sla.calendar, ...patch } });
    }
    const policy = value.sla,
        calendar = policy?.calendar;
    return (
        <section className="request-governance-editor">
            <div className="request-section-head">
                <div>
                    <h3>{tr("Approval workflow")}</h3>
                    <p>
                        {tr(
                            "Approvers decide in order. Work cannot leave Open until everyone approves.",
                        )}
                    </p>
                </div>
            </div>
            {value.approverIds.map((id, i) => (
                <div className="request-approval-editor-step" key={i}>
                    <span className="request-step-number">{i + 1}</span>
                    <Select
                        aria-label={"Approver " + (i + 1)}
                        placeholder={tr("Choose approver")}
                        value={id || undefined}
                        loading={!members}
                        disabled={disabled}
                        showSearch
                        optionFilterProp="label"
                        options={options.filter(
                            (o) => o.value === id || !value.approverIds.includes(o.value),
                        )}
                        onChange={(v) =>
                            approve(value.approverIds.map((a, n) => (n === i ? v : a)))
                        }
                    />
                    <Space size={0}>
                        <Button
                            type="text"
                            icon={<ArrowUpOutlined />}
                            aria-label={tr("Move approver up")}
                            disabled={disabled || i === 0}
                            onClick={() => move(i, i - 1)}
                        />
                        <Button
                            type="text"
                            icon={<ArrowDownOutlined />}
                            aria-label={tr("Move approver down")}
                            disabled={disabled || i === value.approverIds.length - 1}
                            onClick={() => move(i, i + 1)}
                        />
                        <Button
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            aria-label={tr("Remove approver")}
                            disabled={disabled}
                            onClick={() => approve(value.approverIds.filter((_, n) => n !== i))}
                        />
                    </Space>
                </div>
            ))}
            <Button
                type="dashed"
                block
                icon={<PlusOutlined />}
                disabled={
                    disabled || value.approverIds.length >= 5 || value.approverIds.includes("")
                }
                onClick={() => approve([...value.approverIds, ""])}
            >
                {tr("Add approval step")}
            </Button>
            {value.approverIds.length > 0 && (
                <Alert
                    type="info"
                    showIcon
                    className="request-alert"
                    message="Approvers get ticket view access. A listed approver cannot submit this form themselves."
                />
            )}
            <div className="request-sla-toggle">
                <div>
                    <h3>{tr("Service level targets")}</h3>
                    <p>Measure first intake review and first Completed stage from submission.</p>
                </div>
                <Switch
                    checked={Boolean(policy)}
                    aria-label={tr("Enable SLA")}
                    disabled={disabled}
                    onChange={(checked) =>
                        onChange({ ...value, sla: checked ? defaultSla() : null })
                    }
                />
            </div>
            {policy && (
                <div className="request-sla-config">
                    <div className="request-editor-columns">
                        <label>
                            {tr("Response target (minutes)")}
                            <InputNumber
                                aria-label={tr("Response target (minutes)")}
                                min={15}
                                max={10080}
                                precision={0}
                                value={policy.responseMinutes}
                                disabled={disabled}
                                onChange={(v) => v !== null && sla({ responseMinutes: v })}
                            />
                        </label>
                        <label>
                            {tr("Resolution target (minutes)")}
                            <InputNumber
                                aria-label={tr("Resolution target (minutes)")}
                                min={policy.responseMinutes}
                                max={20160}
                                precision={0}
                                value={policy.resolutionMinutes}
                                disabled={disabled}
                                onChange={(v) => v !== null && sla({ resolutionMinutes: v })}
                            />
                        </label>
                        <label>
                            {tr("Warn before deadline (minutes)")}
                            <InputNumber
                                aria-label={tr("Warning minutes")}
                                min={1}
                                max={Math.max(1, policy.responseMinutes - 1)}
                                precision={0}
                                value={policy.warningMinutes}
                                disabled={disabled}
                                onChange={(v) => v !== null && sla({ warningMinutes: v })}
                            />
                        </label>
                        <label>
                            {tr("Escalation contact")}
                            <Select
                                aria-label={tr("Escalation contact")}
                                placeholder={tr("Optional")}
                                allowClear
                                value={policy.escalationUserId ?? undefined}
                                options={options}
                                disabled={disabled}
                                showSearch
                                optionFilterProp="label"
                                onChange={(v) => sla({ escalationUserId: v ?? null })}
                            />
                        </label>
                    </div>
                    <Checkbox
                        checked={Boolean(calendar)}
                        disabled={disabled}
                        onChange={(e) =>
                            sla({ calendar: e.target.checked ? defaultCalendar() : null })
                        }
                    >
                        {tr("Count working hours only")}
                    </Checkbox>
                    {calendar && (
                        <div className="request-calendar-config">
                            <label>
                                {tr("Time zone (fixed offset)")}
                                <Select
                                    aria-label={tr("Time zone")}
                                    showSearch
                                    optionFilterProp="label"
                                    options={offsets}
                                    value={calendar.offsetMinutes}
                                    onChange={(offsetMinutes) => cal({ offsetMinutes })}
                                    disabled={disabled}
                                />
                            </label>
                            <label>
                                {tr("Working days")}
                                <Checkbox.Group
                                    options={workdays}
                                    value={calendar.weekdays}
                                    disabled={disabled}
                                    onChange={(weekdays) => cal({ weekdays: weekdays.map(Number) })}
                                />
                            </label>
                            <div className="request-editor-columns">
                                <label>
                                    {tr("Work starts")}
                                    <Input
                                        type="time"
                                        aria-label={tr("Work starts")}
                                        value={clock(calendar.startMinute)}
                                        disabled={disabled}
                                        onChange={(e) =>
                                            e.target.value &&
                                            cal({ startMinute: minute(e.target.value) })
                                        }
                                    />
                                </label>
                                <label>
                                    {tr("Work ends")}
                                    <Select
                                        aria-label={tr("Work ends")}
                                        value={calendar.endMinute}
                                        disabled={disabled}
                                        options={Array.from({ length: 96 }, (_, i) => (i + 1) * 15)
                                            .map((value) => ({ value, label: clock(value) }))
                                            .concat(
                                                calendar.endMinute % 15
                                                    ? [
                                                          {
                                                              value: calendar.endMinute,
                                                              label: clock(calendar.endMinute),
                                                          },
                                                      ]
                                                    : [],
                                            )}
                                        onChange={(endMinute) => cal({ endMinute })}
                                    />
                                </label>
                            </div>
                            <label>
                                {tr("Holidays (YYYY-MM-DD)")}
                                <Select
                                    mode="tags"
                                    aria-label={tr("Holidays")}
                                    tokenSeparators={[",", " "]}
                                    placeholder={tr("Enter dates and press Enter")}
                                    value={calendar.holidays}
                                    options={[]}
                                    disabled={disabled}
                                    onChange={(holidays) => cal({ holidays })}
                                />
                            </label>
                        </div>
                    )}
                    <p className="request-muted">
                        Targets include time waiting for approval. Escalation sends an alert to the
                        selected contact and grants ticket view access; it does not change
                        assignment.
                    </p>
                </div>
            )}
        </section>
    );
}
