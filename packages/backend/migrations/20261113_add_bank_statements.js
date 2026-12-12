exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_bank_statements"))) {
    await knex.schema.createTable("dmmarket_bank_statements", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.string("Archivo", 180).notNullable();
      table.string("Huella", 64).notNullable().unique();
      table.string("Banco", 50).notNullable();
      table.string("Moneda", 3).notNullable();
      table.date("Desde").notNullable();
      table.date("Hasta").notNullable();
      table.string("ImportadoPor", 36).nullable();
      table.dateTime("FechaRegistro").notNullable();
      table.index(["Moneda", "Desde", "Hasta"]);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_bank_statement_lines"))) {
    await knex.schema.createTable("dmmarket_bank_statement_lines", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.integer("IdStatement").unsigned().notNullable().references("Id").inTable("dmmarket_bank_statements");
      table.date("Fecha").notNullable();
      table.string("Referencia", 60).nullable();
      table.string("Descripcion", 180).nullable();
      table.decimal("Monto", 18, 4).notNullable();
      table.string("Huella", 64).notNullable().unique();
      table.index(["IdStatement"]);
      table.index(["Fecha"]);
    });
  }
};

exports.down = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_bank_statement_lines")) {
    const row = await knex("dmmarket_bank_statement_lines").count("* as count").first();
    if (Number(row.count) > 0)
      throw new Error(
        "No se puede revertir la migración con extractos bancarios importados. Conserva el respaldo de la conciliación.",
      );
  }
  await knex.schema.dropTableIfExists("dmmarket_bank_statement_lines");
  await knex.schema.dropTableIfExists("dmmarket_bank_statements");
};
