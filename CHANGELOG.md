# Changelog

Todos los cambios visibles para el usuario de DMMarket, ordenados de más reciente a más antiguo.

El formato sigue la convención: `## [vX.Y.Z] - AAAA-MM-DD` con las categorías
`### Nuevas funciones`, `### Mejoras` y `### Correcciones` (se omiten las vacías).
Este archivo es la fuente única del resumen de producto que aparece al inicio de cada
release en GitHub. Después, `scripts/release.mjs` agrega la lista de commits incluidos.

## [v1.22.0] - 2026-12-18

### Nuevas funciones

- **Los extractos ya conciliados respaldan los abonos nuevos**: si primero subiste el
  extracto del banco y después registras un abono que coincide en moneda, importe y
  referencia con un crédito de esa conciliación, el abono queda respaldado automáticamente.
  Quien revisa los abonos ve que está «Respaldado por conciliación» y puede abrir el detalle
  de la conciliación desde ahí, sin salir de la revisión; la aprobación sigue siendo manual.
  Cada crédito del extracto respalda un solo abono y, si el abono se rechaza, vuelve a quedar
  disponible. Al revisar una conciliación, los créditos que todavía no tienen abono se
  muestran al final en rojo y pasan a verde en cuanto se registra su abono.

### Mejoras

- **Importe en bolívares con formato automático al escribir**: el campo de importe recibido
  en bolívares ahora funciona como céntimos y da formato venezolano mientras escribes —al
  teclear 2, 1 y 3 ves 0,02, 0,21 y 2,13 con puntos de miles y coma decimal—. Los abonos en
  dólares mantienen la entrada numérica de siempre.

- **Cartera con deuda actual ordenada por fecha de registro**: la primera columna ahora
  muestra la fecha de registro del cliente —la factura pendiente más antigua— y la lista se
  abre ordenada por esa fecha, de la más reciente a la más antigua. Puedes cambiar el orden
  desde la columna.

- **Revisión del abono más clara**: la confirmación previa ahora destaca el importe recibido,
  presenta la tasa aplicada, el equivalente en dólares y lo aplicado a la deuda en un resumen
  compacto, ordena los datos del pago en columnas legibles y muestra la distribución por
  factura en filas separadas, con el saldo resultante al final.

### Correcciones

- **Referencias bancarias que coinciden aunque cambien ceros o prefijos**: al conciliar, una
  referencia del extracto como 00039942744 no reconocía al abono 39942744 y lo marcaba sin
  respaldo. Ahora se comparan por el final de la referencia desde cuatro caracteres, así que
  coinciden aunque una tenga ceros iniciales o texto adicional.

- **No se repiten referencias entre abonos**: ya no se permite registrar ni revisar un abono
  cuya referencia ya esté usada por otro abono pendiente o aprobado. Si intentas hacerlo, el
  aviso ofrece abrir el abono existente en una ventana para consultarlo, sin cerrar el
  formulario ni perder los datos que llevabas escritos.

## [v1.21.0] - 2026-12-15

### Nuevas funciones

- **Comparador de rutas, productos, clientes y categorías en el tablero de ventas**: ahora puedes
  poner hasta tres entidades lado a lado —eligiendo la primera como base— y ver de un vistazo
  dónde está la diferencia. Se seleccionan desde el propio tablero: haciendo clic en las rutas
  o con el botón «+ Comparar» en productos, clientes y categorías; una bandeja inferior muestra
  la selección y abre la comparación.

  Dentro se ve un resumen con ventas, utilidad, margen, clientes activos, facturas, facturas
  por cliente, ticket promedio, unidades y peso, con la diferencia de cada entidad frente a la
  base. Al comparar rutas, el panel «Causas ordenadas» explica cuánto de la diferencia viene de
  tener más o menos clientes, de su frecuencia de compra y del ticket promedio, ordenado por
  impacto; «Mejores productos y categorías» enfrenta los cinco productos o categorías más
  importantes de cada ruta por participación dentro de sus propias ventas, señala en qué puesto
  aparece cada uno en las demás rutas y cuáles son exclusivos de una; «¿A quién llamar?» lista
  los clientes de una ruta que dejaron de comprar, cayeron o tienen una sola factura, con el
  monto en juego; y la tendencia y la tabla de detalle permiten comparar la evolución y ordenar
  o buscar cada fila con su diferencia frente a la base. Quien no tiene permiso financiero
  compara solo por ventas.

  La pantalla se mantiene en su sitio mientras cambia la información: al pasar de productos a
  categorías o cambiar de métrica no desaparece la vista, y los porcentajes están etiquetados
  para distinguir cuánto pesa cada fila en las ventas y qué parte de los clientes activos lo
  compró.

### Correcciones

- **Clientes activos e ingresos completos en el tablero de clientes**: el tablero mostraba
  menos clientes activos de los reales y calculaba los ingresos y la participación de cada
  cliente con solo una parte de los datos; por ejemplo, podía indicar 20 de 32 clientes activos
  cuando en realidad eran 52 de 70. Ahora los clientes activos, los ingresos y la participación
  de cada cliente cuadran con el detalle de su ruta.

- **Extractos bancarios con fechas escritas como año/mes/día**: al subir un extracto cuya
  columna de fecha viene en formato año/mes/día (por ejemplo 2026/12/15), la conciliación lo
  rechazaba por formato de fecha desconocido. Ahora se acepta igual que las fechas día/mes/año
  y también se rechazan las fechas inexistentes.

- **Listados y clasificaciones de ventas, compras y proveedores sin registros faltantes**: al
  ordenar o paginar los listados de ventas, la clasificación de proveedores del tablero de
  compras y el detalle de clientes o vendedores de un proveedor podían quedar incompletos y
  mostrar totales más bajos de los reales. Ahora incluyen todos los registros del período y
  los totales coinciden.

## [v1.20.1] - 2026-12-12

### Correcciones

- **Ventas y utilidad que cuadran en el desglose de proveedores**: las columnas de
  Total Ventas, Utilidad y # Ventas contaban solo una parte de las ventas del período,
  así que las cifras salían cortas, cambiaban al mover el rango de fechas y el orden por
  utilidad no era el real. Ahora cada proveedor muestra sus ventas completas y el pie de
  la tabla suma el total del período, igual que el detalle del proveedor.

- **Proveedores con códigos con letras, espacios o barras ya abren su detalle**: al hacer
  clic en un proveedor cuyo código no es solo números —por ejemplo "ITC DISTR", "PRIN 02"
  o "19/10/21"— la ventana de detalle se quedaba sin cargar. Ahora abre con sus ventas,
  compras, clientes, vendedores y productos.

## [v1.20.0] - 2026-12-12

### Nuevas funciones

- **Conciliación bancaria**: sube el extracto que descargas del banco y el sistema te dice
  cuáles de los abonos pendientes cayeron de verdad en la cuenta. Cada abono se enfrenta
  con lo que dice el extracto —fecha, referencia e importe de los dos lados— y las
  diferencias se marcan en color: la referencia que no coincide, el importe que no cuadra,
  o el hueco donde el banco no tiene nada. El resultado queda en dos grupos: confirmados y
  sin respaldo, y un contador de cada uno.

  Desde el mismo detalle se aprueban: en bloque los que el banco confirma por referencia,
  o de uno en uno cualquiera de la lista, también los que no tienen respaldo, pasando
  siempre por una confirmación que muestra cliente, importe, fecha y ambas referencias
  antes de tocar el dinero. Aprobar desde ahí deja al día los abonos pendientes.

  Cada subida se guarda como una conciliación con su fecha, los abonos que encontró y los
  que aprobó, y se lista en su propia pestaña de Cuentas por cobrar, con un permiso
  propio: solo quien lo tenga concilia y aprueba desde ahí. Se leen extractos del Banco
  de Venezuela, Banesco y Bancaribe en el archivo que entrega el banco, y cada grupo se
  puede descargar en PDF con el membrete del negocio.

## [v1.19.1] - 2026-12-04

### Correcciones

- **Guardar la identidad del sistema ya no falla**: al guardar el código, el nombre, el
  color, la forma o los datos impresos, la operación se rechazaba con un aviso de que el
  servicio de acceso no estaba disponible y no se guardaba nada. Ahora la identidad se
  guarda y el cambio queda registrado en auditoría con lo que había antes y lo que quedó.

## [v1.19.0] - 2026-12-04

### Nuevas funciones

- **Cada sistema se distingue de los demás**: al trabajar con varios negocios abiertos
  a la vez ya no se confunden las ventanas. Cada instalación tiene un código corto, un
  color y una forma que aparecen en la pestaña del navegador, en la barra superior y en
  la pantalla de acceso. Se editan en Configuración → Identidad, donde se elige el
  nombre del negocio, un código de 2 a 6 letras o números, uno de seis colores y una de
  cinco formas, con una vista previa que responde al instante. El color elegido tiñe
  además botones, enlaces, focos, casillas y listas desplegables —incluidos sus estados
  al pasar el puntero o deshabilitados—, así que todo el sistema se ve de ese color.

- **Los reportes llevan el membrete y el pie del negocio**: en Configuración →
  Identidad se indican la razón social, el R.I.F. y la dirección que se imprimen, así
  que cada negocio imprime su propio encabezado en lugar de uno fijo. Las hojas de
  cualquier reporte terminan con un pie que repite el código, el nombre del negocio y
  el número de página, y el archivo se guarda como «código · nombre», de modo que una
  hoja o un PDF suelto sigue diciendo a qué negocio pertenece.

- **Desbloquear una cuenta bloqueada por intentos fallidos**: quien administra usuarios
  puede quitar el bloqueo de una cuenta sin esperar el cuarto de hora de castigo, desde
  el listado o desde el detalle del usuario. Las cuentas bloqueadas se señalan en la
  lista, la acción pide confirmar la contraseña y queda registrada en auditoría.

### Mejoras

- **La auditoría de accesos explica por qué falló cada intento**: el registro de
  sesiones y seguridad indica ahora el motivo en español —contraseña equivocada, cuenta
  deshabilitada, usuario inexistente, credenciales cambiadas durante la comprobación o
  usuario con formato inválido—; antes todos los intentos fallidos se veían igual.

### Correcciones

- **Una contraseña temporal vencida ya no deja fuera a quien tiene contraseña
  definitiva**: la cuenta quedaba rechazada con «La contraseña temporal venció» aunque
  la persona ya hubiera establecido su contraseña, y ningún cambio lo resolvía. El
  vencimiento vuelve a aplicarse solo mientras esa credencial siga siendo la vigente.

- **Restablecer la contraseña permite entrar de inmediato**: al entregar una credencial
  nueva, la cuenta arrastraba el bloqueo por los intentos fallidos anteriores y seguía
  rechazando el acceso hasta un cuarto de hora después, así que restablecer parecía no
  servir. Ahora el restablecimiento libera esos intentos al mismo tiempo.

- **Copiar la contraseña temporal y la clave de verificación funciona en la red
  local**: con el sistema servido en la red interna, los botones de copiar fallaban y
  había que transcribir los caracteres a mano; ya copian igual que en el resto de los
  casos.

- **Los espacios sobrantes al pegar el usuario o la contraseña ya no impiden entrar**:
  una contraseña pegada desde un chat o una nota arrastraba espacios o saltos de línea,
  el formulario los guardaba como parte de la contraseña y el acceso se rechazaba sin
  explicación. Ahora se ignoran, y las contraseñas guardadas antes siguen sirviendo.

## [v1.18.6] - 2026-12-02

### Mejoras

- **Filtrar el tablero de ventas por ruta**: el tablero de ventas se puede mirar
  ruta por ruta, igual que el de clientes, y los indicadores, rankings, categorías
  y el Pareto responden al filtro. Con una ruta elegida se ocultan "Compras sin
  vender" y el gráfico comparativo entre rutas, que con un solo valor no aportan.
  Las exportaciones del Pareto también respetan la ruta seleccionada.

- **Peso y valor del inventario en la barra de totales**: el desglose de
  inventario muestra ahora el peso total del stock y el valor total del inventario
  —este último solo para quien puede ver los costos—, además del total de
  existencias. Los totales respetan la búsqueda y los filtros de categoría y
  proveedor.

- **La contraseña se pide solo en las acciones importantes**: registrar un abono
  ya no obliga a escribirla cada cinco minutos; se pide al aprobar o rechazar
  abonos, al corregir deuda, al editar comisiones y al administrar cuentas, roles
  y permisos, y la confirmación se recuerda media hora en las operaciones de
  dinero y un cuarto de hora en el resto. Editar bancos y métodos de cobro,
  cambiar las preferencias o la moneda de los reportes y crear respaldos ya no la
  piden.

- **La pantalla de acceso explica por qué se cerró la sesión**: al volver ya no
  aparece un inicio de sesión sin motivo; se indica si fue por inactividad, por el
  límite de doce horas, porque un administrador restableció la contraseña o porque
  cambió la cuenta o sus permisos. Además, al desplazarse por una pantalla larga
  la sesión se mantiene abierta, porque moverse por la página cuenta como estar
  presente.

## [v1.18.5] - 2026-12-02

### Correcciones

- **Impresión de Inventario completa en vertical**: al imprimir la lista de productos en hoja vertical, las columnas se ajustan al ancho de la página y ya no se corta el Stock ni ningún otro dato. Además, la hoja termina en la tabla: se quitó la línea de totales que aparecía debajo con el total de productos, el stock y el valor total.

## [v1.18.4] - 2026-12-02

### Correcciones

- **Orden alfabético en las columnas de texto**: al ordenar por Producto, Cliente, Vendedor, Proveedor, Grupo, Empresa o Nombre, la lista sigue exactamente lo que se lee en pantalla. Antes, los nombres registrados con un espacio al principio se colocaban primero y la columna parecía desordenada; ahora el orden y las impresiones los tratan como el resto.

## [v1.18.3] - 2026-12-02

### Correcciones

- **Ordenar el desglose por cualquier columna**: al pulsar el encabezado de Productos o de Facturas en el desglose de ventas, las filas se ordenan de verdad en los dos sentidos. Antes solo respondían las columnas de texto; Promedio, Bruto, Utilidad, Cantidad, Peso y Monto dejaban la tabla en el mismo orden. Además, cuando varias filas comparten el mismo valor, al cambiar de página ya no se repiten ni se pierden.

- **Ordenar por factura en Compras**: el desglose de compras y las compras de un proveedor ya se pueden ordenar por número de factura.

- **Ordenar el historial de ventas de un vendedor por cliente**: la columna Cliente del historial responde como el resto.

- **Ticket promedio, inactividad y participación se pueden ordenar**: el reporte de Vendedores ya ordena por Ticket Promedio, Días Sin Vender y % del Total; antes esas tres columnas no respondían.

- **Grupo y Proveedor ordenan por lo que muestra Inventario**: al ordenar por estas columnas, los productos de grupos o proveedores no registrados quedaban al margen en un orden cambiante; ahora se ordenan junto al resto por la etiqueta que se ve en la tabla.

## [v1.18.2] - 2026-12-01

### Mejoras

- **La aplicación abre más rápido**: las pantallas, los tableros y los reportes ahora se envían ocupando cerca de dos tercios menos de datos, así que cargan antes en equipos con wifi justo o cuando se entra desde fuera de la oficina. Además, los archivos de la interfaz quedan guardados en el equipo, de modo que las siguientes visitas muestran la aplicación casi al instante en lugar de volver a descargarlos.

## [v1.18.1] - 2026-12-01

### Mejoras

- **Credencial temporal más duradera y reutilizable**: la contraseña temporal que entrega un administrador ahora vence a las 48 horas en lugar de 30 minutos. Sigue sirviendo hasta que la persona la cambie, aunque cierre sesión o entre desde otro equipo, y cada ingreso con ella sigue obligando a establecer una contraseña definitiva.

### Correcciones

- **Esperas por intentos de acceso**: iniciar sesión correctamente ya no consume el margen de intentos ni provoca esperas. Solo cuentan los intentos fallidos (diez por cuenta en quince minutos) y un acceso correcto borra los fallos acumulados.
- **Contraseñas con tildes y eñes**: una contraseña con estos caracteres ya se acepta aunque se escriba o pegue con una forma equivalente del mismo carácter; antes podía rechazarse como incorrecta.

## [v1.18.0] - 2026-11-29

### Nuevas funciones

- **Acceso con cuentas propias**: DMMarket ahora pide iniciar sesión. Cada persona tiene su usuario, su contraseña y su propio registro de actividad; la sesión se cierra sola tras 30 minutos sin actividad y como máximo a las 12 horas, y al salir no queda nada de la cuenta anterior en el equipo. Se puede añadir un segundo factor con una aplicación autenticadora (un código de 6 dígitos) por cuenta, y un administrador puede restablecerlo si alguien pierde el teléfono. La primera vez, mientras no exista ninguna cuenta, la aplicación muestra el formulario para crear el administrador.

- **Permisos por módulo, vista y acción**: cada cuenta recibe uno o varios roles, y cada rol decide qué módulos ve, qué importes, costos, utilidad y datos personales puede consultar, si puede imprimir y exportar y qué acciones puede ejecutar (registrar, anular, cerrar o reabrir abonos; editar porcentajes de comisión; cambiar preferencias; administrar cuentas; consultar la auditoría). Vienen ocho roles de partida —Superusuario, Administrador, Consultor, Cobranza, Vendedor, Anulación de abonos, Cierre de deudas y Conciliación de abonos—, todos editables, y se pueden conceder permisos sueltos a una persona sin cambiarle el rol. Una cuenta con vendedor asignado solo ve lo de ese vendedor, salvo que se le conceda acceso a los datos de los demás.

- **Administración de acceso y auditoría**: una pantalla para crear cuentas, habilitarlas o bloquearlas, entregar una contraseña temporal de un solo uso que vence en 30 minutos y obliga a cambiarla, restablecer el segundo factor y revisar la actividad de cada persona con filtros por cuenta, actividad y resultado. Las operaciones financieras y los cambios de acceso quedan registrados con quién los hizo.

- **Abonos pendientes de revisión**: registrar un abono ya no lo aplica directamente. Queda pendiente y alguien con permiso para revisarlo lo aprueba, lo rechaza con un motivo o lo corrige. La pestaña Abonos de Cuentas por cobrar muestra cuándo se registró cada uno, su estado y el dinero pendiente por verificar, con búsqueda por cliente o referencia y filtros por fecha y estado.

### Mejoras

- **Configuración más directa**: los ajustes de Preferencias y la moneda del negocio se guardan solos al cambiar, con una vista previa de la moneda elegida, y Configuración aparece primero en el menú de cuenta.
- **El tablero de Clientes abre en el año en curso**, igual que los demás tableros.

### Correcciones

- **Pareto con utilidad negativa**: una fila con pérdida ya no invalida la clasificación completa del pareto; contribuye con cero a la acumulada, se clasifica en C y conserva su importe real en la tabla. El gráfico solo dibuja los importes positivos, avisa cuando no se puede dibujar y dice cuántas filas quedan fuera.

## [v1.17.0] - 2026-11-13

### Nuevas funciones

- **Productos vendidos por cada vendedor de un proveedor**: al abrir el detalle de un vendedor en Proveedores encontrarás dos pestañas, Clientes y Productos. La pestaña Productos muestra qué productos vendió ese vendedor en el período, con unidades, total de ventas y utilidad, y se puede buscar, ordenar, paginar e imprimir igual que el resto de las tablas. El pie de la tabla totaliza las unidades, además de ventas y utilidad.

## [v1.16.0] - 2026-11-09

### Nuevas funciones

- **Bancos y métodos de pago configurables**: desde Configuración → Cobranza puedes crear, editar, desactivar y reactivar las opciones de cobro sin perder el historial. También puedes ordenarlas arrastrando sus filas; ese orden se conserva y se utiliza al registrar abonos.

### Correcciones

- **Margen de ventas coherente con la utilidad**: el margen del tablero de Ventas y de sus productos ahora se calcula sobre los importes vendidos, para que coincida con la relación entre ventas totales y utilidad.

## [v1.15.0] - 2026-10-29

### Nuevas funciones

- **Cierre de pequeñas diferencias al abonar**: al revisar un abono, si queda un saldo menor a medio centavo de dólar, se ofrece «Registrar cierre de deuda», marcado inicialmente. Puedes desmarcarlo para conservar el saldo pendiente. La diferencia se muestra con cuatro decimales y el cierre queda registrado por separado en el historial, sin contarlo como dinero recibido, y puede reabrirse.

## [v1.14.0] - 2026-10-29

### Nuevas funciones

- **Ventas y utilidad por ruta**: el tablero de Ventas incorpora, debajo del Pareto, un gráfico de barras horizontales apiladas para comparar las rutas por ventas totales y utilidad del período seleccionado. Muestra solo rutas registradas, igual que los selectores, y permite consultar ambos montos al pasar el cursor.

### Mejoras

- **Tableros más compactos**: los Pareto de Ventas, Compras y Clientes ocupan menos altura. El gráfico de rutas ajusta su tamaño y el espacio para los nombres, sin desplazamiento vertical interno.
- **Mensaje de instalación más claro**: durante el primer inicio se informa que la preparación puede tardar varios minutos, sin indicar que se crearán índices del negocio.

## [v1.13.3] - 2026-10-28

### Correcciones

- **Primer inicio compatible con bases de datos antiguas**: se corrige un problema que impedía completar la preparación inicial al instalar DMMarket por primera vez.
- **Respaldos compatibles con ventas en curso en instalaciones nuevas**: la información auxiliar de DMMarket se prepara de forma compatible con los respaldos sin bloqueo global de escrituras. No se convierten tablas existentes ni se cambian los datos o índices del negocio.

## [v1.13.2] - 2026-10-28

### Correcciones

- **Estado claro de cobranza no habilitada**: cuando el negocio todavía no tiene preparada su cartera, Cuentas por cobrar muestra un mensaje breve y centrado con un icono, en lugar de un error genérico de conexión. No se muestran saldos vacíos, controles de cobro ni botones para reintentar una consulta que requiere habilitación previa. El resto del sistema sigue disponible.

## [v1.13.1] - 2026-10-28

### Correcciones

- **Inventario disponible aunque el negocio no registre pesos**: los productos vuelven a cargar sin necesidad de modificar los datos del negocio. La columna Peso se conserva y muestra «N/A» cuando no hay información.
- **Pesos faltantes claros en Ventas y Despacho**: las consultas y sus impresiones mantienen la columna Peso con «N/A» en lugar de fallar o mostrar un cero. Si falta el peso de algún producto, el total también indica «N/A» para no presentar una suma incompleta como definitiva. Los pesos registrados se siguen mostrando normalmente.

## [v1.13.0] - 2026-10-28

### Nuevas funciones

- **Moneda del negocio en Preferencias**: desde Configuración puedes elegir dólares o bolívares y ver una muestra antes de guardar. La elección se conserva para el negocio y se aplica a los reportes en pantalla y sus exportaciones. Las instalaciones nuevas comienzan en dólares; no se convierten importes ni se modifican los datos originales o la cobranza.

### Correcciones

- **La misma moneda al consultar e imprimir**: los reportes respetan la moneda elegida para el negocio, sin presentar importes en bolívares como dólares ni aplicar conversiones adicionales al imprimir.
- **Orden correcto por costo promedio en Compras**: los productos respetan el orden ascendente o descendente elegido para esa columna.

## [v1.12.0] - 2026-10-25

### Mejoras

- **Facturas más recientes primero**: Despacho y Desglose de Ventas muestran inicialmente las facturas por número descendente. En Despacho, la columna «Factura» aparece seguida de «Fecha», igual que en Desglose.
- **Consultas actualizadas fuera de los tableros**: al volver a consultar despachos, listados y detalles, ya no se reutilizan resultados guardados durante una hora. Los tableros conservan esa optimización para las consultas más costosas.

### Correcciones

- **Orden correcto en Despacho**: las facturas respetan el orden elegido en los encabezados de la tabla.
- **Selección completa al despachar**: «Seleccionar todo» incluye todas las facturas del filtro aunque se hayan registrado nuevos documentos desde que se cargó la tabla, y actualiza el total mostrado.

## [v1.11.1] - 2026-10-23

### Mejoras

- **Tasas del BCV con fechas claras**: se muestran la tasa vigente y la última publicada, cada una con su fecha valor. Si la última publicada aplica en una fecha futura, se indica que todavía no está vigente.

### Correcciones

- **Consulta de tasas actualizada en pantalla**: al pulsar «Consultar BCV», se refrescan los montos, el historial y la fecha de la última consulta sin tener que recargar la página.

## [v1.11.0] - 2026-10-22

### Mejoras

- **Decimales consistentes en los abonos**: la tasa y el importe que completa el atajo de saldo se muestran con dos decimales, igual que los saldos y el resto del formulario.

### Correcciones

- **Opciones de tasa alineadas**: al marcar una tasa en el selector, su etiqueta se quedaba centrada; ahora el texto se mantiene a la izquierda y el valor a la derecha.

## [v1.10.0] - 2026-10-22

### Nuevas funciones

- **Tasas del BCV en Configuración**: nueva pantalla con la tasa oficial del bolívar que publica el Banco Central de Venezuela. Muestra la tasa del día y permite consultar la de cualquier fecha de los últimos tres meses, con una gráfica de cómo fue cambiando y la fecha de la última consulta al BCV.
- **La tasa oficial al registrar un abono**: cuando el pago es de un día anterior, el formulario ofrece la tasa que publicó el BCV ese día —o la última anterior, si fue fin de semana o feriado— junto a la tasa que tiene el sistema, para aplicarla con un clic. Ya no hay que buscarla a mano.
- **Tasa editable en los abonos en bolívares**: puedes corregir la tasa con la que se convierte un abono desde la línea de la tasa. Si el pago es de hoy se propone la del sistema; si es de otra fecha, indicarla es obligatorio. El historial del cliente distingue si la tasa la puso el sistema o la escribió el operador.

### Mejoras

- **Tableros con gráficos de dona**: los tableros comerciales muestran la participación por categoría en un gráfico circular, con el detalle completo a un clic.

## [v1.9.0] - 2026-10-22

### Nuevas funciones

- **Módulo de Vendedores**: nuevo espacio en el menú para seguir al equipo de ventas. Incluye un tablero con la cobertura del equipo, quiénes mejoraron respecto al período anterior, la venta promedio por vendedor, la concentración de las ventas y los vendedores que llevan más de 30 días sin vender. El ranking muestra además cómo cambió cada vendedor frente al período anterior.
- **Detalle de cada vendedor**: abre a cualquier vendedor desde el tablero o desde el desglose para ver su tendencia mensual, sus mejores clientes y productos, y su historial de facturas con búsqueda, orden, paginación e impresión.
- **Desglose de vendedores**: consulta en una sola tabla las ventas, utilidad, margen, facturas, clientes, ticket promedio, última venta y días sin vender de cada vendedor, con búsqueda, orden y totales.

## [v1.8.2] - 2026-10-19

### Mejoras

- **Más atajos de fechas**: consulta los últimos 3 o 6 meses con un solo clic.

### Correcciones

- **Período seleccionado visible**: el atajo que coincide con las fechas elegidas queda resaltado en azul, incluso al entrar al dashboard de ventas. «Este año» abarca desde el 1 de enero hasta hoy.

## [v1.8.1] - 2026-10-19

### Nuevas funciones

- **Búsqueda de productos en Despacho**: encuentra productos por nombre, identificador o categoría sin volver a cargar los datos. La búsqueda ignora mayúsculas y acentos, y los totales y la impresión reflejan los resultados filtrados sin cambiar las facturas seleccionadas.

### Correcciones

- **Buscadores con altura estable**: las barras de búsqueda de las tablas conservan su tamaño tanto cuando hay resultados como cuando el listado está vacío.

## [v1.8.0] - 2026-10-19

### Nuevas funciones

- **Historial de clientes con deuda**: consulta desde Cuentas por cobrar a los clientes que tuvieron deuda, aunque ya no tengan saldo pendiente. Revisa todas sus facturas, abonos y cierres manuales, busca por cliente y filtra por ruta o estado de deuda.

## [v1.7.1] - 2026-10-18

### Correcciones

- **Fechas de documentos sin desfases**: las facturas, notas de entrega y compras conservan su fecha original al consultar e imprimir los reportes, aunque el servidor y la computadora usen zonas horarias distintas. Al filtrar un día o un período, las fechas mostradas coinciden con el rango elegido, sin retroceder al día anterior.

## [v1.7.0] - 2026-10-18

### Mejoras

- **Cobranza sin activación adicional**: registra abonos, anúlalos y gestiona cierres y reaperturas de deuda directamente desde Cuentas por cobrar, conservando la revisión y confirmación de cada operación.

### Correcciones

- **Actualizaciones listas sin recargar a mano**: la página se recarga automáticamente cuando termina el reinicio de la aplicación. Si el reinicio tarda más de lo esperado, muestra un aviso y permite recargarla.

## [v1.6.0] - 2026-10-16

### Nuevas funciones

- **Vendedores de cada proveedor**: consulta cuánto vendió cada vendedor, su utilidad, las unidades vendidas y los clientes atendidos. Abre sus clientes y facturas para revisar el detalle e imprimir los listados.
- **Seguimiento de un producto hasta sus clientes**: desde los productos de un proveedor puedes consultar quiénes lo vendieron, a qué clientes y en qué documentos. Filtra por vendedor o vuelve a ver todos los clientes del producto, con búsqueda, ordenamiento e impresión.

### Mejoras

- **Ventas del cliente más fáciles de consultar**: busca por documento o vendedor, ordena los resultados e imprime todas las páginas filtradas desde la ficha del cliente.
- **Ficha del cliente con un período más cercano**: el rango inicial pasa de un año a un mes, conservando la referencia a la última factura cuando corresponde.
- **Tablas con una presentación uniforme**: los listados de los distintos módulos y ventanas comparten colores, encabezados y filas de totales, también en respaldos, segmentos de clientes y facturas seleccionadas para despacho.

### Correcciones

- **Filtros de fechas más claros**: Despacho muestra el día actual al entrar y el filtro de Desglose de Clientes vuelve a aparecer a la derecha del título.
- **Facturas y reportes completos aunque falten fichas**: las ventas, compras y sus importes se conservan cuando falta el registro de un cliente, vendedor, producto, grupo o proveedor. Los detalles de las facturas y notas de entrega también pueden abrirse en esos casos.
- **Despachos con todas sus líneas**: las líneas repetidas de una factura ya no desaparecen y los importes se calculan sin redondear antes de tiempo sus cantidades o precios.
- **Cartera histórica consultable**: las cuentas de clientes que ya no tienen ficha siguen disponibles para consulta, sin habilitar cobros sobre ellas ni relajar las comprobaciones de seguridad.
- **Datos no disponibles claramente indicados**: cuando falta la información necesaria para determinar una comisión o el valor de inventario, se muestra «No disponible» en lugar de asumir un importe.
- **Ventanas de detalle mejor separadas**: cada ventana superpuesta oscurece la anterior y permite regresar a ella sin perder la selección ni la información consultada.

## [v1.5.6] - 2026-10-16

### Mejoras

- **Tablero de clientes más rápido en servidores antiguos**: se reducen las esperas y el trabajo del servidor al consultar actividad, retención y cobertura, conservando los indicadores y los filtros por fecha y ruta.

## [v1.5.5] - 2026-10-16

### Mejoras

- **Tablero de clientes más ágil**: se retiran el indicador de ventas en riesgo y el gráfico de inactividad para evitar el cálculo histórico que provocaba largas esperas y una carga elevada en el servidor.

## [v1.5.4] - 2026-10-16

### Correcciones

- **Inicio con MySQL antiguo**: se corrige un error que impedía arrancar al preparar cuentas por cobrar en servidores antiguos.
- **Recuperación después de una interrupción**: el inicio puede recuperar una preparación abandonada sin permitir que dos instancias preparen la misma base al mismo tiempo.
- **Protección de la base compartida**: el arranque solo prepara tablas propias de DMMarket. Los cambios de índices y la activación de la captura histórica de comisiones que afectan al sistema de ventas requieren mantenimiento autorizado; no se modifican los mecanismos ya existentes.
- **Índices existentes conservados**: la optimización manual del desglose de ventas ya no elimina el índice anterior, que puede ser utilizado por otros sistemas.
- **Respaldos compatibles con la herramienta instalada**: las copias se ajustan a las opciones disponibles y muestran la causa real cuando fallan, sin exponer la contraseña.
- **Respaldos sin detener las ventas cuando la base lo permite**: el modo habitual crea una copia consistente sin bloqueo global. Si la base requiere bloquear las escrituras, exige habilitación expresa en lugar de hacerlo automáticamente.
- **Instalación con un diagnóstico más claro**: el asistente permite que la primera preparación tarde varios minutos y muestra los errores del intento actual, sin confundirlos con fallos anteriores.

## [v1.5.3] - 2026-10-16

### Correcciones

- **Primera instalación en Windows**: se corrige un error que detenía el asistente al confirmar la instalación en un equipo donde DMMarket todavía no estaba instalado.

## [v1.5.2] - 2026-10-16

### Correcciones

- **Desglose de ventas completo**: las ventas vigentes ya no se omiten cuando falta el registro del cliente, vendedor, producto o grupo. Los productos sin registro se mantienen separados y los importes siguen incluidos en los totales.
- **Facturas ordenadas por número**: al ordenar la columna Factura, el orden ascendente o descendente se aplica a todo el resultado, también al cambiar de página.

## [v1.5.1] - 2026-10-15

### Correcciones

- **Inicio después de actualizar**: se corrige un error que impedía arrancar DMMarket al preparar las nuevas funciones de cuentas por cobrar en algunas instalaciones.

## [v1.5.0] - 2026-10-14

### Nuevas funciones

- **Cuentas por cobrar en Clientes**: nueva sección para consultar la cartera de clientes con deuda, sus saldos pendientes y vencidos, las facturas y el historial de cobranza. Incluye búsqueda y filtros por ruta y vencimiento.
- **Abonos y gestión de deuda**: con la cobranza habilitada, registra pagos en bolívares o dólares, revisa su distribución entre las facturas antes de confirmar y consulta el saldo actualizado. También puedes anular abonos, cerrar deudas y reabrir cierres, indicando el motivo y conservando el historial. Los cierres manuales se distinguen del dinero recibido.
- **Estados de cuenta para imprimir**: genera el listado de cuentas por cobrar y el estado de cuenta de cada cliente, con sus facturas, abonos y movimientos de cobranza.
- **Nuevo icono de DMMarket**: las pestañas del navegador y los accesos directos en dispositivos Apple muestran las letras DM en blanco sobre fondo azul para identificar fácilmente la aplicación.

## [v1.4.1] - 2026-10-11

### Correcciones

- **Pareto de ventas con productos recientes**: el análisis vuelve a cargar sin errores al ordenar las fechas de primera compra de los productos nuevos, manteniendo la clasificación según el límite de 30 días.

## [v1.4.0] - 2026-10-11

### Correcciones

- **Tablero de ventas sin esperas interminables**: si una consulta anterior queda detenida, las nuevas consultas pueden continuar sin quedarse esperando indefinidamente. Al renovar los reportes también se liberan las consultas que estaban esperando.
- **Reportes más ágiles en Linux**: las consultas recientes se reutilizan correctamente al volver a abrirlas, evitando repetir cálculos innecesarios.

## [v1.3.0] - 2026-10-10

### Nuevas funciones

- **Respaldos cuando los necesites**: desde Configuración puedes crear una copia del negocio en cualquier momento, sin reemplazar las anteriores ni cambiar el horario diario. Antes de empezar se pide confirmación y se avisa del posible bloqueo temporal de las escrituras. Las copias manuales también cuentan dentro del límite de 30 respaldos conservados.

### Mejoras

- **Acerca de más accesible**: aparece como primera opción del menú lateral de Configuración.

### Correcciones

- **Configuración conserva la sección elegida**: al recargar la página o navegar atrás y adelante, sigues en Acerca de o Respaldos según la dirección que tienes abierta.

## [v1.2.0] - 2026-10-03

### Nuevas funciones

- **Respaldos diarios del negocio**: con la herramienta de respaldo del servidor configurada, DMMarket guarda una copia de la base de datos a las 02:00, hora del servidor, y conserva los últimos 30 respaldos completados.
- **Configuración de dominio local (opcional)**: el instalador permite preparar el acceso al sistema mediante una dirección fácil de recordar. Requiere configurar ese nombre en la red del negocio; el acceso directo sigue disponible.

### Mejoras

- **Pantalla de respaldos más clara**: consulta las copias disponibles, sus fechas y tamaños, la próxima ejecución y los avisos de error desde Configuración. La pantalla distingue los respaldos del servidor de la integración opcional con Google Drive.
- **Instalación básica sin pasos adicionales**: puedes dejar el sistema con arranque automático después de reiniciar el equipo, sin configurar un dominio. Las opciones adicionales se muestran por separado y pueden configurarse más adelante.

### Correcciones

- **Permisos de red bajo tu control**: los ajustes de protección de la red ya no se seleccionan automáticamente durante la instalación; debes autorizarlos de forma expresa.

## [v1.1.0] - 2026-10-03

### Nuevas funciones

- **Avisos de nuevas versiones**: mientras tienes la aplicación abierta en el navegador, DMMarket busca actualizaciones cada 12 horas y te avisa cuando hay una disponible. Puedes actualizar y reiniciar desde el aviso, ver el progreso y reintentar si ocurre un error.
- **Instalación guiada en Windows, Mac y Ubuntu**: descarga el paquete de tu plataforma y sigue un asistente en el navegador para comprobar la conexión con la base de datos del negocio y configurar el acceso desde la red local, sin editar archivos a mano.
- **Arranque automático del sistema**: DMMarket puede iniciar al encender el servidor, sin que alguien tenga que abrir el programa o iniciar sesión, y volver a arrancar si se detiene.

### Mejoras

- **Actualizaciones que conservan el arranque automático**: al actualizar una instalación con inicio automático, el sistema vuelve a funcionar desde la misma ubicación y conserva su configuración.

## [v1.0.6] - 2026-10-03

### Nuevas funciones

- **DMMarket en Ubuntu y Linux**: ahora puedes usar el programa en computadoras Linux de 64 bits, incluido Ubuntu, sin instalar herramientas adicionales para ejecutarlo.
- **Actualizaciones desde la aplicación en Linux**: busca nuevas versiones, descárgalas y reinicia el programa desde la aplicación, igual que en Windows y Mac.

## [v1.0.5] - 2026-09-29

### Nuevas funciones

- **Detalle de ventas desde la ficha del cliente**: abre una factura para consultar sus artículos y montos sin salir del resumen del cliente.

### Mejoras

- **Tableros de ventas y compras más claros**: compara los indicadores del período junto a la distribución por categorías y al mejor vendedor o proveedor, en una vista que se adapta al tamaño de pantalla.
- **Búsqueda de proveedores más ágil**: encuentra y selecciona proveedores sin esperar a que cargue el informe completo.
- **Proveedores ordenados por utilidad**: el listado destaca primero a quienes más contribuyen a las ganancias.
- **Informes más rápidos al volver a consultarlos**: las consultas recientes responden antes y los cambios registrados en el sistema renuevan la información.
- **Vistas de clientes e inventario más cómodas**: la información se reorganiza para aprovechar mejor tanto las pantallas pequeñas como las grandes.

### Correcciones

- **Actividad de clientes más precisa**: las facturas vacías ya no detienen el contador de inactividad.

## [v1.0.4] - 2026-09-29

### Nuevas funciones

- **Más claridad sobre la rentabilidad**: los reportes de ventas, clientes y proveedores ahora muestran las ganancias y los totales para ayudar a comparar resultados.
- **Seguimiento de productos recientes e inventario**: consulta en una tabla aparte los productos incorporados hace menos de 30 días, sin que alteren la clasificación de los demás, y revisa el valor actual del inventario.
- **Historial de versiones en Configuración**: revisa las versiones publicadas, sus fechas y sus notas desde la sección Acerca de.

### Mejoras

- **Impresiones más predecibles**: al imprimir una tabla, se conserva el orden de filas que elegiste.

### Correcciones

- **Promedios de ganancia coherentes**: el porcentaje promedio de ganancia ahora se calcula de la misma manera en los reportes por producto y por factura.

## [v1.0.3] - 2026-08-19

### Nuevas funciones

- **Actualización automática en Mac**: el programa ahora también se actualiza solo en computadoras Mac, igual que en Windows.

## [v1.0.2] - 2026-08-19

### Mejoras

- **Ficha del cliente más cómoda**: el gráfico aparece arriba y la tabla ocupa todo el ancho, con altura limitada para que la pantalla no se llene.
- **Navegación en pantallas pequeñas**: la barra superior y el menú lateral se adaptan para usarse cómodamente en pantallas angostas.
- **Menú de inventario más claro**: la pestaña del inventario ahora se llama "Desglose", con un ícono de lista.

### Correcciones

- **Rutas de clientes limpias**: se eliminaron los valores vacíos o inválidos que a veces aparecían en la lista de rutas de un cliente.
- **Ficha del cliente más rápida**: el resumen del cliente podía quedarse esperando para siempre; ahora carga al instante.

## [v1.0.1] - 2026-08-19

Primera versión del sistema de reportes de distribución de alimentos. Incluye:

- **Ventas**: tablero con indicadores (totales, utilidad, ranking de productos y clientes), gráficos y desglose por categorías, vendedores y facturas.
- **Clientes**: ficha completa de cada cliente con su historial, utilidad por cliente y análisis de clasificación ABC (Pareto).
- **Compras e inventario**: totales globales y desglose con formato de números venezolano.
- **Despacho**: vista con pestañas adaptables y totales por proveedor.
- **Tablas mejoradas**: ordenamiento, búsqueda, paginación, totales e impresión desde cualquier tabla.
- **Auto-update en Windows**: el programa se actualiza solo a nuevas versiones.
