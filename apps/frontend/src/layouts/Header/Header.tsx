import { useEffect, useRef, useState } from "react";
import { CommandPalette } from "../../features/commands/CommandPalette";
import { LiveStatus } from "../../features/realtime/LiveConnection";
import { Avatar, Button, Dropdown, Input, Modal, Tooltip } from "antd";
import "./Header.css";
import {
    BellOutlined,
    PlusOutlined,
    QuestionCircleOutlined,
    DownOutlined,
    LogoutOutlined,
    MenuOutlined,
    MoonOutlined,
    SunOutlined,
    SearchOutlined,
    SettingOutlined,
    UserOutlined,
} from "@ant-design/icons";

import { QuickCreate } from "../../features/personal/QuickCreate";
import { TimerHeaderButton } from "../../features/personal/TimerControls";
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

    const [createOpen, setCreateOpen] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const leader = useRef(0);
    useEffect(() => {
        function shortcut(event: KeyboardEvent) {
            if (event.defaultPrevented || event.repeat || event.isComposing) return;
            const key = event.key.toLowerCase();
            // The command palette was already global, including while focused on search.
            if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "k") {
                if (createOpen || helpOpen) return;
                event.preventDefault();
                setPaletteOpen((open) => !open);
                return;
            }
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (
                target?.closest("input,textarea,select,[contenteditable],[role=combobox]") ||
                document.querySelector('[role="dialog"][aria-modal="true"]')
            ) {
                leader.current = 0;
                return;
            }
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (key === "g") {
                leader.current = performance.now();
                return;
            }
            if (leader.current && performance.now() - leader.current < 1200) {
                const path: { [key: string]: string } = {
                    m: "/my-work",
                    i: "/notifications",
                    c: "/chat",
                    t: "/tasks",
                };
                leader.current = 0;
                if (path[key]) {
                    event.preventDefault();
                    navigate(path[key]);
                    return;
                }
            }
            leader.current = 0;
            if (key === "c") {
                event.preventDefault();
                setCreateOpen(true);
            }
            if (event.key === "?") {
                event.preventDefault();
                setHelpOpen(true);
            }
        }
        window.addEventListener("keydown", shortcut);
        return () => window.removeEventListener("keydown", shortcut);
    }, [navigate, createOpen, helpOpen]);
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
            {createOpen && <QuickCreate onClose={() => setCreateOpen(false)} />}
            <Modal
                title="Keyboard shortcuts"
                open={helpOpen}
                footer={<Button onClick={() => setHelpOpen(false)}>Close</Button>}
                onCancel={() => setHelpOpen(false)}
            >
                <dl className="header-shortcuts">
                    <dt>Workspace search</dt>
                    <dd>
                        <kbd>Ctrl / ⌘</kbd> + <kbd>K</kbd>
                    </dd>
                    <dt>Create ticket</dt>
                    <dd>
                        <kbd>C</kbd>
                    </dd>
                    <dt>My Work</dt>
                    <dd>
                        <kbd>G</kbd> then <kbd>M</kbd>
                    </dd>
                    <dt>Inbox</dt>
                    <dd>
                        <kbd>G</kbd> then <kbd>I</kbd>
                    </dd>
                    <dt>Space chat</dt>
                    <dd>
                        <kbd>G</kbd> then <kbd>C</kbd>
                    </dd>
                    <dt>Tasks</dt>
                    <dd>
                        <kbd>G</kbd> then <kbd>T</kbd>
                    </dd>
                    <dt>Shortcut help</dt>
                    <dd>
                        <kbd>?</kbd>
                    </dd>
                </dl>
                <p className="personal-muted">
                    Single-key shortcuts are disabled while typing or when a dialog is open.
                </p>
            </Modal>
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
                <Tooltip title="Create ticket (C)">
                    <Button
                        className="header-create-button"
                        type="primary"
                        icon={<PlusOutlined />}
                        aria-label="Quick create ticket"
                        onClick={() => setCreateOpen(true)}
                    />
                </Tooltip>
                <TimerHeaderButton />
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
                            {
                                key: "shortcuts",
                                label: "Keyboard shortcuts",
                                icon: <QuestionCircleOutlined />,
                            },
                            { key: "logout", label: "Log out", icon: <LogoutOutlined /> },
                        ],
                        onClick: ({ key }) => {
                            if (key === "admin") navigate("/spaces");
                            if (key === "settings") navigate("/profile");
                            if (key === "appearance") setAppearance(dark ? "light" : "dark");
                            if (key === "shortcuts") setHelpOpen(true);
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
