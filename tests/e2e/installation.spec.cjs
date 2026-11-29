const fs = require("node:fs");
const path = require("node:path");
const { test: base, expect } = require("./fixtures.cjs");
const { startEnvironment } = require("../support/auth-environment.cjs");
const { seedSales } = require("../support/sales-fixtures.cjs");
const { seedPurchases } = require("../support/purchase-fixtures.cjs");
const { startSetupSandbox, startCompiledSetupSandbox } = require("../support/setup-sandbox.cjs");
const test = base.extend({
  environment: [
    async ({ browserName }, use) => {
      if (browserName !== "chromium") throw new Error("Esta suite requiere Chrome.");
      const environment = await startEnvironment({ web: true, service: true });
      try {
        await seedSales(environment.db);
        await seedPurchases(environment.db);
        await use(environment);
      } finally {
        await environment.close();
      }
    },
    { scope: "worker" },
  ],
});

test("asistente sandbox conserva claves, verifica HTTPS real y no declara listo sin administrador", async ({
  page,
  environment,
}) => {
  const setup = await startSetupSandbox(environment);
  try {
    await page.goto(`${setup.url}/#${setup.token}`);
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Conexión comprobada" })).toBeVisible();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(page.locator("#WEB_MODE")).toHaveValue("caddy");
    await expect(page.locator("#HOST")).toHaveValue("127.0.0.1");
    await expect(page.getByText("Se crea una autoridad local para HTTPS.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await page.getByLabel("Tengo un respaldo reciente de la base de datos.", { exact: true }).check();
    await page.getByLabel("Confirmo la configuración y la instalación del servicio.", { exact: true }).check();
    await page.getByRole("button", { name: "Instalar DMMarket", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "HTTPS activo; completa la preparación de acceso", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("crea el primer administrador", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: environment.origin, exact: true })).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar CA pública", exact: true }).click();
    const certificate = await downloaded;
    expect(certificate.suggestedFilename()).toBe("DMMarket-CA.crt");
    const chunks = [];
    for await (const chunk of await certificate.createReadStream()) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    expect(text).toContain("BEGIN CERTIFICATE");
    expect(text).not.toContain("PRIVATE KEY");
    const env = fs.readFileSync(path.join(setup.directory, ".env"), "utf8");
    expect(env).toContain(environment.configuration.AUTH_MFA_KEY);
    expect(await page.locator("body").innerText()).not.toContain(environment.configuration.AUTH_MFA_KEY);
    expect(Number((await environment.db("dmmarket_auth_users").count("* as n").first()).n)).toBe(0);
    expect((await environment.db("dmmarket_auth_roles").select("name")).map((role) => role.name).sort()).toEqual(
      [
        "Superusuario",
        "Administrador",
        "Consultor",
        "Cobranza",
        "Vendedor",
        "Anulación de abonos",
        "Cierre de deudas",
        "Conciliación de abonos",
      ].sort(),
    );
    expect(Number((await environment.db("dmmarket_auth_user_roles").count("* as n").first()).n)).toBe(0);
  } finally {
    await setup.close();
  }
});

test("reinstalador compilado recrea roles faltantes y respeta los personalizados sin asignar usuarios", async ({
  page,
  environment,
}) => {
  await require("../support/auth-environment.cjs").backend("./seeds/001_default_roles").seed(environment.db);
  const direction = await environment.db("dmmarket_auth_roles").where("name", "Administrador").first();
  await environment.db("dmmarket_auth_roles").where("id", direction.id).update({ name: "Administrador personalizado" });
  await environment
    .db("dmmarket_auth_role_capabilities")
    .where({ role_id: direction.id, capability: "access.profile.update" })
    .delete();
  const collection = await environment.db("dmmarket_auth_roles").where("name", "Cobranza").first();
  await environment.db("dmmarket_auth_role_capabilities").where("role_id", collection.id).delete();
  await environment.db("dmmarket_auth_roles").where("id", collection.id).delete();
  const expected = require("../support/auth-environment.cjs")
    .backend("./auth/default-roles")
    .roles.find((role) => role.id === direction.id)
    .permissions.filter((capability) => capability !== "access.profile.update")
    .sort();
  const setup = await startCompiledSetupSandbox(environment);
  try {
    await page.goto(`${setup.url}/#${setup.token}`);
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Conexión comprobada" })).toBeVisible();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await page.getByLabel("Tengo un respaldo reciente de la base de datos.", { exact: true }).check();
    await page.getByLabel("Confirmo la configuración y la instalación del servicio.", { exact: true }).check();
    await page.getByRole("button", { name: "Instalar DMMarket", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "HTTPS activo; completa la preparación de acceso", exact: true }),
    ).toBeVisible();
    expect(await environment.db("dmmarket_auth_roles").where("id", direction.id).first()).toMatchObject({
      name: "Administrador personalizado",
    });
    expect(
      (
        await environment.db("dmmarket_auth_role_capabilities").where("role_id", direction.id).pluck("capability")
      ).sort(),
    ).toEqual(expected);
    const restored = await environment.db("dmmarket_auth_roles").where("name", "Cobranza").first();
    expect(restored.id).toBe(collection.id);
    expect(
      (
        await environment.db("dmmarket_auth_role_capabilities").where("role_id", restored.id).pluck("capability")
      ).sort(),
    ).toEqual(["clients.receivables.payment", "clients.receivables.read", "settings.rates.read"].sort());
    expect(Number((await environment.db("dmmarket_auth_roles").count("* as n").first()).n)).toBe(8);
    expect(await environment.db("dmmarket_auth_roles").where("name", "Conciliación de abonos").first()).toBeTruthy();
    expect(Number((await environment.db("dmmarket_auth_users").count("* as n").first()).n)).toBe(0);
    expect(Number((await environment.db("dmmarket_auth_user_roles").count("* as n").first()).n)).toBe(0);
  } finally {
    await setup.close();
  }
});
