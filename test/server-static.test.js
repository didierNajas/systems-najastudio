import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import test from "node:test";

const rootDir = fileURLToPath(new URL("../", import.meta.url));

async function getAvailablePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

test("serves files from the public directory", async (t) => {
  const port = await getAvailablePort();
  const publicDir = path.join(rootDir, "public");
  const fixtureName = `__static-test-${randomUUID()}.txt`;
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, fixtureName), "static assets work");

  const serverProcess = spawn(process.execPath, ["src/server.js"], {
    cwd: rootDir,
    env: {
      ...process.env,
      LOCAL_AI_URL: "http://127.0.0.1:1/v1/chat/completions",
      LOCAL_AI_API_KEY: "test-key",
      LOCAL_AI_MODEL: "test-model",
      SUPABASE_URL: "http://127.0.0.1:1",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
      PORT: String(port),
    },
    stdio: "ignore",
  });

  t.after(async () => {
    if (serverProcess.exitCode === null) {
      await new Promise((resolve) => {
        serverProcess.once("exit", resolve);
        serverProcess.kill();
      });
    }
    await rm(path.join(publicDir, fixtureName), { force: true });
    if ((await readdir(publicDir)).length === 0) {
      await rmdir(publicDir);
    }
  });

  let response;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      response = await fetch(`http://127.0.0.1:${port}/${fixtureName}`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  assert.ok(response, "server should respond");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "static assets work");
});
