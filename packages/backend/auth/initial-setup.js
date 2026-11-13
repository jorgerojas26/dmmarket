async function initialSetupState(db) {
  const control = await db("dmmarket_auth_control").where("id", 1).first("first_setup");
  if (!control || !["new", "pending", "closed"].includes(control.first_setup))
    throw new Error("El estado de inicialización de acceso no es válido.");
  if (control.first_setup === "closed") return "anonymous";
  if (Number((await db("dmmarket_auth_users").count("* as total").first()).total)) return "anonymous";
  return "first-user";
}

module.exports = { initialSetupState };
