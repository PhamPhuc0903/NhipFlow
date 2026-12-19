import "dotenv/config";
import { app } from "./App";

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
    console.log(`API server running at http://localhost:${port}`);
});
