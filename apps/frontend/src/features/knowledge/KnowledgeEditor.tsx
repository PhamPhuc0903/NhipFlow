import { useLocale } from "../../i18n/LocaleContext";
import { useState } from "react";
import { Alert, Form, Input, Modal, Select, Typography } from "antd";
import type { KnowledgeFields, KnowledgeAction } from "@ticket/shared";
import { kindChoices } from "./KnowledgeLabels";
import { ticketError } from "../tickets/TicketApi";

export function KnowledgeEditor({
    record,
    save,
    close,
}: {
    record?: KnowledgeFields;
    save: (f: KnowledgeFields) => Promise<void>;
    close: () => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<KnowledgeFields>();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    async function submit(f: KnowledgeFields) {
        setBusy(true);
        setError("");
        try {
            await save(f);
            close();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            width={760}
            title={record ? tr("Edit draft") : tr("New knowledge article")}
            onCancel={() => {
                if (!busy) close();
            }}
            onOk={() => form.submit()}
            okText={tr("Save draft")}
            confirmLoading={busy}
            maskClosable={!busy}
        >
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                layout="vertical"
                className="inv-form"
                form={form}
                initialValues={
                    record ?? {
                        title: "",
                        category: "",
                        kind: "guide",
                        summary: "",
                        body: "",
                        tags: [],
                        reviewDate: null,
                    }
                }
                onFinish={submit}
                disabled={busy}
            >
                <Form.Item
                    name="title"
                    label={tr("Article title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={160} placeholder="e.g. Restore the production database" />
                </Form.Item>
                <div className="inv-grid">
                    <Form.Item
                        name="category"
                        label={tr("Category")}
                        rules={[{ required: true, whitespace: true }]}
                    >
                        <Input maxLength={80} placeholder="Operations, Engineering, HR..." />
                    </Form.Item>
                    <Form.Item name="kind" label={tr("Article type")} rules={[{ required: true }]}>
                        <Select options={kindChoices} />
                    </Form.Item>
                    <Form.Item name="tags" label={tr("Tags")}>
                        <Select
                            mode="tags"
                            maxCount={10}
                            tokenSeparators={[","]}
                            placeholder={tr("Type a tag, then Enter")}
                            options={[]}
                        />
                    </Form.Item>
                    <Form.Item name="reviewDate" label={tr("Next review date")}>
                        <Input type="date" min="2000-01-01" max="2100-12-31" />
                    </Form.Item>
                </div>
                <Form.Item name="summary" label={tr("Summary")}>
                    <Input.TextArea
                        rows={2}
                        maxLength={500}
                        showCount
                        placeholder="A short description for readers"
                    />
                </Form.Item>
                <Form.Item name="body" label={tr("Article content")}>
                    <Input.TextArea
                        rows={11}
                        maxLength={12000}
                        showCount
                        placeholder={tr("Describe the procedure, steps or answer in plain text.")}
                    />
                </Form.Item>
                <Typography.Text type="secondary">
                    Drafts are visible only to their author and Space admins. Summary and content
                    are required before submission. Do not include credentials or confidential
                    ticket data.
                </Typography.Text>
            </Form>
        </Modal>
    );
}
const actionMeta: Record<
    KnowledgeAction,
    { title: string; description: string; required?: boolean }
> = {
    submit: {
        title: "Submit for review",
        description:
            "Space admins can review and publish this draft. The draft will be locked until it is returned or withdrawn.",
    },
    withdraw: {
        title: "Withdraw review",
        description: "Return the submitted article to draft for editing.",
    },
    return: {
        title: "Return to author",
        description: "Request changes before publication.",
        required: true,
    },
    publish: {
        title: "Publish article",
        description:
            "Publish an immutable snapshot to active Space members. Existing readers will see this version. This does not publish to customers.",
    },
    revise: {
        title: "Start a new revision",
        description:
            "The current published version remains visible to readers while you edit the next draft.",
    },
    archive: {
        title: "Archive article",
        description:
            "Remove the article from internal search and saved views. Published history remains available to editors. Customer portal copies are not affected.",
        required: true,
    },
    restore: {
        title: "Restore as draft",
        description:
            "Restore the article for editing. It stays hidden from readers until approved and published again.",
    },
    restore_version: {
        title: "Restore version into draft",
        description:
            "Replace the working draft with a previous published version. The current published version is not changed.",
        required: true,
    },
};
export function ActionDialog({
    action,
    version,
    save,
    close,
}: {
    action: KnowledgeAction;
    version?: number;
    save: (reason: string) => Promise<void>;
    close: () => void;
}) {
    const { t: tr } = useLocale();
    const [reason, setReason] = useState(""),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const m = actionMeta[action];
    async function submit() {
        setBusy(true);
        setError("");
        try {
            await save(reason.trim());
            close();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={m.title + (version ? " · v" + version : "")}
            onCancel={() => {
                if (!busy) close();
            }}
            onOk={() => void submit()}
            confirmLoading={busy}
            okText={m.title}
            okButtonProps={{
                disabled: !!m.required && !reason.trim(),
                danger: action === "archive",
            }}
            maskClosable={!busy}
        >
            <div className="kb-action-dialog">
                <Typography.Paragraph>{m.description}</Typography.Paragraph>
                {error && <Alert type="error" showIcon message={error} />}
                <label htmlFor="kb-reason">
                    {tr("Reason")} {m.required ? tr("(required)") : tr("(optional)")}
                </label>
                <Input.TextArea
                    id="kb-reason"
                    rows={3}
                    maxLength={500}
                    showCount
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={busy}
                />
            </div>
        </Modal>
    );
}
