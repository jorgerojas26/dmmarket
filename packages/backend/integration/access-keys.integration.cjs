const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFixtureDatabase, dropFixtureDatabase } = require("../../../tests/support/test-database.cjs");
const { backend } = require("../../../tests/support/auth-environment.cjs");
const { ensureAccessConfiguration } = backend("./auth/runtime");

let fixture;
let directory;

beforeAll(async () => {
  fixture = await createFixtureDatabase();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "dmmarket-access-keys-"));
});

afterAll(async () => {
  if (fixture) await dropFixtureDatabase(fixture.name);
  fs.rmSync(directory, { recursive: true, force: true });
});

function configuration() {
  return {
    HOST: "127.0.0.1",
    WEB_MODE: "caddy",
    WEB_HOSTNAME: "upgrade.localhost",
    AUTH_PUBLIC_ORIGIN: "https://upgrade.localhost",
    DATABASE_HOST: String(fixture.connection.host),
    DATABASE_PORT: String(fixture.connection.port),
    DATABASE_USER: fixture.connection.user,
    DATABASE_PASSWORD: fixture.connection.password,
    DATABASE_NAME: fixture.connection.database,
  };
}

test("una .env anterior sin claves recibe claves nuevas sin perder el resto del archivo", async () => {
  const file = path.join(directory, ".env");
  fs.writeFileSync(file, "DATABASE_NAME=negocio\nAUTH_SESSION_SECRET=\nPORT=8000\n");
  const env = { ...configuration(), AUTH_SESSION_SECRET: "", AUTH_MFA_KEY: undefined };
  await ensureAccessConfiguration(env, file);
  const content = fs.readFileSync(file, "utf8");
  expect(content).toContain("DATABASE_NAME=negocio");
  expect(content).toContain("PORT=8000");
  expect(content).toMatch(/^AUTH_SESSION_SECRET=[A-Za-z0-9+/]{43}=$/m);
  expect(content).toMatch(/^AUTH_MFA_KEY=[A-Za-z0-9+/]{43}=$/m);
  expect(env.AUTH_SESSION_SECRET).toHaveLength(44);
  expect(Buffer.from(env.AUTH_MFA_KEY, "base64")).toHaveLength(32);
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  const before = fs.readFileSync(file, "utf8");
  await ensureAccessConfiguration(env, file);
  expect(fs.readFileSync(file, "utf8")).toBe(before);
});

test("un .env anterior sólo con el nombre DNS recibe origen y claves completos", async () => {
  const file = path.join(directory, "derived.env");
  const env = { ...configuration(), WEB_HTTPS_PORT: "8443" };
  delete env.AUTH_PUBLIC_ORIGIN;
  await ensureAccessConfiguration(env, file);
  expect(env.AUTH_PUBLIC_ORIGIN).toBe("https://upgrade.localhost:8443");
  expect(fs.readFileSync(file, "utf8")).toContain("AUTH_PUBLIC_ORIGIN=https://upgrade.localhost:8443");
});

test("con cuentas existentes no se rotan claves ausentes", async () => {
  const db = backend("knex")({
    client: backend("knex/lib/dialects/mysql2"),
    connection: { ...fixture.connection, charset: "utf8" },
    pool: { min: 0, max: 1 },
  });
  try {
    await db.schema.createTable("dmmarket_auth_users", (table) => table.string("id", 36).primary());
    await db("dmmarket_auth_users").insert({ id: "00000000-0000-0000-0000-000000000000" });
    await expect(ensureAccessConfiguration(configuration(), path.join(directory, "unused.env"))).rejects.toThrow(
      "Restaura sus claves originales",
    );
  } finally {
    await db.destroy();
  }
});
