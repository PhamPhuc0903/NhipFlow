import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider } from "antd";
import { getThemeConfig } from "./config/theme";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <BrowserRouter>
            <ConfigProvider
                theme={{ ...getThemeConfig("light"), cssVar: { key: "ticket-management" } }}
            >
                <App />
            </ConfigProvider>
        </BrowserRouter>
    </StrictMode>,
);
