exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_payment_submissions")) return;
  await knex.schema.createTable("dmmarket_payment_submissions", (table) => {
    table.engine("InnoDB");
    table.charset("utf8");
    table.collate("utf8_general_ci");
    table.increments("Id").primary();
    table.string("OperacionId", 36).notNullable().unique();
    table.string("IdCliente", 15).notNullable();
    table.string("Estado", 10).notNullable();
    table.date("FechaPago").notNullable();
    table.string("MonedaPago", 3).notNullable();
    table.decimal("TasaCambio", 18, 6).notNullable();
    table.string("TasaOrigen", 10).nullable();
    table.decimal("MontoPago", 18, 4).notNullable();
    table.decimal("MontoBase", 18, 4).notNullable();
    table.string("FormaPago", 50).notNullable();
    table.string("Referencia", 50).nullable();
    table.string("Banco", 50).nullable();
    table.text("Observaciones", "longtext").nullable();
    table.string("Huella", 64).notNullable();
    table.text("Datos", "longtext").notNullable();
    table.string("RegistradoPor", 36).nullable();
    table.dateTime("FechaRegistro").notNullable();
    table.string("DecididoPor", 36).nullable();
    table.dateTime("FechaDecision").nullable();
    table.string("MotivoRechazo", 250).nullable();
    table.integer("CorrigeA").nullable().unique();
    table.integer("MovimientoId").nullable().unique();
    table.index(["Estado", "FechaRegistro"]);
    table.index(["IdCliente", "Estado"]);
  });
};

exports.down = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_payment_submissions"))) return;
  const row = await knex("dmmarket_payment_submissions").count("* as count").first();
  if (Number(row.count) > 0)
    throw new Error("No se puede revertir la migración con abonos registrados. Conserva el historial financiero.");
  await knex.schema.dropTable("dmmarket_payment_submissions");
};
