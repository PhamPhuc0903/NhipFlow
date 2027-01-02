import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PageErrorBoundary } from "./components/PageErrorBoundary";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { AppearanceProvider } from "./contexts/AppearanceProvider";
import "./theme-colors.css";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <BrowserRouter>
            <LocaleProvider>
                <AppearanceProvider>
                    <PageErrorBoundary fullPage>
                        <App />
                    </PageErrorBoundary>
                </AppearanceProvider>
            </LocaleProvider>
        </BrowserRouter>
    </StrictMode>,
);
