import { Route, Routes } from "react-router-dom";
import "./App.css";
import { MainLayout } from "./layouts/MainLayout/MainLayout";

function App() {
    return (
        <Routes>
            <Route element={<MainLayout />}>
                {/* <Route path="/" element={<Dashboard />} />
                <Route path="/notifications" element={<Notifications />} />
                <Route path="/settings" element={<Settings />} /> */}
            </Route>
        </Routes>
    );
}

export default App;
