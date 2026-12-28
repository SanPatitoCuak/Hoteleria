# Hoteleria

# Aurora Stays · Prototipo HTML local

Prototipo funcional de gestión de alojamiento tipo Airbnb, **100% en HTML/CSS/JS sin servidor, sin base de datos externa y sin puerto**.

## Cómo usarlo
1. Abre `index.html` directamente con doble clic en Chrome o Edge (`file:///.../index.html`).
2. No hace falta instalar nada ni ejecutar `python -m http.server` ni otro servidor.
3. Verás la **portada pública de Aurora Stays** con galería de espacios, beneficios y una zona de **reservas y contacto**.
   - **Reservar un cuarto / Chatear** abre el asistente tipo WhatsApp (`index.html#reservar`).
   - **Enviar mensaje** en la zona de contacto guarda la consulta en la base local (visible en *Auditoría* del panel).
   - **Acceso equipo** (`index.html#login`) lleva al inicio de sesión del panel de gestión.
4. Los datos se guardan **en el propio navegador** y persisten al cerrar y volver a abrir.

### Diseño e imágenes (archivo autocontenido)
Para que el diseño **nunca se pierda al abrir el HTML directamente**, `index.html` lleva **integrados el CSS completo y las 4 imágenes** (como datos SVG en base64). No depende de rutas externas ni de internet.
- Las fuentes originales editables siguen en `css/styles.css` y `assets/*.svg` (`hero.svg`, `loft.svg`, `terrace.svg`, `lounge.svg`).
- Si editas `css/styles.css` o las imágenes, vuelve a incrustarlas en `index.html` para que los cambios se vean al abrir el archivo sin servidor.

> Abre `index.html` con doble clic en **Chrome o Edge** (no desde una vista de código/texto del editor ni un visor de archivos planos).

### Cuentas de prueba
| Usuario | Contraseña | Rol |
| --- | --- | --- |
| `admin` | `Admin1234!` | Administrador |
| `gerente` | `Gerente1234!` | Anfitrión |
| `recepcion` | `Recep1234!` | Recepción |
| `limpieza` | `Limpieza1234!` | Limpieza |

### Portal de huésped (chat tipo WhatsApp)
- Botón **Reservar como huésped** en la pantalla de acceso, o abre `index.html#reservar`.
- Consulta disponibilidad por fechas, elige cuarto, registra datos y confirma con código `R####` en soles (PEN).

## Datos / base local
- `js/db.js` expone **una sola API** con dos backends automáticos:
  - Al abrir el HTML directamente (`file://`): **localStorage** (clave `aurora_alojamiento_db_local_v1`), porque Chrome/Edge no permiten IndexedDB en `file://`.
  - Al servir por `http(s)`: **IndexedDB** (`aurora_alojamiento_db`), manteniendo compatibilidad con el trabajo anterior.
- Para respaldar o borrar los datos: **Seguridad → Exportar datos / Reiniciar base de datos local**.

## Estructura
- `index.html` · `css/styles.css` · `assets/*.svg`
- `js/crypto.js` (PBKDF2, TOTP), `js/db.js` (base local), `js/auth.js` (sesiones, roles, bloqueo), `js/ui.js` (modales, formatos), `js/map.js` (mapa de 3 pisos × 5 cuartos), `js/modules.js` (módulos admin), `js/client.js` (chat de reservas), `js/app.js` (rutas y arranque).

> Prototipo local de demostración: la autenticación y el almacenamiento viven en el navegador. Para un sistema real se requiere backend, validación en servidor y almacenamiento seguro.
