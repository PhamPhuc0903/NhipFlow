import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Input, InputNumber, Select, Space } from "antd";
import type { CustomField, FieldValue } from "@ticket/shared";
import { useEffect, useState } from "react";
import { useLiveRevision } from "../realtime/LiveStore";
import { request, ticketError } from "../tickets/TicketApi";
import { fieldApi } from "./FieldApi";
import "./CustomFieldFilter.css";

type Op = "equals" | "contains" | "empty" | "set";
export type MatchResult = { space: string; ids: string[] };
export function CustomFieldFilter({
    space,
    onMatches,
}: {
    space: string;
    onMatches: (result: MatchResult | null) => void;
}) {
    const { t: tr } = useLocale();
    const [fields, setFields] = useState<CustomField[]>([]),
        [id, setId] = useState<string>(),
        [op, setOp] = useState<Op>("equals"),
        [value, setValue] = useState<FieldValue>(null),
        [applied, setApplied] = useState<{ field: string; op: Op; value: FieldValue } | null>(null),
        [error, setError] = useState(""),
        [busy, setBusy] = useState(false);
    const live = useLiveRevision(),
        field = fields.find((f) => f.id === id),
        valid =
            !!field &&
            (op === "empty" ||
                op === "set" ||
                (value !== null &&
                    (op !== "contains" || (typeof value === "string" && !!value.trim()))));
    useEffect(() => {
        const c = new AbortController();
        fieldApi
            .definitions(space, c.signal)
            .then((r) => {
                if (!c.signal.aborted) setFields(r);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, live]);
    useEffect(() => {
        if (!applied) return;
        const c = new AbortController();
        const q = new URLSearchParams({
            field: applied.field,
            op: applied.op,
            ...(applied.op === "equals" || applied.op === "contains"
                ? { value: JSON.stringify(applied.value) }
                : {}),
        });
        request<{ data: string[] }>(
            "/fields/spaces/" + space + "/match?" + q,
            "GET",
            undefined,
            c.signal,
        )
            .then((r) => {
                if (!c.signal.aborted) {
                    onMatches({ space, ids: r.data });
                    setError("");
                    setBusy(false);
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setError(ticketError(e));
                    onMatches({ space, ids: [] });
                    setBusy(false);
                }
            });
        return () => c.abort();
    }, [space, applied, live, onMatches]);
    function reset() {
        setApplied(null);
        setId(undefined);
        setValue(null);
        setOp("equals");
        onMatches(null);
        setError("");
        setBusy(false);
    }
    return (
        <div className="custom-filter">
            <div className="custom-filter-controls">
                <strong>{tr("Custom field")}</strong>
                <Select
                    aria-label={tr("Filter custom field")}
                    placeholder={fields.length ? tr("Choose field") : tr("No custom fields")}
                    value={id}
                    options={fields.map((f) => ({ label: f.name, value: f.id }))}
                    onChange={(v) => {
                        setId(v);
                        setOp("equals");
                        setValue(null);
                    }}
                />
                {field && (
                    <>
                        <Select
                            aria-label={tr("Custom field operator")}
                            value={op}
                            options={[
                                { value: "equals", label: tr("Equals") },
                                ...(field.type === "text"
                                    ? [{ value: "contains", label: tr("Contains") }]
                                    : []),
                                { value: "empty", label: tr("Is unset") },
                                { value: "set", label: tr("Is set") },
                            ]}
                            onChange={(v) => setOp(v)}
                        />
                        {(op === "equals" || op === "contains") &&
                            (field.type === "number" ? (
                                <InputNumber
                                    aria-label={tr("Custom filter value")}
                                    value={typeof value === "number" ? value : null}
                                    min={-1e12}
                                    max={1e12}
                                    onChange={setValue}
                                />
                            ) : field.type === "checkbox" ? (
                                <Select
                                    aria-label={tr("Custom filter value")}
                                    placeholder={tr("Yes or No")}
                                    value={typeof value === "boolean" ? String(value) : undefined}
                                    options={[
                                        { value: "true", label: tr("Yes") },
                                        { value: "false", label: tr("No") },
                                    ]}
                                    onChange={(v) => setValue(v === "true")}
                                />
                            ) : field.type === "select" ? (
                                <Select
                                    aria-label={tr("Custom filter value")}
                                    placeholder={tr("Choose option")}
                                    value={typeof value === "string" ? value : undefined}
                                    options={field.options.map((o) => ({ value: o, label: o }))}
                                    onChange={setValue}
                                />
                            ) : (
                                <Input
                                    aria-label={tr("Custom filter value")}
                                    type={field.type === "date" ? "date" : "text"}
                                    placeholder={tr("Value")}
                                    maxLength={2000}
                                    value={typeof value === "string" ? value : ""}
                                    onChange={(e) => setValue(e.target.value || null)}
                                />
                            ))}
                    </>
                )}
                <Space size={6}>
                    <Button
                        disabled={!valid}
                        loading={busy}
                        onClick={() => {
                            if (id && valid) {
                                setBusy(true);
                                onMatches({ space, ids: [] });
                                setApplied({ field: id, op, value });
                            }
                        }}
                    >
                        {tr("Apply field filter")}
                    </Button>
                    <Button type="text" disabled={!applied && !id} onClick={reset}>
                        {tr("Clear")}
                    </Button>
                </Space>
                {applied && (
                    <span className="custom-filter-active">{tr("Field filter active")}</span>
                )}
            </div>
            {error && <Alert type="error" showIcon title={error} />}
        </div>
    );
}
