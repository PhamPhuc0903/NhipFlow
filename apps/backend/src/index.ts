import "dotenv/config";
import { startEmailWorker } from "./modules/notifications/EmailWorker";
import { app } from "./App";

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
    startEmailWorker();
    console.log(`API server running at http://localhost:${port}`);
});
