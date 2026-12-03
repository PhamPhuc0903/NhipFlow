import { Route, Routes } from "react-router-dom";
import "./App.css";
import { MainLayout } from "./layouts/MainLayout/MainLayout";
import { Dashboard } from "./components/Dashboard/Dashboard";

function App() {
    return (
        <Routes>
            <Route element={<MainLayout />}>
                
                <Route path="/" element={<Dashboard />} />
                <Route path="/notifications" element={<Dashboard />} /> {/* element chứa body */}
                
            </Route>
        </Routes>
    );
}

export default App;
