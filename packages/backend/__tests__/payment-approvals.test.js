const { randomUUID } = require("node:crypto");

const describeMysql = process.env.RUN_CXC_DB_TESTS === "1" ? describe : describe.skip;

describeMysql("payment approvals (isolated MySQL database)", () => {
  let db, admin, service, approvals;
  const database = `test_payment_approvals_${process.pid}`;
  const connection = {
    host: process.env.TEST_MYSQL_HOST || "127.0.0.1",
    port: Number(process.env.TEST_MYSQL_PORT || 3307),
    user: process.env.TEST_MYSQL_USER || "root",
    password: process.env.TEST_MYSQL_PASSWORD || "root",
  };
  let clock = Date.parse("2026-10-11T12:00:00Z");
  const now = () => new Date(clock);

  beforeAll(async () => {
    const knex = require("knex");
    const client = require("knex/lib/dialects/mysql2");
    admin = knex({ client, connection });
    await admin.raw("CREATE DATABASE ??", [database]);
    db = knex({ client, connection: { ...connection, database }, pool: { min: 0, max: 5 } });
    await db.schema.createTable("clientes", (t) => {
      t.string("IdCliente", 15).primary();
      t.string("Empresa");
      t.string("Rif");
      t.string("Ruta");
    });
    await db.schema.createTable("masterfact", (t) => {
      t.string("IdFactura", 20).primary();
      t.string("IdCliente", 15);
      t.integer("Anulada");
    });
    await db.raw(
      "CREATE TABLE cxc_documentos (IdDocumento INT NOT NULL AUTO_INCREMENT PRIMARY KEY, IdFactura VARCHAR(20), IdCliente VARCHAR(15), TipoDoc VARCHAR(3), FechaEmision DATE, FechaVencimiento DATE, MonedaOriginal VARCHAR(3), MontoOriginal DECIMAL(18,4), SaldoActual DECIMAL(18,4), Estatus VARCHAR(15), INDEX (IdCliente)) ENGINE=InnoDB",
    );
    await db.schema.createTable("cxc_movimientos", (t) => {
      t.increments("IdMov");
      t.dateTime("Fecha");
      t.string("IdCliente", 15);
      t.string("MonedaPago", 3);
      t.decimal("TasaCambio", 18, 6);
      t.decimal("MontoPago", 18, 4);
      t.decimal("MontoBase", 18, 4);
      t.string("FormaPago");
      t.string("Referencia");
      t.string("Banco");
      t.text("Observaciones");
    });
    await db.schema.createTable("cxc_cruces", (t) => {
      t.increments("IdCruce");
      t.integer("IdMovimiento");
      t.integer("IdDocumento");
      t.decimal("MontoAplicado", 18, 4);
      t.dateTime("FechaCruce");
    });
    await db.schema.createTable("divisas", (t) => {
      t.string("IdDivisa");
      t.string("Simbolo");
      t.decimal("Cambio", 18, 6);
    });
    await db.schema.createTable("bancos", (t) => {
      t.string("Id_Banco", 10).primary();
      t.string("Nombre", 50);
    });
    await db("bancos").insert({ Id_Banco: "BV", Nombre: "Banco de Venezuela" });
    await require("../migrations/20261011_add_receivables_operations").up(db);
    await require("../migrations/20261029_add_collection_catalogs").up(db);
    await require("../migrations/20261030_add_collection_order").up(db);
    await require("../migrations/20261031_add_payment_submissions").up(db);
    service = require("../receivables").createReceivablesService({ db, now });
    approvals = require("../payment-approvals").createPaymentApprovals({ db, now, service });
  });

  afterAll(async () => {
    if (db) await db.destroy();
    if (admin) {
      await admin.raw("DROP DATABASE IF EXISTS ??", [database]);
      await admin.destroy();
    }
  });

  beforeEach(async () => {
    clock = Date.parse("2026-10-11T12:00:00Z");
    for (const table of [
      "dmmarket_payment_submissions",
      "cxc_cierres",
      "cxc_operaciones",
      "cxc_cruces",
      "cxc_movimientos",
      "cxc_documentos",
      "masterfact",
      "clientes",
      "divisas",
    ])
      await db(table).del();
    await db("clientes").insert([
      { IdCliente: "C1", Empresa: "Cliente Uno", Ruta: "R1" },
      { IdCliente: "C2", Empresa: "Cliente Dos", Ruta: "R2" },
    ]);
    await db("masterfact").insert([
      { IdFactura: "A", IdCliente: "C1", Anulada: 0 },
      { IdFactura: "B", IdCliente: "C1", Anulada: 0 },
      { IdFactura: "C", IdCliente: "C2", Anulada: 0 },
    ]);
    await db("cxc_documentos").insert([
      {
        IdDocumento: 1,
        IdFactura: "B",
        IdCliente: "C1",
        TipoDoc: "FAC",
        FechaEmision: "2026-09-01",
        FechaVencimiento: "2026-10-15",
        MonedaOriginal: "USD",
        MontoOriginal: "100",
        SaldoActual: "100",
        Estatus: "PENDIENTE",
      },
      {
        IdDocumento: 2,
        IdFactura: "A",
        IdCliente: "C1",
        TipoDoc: "FAC",
        FechaEmision: "2026-09-01",
        FechaVencimiento: "2026-10-01",
        MonedaOriginal: "USD",
        MontoOriginal: "50",
        SaldoActual: "50",
        Estatus: "PENDIENTE",
      },
      {
        IdDocumento: 3,
        IdFactura: "C",
        IdCliente: "C2",
        TipoDoc: "FAC",
        FechaEmision: "2026-09-01",
        FechaVencimiento: "2026-10-01",
        MonedaOriginal: "USD",
        MontoOriginal: "75",
        SaldoActual: "75",
        Estatus: "PENDIENTE",
      },
    ]);
    await db("divisas").insert({ IdDivisa: "02", Simbolo: "BsS", Cambio: "100.000000" });
  });

  const payment = (amount = "30", overrides = {}) => ({
    type: "payment",
    amount,
    currency: "USD",
    date: "2026-10-11",
    method: "EFECTIVO",
    ...overrides,
  });
  const register = (body = payment(), clientId = "C1") =>
    approvals.register(clientId, { ...body, requestId: randomUUID() });

  it("registra el abono sin reducir saldos ni registrar dinero recibido", async () => {
    const saved = await register(payment("30", { reference: "829104" }));
    expect(saved.submission).toMatchObject({
      state: "PENDING",
      client: { id: "C1", name: "Cliente Uno" },
      amount: "30.0000",
      currency: "USD",
      reference: "829104",
      methodName: "Efectivo",
      decidedAt: null,
      rejectionReason: null,
      movementId: null,
    });
    expect(saved.proposal.applications).toEqual([{ id: 2, sale: "A", amount: "30.0000" }]);
    expect(await db("cxc_movimientos")).toHaveLength(0);
    expect(await db("cxc_cruces")).toHaveLength(0);
    expect(String((await service.detail("C1")).summary.balance)).toBe("150.0000");
    expect((await service.detail("C1")).pendingReview).toBe("30.0000");
    expect((await service.list()).summary.received).toBe("0.0000");

    const listed = await approvals.list({});
    expect(listed.total).toBe(1);
    expect(listed.summary).toMatchObject({ pending: 1, pendingBase: "30.0000", approved: 0, rejected: 0 });
    expect((await approvals.list({ from: "2026-10-10", to: "2026-10-10" })).total).toBe(0);
    clock += 24 * 60 * 60 * 1000;
    expect((await approvals.list({ from: "2026-10-11", to: "2026-10-12" })).total).toBe(1);
    expect((await approvals.list({ from: "2026-10-10", to: "2026-10-12" })).summary.pending).toBe(1);
    expect((await approvals.list({ from: "2026-10-12", to: "2026-10-12", search: "Nadie" })).total).toBe(0);
    await expect(approvals.list({ from: "2026-10-12", to: "2026-10-11" })).rejects.toMatchObject({ status: 400 });
    await expect(approvals.list({ from: "ayer" })).rejects.toMatchObject({ status: 400 });
  });

  it("aplica el abono una sola vez al aprobarlo y conserva la aprobación al reintentar", async () => {
    const saved = await register(payment("30"));
    const detail = await approvals.detail(saved.submission.id);
    expect(detail.proposal.applications).toEqual([{ id: 2, sale: "A", amount: "30.0000" }]);
    const approved = await approvals.approve(saved.submission.id, { snapshot: detail.proposal.snapshot });
    expect(approved.submission.state).toBe("APPROVED");
    expect(approved.submission.movementId).toBeGreaterThan(0);
    expect(approved.result.applications).toEqual([{ id: 2, sale: "A", amount: "30.0000" }]);
    expect(String((await service.detail("C1")).summary.balance)).toBe("120.0000");
    expect((await service.list()).summary.received).toBe("30.0000");
    expect(await db("cxc_movimientos")).toHaveLength(1);

    const replay = await approvals.approve(saved.submission.id, { snapshot: detail.proposal.snapshot });
    expect(replay.submission.state).toBe("APPROVED");
    expect(await db("cxc_movimientos")).toHaveLength(1);
    expect((await approvals.list({ state: "approved" })).total).toBe(1);
    await expect(approvals.reject(saved.submission.id, { reason: "Ya no corresponde" })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("rechaza con motivo sin afectar la deuda ni permitir aprobarlo después", async () => {
    const saved = await register(payment("30"));
    const rejected = await approvals.reject(saved.submission.id, { reason: "Referencia incorrecta" });
    expect(rejected.submission.state).toBe("REJECTED");
    expect(rejected.submission.rejectionReason).toBe("Referencia incorrecta");
    expect(await db("cxc_movimientos")).toHaveLength(0);
    expect(String((await service.detail("C1")).summary.balance)).toBe("150.0000");
    expect((await service.detail("C1")).pendingReview).toBe("0.0000");
    await expect(approvals.reject(saved.submission.id, { reason: "Otro motivo" })).rejects.toMatchObject({
      status: 409,
    });
    await expect(approvals.reject(saved.submission.id, { reason: "" })).rejects.toMatchObject({ status: 400 });
    const frozen = (await approvals.detail(saved.submission.id)).proposal.snapshot;
    await expect(approvals.approve(saved.submission.id, { snapshot: frozen })).rejects.toMatchObject({ status: 409 });
    expect((await approvals.list({ state: "rejected" })).data[0].rejectionReason).toBe("Referencia incorrecta");
  });

  it("vincula una corrección al abono rechazado sin sobrescribirlo", async () => {
    const original = await register(payment("30", { reference: "111111" }));
    await approvals.reject(original.submission.id, { reason: "Referencia incorrecta" });
    const correction = await register(payment("30", { reference: "222222", correctsId: original.submission.id }), "C1");
    expect(correction.submission.corrects).toMatchObject({ id: original.submission.id });
    expect((await approvals.detail(original.submission.id)).submission.correctedBy).toMatchObject({
      id: correction.submission.id,
    });
    await expect(
      register(payment("30", { reference: "333333", correctsId: original.submission.id }), "C1"),
    ).rejects.toMatchObject({ status: 409 });
    await expect(register(payment("30", { correctsId: correction.submission.id }), "C1")).rejects.toMatchObject({
      status: 409,
    });

    const detail = await approvals.detail(correction.submission.id);
    await approvals.approve(correction.submission.id, { snapshot: detail.proposal.snapshot });
    const originalAfter = (await approvals.detail(original.submission.id)).submission;
    expect(originalAfter.state).toBe("REJECTED");
    expect(originalAfter.rejectionReason).toBe("Referencia incorrecta");
    expect(String((await db("cxc_movimientos").first()).Referencia)).toBe("222222");
  });

  it("congela la tasa del registro y no la recalcula al aprobar", async () => {
    const saved = await register(payment("1000", { currency: "BsS" }));
    expect(saved.submission).toMatchObject({ rate: "100.000000", rateSource: "REF", base: "10.0000" });
    await db("divisas").update({ Cambio: "200" });
    const detail = await approvals.detail(saved.submission.id);
    expect(detail.proposal.base).toBe("10.0000");
    await approvals.approve(saved.submission.id, { snapshot: detail.proposal.snapshot });
    const movement = await db("cxc_movimientos").first();
    expect(String(movement.TasaCambio)).toBe("100.000000");
    expect(String(movement.MontoBase)).toBe("10.0000");
  });

  it("exige revisar de nuevo si la deuda cambió antes de aprobar", async () => {
    const saved = await register(payment("30"));
    const stale = await approvals.detail(saved.submission.id);
    await db("cxc_documentos").where("IdDocumento", 2).update({ SaldoActual: "55" });
    await expect(approvals.approve(saved.submission.id, { snapshot: stale.proposal.snapshot })).rejects.toMatchObject({
      status: 409,
    });
    expect((await approvals.detail(saved.submission.id)).submission.state).toBe("PENDING");
    expect(await db("cxc_movimientos")).toHaveLength(0);
    const fresh = await approvals.detail(saved.submission.id);
    expect(fresh.proposal.snapshot).not.toBe(stale.proposal.snapshot);
    await approvals.approve(saved.submission.id, { snapshot: fresh.proposal.snapshot });
    expect(await db("cxc_movimientos")).toHaveLength(1);
  });

  it("repite el registro con el mismo identificador y rechaza reutilizarlo con otros datos", async () => {
    const requestId = randomUUID();
    const first = await approvals.register("C1", { ...payment("30"), requestId });
    expect(await approvals.register("C1", { ...payment("30"), requestId })).toMatchObject({
      submission: { id: first.submission.id },
    });
    expect(await db("dmmarket_payment_submissions")).toHaveLength(1);
    await expect(approvals.register("C1", { ...payment("31"), requestId })).rejects.toMatchObject({ status: 409 });
    await expect(approvals.register("C1", { ...payment("30"), requestId: "invalido" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("impide saltarse la aprobación por HTTP y expone la bandeja del día", async () => {
    const express = require("express");
    const request = require("supertest");
    const { createReceivablesRouter } = require("../routes/receivables");
    const app = express();
    app.use(express.json());
    app.use("/api/receivables", createReceivablesRouter(service, approvals));
    const api = request(app);

    const blocked = await api.post("/api/receivables/C1/operations").send(payment("30"));
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/aprobación/);
    expect(await db("cxc_movimientos")).toHaveLength(0);

    const registered = await api
      .post("/api/receivables/C1/payments")
      .send({ ...payment("30"), requestId: randomUUID() });
    expect(registered.status).toBe(200);
    expect(registered.body.submission.state).toBe("PENDING");
    const id = registered.body.submission.id;

    const listed = await api.get("/api/receivables/payments?from=2026-10-11&to=2026-10-11&state=pending");
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.summary.pending).toBe(1);

    const detail = await api.get(`/api/receivables/payments/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.proposal.applications).toHaveLength(1);

    expect((await api.post(`/api/receivables/payments/${id}/approve`).type("form").send({})).status).toBe(415);
    expect((await api.post(`/api/receivables/payments/${id}/reject`).send({ reason: "" })).status).toBe(400);
    const approved = await api
      .post(`/api/receivables/payments/${id}/approve`)
      .send({ snapshot: detail.body.proposal.snapshot });
    expect(approved.status).toBe(200);
    expect(approved.body.submission.state).toBe("APPROVED");
    expect((await api.post(`/api/receivables/payments/${id}/reject`).send({ reason: "Tarde" })).status).toBe(409);
    expect((await api.get("/api/receivables/payments/inexistente")).status).toBe(404);

    const repeated = await api
      .post("/api/receivables/C1/payments")
      .send({ ...payment("30"), requestId: randomUUID(), correctsId: id });
    expect(repeated.status).toBe(409);
  });

  it("registra una corrección en otro cliente cuando el error fue el cliente", async () => {
    const original = await register(payment("30", { reference: "555555" }), "C2");
    await approvals.reject(original.submission.id, { reason: "Pago de otro cliente" });
    const correction = await register(payment("30", { reference: "555555", correctsId: original.submission.id }), "C1");
    expect(correction.submission.client.id).toBe("C1");
    expect(correction.submission.corrects).toMatchObject({ id: original.submission.id, client: "C2" });
    expect((await approvals.list({ state: "pending", from: "2026-10-11", to: "2026-10-12" })).data[0].client.name).toBe("Cliente Uno");
  });
});
