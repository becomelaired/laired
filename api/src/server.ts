import { loadConfig } from "./config";
import { createLairedServer } from "./app";

const config = loadConfig();
const server = createLairedServer({ config });

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      event: "server_started",
      service: "@laired/api",
      host: config.host,
      port: config.port,
      cluster: config.cluster,
      programId: config.programId.toBase58(),
      rpcUrl: config.rpcUrl,
      cacheTtlMs: config.cacheTtlMs,
    })
  );
});

function shutdown(signal: string): void {
  console.log(JSON.stringify({ event: "server_stopping", signal }));
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
