import "dotenv/config";
import { startEmailWorker } from "./modules/notifications/EmailWorker";
import { startRecurringWorker } from "./modules/workflows/RecurringWorker";
import { startRequestSlaWorker } from "./modules/requests/RequestSlaWorker";
import { app } from "./App";

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
    startEmailWorker();
    startRecurringWorker();
    startRequestSlaWorker();
    console.log(`API server running at http://localhost:${port}`);
});
