import { GlobalOutlined } from "@ant-design/icons";
import { Select } from "antd";
import { useLocale } from "./LocaleContext";
import type { Language } from "./Locale";

export function LanguagePicker({ compact = false }: { compact?: boolean }) {
    const { language, setLanguage, t } = useLocale();
    return (
        <Select<Language>
            aria-label={t("Change language")}
            value={language}
            onChange={setLanguage}
            style={{ minWidth: compact ? 132 : 180 }}
            prefix={<GlobalOutlined />}
            options={[
                { value: "en", label: "English" },
                { value: "vi", label: "Tiếng Việt" },
            ]}
        />
    );
}
