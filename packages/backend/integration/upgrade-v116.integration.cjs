const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { createFixtureDatabase, dropFixtureDatabase } = require("../../../tests/support/test-database.cjs");
const { backend } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedCommissions, prepareCommissionWrites } = require("../../../tests/support/commission-fixtures.cjs");
const { automaticMigrations } = backend("./migrate");
const { createAuthRuntime } = backend("./auth/runtime");
const { assertWritableCommissions } = backend("./commission-storage");

const version116 = [
  "20260808_add_masterfact_anulada_fecha.js",
  "20260809_add_slavefact_ventas_index.js",
  "20260810_add_slavefact_ventas_cover.js",
  "20260929_add_client_history_indexes.js",
  "20261011_add_receivables_operations.js",
  "20261022_add_bcv_tasas.js",
  "20261028_add_report_settings.js",
  "20261029_add_collection_catalogs.js",
  "20261030_add_collection_order.js",
];

const directory = path.resolve(__dirname, "../migrations");
const migrations = new Map(
  fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".js"))
    .sort()
    .map((name) => [name, require(path.join(directory, name))]),
);

function source(names) {
  return {
    getMigrations: () => names,
    getMigrationName: (name) => name,
    getMigration: (name) => migrations.get(name),
  };
}

function ownTables(db) {
  return db("information_schema.TABLES")
    .whereRaw("TABLE_SCHEMA = DATABASE()")
    .whereNot("TABLE_NAME", "like", "dmmarket_%")
    .select("TABLE_NAME", "ENGINE", "TABLE_COLLATION")
    .orderBy("TABLE_NAME");
}

let fixture;
let db;
let runtime;
let server;

beforeAll(async () => {
  fixture = await createFixtureDatabase();
  db = backend("knex")({
    client: backend("knex/lib/dialects/mysql2"),
    connection: { ...fixture.connection, charset: "utf8" },
    pool: { min: 0, max: 4 },
  });
  await seedSales(db);
  await seedCommissions(db);
  const [, applied] = await db.migrate.latest({ migrationSource: source(version116) });
  expect(applied.sort()).toEqual(version116);
});

afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await runtime?.close();
  await db?.destroy();
  if (fixture) await dropFixtureDatabase(fixture.name);
});

test("una instalación 1.16.0 no tiene esquema de acceso ni tablas propias pendientes de comisiones", async () => {
  const tables = await db("information_schema.TABLES").whereRaw("TABLE_SCHEMA = DATABASE()").pluck("TABLE_NAME");
  expect(tables.filter((name) => name.startsWith("dmmarket_auth_"))).toEqual([]);
  expect(tables).not.toContain("dmmarket_commission_operations");
  expect(tables).not.toContain("dmmarket_commission_locks");
});

test("el arranque actualizado prepara acceso y comisiones sin tocar tablas compartidas", async () => {
  const shared = await ownTables(db);
  const completed = await db("knex_migrations").pluck("name");
  const automatic = automaticMigrations(migrations, new Set(completed));
  expect(automatic).not.toContain("20261026_add_receivables_actor.js");
  expect(automatic).toContain("20261024_add_auth_access.js");
  expect(automatic).toContain("20261027_add_commission_operations.js");
  const [, applied] = await db.migrate.latest({ migrationSource: source(automatic) });
  expect(applied).toContain("20261024_add_auth_access.js");
  expect(applied).toContain("20261027_add_commission_operations.js");
  expect(await ownTables(db)).toEqual(shared);
  for (const name of [
    "dmmarket_auth_users",
    "dmmarket_auth_roles",
    "dmmarket_auth_role_capabilities",
    "dmmarket_auth_user_capabilities",
    "dmmarket_auth_commercial_profiles",
    "dmmarket_commission_operations",
    "dmmarket_commission_locks",
  ])
    expect(
      await db("information_schema.TABLES")
        .whereRaw("TABLE_SCHEMA = DATABASE()")
        .where({ TABLE_NAME: name, ENGINE: "InnoDB", TABLE_COLLATION: "utf8_bin" })
        .first(),
    ).toBeTruthy();
  await prepareCommissionWrites(db);
  await expect(assertWritableCommissions(db)).resolves.toBeUndefined();
});

test("una actualización en HTTP directo deja el acceso operativo y abre el alta del administrador", async () => {
  const port = await freePort();
  const configuration = {
    HOST: "0.0.0.0",
    PORT: String(port),
    WEB_MODE: "direct",
    DATABASE_HOST: String(fixture.connection.host),
    DATABASE_PORT: String(fixture.connection.port),
    DATABASE_USER: fixture.connection.user,
    DATABASE_PASSWORD: fixture.connection.password,
    DATABASE_NAME: fixture.connection.database,
    AUTH_SESSION_SECRET: randomBytes(32).toString("base64"),
    AUTH_MFA_KEY: randomBytes(32).toString("base64"),
  };
  runtime = await createAuthRuntime({ db, env: configuration });
  const express = backend("express");
  const stack = express.Router();
  stack.use(runtime.middleware);
  stack.use(
    backend("./routes").createBusinessRouter({
      sessions: runtime.sessions,
      security: runtime.security,
      db,
      services: {},
    }),
  );
  stack.use(backend("./auth/http-security").authErrorHandler);
  const app = express();
  app.use("/api", stack);
  app.use((_request, response) => response.status(404).end());
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const client = directClient(port);

  const session = await client.request("/api/auth/session");
  expect(session.status).toBe(200);
  expect(session.body.stage).toBe("first-user");
  expect(session.cookie).toMatch(/^dmmarket\.sid=/);
  expect(session.headers["set-cookie"].join(" ")).not.toContain("Secure");

  expect((await client.request("/api/auth/session", { host: "evil.example:80" })).status).toBe(403);
  const created = await client.request("/api/auth/first-user", {
    method: "POST",
    body: {
      username: "admin-acceso",
      displayName: "Administrador",
      password: "Clave-de-ensayo-2026",
      confirmation: "Clave-de-ensayo-2026",
    },
  });
  expect(created.status).toBe(200);
  expect(created.body.stage).toBe("ready");

  const settings = await client.request("/api/settings");
  expect(settings.status).toBe(200);
  expect(settings.body).toEqual({ reportCurrency: "USD" });
  expect(
    (await client.request("/api/auth/logout", { method: "POST", body: {}, origin: "https://evil.example" })).status,
  ).toBe(403);

  const exit = await client.request("/api/auth/session");
  expect(exit.body.stage).toBe("ready");
  expect(exit.body.permissions).toHaveLength(Object.keys(backend("./auth/capabilities").CAPABILITIES).length);
  expect((await db("dmmarket_auth_control").where("id", 1).first()).first_setup).toBe("closed");
});

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function directClient(port) {
  const jar = { cookie: "", csrf: "" };
  return {
    async request(url, { method = "GET", body, host = `127.0.0.1:${port}`, origin } = {}) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const response = await new Promise((resolve, reject) => {
        const request = http.request(
          {
            host: "127.0.0.1",
            port,
            path: url,
            method,
            headers: {
              host,
              origin: origin || `http://${host}`,
              ...(jar.cookie ? { cookie: jar.cookie } : {}),
              ...(jar.csrf ? { "x-csrf-token": jar.csrf } : {}),
              ...(payload === undefined ? {} : { "content-type": "application/json" }),
            },
          },
          (result) => {
            let text = "";
            result.setEncoding("utf8");
            result.on("data", (chunk) => {
              text += chunk;
            });
            result.on("end", () => {
              let json = null;
              try {
                json = JSON.parse(text);
              } catch {}
              const cookies = result.headers["set-cookie"] || [];
              if (cookies.length) jar.cookie = cookies.map((value) => value.split(";")[0]).join("; ");
              if (json?.csrfToken) jar.csrf = json.csrfToken;
              resolve({ status: result.statusCode, headers: result.headers, body: json });
            });
          },
        );
        request.on("error", reject);
        request.end(payload);
      });
      return { ...response, cookie: jar.cookie };
    },
  };
}
