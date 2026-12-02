const http = require("node:http");
const https = require("node:https");
const { startEnvironment, backend } = require("../../../tests/support/auth-environment.cjs");
const { IDLE_SESSION_MS } = backend("./auth/http-security");
let environment;
beforeAll(async () => {
  environment = await startEnvironment({ web: true });
});
afterAll(async () => {
  await environment?.close();
});

test("HTTPS verifica CA y rechaza una conexión no confiable", async () => {
  expect((await environment.client().request("/health")).status).toBe(200);
  await expect(
    new Promise((resolve, reject) => {
      const request = https.get(
        { hostname: "127.0.0.1", port: environment.httpsPort, servername: "auth-probe.localhost" },
        resolve,
      );
      request.on("error", reject);
    }),
  ).rejects.toMatchObject({ code: expect.stringMatching(/CERT|ISSUER|VERIFY/) });
});

test("APIs anónimas denegadas y proyección explícita para lector", async () => {
  const client = environment.client();
  for (const url of ["/api/sales", "/api/products", "/api/currency_rates", "/api/update/status", "/api/backups/status"])
    expect((await client.request(url)).status).toBe(401);
  const user = await environment.seedUser();
  expect((await client.login(user)).body.stage).toBe("ready");
  const response = await client.request("/api/currency_rates");
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.body).toEqual([{ Simbolo: "BsS", Cambio: "42.125000" }]);
  expect((await client.request("/api/auth/users")).status).toBe(403);
  expect((await client.request("/api/sales")).status).toBe(403);
});

test("SID rota, cookie es segura y errores no destruyen sesión previa", async () => {
  const client = environment.client();
  const user = await environment.seedUser();
  const anonymous = await client.request("/api/auth/session");
  const cookie = client.jar.cookie;
  expect(anonymous.headers["set-cookie"][0]).toMatch(
    /__Host-dmmarket.sid=.*; Path=\/;.*HttpOnly; Secure; SameSite=Lax/,
  );
  expect(
    (
      await client.request("/api/auth/login", {
        method: "POST",
        body: { username: user.username, password: "incorrect" },
      })
    ).status,
  ).toBe(401);
  expect(client.jar.cookie).toBe(cookie);
  expect((await client.login(user)).status).toBe(200);
  expect(client.jar.cookie).not.toBe(cookie);
  expect((await client.request("/api/currency_rates", { cookie })).status).toBe(401);
});

test("una sesión cerrada anuncia el motivo en lugar de un 401", async () => {
  const client = environment.client();
  const user = await environment.seedUser();
  expect((await client.login(user)).body.stage).toBe("ready");
  await environment
    .db("dmmarket_auth_session_state")
    .where("user_id", user.id)
    .update({ activity_ms: Date.now() - IDLE_SESSION_MS - 1000 });
  const idle = await client.request("/api/auth/session");
  expect(idle.status).toBe(200);
  expect(idle.body).toMatchObject({ user: null, stage: "anonymous", expired: "SESSION_IDLE_EXPIRED" });
  expect(typeof idle.body.csrfToken).toBe("string");
  expect((await client.request("/api/sales")).status).toBe(401);
  expect((await client.login(user)).body.stage).toBe("ready");
  await environment
    .db("dmmarket_auth_session_state")
    .where("user_id", user.id)
    .update({ revoked_ms: Date.now(), revocation_reason: "credentials-reset" });
  const revoked = await client.request("/api/auth/session");
  expect(revoked.body).toMatchObject({ stage: "anonymous", expired: "SESSION_CREDENTIALS_RESET" });
});

test("CSRF, origen, formato y tamaño se aplican en la app real", async () => {
  const client = environment.client();
  await client.login(await environment.seedUser());
  expect((await client.request("/api/auth/logout", { method: "POST", body: {}, csrf: "invalid" })).status).toBe(403);
  expect(
    (
      await client.request("/api/auth/logout", {
        method: "POST",
        body: {},
        headers: { origin: "https://attacker.invalid" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await client.request("/api/auth/logout", { method: "POST", body: {}, headers: { "content-type": "text/plain" } }))
      .status,
  ).toBe(415);
  expect(
    (await client.request("/api/auth/password", { method: "POST", body: { password: "a".repeat(9000) } })).status,
  ).toBe(413);
  expect((await client.request("/api/currency_rates")).status).toBe(200);
});

test("cabeceras proxy falsificadas no habilitan el puerto HTTP interno", async () => {
  const client = environment.client();
  await client.login(await environment.seedUser());
  const status = await new Promise((resolve, reject) => {
    const request = http.get(
      {
        host: "127.0.0.1",
        port: environment.internalPort,
        path: "/api/currency_rates",
        headers: {
          host: new URL(environment.origin).host,
          cookie: client.jar.cookie,
          "x-forwarded-proto": "https",
          "x-dmmarket-proxy": "forged",
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on("error", reject);
  });
  expect(status).toBe(403);
});

test("una contraseña con símbolos y Unicode se conserva al cambiarla y al iniciar sesión", async () => {
  const user = await environment.seedUser({ temporary: true });
  const client = environment.client();
  expect((await client.login(user)).body.stage).toBe("password");
  const password = 'Ñandú 2026! "comillas" \\ barra / # % & € 😀';
  expect(
    (
      await client.request("/api/auth/password", {
        method: "POST",
        body: { currentPassword: user.password, newPassword: password, token: "" },
      })
    ).status,
  ).toBe(200);
  expect((await client.request("/api/auth/logout", { method: "POST", body: {} })).status).toBe(200);
  const fresh = environment.client();
  const login = await fresh.login({ ...user, password });
  expect(login.status).toBe(200);
  expect(login.body.stage).toBe("ready");
  expect((await fresh.request("/api/currency_rates")).status).toBe(200);
});

test("las formas Unicode equivalentes de una contraseña inician sesión", async () => {
  const composed = "Contraseña segura 2026!";
  const decomposed = composed.normalize("NFD");
  expect(decomposed).not.toBe(composed);
  const user = await environment.seedUser({ temporary: true });
  const client = environment.client();
  expect((await client.login(user)).body.stage).toBe("password");
  expect(
    (
      await client.request("/api/auth/password", {
        method: "POST",
        body: { currentPassword: user.password, newPassword: decomposed, token: "" },
      })
    ).status,
  ).toBe(200);
  expect((await client.request("/api/auth/logout", { method: "POST", body: {} })).status).toBe(200);
  expect((await environment.client().login({ ...user, password: composed })).status).toBe(200);
  const other = await environment.seedUser({ temporary: true });
  const second = environment.client();
  expect((await second.login(other)).body.stage).toBe("password");
  expect(
    (
      await second.request("/api/auth/password", {
        method: "POST",
        body: { currentPassword: other.password, newPassword: composed, token: "" },
      })
    ).status,
  ).toBe(200);
  expect((await second.request("/api/auth/logout", { method: "POST", body: {} })).status).toBe(200);
  expect((await environment.client().login({ ...other, password: decomposed })).status).toBe(200);
});

test("la cuota devuelve 429/Retry-After pero permite cerrar sesión", async () => {
  const client = environment.client();
  const user = await environment.seedUser();
  await client.login(user);
  for (let index = 0; index < 10; index++)
    expect(
      (await client.request("/api/auth/reauthenticate", { method: "POST", body: { password: "incorrect" } })).status,
    ).toBe(401);
  const limited = await client.request("/api/auth/reauthenticate", {
    method: "POST",
    body: { password: user.password },
  });
  expect(limited.status).toBe(429);
  expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  expect((await client.request("/api/auth/logout", { method: "POST", body: {} })).status).toBe(200);
  expect((await client.request("/api/currency_rates")).status).toBe(401);
});

test("los inicios de sesión correctos no agotan la cuota de la cuenta", async () => {
  const user = await environment.seedUser();
  for (let index = 0; index < 12; index++) {
    const client = environment.client();
    expect((await client.login(user)).status).toBe(200);
    expect((await client.request("/api/auth/logout", { method: "POST", body: {} })).status).toBe(200);
  }
});

test("una reautenticación correcta borra los fallos previos de la cuenta", async () => {
  const client = environment.client();
  const user = await environment.seedUser();
  await client.login(user);
  for (let round = 0; round < 2; round++) {
    for (let index = 0; index < 9; index++)
      expect(
        (await client.request("/api/auth/reauthenticate", { method: "POST", body: { password: "incorrect" } })).status,
      ).toBe(401);
    expect(
      (await client.request("/api/auth/reauthenticate", { method: "POST", body: { password: user.password } })).status,
    ).toBe(200);
  }
});
