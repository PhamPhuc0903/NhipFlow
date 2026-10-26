import express from "express";
import cors from "cors";

require("dotenv").config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
    res.json({
        status: "ok",
        message: "Ticket Management API is running",
    });
});

app.listen(PORT, () => {
    console.log(`API server running at http://localhost:${PORT}`);
});
