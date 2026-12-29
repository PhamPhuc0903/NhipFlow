import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { AppearanceProvider } from "./contexts/AppearanceProvider";
import "./theme-colors.css";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <BrowserRouter>
            <AppearanceProvider>
                <App />
            </AppearanceProvider>
        </BrowserRouter>
    </StrictMode>,
);
