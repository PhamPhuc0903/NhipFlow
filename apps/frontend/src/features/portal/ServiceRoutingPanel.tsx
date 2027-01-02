import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    InputNumber,
    Radio,
    Select,
    Skeleton,
    Space,
    Switch,
    Tag,
    Typography,
    message,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type {
    ServiceRoutingForm,
    ServiceRoutingRule,
    ServiceRoutingSettings,
} from "@ticket/shared";
import { operationsApi } from "./ServiceOperationsApi";
import { ticketError } from "../tickets/TicketApi";
import "./ServiceOperations.css";

function RoutingEditor({
    space,
    form,
    members,
    onSaved,
}: {
    space: string;
    form: ServiceRoutingForm;
    members: ServiceRoutingSettings["members"];
    onSaved: () => void;
}) {
    const { t: tr } = useLocale();
    const [rule, setRule] = useState<ServiceRoutingRule>(form),
        [saving, setSaving] = useState(false),
        [error, setError] = useState("");
    const options = members.filter((m) => !form.approverIds.includes(m.id));
    const stale = rule.candidateIds.filter((id) => !options.some((m) => m.id === id));
    const contact = members.find((m) => m.id === form.escalationContact);
    const canFollowup = form.hasSla && Boolean(contact);
    const change = (v: Partial<ServiceRoutingRule>) => setRule((r) => ({ ...r, ...v }));
    async function save() {
        setSaving(true);
        setError("");
        try {
            await operationsApi.save(space, {
                ...rule,
                candidateIds: rule.mode === "fixed" ? [] : rule.candidateIds,
            });
            message.success("Routing rule saved");
            onSaved();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setSaving(false);
        }
    }
    return (
        <Card
            size="small"
            title={form.name}
            extra={
                <Tag color={form.published && form.enabled ? "green" : "default"}>
                    {form.published && form.enabled
                        ? tr("Published")
                        : tr("Not accepting portal requests")}
                </Tag>
            }
        >
            <Form layout="vertical" className="ops-config" onFinish={() => void save()}>
                <Form.Item label={tr("Reviewer selection")}>
                    <Radio.Group
                        value={rule.mode}
                        onChange={(e) => change({ mode: e.target.value })}
                    >
                        <Space direction="vertical">
                            <Radio value="fixed">
                                {tr("Default reviewer ·")} {form.defaultReviewerName}
                            </Radio>
                            <Radio value="balanced">
                                {tr("Least active requests per reviewer")}
                            </Radio>
                        </Space>
                    </Radio.Group>
                </Form.Item>
                {rule.mode === "balanced" && (
                    <Form.Item
                        label={tr("Eligible reviewers")}
                        extra="Choose up to 20 members. Approvers and customers are not eligible. If none remain eligible, requests go to the default reviewer."
                    >
                        <Select
                            aria-label={tr("Eligible reviewers")}
                            mode="multiple"
                            maxCount={20}
                            value={rule.candidateIds}
                            onChange={(ids) => change({ candidateIds: ids })}
                            options={[
                                ...options.map((m) => ({ value: m.id, label: m.name })),
                                ...stale.map((id) => ({
                                    value: id,
                                    label: "Unavailable reviewer (" + id.slice(0, 8) + ")",
                                    disabled: true,
                                })),
                            ]}
                        />
                        {stale.length > 0 && (
                            <Alert
                                type="warning"
                                message={tr("Remove unavailable reviewers before saving.")}
                                action={
                                    <Button
                                        size="small"
                                        onClick={() =>
                                            change({
                                                candidateIds: rule.candidateIds.filter(
                                                    (id) => !stale.includes(id),
                                                ),
                                            })
                                        }
                                    >
                                        {tr("Remove")}
                                    </Button>
                                }
                            />
                        )}
                    </Form.Item>
                )}
                <div className="ops-config-separator" />
                <Form.Item
                    label={tr("Second-level escalation")}
                    extra="Send another in-app alert to the existing SLA escalation contact if a response or resolution remains overdue."
                >
                    <Space>
                        <Switch
                            aria-label={tr("Enable second-level escalation")}
                            checked={rule.followupMinutes !== null}
                            disabled={!canFollowup && rule.followupMinutes === null}
                            onChange={(v) => change({ followupMinutes: v ? 60 : null })}
                        />
                        <span>{contact?.name ?? tr("No active escalation contact")}</span>
                    </Space>
                </Form.Item>
                {!canFollowup && (
                    <Alert
                        type="info"
                        message={
                            <>
                                Set the SLA and escalation contact on the{" "}
                                <Link to={"/requests?space=" + space}>{tr("request form")}</Link>{" "}
                                first.
                            </>
                        }
                    />
                )}
                {rule.followupMinutes !== null && (
                    <Form.Item
                        label={tr("Delay after SLA deadline")}
                        extra="Elapsed minutes, including non-working hours (15–1440)."
                    >
                        <InputNumber
                            aria-label={tr("Follow-up delay in minutes")}
                            min={15}
                            max={1440}
                            precision={0}
                            value={rule.followupMinutes}
                            onChange={(v) => change({ followupMinutes: v ?? 15 })}
                            addonAfter="min"
                        />
                    </Form.Item>
                )}
                {error && <Alert showIcon type="error" message={error} />}
                <div className="ops-config-actions">
                    <Button
                        type="primary"
                        htmlType="submit"
                        loading={saving}
                        disabled={
                            (rule.mode === "balanced" &&
                                (!rule.candidateIds.length || !!stale.length)) ||
                            (rule.followupMinutes !== null && !canFollowup)
                        }
                    >
                        {tr("Save routing rule")}
                    </Button>
                    <Typography.Text type="secondary">
                        {tr("Revision")} {form.revision}
                    </Typography.Text>
                </div>
            </Form>
        </Card>
    );
}
export function ServiceRoutingPanel({ space }: { space: string }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<ServiceRoutingSettings | null>(null),
        [error, setError] = useState(""),
        [id, setId] = useState(""),
        [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        operationsApi
            .settings(space, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r);
                    setError("");
                    setId((i) =>
                        r.forms.some((f) => f.formId === i) ? i : (r.forms[0]?.formId ?? ""),
                    );
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setData(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space, tick]);
    const reload = () => {
        setData(null);
        setError("");
        setTick((t) => t + 1);
    };
    const form = data?.forms.find((f) => f.formId === id);
    return (
        <section className="ops-panel">
            <div className="ops-toolbar">
                <div>
                    <h2>{tr("Service routing")}</h2>
                    <Typography.Text type="secondary">
                        {tr("Configure intake and escalation per service.")}
                    </Typography.Text>
                </div>
                <Button icon={<ReloadOutlined />} onClick={reload}>
                    {tr("Reload")}
                </Button>
            </div>
            <Alert
                type="info"
                showIcon
                message="Rules apply only to new customer portal submissions. They never reassign existing tickets or grant additional workspace access."
            />
            {error ? (
                <Alert type="error" message={error} />
            ) : !data ? (
                <Skeleton active />
            ) : !form ? (
                <Empty description={tr("Create a request form first")} />
            ) : (
                <>
                    <Select
                        aria-label={tr("Select service for routing")}
                        value={id}
                        options={data.forms.map((f) => ({ value: f.formId, label: f.name }))}
                        onChange={setId}
                        style={{ maxWidth: 420, width: "100%" }}
                    />
                    <RoutingEditor
                        key={form.formId + ":" + form.revision}
                        space={space}
                        form={form}
                        members={data.members}
                        onSaved={reload}
                    />
                </>
            )}
        </section>
    );
}
