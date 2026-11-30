import { createServer } from "node:http";
import { createApplication } from "./app.js";

const port = Number(process.env.PORT || 3000);
const app = createApplication();
const server = createServer(app);

server.listen(port, "0.0.0.0", () => {
  console.log(`ReRoot server listening on http://0.0.0.0:${port}`);
});

const shutdown = () => {
  server.close(() => {
    app.locals.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
