import { useState } from "react";
import "./MainLayout.css";
import { Outlet } from "react-router-dom";
import { SideBar } from "../../components/SideBar/SideBar";

export const MainLayout = () => {
    const [collapsed, setCollapsed] = useState(false);
    return (
        <div className="main-layout">
            <SideBar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />

            <main className="main-content">
                <Outlet />
            </main>
        </div>
    );
};
