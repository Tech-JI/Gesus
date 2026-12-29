import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

export async function withUiServer(url, run) {
  // Only use the address bound by our Vite instance. A fixed port can
  // silently send the suite to another checkout after a failed start.
  const scratch = await mkdtemp(join(tmpdir(), "gesus-ui-"));
  try {
    if (url) return await run(url, scratch);
    const server = await createServer({
      root: fileURLToPath(new URL("../..", import.meta.url)),
      cacheDir: join(scratch, "vite"),
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
    });
    try {
      await server.listen();
      return await run(new URL(server.resolvedUrls.local[0]).origin, scratch);
    } finally {
      await server.close();
    }
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
