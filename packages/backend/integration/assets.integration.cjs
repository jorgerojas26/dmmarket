const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const app = require("../index");

const build = path.join(__dirname, "..", "client", "build");
const scripts = path.join(build, "static", "js");
const asset = fs
  .readdirSync(scripts)
  .filter((name) => name.endsWith(".js"))
  .sort((left, right) => fs.statSync(path.join(scripts, right)).size - fs.statSync(path.join(scripts, left)).size)[0];
const assetSize = fs.statSync(path.join(scripts, asset)).size;

let server;
let port;

beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  port = server.address().port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function request(target, headers = {}) {
  return new Promise((resolve, reject) => {
    const client = http.get({ hostname: "127.0.0.1", port, path: target, headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () =>
        resolve({ status: response.statusCode, headers: response.headers, size: Buffer.concat(chunks).length }),
      );
    });
    client.on("error", reject);
  });
}

test("el asset hasheado viaja comprimido cuando el cliente lo acepta", async () => {
  const response = await request(`/static/js/${asset}`, { "accept-encoding": "gzip" });
  expect(response.status).toBe(200);
  expect(response.headers["content-encoding"]).toBe("gzip");
  expect(response.headers.vary).toMatch(/accept-encoding/i);
  expect(response.size).toBeLessThan(assetSize * 0.8);
});

test("sin compresión aceptada el asset se entrega intacto", async () => {
  const response = await request(`/static/js/${asset}`, { "accept-encoding": "identity" });
  expect(response.status).toBe(200);
  expect(response.headers["content-encoding"]).toBeUndefined();
  expect(response.size).toBe(assetSize);
});

test("los assets hasheados se cachean para siempre y el index no", async () => {
  const assetResponse = await request(`/static/js/${asset}`);
  expect(assetResponse.headers["cache-control"]).toMatch(/max-age=31536000/);
  expect(assetResponse.headers["cache-control"]).toMatch(/immutable/);
  const index = await request("/");
  expect(index.status).toBe(200);
  expect(index.headers["cache-control"]).not.toMatch(/immutable/);
});
