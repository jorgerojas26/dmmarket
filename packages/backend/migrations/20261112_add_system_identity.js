exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_identity")) return;
  await knex.schema.createTable("dmmarket_identity", (table) => {
    table.engine("InnoDB");
    table.charset("utf8");
    table.collate("utf8_bin");
    table.integer("id").primary();
    table.string("code", 6).notNullable();
    table.string("name", 48).notNullable();
    table.string("accent", 16).notNullable();
    table.string("mark", 16).notNullable();
    table.string("legal_name", 64).notNullable();
    table.string("tax_id", 24).notNullable();
    table.string("address", 160).notNullable();
  });
  await knex("dmmarket_identity").insert({
    id: 1,
    code: "DM",
    name: "Sistema de reportes",
    accent: "blue",
    mark: "circle",
    legal_name: "ALIMENTOS DM MARKET, C.A.",
    tax_id: "J-41270446-0",
    address: "CALLE ILUSTRES PROCERES LOCAL NRO S/N SECTOR CENTRO ALTAGRACIA DE ORITUCO ZONA POSTAL 2320.",
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTableIfExists("dmmarket_identity");
};
