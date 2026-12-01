# Arranque automático y acceso en red local

La instalación de servidor es la opción recomendada en Ubuntu, Windows y macOS. Se hace una sola vez con permisos de administrador. Después, DMMarket arranca al encender la máquina, sin que nadie inicie sesión, y vuelve a arrancar si el proceso termina. No abre un navegador ni espera interacción en consola.

El servicio admite dos modos de acceso, se elige en el `.env` con `WEB_MODE`:

| Modo | Cómo se accede | Cuándo usarlo |
| --- | --- | --- |
| `direct` | `http://IP-DEL-SERVIDOR:8000`, sin cifrar | Red local de confianza, sin DNS ni certificados. Es el modo de las instalaciones anteriores. |
| `caddy` | `https://nombre.interno`, con Caddy y certificado propio | Recomendado: tráfico cifrado y origen fijo. Requiere nombre DNS y confiar en la CA de DMMarket en cada equipo. |

El instalador del ZIP configura `caddy`. Una instalación existente en `direct` sigue funcionando y se actualiza desde la propia aplicación sin tocar el `.env`; para pasar a HTTPS se ejecuta el asistente en una ventana de mantenimiento. Ambos modos comparten cuentas, sesiones, CSRF, límites de intentos y auditoría: lo único que cambia es el cifrado del transporte. En `direct` la contraseña y la cookie de sesión viajan sin cifrar por la red local; no lo uses en redes compartidas con equipos que no controlas. Los cambios de firewall son opcionales y deshabilitados por defecto en instalaciones nuevas. Sin autorización explícita no se modifican reglas de firewall; las reglas existentes no se eliminan.

El ejecutable incluye aplicación, interfaz web y runtime: el servidor no necesita Node.js ni Bun. MySQL debe estar disponible por separado; no se instala con DMMarket. Si la base de datos no está lista al arrancar, el supervisor reintenta el inicio. Respaldar la base de datos antes de instalar o actualizar: al iniciar solo se aplican las migraciones de tablas propias de DMMarket. Los índices y triggers de las tablas compartidas se administran por separado, con autorización y ventana de mantenimiento; consulta la [política de cambios compartidos](adr/0003-esquema-compartido-y-migraciones.md).

## Instalación recomendada: asistente gráfico

Descargar el ZIP `DMMarket-<versión>-linux.zip`, `DMMarket-<versión>-windows.zip` o `DMMarket-<versión>-macos.zip` desde [Releases](https://github.com/jorgerojas26/dmmarket/releases) y extraer todos sus archivos. Cada ZIP incluye ejecutable, hash de verificación, instrucciones, un lanzador **Instalar** y Caddy con su licencia. El asistente instala el acceso HTTPS con nombre DNS; el acceso directo por HTTP se conserva solo en instalaciones que ya lo usaban. No se descarga software durante la instalación.

| Plataforma | Cómo abrir el asistente |
| --- | --- |
| Ubuntu con escritorio | Clic derecho en `Instalar.sh` → Ejecutar como programa |
| Windows | Doble clic en `Instalar.cmd` |
| macOS | Doble clic en `Instalar.command` |

El lanzador verifica el hash del ejecutable, pide los permisos de administrador y abre el navegador desde la sesión del usuario. No crea un `.env` antes del asistente ni requiere instalar Node.js/Bun. No ejecutar desde el interior del ZIP.

### Pantallas del asistente

1. **Bienvenida:** detecta configuración existente y explica qué se va a instalar.
2. **Base de datos:** servidor, puerto, base, usuario y contraseña de MySQL. Si hay contraseña guardada, puede reutilizarse sin mostrarla ni enviarla al navegador.
3. **Comprobación:** conecta con MySQL y verifica las tablas principales, sin escrituras ni migraciones. Si falla, explica cómo corregir los datos.
4. **Acceso:** nombre DNS del servicio, por ejemplo `reportes.solser.internal`, y puerto HTTPS (443 por omisión). El asistente registra Caddy delante de DMMarket, que queda escuchando solo en `127.0.0.1`. El apartado **Configuración adicional (opcional)** permite autorizar cambios de firewall; no se activa automáticamente en una instalación nueva. Las reglas automáticas se restringen a una red privada indicada; en Ubuntu usan UFW sin activarlo ni cambiar SSH, y en Windows se limitan a perfiles privado/dominio. Otros firewalls y macOS requieren revisión manual.
5. **Confirmación:** muestra el resumen sin contraseña y exige confirmar respaldo e instalación. Solo entonces guarda la configuración y registra el servicio.
6. **Resultado:** espera hasta 45 segundos para comprobar que la aplicación responde como servicio a través de Caddy, muestra la dirección HTTPS y las advertencias. También muestra los registros DNS sugeridos y el certificado público de la CA para instalarlo en los equipos; no afirma que el nombre ya funciona en las otras máquinas. Si aún no responde, no muestra un éxito falso: permite volver a comprobar y ofrece el comando de diagnóstico.

El asistente permite corregir la configuración y reinstalar. Conserva los valores anteriores como punto de partida, pero actualiza explícitamente los campos confirmados y mantiene las otras variables del `.env`. El comando manual `--install-service`, en cambio, sigue conservando el `.env` permanente sin sobrescribirlo.

La sesión solo escucha en `127.0.0.1:8765`, exige un token aleatorio para las operaciones y bloquea otros orígenes. El enlace aparece en la ventana del instalador; mantenerla abierta. La sesión expira después de 30 minutos y **Finalizar** o **Cancelar** cierran el asistente. No compartir el enlace. Cerrar la pestaña por sí solo no detiene el servidor del asistente; usar Cancelar, Ctrl+C en su ventana o esperar la expiración.

### Ubuntu sin escritorio

Desde la carpeta extraída:

```sh
bash Instalar.sh
```

Desde tu computadora, abrir un túnel y mantenerlo activo:

```sh
ssh -L 8765:127.0.0.1:8765 USUARIO@SERVIDOR
```

Abrir el enlace completo del instalador en el navegador de tu computadora, incluido el fragmento después de `#`. El asistente no se expone en la LAN ni transmite las credenciales de instalación por HTTP abierto entre máquinas. El puerto local 8765 debe estar libre para usar el enlace del asistente.

Si el servidor requiere sudo para leer una configuración previa, los lanzadores ya solicitan ese permiso al comenzar. Una sesión root directa en macOS no está soportada: abrir `Instalar.command` desde la cuenta habitual.

### Protecciones del sistema operativo

Los paquetes no eluden SmartScreen, Gatekeeper ni las políticas del equipo. Si el sistema bloquea un archivo descargado, verificar su origen y autorizarlo mediante las opciones del sistema, o pedir ayuda al administrador. En Ubuntu, si el menú no ofrece Ejecutar como programa, se puede usar `bash Instalar.sh` desde una terminal en esa carpeta.

## Instalación manual: preparación común

1. Descargar el ejecutable y su archivo `.sha256` de la misma versión desde [Releases](https://github.com/jorgerojas26/dmmarket/releases), y verificar el hash.
2. Crear un archivo `.env` en la carpeta de descarga, con las credenciales reales:

```dotenv
DATABASE_HOST=localhost
DATABASE_PORT=3306
DATABASE_USER=dmmarket
DATABASE_PASSWORD=tu-clave
DATABASE_NAME=tu-base
HOST=127.0.0.1
PORT=8000
WEB_MODE=caddy
WEB_HOSTNAME=reportes.solser.internal
AUTH_PUBLIC_ORIGIN=https://reportes.solser.internal
```

Las claves `AUTH_SESSION_SECRET` y `AUTH_MFA_KEY` no se escriben a mano: el binario las genera una sola vez al primer arranque y las guarda en la misma `.env` con permisos restringidos. Si la base ya tiene cuentas y esas claves faltan, el arranque se detiene para no invalidar los autenticadores MFA existentes; en ese caso hay que restaurar las claves originales.

Para acceso directo por HTTP en la red local, el bloque de acceso es `HOST=0.0.0.0`, `PORT=8000` y `WEB_MODE=direct`, sin `WEB_HOSTNAME` ni `AUTH_PUBLIC_ORIGIN`; ver [acceso directo por HTTP](#acceso-directo-por-http-red-local).

3. Ejecutar la instalación desde esa carpeta. El instalador copia el ejecutable y `.env` a una ubicación permanente y registra el arranque automático. No mover la carpeta permanente ni lanzar otra copia del programa.

La instalación conserva el `.env` permanente si ya existe: una reinstalación no sobrescribe credenciales ni configuración. Para cambiar la conexión o el puerto, editar ese archivo y reiniciar el servicio.

El puerto es fijo: si está ocupado, el inicio falla y se reintenta; nunca se cambia silenciosamente a 8001. Esto mantiene estable la dirección de acceso.

## Ubuntu 22.04 o posterior (Intel/AMD de 64 bits)

Desde la carpeta de descarga:

```sh
printf '%s  %s\n' "$(cat dmmarket-app-linux.sha256)" dmmarket-app-linux | sha256sum --check -
chmod +x dmmarket-app-linux
chmod 600 .env
sudo ./dmmarket-app-linux --install-service
```

Continuar solo si la verificación indica `OK`.

- Supervisor: `systemd`, servicio `dmmarket.service`, habilitado al arrancar.
- Usuario del proceso: cuenta de sistema `dmmarket`, sin inicio de sesión y sin permisos root.
- Aplicación y configuración: `/var/lib/dmmarket/`.
- Definición: `/etc/systemd/system/dmmarket.service`.
- Reinicio tras terminar el proceso: 5 segundos, sin límite de reintentos por fallos de arranque.

Comprobar y administrar:

```sh
sudo systemctl status dmmarket.service
sudo systemctl is-enabled dmmarket.service
sudo journalctl -u dmmarket.service -n 100 --no-pager
sudo systemctl restart dmmarket.service
sudo systemctl stop dmmarket.service
```

Para quitar el arranque automático, sin borrar configuración ni aplicación:

```sh
sudo /var/lib/dmmarket/dmmarket-app --uninstall-service
```

## Windows 10/11 o Windows Server con PowerShell 5.1

Abrir **PowerShell como administrador** y entrar a la carpeta de descarga:

```powershell
$expected = (Get-Content .\dmmarket-app.exe.sha256).Trim()
if ((Get-FileHash .\dmmarket-app.exe -Algorithm SHA256).Hash.ToLower() -ne $expected.ToLower()) { throw "Hash incorrecto" }
.\dmmarket-app.exe --install-service
Get-ScheduledTask -TaskName DMMarket
Get-ScheduledTaskInfo -TaskName DMMarket
```

- Supervisor: tarea programada `DMMarket`, disparada al iniciar Windows, sin iniciar sesión.
- Usuario del proceso: `LOCAL SERVICE`, no administrador.
- Aplicación y configuración: `%ProgramData%\DMMarket\` (normalmente `C:\ProgramData\DMMarket\`).
- La tarea ejecuta `run-service.ps1`, que relanza el programa 5 segundos después de cada salida, incluidas las actualizaciones.
- Si el supervisor falla, la tarea reintenta cada minuto (hasta 999 intentos). No tiene límite de duración y puede funcionar con batería.
- La carpeta queda restringida a Administradores, SYSTEM y LOCAL SERVICE.
- Log: `dmmarket.log` en esa carpeta. Revisar también el historial del Programador de tareas. Los logs de archivo deben archivarse periódicamente para evitar crecimiento indefinido.

Para reinstalar o cambiar configuración y reiniciar, editar el `.env` permanente y ejecutar nuevamente `--install-service` desde una copia descargada del ejecutable. El instalador detiene la tarea y su árbol de procesos antes de copiar y volver a iniciarla.

Para quitar el arranque automático y detener el árbol de procesos, sin borrar los archivos:

```powershell
& "$env:ProgramData\DMMarket\dmmarket-app.exe" --uninstall-service
```

No usar solamente `Stop-ScheduledTask` para una parada de mantenimiento: puede dejar vivo el proceso hijo. Usar `--uninstall-service` y volver a instalar al terminar.

## macOS

Usar un binario compatible con la arquitectura de la Mac. Desde la carpeta de descarga, en la sesión de tu usuario habitual:

```sh
printf '%s  %s\n' "$(cat dmmarket-app-mac.sha256)" dmmarket-app-mac | shasum -a 256 --check -
chmod +x dmmarket-app-mac
chmod 600 .env
sudo ./dmmarket-app-mac --install-service
```

- Supervisor: LaunchDaemon `com.dmmarket.server`, no LaunchAgent de sesión.
- Usuario del proceso: quien ejecuta `sudo`; no ejecuta la aplicación como root. No requiere iniciar sesión al encender.
- Aplicación y configuración: `/Library/Application Support/DMMarket/`.
- Definición: `/Library/LaunchDaemons/com.dmmarket.server.plist`.
- `RunAtLoad` y `KeepAlive` activados, con intervalo mínimo de arranque de 5 segundos.
- Logs: `dmmarket.log` y `dmmarket-error.log` en la carpeta permanente; archivarlos periódicamente.

Comprobar y reiniciar:

```sh
sudo launchctl print system/com.dmmarket.server
sudo launchctl kickstart -k system/com.dmmarket.server
```

Para quitar el arranque automático:

```sh
sudo "/Library/Application Support/DMMarket/dmmarket-app" --uninstall-service
```

## Acceso desde otras máquinas

Con `WEB_MODE=caddy`, abrir `https://reportes.solser.internal` (sin puerto si se usó 443). Con `WEB_MODE=direct`, abrir `http://IP-DEL-SERVIDOR:8000`.

- Reservar una IP fija para el servidor en el router o configurar una IP estática.
- En modo `caddy`, instalar el certificado público de la CA de DMMarket en cada equipo autorizado. El asistente lo descarga desde **Resultado → Descargar certificado** o con la opción de confianza del propio servidor; también se puede copiar a mano. No ignorar las advertencias del navegador. En modo `direct` no hay certificados que instalar.
- Permitir el puerto en uso **solo desde la red local de confianza** en el firewall: 443 en modo `caddy`, 8000 en modo `direct`. El asistente puede agregar una regla privada para HTTPS si lo confirmas; el comando manual `--install-service` no cambia el firewall.
- Ejemplo Ubuntu con UFW, reemplazando el rango por el de tu negocio:

```sh
sudo ufw allow from 192.168.1.0/24 to any port 443 proto tcp
```

- En Windows, configurar una regla entrante TCP para ese puerto en el perfil privado, restringiendo las IP remotas a la red local.
- Las reglas opcionales de firewall no se eliminan al quitar el servicio. En UFW, una reinstalación que cambie puerto o red tampoco borra reglas anteriores; revisar y eliminar manualmente las que ya no se necesiten. En Windows se reemplaza la regla propia `DMMarket-LAN`.
- No configurar redirección de puertos en el router ni exponer DMMarket en Internet. El acceso está autenticado con cuentas propias y MFA opcional, pero no se ha diseñado para ser público.
- DMMarket escucha siempre en `127.0.0.1`; el único acceso es a través de Caddy.

## Acceso directo por HTTP (red local)

Es el modo de las instalaciones anteriores. El `.env` permanente queda así:

```dotenv
HOST=0.0.0.0
PORT=8000
WEB_MODE=direct
```

Sin `AUTH_PUBLIC_ORIGIN`, sin Caddy y sin certificados. El binario genera las claves de acceso en el primer arranque y el servicio escucha directamente en el puerto indicado. Si vienes de una versión anterior con este modo, **no hay que tocar el `.env`**: la actualización lo conserva y solo añade el login.

Cuentas, sesiones, CSRF, límites de intentos y auditoría funcionan igual que en modo `caddy`; lo único que cambia es que el transporte no está cifrado. En una red local de confianza eso mantiene fuera a quien no tenga una cuenta, pero alguien con acceso a la red podría capturar una contraseña al iniciar sesión. Recomendaciones mientras uses este modo: restringe el puerto al rango privado en el firewall, no lo uses en redes con invitados o equipos que no controlas, activa MFA en las cuentas de acceso y ejecuta el asistente para pasar a HTTPS cuando puedas coordinar el DNS y el certificado.

Para volver de `caddy` a `direct`, cambiar esas tres líneas del `.env` y ejecutar `--install-service`. El asistente no ofrece este modo porque recomienda HTTPS.

### Proxy HTTPS propio delante de una instalación `direct`

Una instalación que se queda en `direct` puede poner un proxy HTTPS propio (`Caddy`, `nginx`, `Traefik`) delante para el acceso desde fuera de la red local. Como `direct` valida `Host` y `Origin` contra el equipo, el proxy debe normalizar esas dos cabeceras antes de reenviar. Ejemplo con Caddy:

```
https://reportes.ejemplo.com:8443 {
	bind 127.0.0.1
	tls { ... }
	reverse_proxy 127.0.0.1:8000 {
		header_up Host 127.0.0.1:8000
		header_up Origin http://127.0.0.1:8000
	}
}
```

Sin las dos líneas `header_up`, la aplicación responde `403` a las llamadas `/api/*` y la interfaz muestra la pantalla de inicio de sesión: el cliente interpreta el `403` como sesión no iniciada, y mientras no exista ninguna cuenta parece que falta el formulario para crear el administrador. El acceso local por `http://IP:8000` no cambia.

No es el modo `caddy`: la aplicación sigue en `direct`, no exige `HOST=127.0.0.1` ni la credencial de proxy, y admite a la vez el acceso local por HTTP. La cookie de sesión no lleva el prefijo `__Host-`. Quien administra el proxy asume el cifrado, el DNS y el control de acceso.

Al reinstalar o regenerar el proxy hay que reponer esas dos líneas. Si se sobrescribe el archivo de configuración, se pierden y el dominio vuelve a responder `403`.

## Acceso HTTPS con dominio local (recomendado)

El asistente instala Caddy delante de DMMarket y emite un certificado interno. No hay HTTP sin cifrar en este modo, y el backend no se publica: queda en `127.0.0.1`.

En el paso **Acceso** del asistente:

1. Indicar un nombre, por ejemplo `reportes.solser.internal`. Usar `.internal` o un subdominio de un dominio propio; evitar dominios ajenos y `.local`, reservado para mDNS. No incluir esquema, puerto ni ruta.
2. Mantener `443` como puerto HTTPS, o elegir otro puerto superior a 1024. DMMarket escuchará en `127.0.0.1` y Caddy publicará el nombre.
3. Si se autoriza una regla de firewall, se abre **TCP 443**, no el puerto interno, y solo desde la red privada indicada. En macOS se revisa manualmente.
4. Confirmar y esperar la comprobación a través del proxy.

El asistente comprueba los puertos; la instalación verifica el ejecutable de Caddy contra un SHA-256 fijado en el programa y valida la configuración. Estas comprobaciones se hacen antes de detener el servicio anterior. Si el puerto 443 pertenece a otro servidor web, no lo detiene ni lo reemplaza: hay que resolver el conflicto antes de instalar.

```text
Navegador → servidor:443 (Caddy, TLS interno) → 127.0.0.1:8000 (DMMarket)
```

El proxy atiende el nombre elegido; la IP por sí sola no es una URL alternativa en este modo. La comprobación local usa ese nombre en la cabecera Host y verifica la respuesta de DMMarket, sin depender de que el DNS ya esté configurado.

### Configuración pendiente en la red

El instalador **no instala un servidor DNS, no modifica el router y no garantiza la resolución desde otros equipos**.

- Reservar la IP del servidor mediante DHCP en el router.
- En el DNS del router, si admite registros locales, o en el DNS interno existente, crear un registro A:

```text
reportes.solser.internal → 192.168.1.50
```

- Configurar DHCP para anunciar ese DNS a los equipos y renovar sus concesiones. No anunciar un DNS público como alternativo para este nombre interno.
- Si aparecen varias interfaces privadas en el asistente, elegir la IP de la LAN correcta, no crear automáticamente todos los registros sugeridos.
- Desde otra computadora, ejecutar `nslookup reportes.solser.internal` y abrir **`https://reportes.solser.internal`** con la CA de DMMarket instalada.
- No redirigir puertos del router hacia Internet.

### Archivos, arranque y mantenimiento

| Plataforma | Archivos del proxy | Arranque automático |
| --- | --- | --- |
| Ubuntu | `/var/lib/dmmarket-web` | `dmmarket-web.service`, systemd |
| Windows | `%ProgramData%\\DMMarket-web` | Servicio nativo `DMMarket-Web` |
| macOS | `/Library/Application Support/DMMarket-web` | LaunchDaemon `com.dmmarket.web` |

La configuración generada se llama `Caddyfile`. La API de administración de Caddy está deshabilitada y el TLS es interno: Caddy emite su propia CA y el certificado del nombre, sin Internet ni Let's Encrypt. Los logs de Caddy quedan en `logs/caddy.log`, con rotación de 10 MiB y hasta tres archivos anteriores.

En Ubuntu corre como `dmmarket`, con únicamente la capacidad de enlazar puertos privilegiados. En Windows corre como LOCAL SERVICE. En macOS el proxy corre como root para enlazar el puerto 443, pero su ejecutable y configuración quedan en una carpeta separada, propiedad de root; DMMarket sigue ejecutándose como el usuario habitual. El instalador no reutiliza un Caddy/Nginx ajeno ni su configuración.

Volver a ejecutar el asistente actualiza nuestro proxy y su configuración. `--uninstall-service` también quita el arranque del proxy, sin borrar configuración ni logs. Las reglas anteriores de firewall pueden requerir limpieza manual.

No editar manualmente el `Caddyfile` para cambios permanentes: el instalador lo regenera. Cambiar el nombre o el puerto interno desde el asistente para mantener sincronizados proxy, aplicación y configuración. Las actualizaciones desde la interfaz reemplazan solo el ejecutable de DMMarket; **Caddy se actualiza reinstalando desde un ZIP nuevo**.

Para instalación manual por nombre, extraer el ZIP completo y usar `--install-service` con esta configuración, además de los datos de MySQL:

```dotenv
HOST=127.0.0.1
PORT=8000
WEB_MODE=caddy
WEB_HOSTNAME=reportes.solser.internal
AUTH_PUBLIC_ORIGIN=https://reportes.solser.internal
```

El ejecutable busca Caddy dentro de `web/<plataforma>-<arquitectura>/` junto al binario descargado, o en su instalación permanente si coincide con la versión fijada. Un binario individual descargado no incluye Caddy: para instalarlo o actualizarlo usar el ZIP completo.

Para diagnóstico, revisar `logs/caddy.log` y el supervisor correspondiente:

```sh
sudo systemctl status dmmarket-web.service
sudo journalctl -u dmmarket-web.service -n 100 --no-pager
```

```powershell
Get-Service DMMarket-Web
```

```sh
sudo launchctl print system/com.dmmarket.web
```

Después de instalar, verificar acceso desde otra máquina y reiniciar físicamente el servidor para comprobar ambos procesos sin iniciar sesión.

## Actualizaciones y disponibilidad

Las actualizaciones desde la interfaz descargan y verifican el nuevo binario. En modo servicio se coloca el reemplazo antes de salir; el supervisor vuelve a iniciar la misma ruta. No se crea una instancia independiente ni se modifica el registro de arranque automático.

### Actualizar desde una versión sin acceso (1.16.0 o anterior)

Esta versión añade cuentas, sesiones y su propio esquema en MySQL. El modo de acceso que ya tengas se conserva, así que en ambos casos la actualización se hace desde la propia aplicación o reemplazando el ejecutable; el primer arranque completa solo la configuración que falte y abre el alta del administrador en el navegador.

| Acceso actual | Qué ocurre al actualizar |
| --- | --- |
| HTTP directo por IP y puerto (`WEB_MODE=direct`) | Se conserva el modo: misma URL y mismo puerto, ahora con login. Solo se generan las claves de acceso en la `.env`. |
| HTTPS con Caddy y nombre DNS (`WEB_MODE=caddy`) | Se conserva el modo y se completa `AUTH_PUBLIC_ORIGIN` si faltaba. |

Un servicio con `WEB_MODE=direct` **no** cambia a HTTPS durante una actualización: migrar a Caddy requiere instalar el ZIP y confiar en su CA en cada equipo, así que es una decisión aparte, en una ventana de mantenimiento. Mientras sigas en `direct`, el tráfico de la red local no está cifrado.

Pasos en ambos casos:

1. Respaldar MySQL, la configuración y las claves, y probar la restauración antes de tocar el servidor.
2. Reservar la IP del servidor y crear el registro DNS del nombre elegido; comprobar la resolución desde otra máquina.
3. Actualizar con **Actualizar** desde la interfaz o reemplazando el ejecutable. El arranque genera `AUTH_SESSION_SECRET` y `AUTH_MFA_KEY` si faltan (y `AUTH_PUBLIC_ORIGIN` en modo `caddy`), las guarda en la `.env` con permisos restringidos y prepara el esquema propio. La primera preparación puede tardar varios minutos y no toca índices ni triggers de las tablas del negocio.
4. Abrir la dirección de acceso (la misma de antes) e instalar el certificado de la CA en cada equipo si usas `caddy`. Mientras no exista ninguna cuenta, la aplicación muestra el formulario para crear el primer administrador, como el instalador de WordPress: nombre, usuario, contraseña y confirmación. Se crea como Superusuario y entra directamente, sin MFA obligatorio ni cambio de contraseña forzado.
5. Revisar los roles base creados (Superusuario, Administrador, Consultor, Cobranza, Vendedor, Anulación de abonos, Cierre de deudas y Conciliación de abonos) y crear el resto de cuentas. MFA es opcional por cuenta.

Quien abra la dirección antes que tú puede crear ese primer administrador: hazlo en cuanto termine la actualización y no dejes la instalación sin cuentas durante horas. Si el formulario ya no aparece y no hay cuentas, el acceso se cerró por seguridad y solo se recupera desde el servidor con `--bootstrap-access`, que exige permisos de administrador, terminal interactiva, el servicio detenido y entrega una contraseña temporal que debe cambiarse al ingresar.

Reinstalar desde el asistente no restablece los roles base que ya se hayan editado, y repetir el arranque no duplica tablas ni migraciones. Si ya hay cuentas y faltan las claves, el arranque se detiene para no invalidar los autenticadores MFA existentes: hay que restaurar las claves originales.

La edición de porcentajes de comisión depende además de un cambio manual autorizado en `vendedor_comisiones` (motor InnoDB, `comision` como `DECIMAL(7,4)` y unicidad por vendedor y grupo). Mientras no se prepare, la pantalla muestra el aviso de comisiones no habilitadas, igual que la cartera. Es una tabla del negocio: se cambia en mantenimiento, con respaldo y autorización del responsable de la base.

Hay una interrupción mientras reinicia y prepara sus tablas propias. La primera preparación puede tardar varios minutos; el asistente muestra un error de arranque real si se produce y espera hasta diez minutos antes de pedir una nueva comprobación. Esto no es alta disponibilidad: no se puede atender mientras el servidor está apagado, suspendido, sin red o con la base de datos caída. Desactivar la suspensión automática y, si MySQL es local, habilitar también su arranque automático.

Al terminar la instalación, comprobar el estado y acceder desde otra máquina. Luego reiniciar físicamente el servidor y verificar que la misma URL vuelve a responder sin iniciar sesión.

### Actualizar Ubuntu por terminal sin abrir la aplicación

Si DMMarket ya está instalado como `dmmarket.service` y no cambia el esquema de acceso, puedes reemplazar solo su ejecutable, incluso si la versión anterior no consigue arrancar. No necesitas abrir el asistente, reinstalar el servicio ni tener Node.js o Bun en el servidor. Se conservan el `.env`, Docker, el acceso de red y Caddy. Reemplazar el ejecutable sirve también para llegar a una versión que introduce el acceso con cuentas, en cualquiera de los dos modos: el primer arranque completa la `.env` y crea el esquema propio.

Antes de actualizar, detén el servicio, comprueba que no haya otra instancia usando la misma base y guarda un respaldo actualizado de MySQL. Una copia del ejecutable no sustituye el respaldo de la base de datos.

```sh
sudo systemctl stop dmmarket.service
sudo systemctl show dmmarket.service -p ExecStart -p WorkingDirectory
```

Los comandos siguientes son para la instalación estándar, cuyo ejecutable es `/var/lib/dmmarket/dmmarket-app`. Si `ExecStart` muestra otra ubicación, adapta las rutas antes de continuar. La descarga requiere acceso a GitHub, `curl` y `sha256sum`. El bloque se detiene si falla la descarga o la verificación.

```sh
(
  set -eu
  VERSION=1.5.1
  BASE="https://github.com/jorgerojas26/dmmarket/releases/download/v$VERSION"
  DOWNLOAD="$(mktemp -d)"
  trap 'rm -rf "$DOWNLOAD"' EXIT
  cd "$DOWNLOAD"
  curl -fL "$BASE/dmmarket-app-linux" -o dmmarket-app-linux
  curl -fL "$BASE/dmmarket-app-linux.sha256" -o dmmarket-app-linux.sha256
  printf '%s  %s\n' "$(tr -d '\r\n' < dmmarket-app-linux.sha256)" dmmarket-app-linux | sha256sum --check -
  sudo cp -p /var/lib/dmmarket/dmmarket-app "/var/lib/dmmarket/dmmarket-app.before-$VERSION-$(date +%Y%m%d%H%M%S)"
  sudo install -o dmmarket -g dmmarket -m 755 dmmarket-app-linux /var/lib/dmmarket/dmmarket-app.new
  sudo mv /var/lib/dmmarket/dmmarket-app.new /var/lib/dmmarket/dmmarket-app
  sudo systemctl start dmmarket.service
)
```

Comprobar el inicio y seguir los mensajes nuevos:

```sh
sudo systemctl status dmmarket.service --no-pager
sudo journalctl -u dmmarket.service --since "5 minutes ago" -f --no-pager
```

El estado activo por sí solo no garantiza que haya terminado el arranque: revisa que no aparezcan nuevos errores y que la aplicación responda. Si vuelve a fallar, detén el servicio y conserva el log completo. No borres tablas, no marques cambios como aplicados manualmente ni liberes bloqueos sin comprobar que no hay otra instancia trabajando. Restaurar únicamente el ejecutable anterior no revierte los cambios ya aplicados a la base de datos.

## Ejecución manual y desarrollo

Abrir el ejecutable sin argumentos mantiene el modo manual, sin registrar nada en el sistema operativo. En ese modo el binario intenta abrir el navegador. No usarlo simultáneamente con el servicio instalado.

`bun run dev` no instala servicios ni requiere permisos de administrador. Los comandos `--setup`, `--install-service` y `--uninstall-service` solo están disponibles en los binarios compilados. El asistente se puede abrir directamente con `--setup` desde una sesión con permisos de administrador, aunque los lanzadores evitan tener que hacerlo a mano.

## Generar paquetes de instalación

`bun run build:installer:linux` y `bun run build:installer:windows` compilan y generan el ZIP de la plataforma. `bun run package:installers` empaqueta todos los binarios ya compilados, incluido `dmmarket-app-mac`, en `dist/` junto con sus hashes. Necesita las herramientas del sistema `zip`, `unzip` y `tar`. El empaquetado prepara automáticamente Caddy; la primera preparación necesita Internet. También se puede ejecutar `bun run prepare:caddy` o `bun run prepare:caddy windows` previamente.

La fuente única de la versión y los hashes de Caddy es `packages/backend/caddy-manifest.json`. `scripts/prepare-caddy.mjs` descarga archivos oficiales de esa versión, verifica su SHA-512 y el SHA-256 del ejecutable, y guarda la caché ignorada por Git en `.cache/caddy/`. `scripts/package-installers.mjs` vuelve a verificar los ejecutables al incluirlos en los ZIP. La instalación final no depende de Internet ni de Homebrew/apt/Chocolatey.

Linux y Windows incluyen Caddy x64, igual que sus binarios DMMarket. El ZIP de macOS incluye Caddy para Intel y Apple Silicon; el ejecutable DMMarket sigue teniendo la arquitectura seleccionada durante su compilación. Para actualizar Caddy, fijar una nueva versión con hashes oficiales y hashes de los binarios extraídos, vaciar `.cache/caddy/`, recompilar DMMarket y generar los paquetes; nunca usar una descarga `latest` en el instalador.

`bun run test:caddy` prepara el ejecutable nativo y realiza una prueba HTTP real de la configuración generada: frontend de prueba, API, POST y selección por nombre. Usa puertos temporales no privilegiados, no registra servicios ni modifica el firewall o el router. La prueba de arranque sin iniciar sesión requiere además validar el instalador y reiniciar una máquina de cada plataforma.

La publicación de releases adjunta los tres ZIP y sus hashes, además de los seis assets originales de binarios y hashes. Estos assets individuales se mantienen para no romper las actualizaciones desde la aplicación. No se publica ninguna release al generar los ZIP localmente.
