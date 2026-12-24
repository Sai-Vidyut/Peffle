import { createRefundAgent } from "./agent.ts";
import { createHttpServer } from "./http.ts";
import { scriptedModel } from "./model.ts";

const HOST = "127.0.0.1"; // This machine only. Step 4 covers what is needed before it goes public.
const port = Number(process.env.PORT ?? 8787);

const agent = createRefundAgent(scriptedModel);
const server = createHttpServer(agent, process.env.MANAGER_TOKEN ?? "");
server.listen(port, HOST, () => console.log(`Peffy is listening on http://${HOST}:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => agent.close());
    server.closeIdleConnections();
  });
}
