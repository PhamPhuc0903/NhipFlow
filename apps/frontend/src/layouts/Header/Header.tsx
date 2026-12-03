import { Avatar, Button, Input } from "antd";
import "./Header.css";
import { MenuOutlined, UserOutlined } from "@ant-design/icons";

type HeaderProps = {
    avatarUrl?: string | null;
    onMenuClick?: () => void;
};

const { Search } = Input;

export function Header({ avatarUrl, onMenuClick }: HeaderProps) {
    return (
        <header className="header">
            {onMenuClick && (
                <Button
                    className="header__menu"
                    icon={<MenuOutlined />} // từ "@ant-design/icons"
                    onClick={onMenuClick}
                    aria-label="Open menu"
                />
            )}
            <div className="header__item">
                <div className="header__search">
                    <Search size="medium" placeholder="Search..." />
                </div>
            </div>

            <div className="header__avatar">
                <Avatar size={32} src={avatarUrl || undefined} icon={<UserOutlined />} />
            </div>
        </header>
    );
}
