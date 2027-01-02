import { useLocale } from "../../i18n/LocaleContext";
import { EllipsisOutlined } from "@ant-design/icons";
import { Button, Dropdown } from "antd";
import { NOTIFICATION_FOLDERS } from "@ticket/shared";
import { useNotificationFolder } from "./useNotificationFolder";

export default function NotificationMenu() {
    const { t: tr } = useLocale();
    const { active, select } = useNotificationFolder();
    return (
        <Dropdown
            placement="bottomRight"
            trigger={["click"]}
            menu={{
                selectable: true,
                selectedKeys: [active],
                items: NOTIFICATION_FOLDERS.map((name) => ({
                    key: name,
                    label: tr("View {name}", { name: tr(name) }),
                    onClick: () => select(name),
                })),
            }}
        >
            <Button
                type="text"
                aria-label={tr("More notification options")}
                icon={<EllipsisOutlined />}
                style={{ marginInlineStart: "auto", flexShrink: 0 }}
            />
        </Dropdown>
    );
}
