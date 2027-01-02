import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Checkbox, Form, Input, Modal, Space } from "antd";
import type { PersonalEvent, PersonalEventInput } from "@ticket/shared";
import { useState } from "react";
import { request, ticketError } from "../tickets/TicketApi";
export function PersonalEventModal({
    day,
    event,
    onClose,
    onSaved,
}: {
    day: string;
    event?: PersonalEvent;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<PersonalEventInput>();
    const allDay = Form.useWatch("allDay", form);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(""),
        [modal, holder] = Modal.useModal();
    const initial: PersonalEventInput = event ?? {
        title: "",
        description: "",
        location: "",
        startDate: day,
        endDate: day,
        allDay: true,
        startTime: "09:00",
        endTime: "10:00",
    };
    const save = async (values: PersonalEventInput) => {
        setBusy(true);
        setError("");
        try {
            await request("/events" + (event ? "/" + event.id : ""), event ? "PATCH" : "POST", {
                ...initial,
                ...values,
            });
            onSaved();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal
            open
            title={event ? tr("Event details") : tr("New event")}
            onCancel={onClose}
            confirmLoading={busy}
            onOk={() => form.submit()}
            okText={tr("Save event")}
            footer={(_, buttons) => (
                <Space>
                    {event && (
                        <Button
                            danger
                            disabled={busy}
                            onClick={() =>
                                modal.confirm({
                                    title: tr("Delete event?"),
                                    content: event.title,
                                    okButtonProps: { danger: true },
                                    onOk: async () => {
                                        try {
                                            await request("/events/" + event.id, "DELETE");
                                            onSaved();
                                        } catch (e) {
                                            setError(ticketError(e));
                                        }
                                    },
                                })
                            }
                        >
                            {tr("Delete event")}
                        </Button>
                    )}
                    <buttons.CancelBtn />
                    <buttons.OkBtn />
                </Space>
            )}
        >
            {holder}
            {error && <Alert type="error" title={error} showIcon />}
            <Form form={form} layout="vertical" initialValues={initial} onFinish={save}>
                <Form.Item
                    label={tr("Event title")}
                    name="title"
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={1000} />
                </Form.Item>
                <Form.Item label={tr("Description")} name="description">
                    <Input.TextArea maxLength={10000} />
                </Form.Item>
                <Form.Item label={tr("Location")} name="location">
                    <Input maxLength={1000} />
                </Form.Item>
                <Form.Item name="allDay" valuePropName="checked">
                    <Checkbox>{tr("All day")}</Checkbox>
                </Form.Item>
                <div className="tm-stat-grid">
                    <Form.Item
                        label={tr("Start date")}
                        name="startDate"
                        rules={[{ required: true }]}
                    >
                        <Input type="date" />
                    </Form.Item>
                    <Form.Item label={tr("End date")} name="endDate" rules={[{ required: true }]}>
                        <Input type="date" />
                    </Form.Item>
                </div>
                {allDay === false && (
                    <div className="tm-stat-grid">
                        <Form.Item
                            label={tr("Start time")}
                            name="startTime"
                            rules={[{ required: true }]}
                        >
                            <Input type="time" />
                        </Form.Item>
                        <Form.Item
                            label={tr("End time")}
                            name="endTime"
                            rules={[{ required: true }]}
                        >
                            <Input type="time" />
                        </Form.Item>
                    </div>
                )}
            </Form>
        </Modal>
    );
}
