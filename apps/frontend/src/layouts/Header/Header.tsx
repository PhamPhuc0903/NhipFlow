import { useEffect, useState } from "react";
import { CommandPalette } from "../../features/commands/CommandPalette";
import { LiveStatus } from "../../features/realtime/LiveConnection";
import { Avatar, Button, Dropdown, Input, Modal } from "antd";
import "./Header.css";
import {
    BellOutlined,
    DownOutlined,
    LogoutOutlined,
    MenuOutlined,
    MoonOutlined,
    SunOutlined,
    SearchOutlined,
    SettingOutlined,
    UserOutlined,
} from "@ant-design/icons";

import { useAppearance } from "../../contexts/AppearanceContext";
import { useAuth } from "../../features/auth/AuthContext";
import { errorMessage } from "../../features/auth/AuthApi";
import { useLocation, useNavigate } from "react-router-dom";

type HeaderProps = {
    avatarUrl?: string | null;
    onMenuClick?: () => void;
    search?: { query: string; onChange: (query: string) => void };
};

export function Header({ avatarUrl, onMenuClick, search }: HeaderProps) {
    const { account, logout } = useAuth();
    const { dark, setAppearance } = useAppearance();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [modal, contextHolder] = Modal.useModal();
    const [paletteOpen, setPaletteOpen] = useState(false);
    useEffect(() => {
        function shortcut(event: KeyboardEvent) {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setPaletteOpen((open) => !open);
            }
        }
        window.addEventListener("keydown", shortcut);
        return () => window.removeEventListener("keydown", shortcut);
    }, []);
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
            <div className="header__context">
                {pathname.startsWith("/spaces/") ? "Spaces" : "Workspace"}
            </div>
            {search ? (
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
            ) : (
                <div className="header__item">
                    <button
                        type="button"
                        className="header__command"
                        onClick={() => setPaletteOpen(true)}
                        aria-label="Search workspace (Ctrl K)"
                    >
                        <SearchOutlined />
                        <span>Search workspace...</span>
                        <kbd>Ctrl K</kbd>
                    </button>
                </div>
            )}

            {contextHolder}
            {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
            <div className="header__avatar">
                {search && (
                    <Button
                        type="text"
                        icon={<SearchOutlined />}
                        aria-label="Search workspace (Ctrl K)"
                        onClick={() => setPaletteOpen(true)}
                    />
                )}
                <LiveStatus />
                <Button
                    type="text"
                    icon={<BellOutlined />}
                    aria-label="Open notifications"
                    title="Notifications"
                    onClick={() => navigate("/notifications")}
                />
                <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    menu={{
                        items: [
                            { key: "admin", label: "Manage Spaces" },
                            { type: "divider" },
                            {
                                key: "settings",
                                label: "Account settings",
                                icon: <SettingOutlined />,
                            },
                            {
                                key: "appearance",
                                label: dark ? "Switch to light mode" : "Switch to dark mode",
                                icon: dark ? <SunOutlined /> : <MoonOutlined />,
                            },
                            { key: "logout", label: "Log out", icon: <LogoutOutlined /> },
                        ],
                        onClick: ({ key }) => {
                            if (key === "admin") navigate("/spaces");
                            if (key === "settings") navigate("/profile");
                            if (key === "appearance") setAppearance(dark ? "light" : "dark");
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
                            icon={account?.fullName ? undefined : <UserOutlined />}
                            className="account-avatar"
                        >
                            {account?.fullName
                                ?.split(" ")
                                .filter(Boolean)
                                .slice(0, 2)
                                .map((word) => word[0].toUpperCase())
                                .join("")}
                        </Avatar>
                        <span className="header__account-name">{account?.fullName}</span>
                        <DownOutlined className="header__account-arrow" />
                    </button>
                </Dropdown>
            </div>
        </header>
    );
}
