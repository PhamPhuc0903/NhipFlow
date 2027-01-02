import { useLocale } from "../../i18n/LocaleContext";
import { ArrowDownOutlined, ArrowUpOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Modal } from "antd";
import { useState } from "react";
import { defaultDashboardLayout, type DashboardLayout, type DashboardWidget } from "@ticket/shared";
import { request, ticketError } from "../tickets/TicketApi";

const widgetNames: Record<DashboardWidget, string> = {
    progress: "Ticket progress",
    upcoming: "Upcoming deadlines",
    assigned: "Assigned to me",
    spaces: "Your spaces",
    priority: "Priority breakdown",
    overdue: "Overdue tickets",
    planning: "Planning health",
};

export function DashboardLayoutEditor({
    layout,
    onClose,
    onSave,
}: {
    layout: DashboardLayout;
    onClose: () => void;
    onSave: (layout: DashboardLayout) => void;
}) {
    const { t: tr } = useLocale();
    const [draft, setDraft] = useState(layout);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const visible = draft.order.length - draft.hidden.length;
    function move(index: number, delta: number) {
        setDraft((prev) => {
            const order = [...prev.order];
            [order[index], order[index + delta]] = [order[index + delta], order[index]];
            return { ...prev, order };
        });
    }
    async function save() {
        setSaving(true);
        setError("");
        try {
            const { data } = await request<{ data: DashboardLayout }>(
                "/experience/dashboard",
                "PUT",
                draft,
            );
            onSave(data);
            onClose();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setSaving(false);
        }
    }
    return (
        <Modal
            open
            title={tr("Customize dashboard")}
            onCancel={() => {
                if (!saving) onClose();
            }}
            onOk={save}
            confirmLoading={saving}
            okText={tr("Save layout")}
        >
            <p className="dashboard-editor-note">
                {tr(
                    "Choose which cards to show and their display order. Your layout follows your account on other devices.",
                )}
            </p>
            {error && <Alert type="error" title={error} />}
            <div className="dashboard-editor">
                {draft.order.map((widget, i) => {
                    const checked = !draft.hidden.includes(widget);
                    return (
                        <div className="dashboard-editor-row" key={widget}>
                            <Checkbox
                                checked={checked}
                                disabled={saving || (checked && visible === 1)}
                                onChange={(e) =>
                                    setDraft((prev) => ({
                                        ...prev,
                                        hidden: e.target.checked
                                            ? prev.hidden.filter((id) => id !== widget)
                                            : [...prev.hidden, widget],
                                    }))
                                }
                            >
                                {tr(widgetNames[widget])}
                            </Checkbox>
                            <Button
                                size="small"
                                type="text"
                                icon={<ArrowUpOutlined />}
                                aria-label={"Move " + widgetNames[widget] + " up"}
                                disabled={saving || i === 0}
                                onClick={() => move(i, -1)}
                            />
                            <Button
                                size="small"
                                type="text"
                                icon={<ArrowDownOutlined />}
                                aria-label={"Move " + widgetNames[widget] + " down"}
                                disabled={saving || i === draft.order.length - 1}
                                onClick={() => move(i, 1)}
                            />
                        </div>
                    );
                })}
            </div>
            <Button
                type="link"
                disabled={saving}
                onClick={() => setDraft(defaultDashboardLayout())}
            >
                {tr("Restore default layout")}
            </Button>
        </Modal>
    );
}
