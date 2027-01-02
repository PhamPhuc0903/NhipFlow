import { useLocale } from "../../i18n/LocaleContext";
import { useRef, useState } from "react";
import { Input, Modal } from "antd";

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
    const { t: tr } = useLocale();
    const [draft, setDraft] = useState(value);
    const [source, setSource] = useState(value);
    const [focused, setFocused] = useState(false);
    const [modal, holder] = Modal.useModal();
    const [saving, setSaving] = useState(false);
    const cancelled = useRef(false);
    if (!focused && !saving && source !== value) {
        setSource(value);
        setDraft(value);
    }

    async function commit() {
        if (cancelled.current) {
            cancelled.current = false;
            setDraft(value);
            return;
        }
        if (draft === source) {
            setDraft(value);
            setSource(value);
            return;
        }
        setSaving(true);
        try {
            if (source !== value) {
                const overwrite = await modal.confirm({
                    title: tr("This field changed while you were editing"),
                    content: tr(
                        "Keep your draft and overwrite the current value? Cancel to use the latest saved value.",
                    ),
                    okText: tr("Save my draft"),
                    cancelText: tr("Use latest"),
                });
                if (!overwrite) {
                    setDraft(value);
                    setSource(value);
                    return;
                }
            }
            if (!(await onCommit(draft))) setDraft(value);
            else setSource(draft);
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
        onFocus: () => setFocused(true),
        onBlur: () => {
            setFocused(false);
            void commit();
        },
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
    return (
        <>
            {holder}
            {multiline ? <Input.TextArea {...inputProps} rows={12} /> : <Input {...inputProps} />}
        </>
    );
}
