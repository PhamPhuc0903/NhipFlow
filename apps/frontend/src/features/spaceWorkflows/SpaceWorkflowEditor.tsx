import { useLocale } from "../../i18n/LocaleContext";
import {
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    PlusOutlined,
    SettingOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Checkbox,
    Input,
    InputNumber,
    Modal,
    Select,
    Spin,
    Switch,
    Tag,
    Typography,
} from "antd";
import { useEffect, useState } from "react";
import { DEFAULT_SPACE_WORKFLOW, type SpaceWorkflow, type WorkflowStage } from "@ticket/shared";
import { ticketError } from "../tickets/TicketApi";
import { spaceWorkflowApi } from "./SpaceWorkflowApi";
import { refreshLive } from "../realtime/LiveStore";
import "./SpaceWorkflow.css";

const categories = DEFAULT_SPACE_WORKFLOW.stages.map((s) => ({
    value: s.category,
    label: s.label,
}));
export function SpaceWorkflowButton({ space, name }: { space: string; name: string }) {
    const { t: tr } = useLocale();
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button
                icon={<SettingOutlined />}
                aria-label={tr("Configure workflow")}
                onClick={() => setOpen(true)}
            >
                {tr("Configure workflow")}
            </Button>
            {open && <Editor space={space} name={name} close={() => setOpen(false)} />}
        </>
    );
}
function Editor({ space, name, close }: { space: string; name: string; close: () => void }) {
    const { t: tr } = useLocale();
    const [original, setOriginal] = useState<SpaceWorkflow | null>(null);
    const [draft, setDraft] = useState<SpaceWorkflow | null>(null);
    const [reload, setReload] = useState(0);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        const ctl = new AbortController();
        spaceWorkflowApi
            .get(space, ctl.signal)
            .then((data) => {
                if (!ctl.signal.aborted) {
                    setOriginal(data);
                    setDraft(data);
                    setError("");
                }
            })
            .catch((e) => {
                if (!ctl.signal.aborted) setError(ticketError(e));
            });
        return () => ctl.abort();
    }, [space, reload]);
    const dirty = JSON.stringify(original) !== JSON.stringify(draft);
    function patchStage(id: string, patch: Partial<WorkflowStage>) {
        setDraft(
            (d) =>
                d && { ...d, stages: d.stages.map((s) => (s.id === id ? { ...s, ...patch } : s)) },
        );
    }
    function move(index: number, offset: number) {
        setDraft((d) => {
            if (!d) return d;
            const stages = [...d.stages],
                to = index + offset;
            if (to < 0 || to >= stages.length) return d;
            [stages[index], stages[to]] = [stages[to], stages[index]];
            return { ...d, stages };
        });
    }
    function remove(id: string) {
        setDraft(
            (d) =>
                d && {
                    ...d,
                    stages: d.stages.filter((s) => s.id !== id),
                    transitions: d.transitions?.filter((e) => e.from !== id && e.to !== id) ?? null,
                },
        );
    }
    function add() {
        setDraft((d) => {
            if (!d || d.stages.length >= 20) return d;
            const id = crypto.randomUUID();
            const stage: WorkflowStage = {
                id,
                label: "",
                color: "#64748b",
                category: "in progress",
                wipLimit: null,
                requireAssignee: false,
                requireChecklist: false,
            };
            const stages = [...d.stages];
            const index = stages.findIndex((s) => s.category === "completed");
            stages.splice(index < 0 ? stages.length : index, 0, stage);
            return { ...d, stages };
        });
    }
    async function save() {
        if (!draft || saving) return;
        setSaving(true);
        setError("");
        try {
            await spaceWorkflowApi.save(space, draft);
            refreshLive();
            close();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setSaving(false);
        }
    }
    return (
        <Modal
            open
            title={"Workflow · " + name}
            width={820}
            centered
            styles={{
                body: {
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    maxHeight: "calc(100dvh - 170px)",
                    overflow: "hidden",
                },
            }}
            onCancel={() => {
                if (!saving) close();
            }}
            okText={tr("Publish workflow")}
            onOk={() => void save()}
            confirmLoading={saving}
            okButtonProps={{
                disabled: !draft || !dirty || draft.stages.some((s) => !s.label.trim()),
            }}
            cancelButtonProps={{ disabled: saving }}
            destroyOnHidden
        >
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button
                            disabled={saving}
                            size="small"
                            onClick={() => {
                                setDraft(null);
                                setOriginal(null);
                                setReload((n) => n + 1);
                            }}
                        >
                            {tr("Reload")}
                        </Button>
                    }
                />
            )}
            {!draft ? (
                !error && <Spin />
            ) : (
                <div className="space-workflow-editor">
                    <Typography.Paragraph type="secondary">
                        Set the columns for this Space. Categories preserve compatibility with
                        reports, sprints and existing integrations. Limits are visual warnings, not
                        blockers.
                    </Typography.Paragraph>
                    <div className="space-workflow-heading">
                        <Typography.Text strong>{tr("Stages")}</Typography.Text>
                        <Tag>{draft.stages.length}/20</Tag>
                        <Button
                            icon={<PlusOutlined />}
                            onClick={add}
                            disabled={saving || draft.stages.length >= 20}
                        >
                            {tr("Add stage")}
                        </Button>
                    </div>
                    {draft.stages.map((stage, index) => (
                        <div key={stage.id} className="space-workflow-row">
                            <div className="space-workflow-row-main">
                                <input
                                    type="color"
                                    aria-label={"Color for stage " + (index + 1)}
                                    value={stage.color}
                                    onChange={(e) =>
                                        patchStage(stage.id, { color: e.target.value })
                                    }
                                    disabled={saving}
                                />
                                <Input
                                    aria-label={"Stage " + (index + 1) + " name"}
                                    placeholder={tr("Stage name")}
                                    value={stage.label}
                                    maxLength={50}
                                    onChange={(e) =>
                                        patchStage(stage.id, { label: e.target.value })
                                    }
                                    disabled={saving}
                                />
                                <Select
                                    aria-label={"Stage " + (index + 1) + " category"}
                                    options={categories}
                                    value={stage.category}
                                    disabled={
                                        saving || original?.stages.some((s) => s.id === stage.id)
                                    }
                                    onChange={(category) => patchStage(stage.id, { category })}
                                />
                                <InputNumber
                                    aria-label={"WIP limit for stage " + (index + 1)}
                                    placeholder={tr("No limit")}
                                    min={1}
                                    max={999}
                                    precision={0}
                                    value={stage.wipLimit}
                                    onChange={(wipLimit) => patchStage(stage.id, { wipLimit })}
                                    disabled={saving}
                                />
                                <div className="space-workflow-row-actions">
                                    <Button
                                        type="text"
                                        aria-label={"Move stage " + (index + 1) + " up"}
                                        icon={<ArrowUpOutlined />}
                                        disabled={saving || index === 0}
                                        onClick={() => move(index, -1)}
                                    />
                                    <Button
                                        type="text"
                                        aria-label={"Move stage " + (index + 1) + " down"}
                                        icon={<ArrowDownOutlined />}
                                        disabled={saving || index === draft.stages.length - 1}
                                        onClick={() => move(index, 1)}
                                    />
                                    <Button
                                        danger
                                        type="text"
                                        aria-label={"Remove stage " + (index + 1)}
                                        icon={<DeleteOutlined />}
                                        disabled={saving || draft.stages.length <= 2}
                                        onClick={() => remove(stage.id)}
                                    />
                                </div>
                            </div>
                            <div className="space-workflow-requirements">
                                <Checkbox
                                    checked={stage.requireAssignee}
                                    disabled={saving}
                                    onChange={(e) =>
                                        patchStage(stage.id, { requireAssignee: e.target.checked })
                                    }
                                >
                                    {tr("Require assignee")}
                                </Checkbox>
                                <Checkbox
                                    checked={stage.requireChecklist}
                                    disabled={saving}
                                    onChange={(e) =>
                                        patchStage(stage.id, { requireChecklist: e.target.checked })
                                    }
                                >
                                    {tr("Require completed checklist")}
                                </Checkbox>
                            </div>
                            {draft.transitions !== null && (
                                <div className="space-workflow-transition">
                                    <Typography.Text type="secondary">
                                        {tr("Allowed destinations")}
                                    </Typography.Text>
                                    <Select
                                        mode="multiple"
                                        aria-label={
                                            "Allowed destinations from " +
                                            (stage.label || "stage " + (index + 1))
                                        }
                                        placeholder={tr("No outgoing transitions")}
                                        value={draft.transitions
                                            .filter((e) => e.from === stage.id)
                                            .map((e) => e.to)}
                                        disabled={saving}
                                        options={draft.stages
                                            .filter((s) => s.id !== stage.id)
                                            .map((s) => ({
                                                value: s.id,
                                                label: s.label || tr("Untitled stage"),
                                            }))}
                                        onChange={(ids: string[]) =>
                                            setDraft(
                                                (d) =>
                                                    d && {
                                                        ...d,
                                                        transitions: [
                                                            ...(d.transitions ?? []).filter(
                                                                (e) => e.from !== stage.id,
                                                            ),
                                                            ...ids.map((to) => ({
                                                                from: stage.id,
                                                                to,
                                                            })),
                                                        ],
                                                    },
                                            )
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    ))}
                    <div className="space-workflow-restrict">
                        <div>
                            <Typography.Text strong>{tr("Restrict transitions")}</Typography.Text>
                            <Typography.Paragraph type="secondary">
                                When enabled, new tickets start in an Open stage and may move only
                                to selected destinations. Every active stage must have a path to
                                Completed.
                            </Typography.Paragraph>
                        </div>
                        <Switch
                            aria-label={tr("Restrict transitions")}
                            checked={draft.transitions !== null}
                            disabled={saving}
                            onChange={(checked) =>
                                setDraft(
                                    (d) =>
                                        d && {
                                            ...d,
                                            transitions: checked
                                                ? d.stages.slice(0, -1).map((s, i) => ({
                                                      from: s.id,
                                                      to: d.stages[i + 1].id,
                                                  }))
                                                : null,
                                        },
                                )
                            }
                        />
                    </div>
                    <Alert
                        type="info"
                        title="Publishing affects future moves. Stages that still contain tickets (including items in trash) cannot be removed."
                        showIcon
                    />
                </div>
            )}
        </Modal>
    );
}
