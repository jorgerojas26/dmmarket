# DMMarket

Sistema de reportes para un negocio de distribución de alimentos. Analiza compras, ventas, productos, clientes, proveedores y vendedores.

## Language

**Proveedor (Provider)**:
Entidad que suministra productos al negocio. Tiene compras asociadas (mastercomp/slavecomp) y ventas indirectas a través de sus productos (masterfact/slavefact filtrado por `productos.Proveedor`).
_Avoid_: Supplier

**Cliente (Client)**:
Entidad que compra productos mediante facturas de venta. Referenciado en `masterfact.IdCliente` / `masternoe.IdCliente`.
_Avoid_: Buyer, customer

**Producto (Product)**:
Ítem con precio, costo, grupo y proveedor asociado. Tabla `productos`.
_Avoid_: Item, SKU

**Venta (Sale)**:
Factura de venta registrada en `masterfact`/`masternoe` (cabecera) + `slavefact`/`slavenoe` (líneas). Agrupa productos vendidos a un cliente por un vendedor. Anulada = factura descartada.
_Avoid_: Invoice (usar solo para contexto de API), factura

**Compra (Purchase)**:
Factura de compra registrada en `mastercomp` (cabecera) + `slavecomp` (líneas). Agrupa productos comprados a un proveedor.
_Avoid_: Purchase order, procurement

**Total Ventas (Gross Sales)**:
`SUM(Precio * Cantidad)` — ingreso bruto de ventas para un alcance dado (proveedor, cliente, producto, período).
_Avoid_: Revenue, gross revenue

**Total Compras (Gross Purchases)**:
`SUM(Precio * Cantidad)` sobre `slavecomp` — inversión en inventario para un alcance dado (proveedor, grupo, producto, período). En compras `Precio` es el costo de adquisición; no existe margen.
_Avoid_: Purchases, gasto de adquisición, procurement

**Utilidad bruta (Gross Profit)** / **Utilidad** en ventas:
`SUM((Precio - Costo) * Cantidad)` — ganancia después de restar el costo de adquisición, antes de los gastos del negocio. Es la cifra que muestran los reportes de ventas por vendedor, producto, cliente y proveedor.
_Avoid_: Ganancia, profit margin (usar solo al referirse al porcentaje), Utilidad neta

**Gasto (Expense)**:
Costo operativo del negocio registrado a mano: fecha, proveedor opcional, moneda (USD o Bs), monto total con IVA y una o más líneas por categoría. Se edita o se anula con motivo; un gasto anulado no se borra ni cuenta en la utilidad. Pertenece al módulo Gastos (`/gastos`), disponible para quien tenga permisos `expenses.*`.
_Avoid_: Egreso, factura de gasto, costo de ventas

**Categoría de gasto (Expense Category)**:
Clasificación editable de los gastos. Tiene un grupo (naturaleza en el estado de resultados: Personal, Local y servicios, Logística y transporte, Comercialización, Administración, Impuestos y tasas, Financieros, Otros) y un comportamiento: fijo, variable o mixto.
_Avoid_: Cuenta contable, tipo de gasto

**Gasto recurrente (Expense Recurrence)**:
Plantilla mensual de un gasto repetitivo (alquiler, nómina, internet). Genera sola un gasto vigente por mes desde su fecha de inicio hasta el mes en curso, con el monto base de sus líneas; la ocurrencia se edita o se anula como cualquier gasto y no se regenera. Pausarla no borra lo generado y los meses pausados quedan vacíos. Una ocurrencia con fecha futura dentro del mes en curso se muestra como «Programado».
_Avoid_: Gasto fijo (fijo es el comportamiento de una categoría), suscripción

**Utilidad neta (Net Profit)**:
Utilidad bruta del período menos todos los gastos vigentes del período. La **utilidad operativa** resta solo los grupos operativos del estado de resultados; el **margen de contribución** resta solo los gastos variables y el **punto de equilibrio** son las ventas necesarias para cubrir los gastos fijos.
_Avoid_: Ganancia, resultado

**Vendedor (Salesperson)**:
Persona que realiza ventas. Tabla `vendedores`. Referenciado en `masterfact.IdVend`.
_Avoid_: Employee, sales rep

**Grupo (Group/Category)**:
Categoría a la que pertenece un producto. Tabla `grupos`. Usado para agrupar reportes de ventas y comisiones.
_Avoid_: Category

**Cuenta por cobrar (Receivable)**:
Importe pendiente que el negocio tiene derecho a cobrar a un cliente por una venta vigente. Incluye deuda histórica mientras continúe pendiente de cobro.
_Avoid_: Total Ventas (incluye ventas que ya no tienen saldo pendiente)

**Documento por cobrar (Receivable Document)**:
Registro individual de la deuda de una venta, con su importe, vencimiento y saldo pendiente. Un cliente puede tener varios; no es un archivo ni un comprobante de pago.
_Avoid_: PDF, archivo, comprobante de pago

**Abono (Payment)**:
Dinero recibido de un cliente para pagar total o parcialmente sus cuentas por cobrar. Su moneda puede ser distinta de la moneda base de cobranza.
_Avoid_: Venta (origina la deuda, no representa su cobro)

**Aplicación de abono (Payment Allocation)**:
Parte de un abono destinada a reducir el saldo de una cuenta por cobrar. Los abonos se distribuyen automáticamente comenzando por los documentos con vencimiento más antiguo.
_Avoid_: Abono (representa el dinero recibido, no su distribución)

**Anulación de abono (Payment Reversal)**:
Corrección que deja sin efecto un abono registrado por error y revierte sus aplicaciones, conservando el registro original y el motivo.
_Avoid_: Eliminación (borra el historial de lo ocurrido)

**Cierre manual de deuda (Manual Debt Closure)**:
Decisión de dar por terminada una cuenta por cobrar aunque quede dinero pendiente. Puede abarcar un documento o todos los documentos pendientes de un cliente; no representa dinero recibido.
_Avoid_: Abono, pago (representan dinero recibido)

**Reapertura de deuda (Debt Reopening)**:
Corrección que revierte un cierre manual y restituye únicamente el importe extinguido por ese cierre, conservando los abonos vigentes. Mantiene el motivo y el historial de la corrección.
_Avoid_: Anulación de abono (revierte dinero aplicado, no un cierre manual)

**Excedente no aplicado (Unallocated Excess)**:
Parte del dinero recibido que supera la deuda disponible para aplicar el abono. Se conserva como información del abono, sin generar saldo a favor ni devolución gestionados por DMMarket.
_Avoid_: Anticipo, saldo a favor (implicarían dinero disponible para futuras aplicaciones)

**Moneda base de cobranza (Receivables Base Currency)**:
USD, moneda en la que se expresa el saldo de las cuentas por cobrar. Un abono en bolívares se expresa también en USD mediante la tasa de cambio aplicada al abono.
_Avoid_: Moneda de pago (puede ser distinta de la moneda base)

**Moneda de pago (Payment Currency)**:
Moneda en la que se recibe un abono del cliente: USD o bolívares.
_Avoid_: Moneda base (describe el saldo, no necesariamente el dinero recibido)

**showNoe**:
Flag booleano que alterna entre dos juegos de tablas de ventas: `masterfact/slavefact` (false) y `masternoe/slavenoe` (true). Representa dos sistemas de facturación diferentes o períodos contables.
_Avoid_: (n/a — es un flag técnico, no un concepto de negocio)

**Tasa BCV (BCV Reference Rate)**:
Tipo de cambio de referencia Bs/USD que el Banco Central de Venezuela publica una vez por día hábil con fecha valor. El BCV lo publica en dos columnas (compra y venta): DMMarket captura ambas en `bcv_tasas` para auditar la fuente, pero llama **tasa** a la de venta, que es el valor de referencia con el que se convierte. Es historial, no la tasa vigente de `divisas`.
_Avoid_: Tasa oficial (esa es la de `divisas`, sin fecha, que mantiene el sistema de ventas), compra, venta (la aplicación expone una sola tasa)

**Extracto bancario (Bank Statement)**:
Archivo que el banco entrega con los movimientos de una cuenta en un período, descargado a mano desde su web. Se importa completo, se guarda una fila por crédito y se rechaza si sus propios totales no cuadran.
_Avoid_: Estado de cuenta (usado por el banco para el PDF que no se importa), archivo de pagos

**Crédito del extracto (Statement Credit)**:
Movimiento del extracto en el que entra dinero a la cuenta. Es la única línea que se conserva y la que puede respaldar un abono.
_Avoid_: Abono (el abono es el registro del sistema; el crédito es el hecho del banco), depósito

**Abono verificado (Verified Payment)**:
Abono pendiente cuyo importe exacto aparece como crédito de los extractos de la conciliación, en la misma moneda, y cuya referencia coincide con la del banco: los cuatro últimos caracteres si la referencia tiene cuatro, íntegra si tiene más. La fecha del abono no interviene. No se guarda: se recalcula al consultar.
_Avoid_: Abono conciliado (implica una decisión que el sistema no toma), abono aprobado (ese es el estado de la revisión)

**Coincidencia por importe (Amount-only Match)**:
Crédito del extracto con el importe exacto de un abono cuya referencia no coincide o no existe. No verifica el abono, porque con el mismo importe dos clientes son indistinguibles; la pantalla lo muestra junto al resto de no verificados, sin explicar el motivo por fila.
_Avoid_: Abono verificado, abono conciliado

**Abono sin respaldo (Unbacked Payment)**:
Abono pendiente que los archivos de la conciliación no confirman, sea porque el importe o la referencia no coinciden o porque ese pago cayó en otro período. El detalle de la conciliación sólo lo lista cuando su fecha cae dentro del período de esa conciliación. No afirma que el cliente no haya pagado.
_Avoid_: Abono no verificado (no decía contra qué se verifica)

**Conciliación (Conciliation Attempt)**:
Subida de uno o más extractos que se guarda como un intento fechado: sus archivos, el período que cubren, los abonos que respaldó, los que quedaron sin respaldo y los abonos que se aprobaron desde ella. Los conteos se congelan la primera vez que se abre.
_Avoid_: Sesión, lote de archivos
