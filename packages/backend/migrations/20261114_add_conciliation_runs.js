exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_conciliation_runs"))) {
    await knex.schema.createTable("dmmarket_conciliation_runs", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.string("ActorId", 36).nullable();
      table.dateTime("FechaRegistro").notNullable();
      table.integer("Archivos").notNullable().defaultTo(0);
      table.integer("Lineas").notNullable().defaultTo(0);
      table.integer("Duplicados").notNullable().defaultTo(0);
      table.date("Desde").nullable();
      table.date("Hasta").nullable();
      table.text("Resumen", "longtext").nullable();
      table.index(["FechaRegistro"]);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_conciliation_approvals"))) {
    await knex.schema.createTable("dmmarket_conciliation_approvals", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.integer("IdRun").unsigned().notNullable().references("Id").inTable("dmmarket_conciliation_runs");
      table.string("OperacionId", 36).notNullable().unique();
      table.string("Moneda", 3).nullable();
      table.decimal("Aplicado", 18, 4).nullable();
      table.decimal("Excedente", 18, 4).nullable();
      table.string("ActorId", 36).nullable();
      table.dateTime("FechaRegistro").notNullable();
      table.index(["IdRun"]);
    });
  }
  if (await knex.schema.hasTable("dmmarket_bank_statements")) {
    if (!(await knex.schema.hasColumn("dmmarket_bank_statements", "IdRun")))
      await knex.schema.alterTable("dmmarket_bank_statements", (table) => {
        table.integer("IdRun").unsigned().nullable().index();
      });
  }
};

exports.down = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_conciliation_approvals")) {
    const row = await knex("dmmarket_conciliation_approvals").count("* as count").first();
    if (Number(row.count) > 0)
      throw new Error(
        "No se puede revertir la migración con abonos aprobados desde una conciliación. Conserva el historial.",
      );
  }
  await knex.schema.dropTableIfExists("dmmarket_conciliation_approvals");
  if (await knex.schema.hasTable("dmmarket_bank_statements")) {
    if (await knex.schema.hasColumn("dmmarket_bank_statements", "IdRun"))
      await knex.schema.alterTable("dmmarket_bank_statements", (table) => {
        table.dropColumn("IdRun");
      });
  }
  await knex.schema.dropTableIfExists("dmmarket_conciliation_runs");
};
