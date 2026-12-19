import { Avatar, Button, Input } from "antd";
import "./Header.css";
import { MenuOutlined, SearchOutlined, UserOutlined } from "@ant-design/icons";

type HeaderProps = {
    avatarUrl?: string | null;
    onMenuClick?: () => void;
    search?: { query: string; onChange: (query: string) => void };
};

export function Header({ avatarUrl, onMenuClick, search }: HeaderProps) {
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

            <div className="header__avatar">
                <Avatar size={32} src={avatarUrl || undefined} icon={<UserOutlined />} />
            </div>
        </header>
    );
}
