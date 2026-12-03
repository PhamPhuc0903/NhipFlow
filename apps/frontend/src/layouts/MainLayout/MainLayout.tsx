import { useState } from "react";
import "./MainLayout.css";
import { Outlet } from "react-router-dom";
import { SideBar } from "../SideBar";
import { Header } from "../Header";
import { Drawer, Grid } from "antd";
import { NavigationMenu } from "../SideBar/NavigationMenu";

export const MainLayout = () => {
    const [collapsed, setCollapsed] = useState(false);

    const screens = Grid.useBreakpoint(); // Grid, Drawer từ "antd"
    const isMobile = screens.md === false;
    const [drawerOpen, setDrawerOpen] = useState(false);

    return (
        // <div className="main-layout">
        //     <SideBar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />

        //     <div className="main-body">
        //         <Header />
        //         <main className="main-content">
        //             <Outlet />
        //         </main>
        //     </div>
        // </div>

        <div className="main-layout">
            {!isMobile && (
                <SideBar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
            )}

            <div className="main-body">
                <Header onMenuClick={isMobile ? () => setDrawerOpen(true) : undefined} />
                <main className="main-content">
                    <Outlet />
                </main>
            </div>

            <Drawer
                title="Workspace"
                placement="left"
                width={260}
                open={isMobile && drawerOpen}
                onClose={() => setDrawerOpen(false)}
            >
                <NavigationMenu onNavigate={() => setDrawerOpen(false)} />
            </Drawer>
        </div>
    );
};
