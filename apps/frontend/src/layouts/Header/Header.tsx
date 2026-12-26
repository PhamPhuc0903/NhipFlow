import { Avatar, Button, Dropdown, Input, Modal } from "antd";
import "./Header.css";
import {
    LogoutOutlined,
    MenuOutlined,
    SearchOutlined,
    SettingOutlined,
    UserOutlined,
} from "@ant-design/icons";

import { useAuth } from "../../features/auth/AuthContext";
import { errorMessage } from "../../features/auth/AuthApi";
import { useNavigate } from "react-router-dom";

type HeaderProps = {
    avatarUrl?: string | null;
    onMenuClick?: () => void;
    search?: { query: string; onChange: (query: string) => void };
};

export function Header({ avatarUrl, onMenuClick, search }: HeaderProps) {
    const { account, logout } = useAuth();
    const navigate = useNavigate();
    const [modal, contextHolder] = Modal.useModal();
    return (
        <header className="header">
            {onMenuClick && (
                <Button
                    className="header__menu"
                    icon={<MenuOutlined />}
                    onClick={onMenuClick}
                    aria-label="Open menu"
                />
            )}
            {search && (
                <div className="header__item">
                    <Input
                        className="header__search"
                        aria-label="Search schedule"
                        prefix={<SearchOutlined />}
                        placeholder="Search schedule..."
                        value={search.query}
                        allowClear
                        onChange={(event) => search.onChange(event.target.value)}
                    />
                </div>
            )}

            {contextHolder}
            <div className="header__avatar">
                <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    menu={{
                        items: [
                            { key: "admin", label: "Manage Spaces" },
                            { type: "divider" },
                            { key: "settings", label: "Setting", icon: <SettingOutlined /> },
                            { key: "logout", label: "Log out", icon: <LogoutOutlined /> },
                        ],
                        onClick: ({ key }) => {
                            if (key === "admin") navigate("/spaces");
                            if (key === "settings") navigate("/profile");
                            if (key === "logout")
                                modal.confirm({
                                    title: "Log out?",
                                    content: "You can sign in again at any time.",
                                    okText: "Log out",
                                    onOk: async () => {
                                        try {
                                            await logout();
                                            navigate("/login", { replace: true });
                                        } catch (error) {
                                            modal.error({ title: errorMessage(error) });
                                        }
                                    },
                                });
                        },
                    }}
                >
                    <button
                        className="header__avatar-button"
                        type="button"
                        aria-label="Account menu"
                        title={account?.fullName}
                    >
                        <Avatar
                            size={32}
                            src={account?.avatarUrl || avatarUrl || undefined}
                            icon={<UserOutlined />}
                        />
                    </button>
                </Dropdown>
            </div>
        </header>
    );
}
