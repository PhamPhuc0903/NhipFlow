import { useRef, useState } from "react";
import { Input } from "antd";

type Props = {
    value: string;
    label: string;
    disabled?: boolean;
    multiline?: boolean;
    maxLength?: number;
    className?: string;
    placeholder?: string;
    onCommit: (value: string) => Promise<boolean>;
};

export function InlineTicketField({
    value,
    label,
    disabled,
    multiline,
    maxLength,
    className,
    placeholder,
    onCommit,
}: Props) {
    const [draft, setDraft] = useState(value);
    const [saving, setSaving] = useState(false);
    const cancelled = useRef(false);
    async function commit() {
        if (cancelled.current) {
            cancelled.current = false;
            setDraft(value);
            return;
        }
        if (draft === value) return;
        setSaving(true);
        try {
            if (!(await onCommit(draft))) setDraft(value);
        } finally {
            setSaving(false);
        }
    }
    const inputProps = {
        value: draft,
        "aria-label": label,
        placeholder,
        maxLength,
        disabled: Boolean(disabled || saving),
        className: "detail-inline " + (className ?? ""),
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            setDraft(event.target.value),
        onBlur: () => void commit(),
        onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            if (event.key === "Escape") {
                event.preventDefault();
                cancelled.current = true;
                event.currentTarget.blur();
            } else if (event.key === "Enter" && !multiline && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.blur();
            }
        },
    };
    return multiline ? <Input.TextArea {...inputProps} rows={12} /> : <Input {...inputProps} />;
}
