import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Checkbox, Modal, Select, Space } from "antd";
import { useState } from "react";
import type {
    Ticket,
    UpdateTicketInput,
    BulkTicketResult,
    Status,
    Priority,
    WorkflowStage,
} from "@ticket/shared";
import { boardStatuses } from "../tickets/TicketStatuses";

const options = [
    {
        label: "Change status",
        options: boardStatuses.map((s) => ({ label: s.label, value: "status:" + s.value })),
    },
    {
        label: "Change priority",
        options: ["urgent", "high", "normal", "low"].map((p) => ({
            label: p[0].toUpperCase() + p.slice(1),
            value: "priority:" + p,
        })),
    },
];
export function BulkToolbar({
    tickets,
    selected,
    setSelected,
    busy,
    onApply,
    result,
    onClose,
    stages,
}: {
    tickets: Ticket[];
    stages?: WorkflowStage[];
    selected: string[];
    setSelected: (ids: string[]) => void;
    busy: boolean;
    onApply: (ids: string[], patch: UpdateTicketInput) => Promise<void>;
    result: BulkTicketResult | null;
    onClose: () => void;
}) {
    const { t: tr } = useLocale();
    const [action, setAction] = useState<string>();
    const [open, setOpen] = useState(false);
    const editable = tickets.filter((t) => t.canMove || t.canEdit);
    const current = editable.filter((t) => selected.includes(t.id));
    const [kind, value] = action?.split(":") ?? [];
    const eligible = current.filter((t) =>
        kind === "status" || kind === "stage" ? t.canMove : kind === "priority" ? t.canEdit : false,
    );
    const all = editable.length > 0 && current.length === Math.min(100, editable.length);
    return (
        <div className="bulk-toolbar">
            <div className="bulk-controls">
                <Checkbox
                    checked={all}
                    indeterminate={!all && current.length > 0}
                    disabled={busy || !editable.length}
                    onChange={(e) =>
                        setSelected(e.target.checked ? editable.slice(0, 100).map((t) => t.id) : [])
                    }
                >
                    {tr("Select")} {editable.length > 100 ? tr("first 100") : tr("all matching")}
                </Checkbox>
                <strong>
                    {current.length} {tr("selected")}
                </strong>
                <Select
                    aria-label={tr("Bulk action")}
                    placeholder={tr("Change status or priority")}
                    value={action}
                    onChange={setAction}
                    options={
                        stages
                            ? [
                                  {
                                      label: tr("Move to stage"),
                                      options: stages.map((s) => ({
                                          label: displayStage(s, tr),
                                          value: "stage:" + s.id,
                                      })),
                                  },
                                  {
                                      ...options[1],
                                      label: tr(options[1].label),
                                      options: options[1].options.map((o) => ({
                                          ...o,
                                          label: tr(o.label),
                                      })),
                                  },
                              ]
                            : options.map((group) => ({
                                  ...group,
                                  label: tr(group.label),
                                  options: group.options.map((o) => ({ ...o, label: tr(o.label) })),
                              }))
                    }
                    disabled={busy}
                />
                <Button
                    type="primary"
                    disabled={busy || !eligible.length}
                    onClick={() => setOpen(true)}
                >
                    {tr("Apply to")} {eligible.length}
                </Button>
                <Button disabled={busy} onClick={() => setSelected([])}>
                    {tr("Clear")}
                </Button>
                <Button type="text" disabled={busy} onClick={onClose}>
                    {tr("Done")}
                </Button>
            </div>
            {current.length > eligible.length && action && (
                <p className="saved-view-help">
                    {current.length - eligible.length}{" "}
                    {tr(
                        "selected ticket(s) will be skipped because you do not have permission for this action.",
                    )}
                </p>
            )}
            {result && (
                <Alert
                    type={result.failed.length ? "warning" : "success"}
                    showIcon
                    title={tr("{updated} updated · {failed} failed", {
                        updated: result.succeeded.length,
                        failed: result.failed.length,
                    })}
                    description={
                        result.failed.length ? (
                            <ul>
                                {result.failed.slice(0, 10).map((f) => (
                                    <li key={f.id}>
                                        {tickets.find((t) => t.id === f.id)?.title ?? f.id}:{" "}
                                        {f.message}
                                    </li>
                                ))}
                                {result.failed.length > 10 && (
                                    <li>
                                        {tr("And")} {result.failed.length - 10} {tr("more.")}
                                    </li>
                                )}
                            </ul>
                        ) : undefined
                    }
                />
            )}
            <Modal
                open={open}
                title={tr("Update {count} ticket(s)?", { count: eligible.length })}
                onCancel={() => {
                    if (!busy) setOpen(false);
                }}
                confirmLoading={busy}
                okText={tr("Apply changes")}
                okButtonProps={{ disabled: !eligible.length }}
                onOk={async () => {
                    if (!kind || !value || !eligible.length) return;
                    const patch: UpdateTicketInput =
                        kind === "status"
                            ? { status: value as Status }
                            : kind === "stage"
                              ? { stageId: value }
                              : { priority: value as Priority };
                    await onApply(
                        eligible.map((t) => t.id),
                        patch,
                    );
                    setOpen(false);
                }}
            >
                <Space direction="vertical">
                    <span>
                        {tr("Set")} {kind} {tr("to")}{" "}
                        <strong>
                            {kind === "stage" ? stages?.find((s) => s.id === value)?.label : value}
                        </strong>{" "}
                        {tr("for the selected tickets.")}
                    </span>
                    <span className="saved-view-help">
                        {tr(
                            "Each ticket is updated independently. Individual failures do not roll back successful updates.",
                        )}
                    </span>
                </Space>
            </Modal>
        </div>
    );
}
