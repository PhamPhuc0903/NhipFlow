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
            title={event ? "Event details" : "New event"}
            onCancel={onClose}
            confirmLoading={busy}
            onOk={() => form.submit()}
            okText="Save event"
            footer={(_, buttons) => (
                <Space>
                    {event && (
                        <Button
                            danger
                            disabled={busy}
                            onClick={() =>
                                modal.confirm({
                                    title: "Delete event?",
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
                            Delete event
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
                    label="Event title"
                    name="title"
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={1000} />
                </Form.Item>
                <Form.Item label="Description" name="description">
                    <Input.TextArea maxLength={10000} />
                </Form.Item>
                <Form.Item label="Location" name="location">
                    <Input maxLength={1000} />
                </Form.Item>
                <Form.Item name="allDay" valuePropName="checked">
                    <Checkbox>All day</Checkbox>
                </Form.Item>
                <div className="tm-stat-grid">
                    <Form.Item label="Start date" name="startDate" rules={[{ required: true }]}>
                        <Input type="date" />
                    </Form.Item>
                    <Form.Item label="End date" name="endDate" rules={[{ required: true }]}>
                        <Input type="date" />
                    </Form.Item>
                </div>
                {allDay === false && (
                    <div className="tm-stat-grid">
                        <Form.Item label="Start time" name="startTime" rules={[{ required: true }]}>
                            <Input type="time" />
                        </Form.Item>
                        <Form.Item label="End time" name="endTime" rules={[{ required: true }]}>
                            <Input type="time" />
                        </Form.Item>
                    </div>
                )}
            </Form>
        </Modal>
    );
}
