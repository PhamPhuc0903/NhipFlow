import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider } from "antd";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <BrowserRouter>
            <ConfigProvider
                theme={{
                    token: {
                        fontFamily: "'Inter', sans-serif",
                    },
                }}
            >
                <App />
            </ConfigProvider>
        </BrowserRouter>
    </StrictMode>,
);
