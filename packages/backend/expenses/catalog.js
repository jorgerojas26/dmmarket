const GROUPS = [
  { key: "personal", nombre: "Personal", operativo: true },
  { key: "local", nombre: "Local y servicios", operativo: true },
  { key: "logistica", nombre: "Logística y transporte", operativo: true },
  { key: "comercializacion", nombre: "Comercialización", operativo: true },
  { key: "administracion", nombre: "Administración", operativo: true },
  { key: "impuestos", nombre: "Impuestos y tasas", operativo: true },
  { key: "financieros", nombre: "Financieros", operativo: false },
  { key: "otros", nombre: "Otros", operativo: false },
];

const BEHAVIORS = [
  { key: "fijo", nombre: "Fijo" },
  { key: "variable", nombre: "Variable" },
  { key: "mixto", nombre: "Mixto" },
];

const CATEGORIES = [
  { Nombre: "Sueldos y salarios", Grupo: "personal", Comportamiento: "fijo" },
  { Nombre: "Comisiones de vendedores", Grupo: "personal", Comportamiento: "variable" },
  { Nombre: "Cargas sociales", Grupo: "personal", Comportamiento: "fijo" },
  { Nombre: "Prestaciones y utilidades", Grupo: "personal", Comportamiento: "fijo" },
  { Nombre: "Bonos y beneficios", Grupo: "personal", Comportamiento: "mixto" },
  { Nombre: "Alquiler", Grupo: "local", Comportamiento: "fijo" },
  { Nombre: "Electricidad", Grupo: "local", Comportamiento: "mixto" },
  { Nombre: "Agua", Grupo: "local", Comportamiento: "mixto" },
  { Nombre: "Gas", Grupo: "local", Comportamiento: "mixto" },
  { Nombre: "Internet y telefonía", Grupo: "local", Comportamiento: "fijo" },
  { Nombre: "Seguridad", Grupo: "local", Comportamiento: "fijo" },
  { Nombre: "Limpieza e higiene", Grupo: "local", Comportamiento: "mixto" },
  { Nombre: "Mantenimiento de instalaciones y equipos", Grupo: "local", Comportamiento: "mixto" },
  { Nombre: "Seguros", Grupo: "local", Comportamiento: "fijo" },
  { Nombre: "Fletes y transporte", Grupo: "logistica", Comportamiento: "variable" },
  { Nombre: "Combustible", Grupo: "logistica", Comportamiento: "variable" },
  { Nombre: "Peajes y estacionamiento", Grupo: "logistica", Comportamiento: "variable" },
  { Nombre: "Mantenimiento de vehículos", Grupo: "logistica", Comportamiento: "mixto" },
  { Nombre: "Seguro de vehículos", Grupo: "logistica", Comportamiento: "fijo" },
  { Nombre: "Publicidad y mercadeo", Grupo: "comercializacion", Comportamiento: "mixto" },
  { Nombre: "Empaques y embalajes", Grupo: "comercializacion", Comportamiento: "variable" },
  { Nombre: "Honorarios profesionales", Grupo: "administracion", Comportamiento: "fijo" },
  { Nombre: "Software y servicios digitales", Grupo: "administracion", Comportamiento: "fijo" },
  { Nombre: "Comisiones bancarias", Grupo: "administracion", Comportamiento: "mixto" },
  { Nombre: "Papelería y útiles", Grupo: "administracion", Comportamiento: "mixto" },
  { Nombre: "Caja chica y gastos menores", Grupo: "administracion", Comportamiento: "mixto" },
  { Nombre: "Otros administrativos", Grupo: "administracion", Comportamiento: "mixto" },
  { Nombre: "Actividades económicas municipales", Grupo: "impuestos", Comportamiento: "mixto" },
  { Nombre: "IGTF", Grupo: "impuestos", Comportamiento: "variable" },
  { Nombre: "Tasas y trámites", Grupo: "impuestos", Comportamiento: "mixto" },
  { Nombre: "Intereses y gastos financieros", Grupo: "financieros", Comportamiento: "mixto" },
  { Nombre: "Diferencia cambiaria", Grupo: "financieros", Comportamiento: "variable" },
  { Nombre: "Gastos extraordinarios", Grupo: "otros", Comportamiento: "mixto" },
];

module.exports = { GROUPS, BEHAVIORS, CATEGORIES };
