import { useLocale } from "../../i18n/LocaleContext";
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
    CompressOutlined,
    ExpandOutlined,
    UserOutlined,
} from "@ant-design/icons";

import { QuickCreate } from "../../features/personal/QuickCreate";
import { TimerHeaderButton } from "../../features/personal/TimerControls";
import { useAppearance } from "../../contexts/AppearanceContext";
import { resolveShortcut } from "../../config/DisplayPreferences";
import { useAuth } from "../../features/auth/AuthContext";
import { errorMessage } from "../../features/auth/AuthApi";
import { useLocation, useNavigate } from "react-router-dom";

type HeaderProps = {
    avatarUrl?: string | null;
    onMenuClick?: () => void;
    search?: { query: string; onChange: (query: string) => void };
};

export function Header({ avatarUrl, onMenuClick, search }: HeaderProps) {
    const { t: tr, language, setLanguage } = useLocale();
    const { account, logout } = useAuth();
    const { dark, setAppearance, density, setDensity, singleKeyShortcuts } = useAppearance();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [modal, contextHolder] = Modal.useModal();
    const [paletteOpen, setPaletteOpen] = useState(false);

    const [createOpen, setCreateOpen] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const [accountMenuOpen, setAccountMenuOpen] = useState(false);
    const leader = useRef<number | null>(null);
    useEffect(() => {
        function shortcut(event: KeyboardEvent) {
            const target = event.target instanceof Element ? event.target : null;
            const result = resolveShortcut(event, {
                enabled: singleKeyShortcuts,
                interactive: Boolean(
                    target?.closest(
                        "input,textarea,select,button,a,[contenteditable]:not([contenteditable=false]),[role=combobox],[role=menu],[role=menuitem],[role=slider],[role=textbox]",
                    ),
                ),
                dialogOpen:
                    createOpen ||
                    helpOpen ||
                    accountMenuOpen ||
                    paletteOpen ||
                    Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')),
                paletteOpen,
                leaderAt: leader.current,
                now: performance.now(),
            });
            leader.current = result.leaderAt;
            if (!result.action) return;
            event.preventDefault();
            if (result.action === "search") setPaletteOpen((open) => !open);
            else if (result.action === "create") setCreateOpen(true);
            else if (result.action === "help") setHelpOpen(true);
            else navigate(result.action);
        }
        leader.current = null;
        window.addEventListener("keydown", shortcut);
        return () => window.removeEventListener("keydown", shortcut);
    }, [navigate, createOpen, helpOpen, paletteOpen, accountMenuOpen, singleKeyShortcuts]);
    return (
        <header className={"header" + (search ? " header--schedule" : "")}>
            {onMenuClick && (
                <Button
                    className="header__menu"
                    icon={<MenuOutlined />}
                    onClick={onMenuClick}
                    aria-label={tr("Open menu")}
                    aria-haspopup="dialog"
                />
            )}
            <div className="header__context">
                {pathname.startsWith("/spaces/") ? tr("Spaces") : tr("Workspace")}
            </div>
            {search ? (
                <div className="header__item">
                    <Input
                        className="header__search"
                        aria-label={tr("Search schedule")}
                        prefix={<SearchOutlined />}
                        placeholder={tr("Search schedule...")}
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
                        aria-label={tr("Search workspace (Ctrl K)")}
                    >
                        <SearchOutlined />
                        <span>{tr("Search workspace...")}</span>
                        <kbd>Ctrl K</kbd>
                    </button>
                </div>
            )}

            {contextHolder}
            {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
            {createOpen && <QuickCreate onClose={() => setCreateOpen(false)} />}
            <Modal
                title={tr("Keyboard shortcuts")}
                open={helpOpen}
                footer={<Button onClick={() => setHelpOpen(false)}>{tr("Close")}</Button>}
                onCancel={() => setHelpOpen(false)}
            >
                <dl className="header-shortcuts">
                    <dt>{tr("Workspace search")}</dt>
                    <dd>
                        <kbd>Ctrl / ⌘</kbd> + <kbd>K</kbd>
                    </dd>
                    <dt>{tr("Create ticket")}</dt>
                    <dd>
                        <kbd>C</kbd>
                    </dd>
                    <dt>{tr("My Work")}</dt>
                    <dd>
                        <kbd>G</kbd> {tr("then")} <kbd>M</kbd>
                    </dd>
                    <dt>{tr("Inbox")}</dt>
                    <dd>
                        <kbd>G</kbd> {tr("then")} <kbd>I</kbd>
                    </dd>
                    <dt>{tr("Space chat")}</dt>
                    <dd>
                        <kbd>G</kbd> {tr("then")} <kbd>C</kbd>
                    </dd>
                    <dt>{tr("Tasks")}</dt>
                    <dd>
                        <kbd>G</kbd> {tr("then")} <kbd>T</kbd>
                    </dd>
                    <dt>{tr("Shortcut help")}</dt>
                    <dd>
                        <kbd>?</kbd>
                    </dd>
                </dl>
                <p className="personal-muted">
                    {singleKeyShortcuts
                        ? tr(
                              "Single-key shortcuts are disabled while using controls or when a dialog is open.",
                          )
                        : tr("Single-key shortcuts are off. Workspace search remains available.")}
                </p>
                <Button
                    type="link"
                    onClick={() => {
                        setHelpOpen(false);
                        navigate("/profile");
                    }}
                >
                    {tr("Manage shortcut preferences")}
                </Button>
            </Modal>
            <div className="header__avatar">
                {search && (
                    <Button
                        type="text"
                        icon={<SearchOutlined />}
                        aria-label={tr("Search workspace (Ctrl K)")}
                        onClick={() => setPaletteOpen(true)}
                    />
                )}
                <LiveStatus />
                <Tooltip title={tr("Create ticket (C)")}>
                    <Button
                        className="header-create-button"
                        type="primary"
                        icon={<PlusOutlined />}
                        aria-label={tr("Quick create ticket")}
                        onClick={() => setCreateOpen(true)}
                    />
                </Tooltip>
                <TimerHeaderButton />
                <Button
                    type="text"
                    icon={<BellOutlined />}
                    aria-label={tr("Open notifications")}
                    title={tr("Notifications")}
                    onClick={() => navigate("/notifications")}
                />
                <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    open={accountMenuOpen}
                    onOpenChange={setAccountMenuOpen}
                    menu={{
                        items: [
                            { key: "admin", label: tr("Manage Spaces") },
                            { type: "divider" },
                            {
                                key: "settings",
                                label: tr("Account settings"),
                                icon: <SettingOutlined />,
                            },
                            {
                                key: "appearance",
                                label: dark
                                    ? tr("Switch to light mode")
                                    : tr("Switch to dark mode"),
                                icon: dark ? <SunOutlined /> : <MoonOutlined />,
                            },
                            {
                                key: "density",
                                label:
                                    density === "compact"
                                        ? tr("Comfortable density")
                                        : tr("Compact density"),
                                icon:
                                    density === "compact" ? (
                                        <ExpandOutlined />
                                    ) : (
                                        <CompressOutlined />
                                    ),
                            },
                            {
                                key: "language",
                                label: language === "en" ? "Tiếng Việt" : "English",
                            },
                            {
                                key: "shortcuts",
                                label: tr("Keyboard shortcuts"),
                                icon: <QuestionCircleOutlined />,
                            },
                            { key: "logout", label: tr("Log out"), icon: <LogoutOutlined /> },
                        ],
                        onClick: ({ key }) => {
                            setAccountMenuOpen(false);
                            if (key === "language") setLanguage(language === "en" ? "vi" : "en");
                            else if (key === "admin") navigate("/spaces");
                            if (key === "settings") navigate("/profile");
                            if (key === "appearance") setAppearance(dark ? "light" : "dark");
                            if (key === "density")
                                setDensity(density === "compact" ? "comfortable" : "compact");
                            if (key === "shortcuts") setHelpOpen(true);
                            if (key === "logout")
                                modal.confirm({
                                    title: tr("Log out?"),
                                    content: tr("You can sign in again at any time."),
                                    okText: tr("Log out"),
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
                        aria-label={tr("Account menu")}
                        aria-haspopup="menu"
                        aria-expanded={accountMenuOpen}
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
