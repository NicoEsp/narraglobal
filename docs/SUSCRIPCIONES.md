# Suscripciones · tablero del cliente + back office

Qué se construyó, cómo se enciende y cómo se opera cada semana.
Sigue el modelo de `ALTA-checklist`: el pago no es el alta, estados del cliente
`borrador → activo → con_histórico → live` (+ `pausado`), y el ritual
"sábado se programa, domingo se publica".

---

## 1 · Qué hay

| Ruta | Qué es | Quién entra |
|---|---|---|
| `/suscripcion/{código}` | El tablero del cliente (también funciona `/suscripción/…` con tilde) | El cliente, con magic link a su email |
| `/alta/{código}` | El **onboarding post-login**: wizard de ~2 min que completa el alta (nombre, de dónde comunica, categoría, sus @ públicos por red, equipo y su WhatsApp; la competencia no se elige: la define el elenco) | El cliente con alta pendiente (`alta_completada_en` vacío) |
| `/entrar` | Puerta desde la landing: pide el email y redirige al tablero (o al back office si el email es admin) | Cualquiera |
| `/activar?rama=politica\|negocios` | **Activar el Narra ID** desde la landing: datos (nombre, correo, cuenta, WhatsApp) y después cómo paga — Mercado Pago, PayPal o efectivo por WhatsApp, con links fijos (§7) | Cualquiera |
| `/posicion?tipo=persona\|empresa` | El pedido de **demo del Narra ID** desde la landing: dos pasos (elenco + contacto), sin login (§7) | Cualquiera |
| `/reporte` | El pedido del **reporte NarraNoise® Octubre 2026 — Narrativa ARG**, sin cargo (§7) | Cualquiera |
| `/admin` | Back office: el store de clientes (altas, estados, pulso, pausas) | Equipo narraglobal (rol admin) |
| `/admin/suscripcion/{id}` | Las semanas de un cliente: pegar datos.js, validar, ver como cliente, programar, publicar | Equipo narraglobal |

El **producto tablero** (la muda) vive intacto en `public/tablero/index.html`.
No se toca para operar: la app le inyecta los datos del cliente autenticado en runtime.
Versión nueva de la muda = reemplazar ese archivo, nada más.

La muda vigente es **Narra ID v2 «todo a la vista» (15-09-2026)**: una sola pantalla larga
con tres secciones —Tu semana · Tu competencia · Tus packs—, sin desplegables. Lee sus datos
de `window.NARRA_RANKING`, que es lo que `src/lib/tablero.ts` inyecta en el lugar del
`<script src="datos.js">`. El contrato de datos y las reglas de código están en
`docs/tablero/LEEME.md` y `docs/tablero/MONTAJE.md` (los del paquete del 15-09), y el
`datos.js` completo de ejemplo —la emisión de Ciro W36 más el bloque de Lisandro— en
`docs/tablero/ejemplos/datos_ciro_W36.js`. Dos ajustes de montaje sobre el paquete, y sólo
esos: la cabecera del documento (charset, viewport, `noindex` y `no-referrer`, el favicon de
`marca/`) que el archivo suelto no traía, y el bloque «lo que carga Lisandro» (meta de Ciro,
ponderación, copys, siluetas) que venía pegado adentro de `index.html` y acá viaja adentro
del `datos.js` del cliente, porque la plantilla es una sola para todos.

Los datos viven en Supabase (proyecto `aydtxqhtkcyytsamervs`):

- `suscripciones` — el **store de clientes**, una sola fuente de verdad: nombre como se
  muestra, email (la llave del magic link), teléfono (lo captura narrachat), plan
  (`base|demo|pro`), `estado` (`borrador|activo|con_historico|live|pausado`), `token`
  one-time (el pegamento pago ↔ WhatsApp ↔ tablero, para la fase LS/narrachat), el
  `codigo` opaco de la URL y el **pulso** (día + hora + tz del aviso semanal).
- `tableros` — una fila por semana: el JSON `NARRA_RANKING` completo (la emisión
  `schema_version: 2` —TOPS · PIEZAS · JUGADAS · SEMANA— más lo que carga Lisandro en `meta`),
  etiqueta (`W36`), `estado` (`borrador|programado|publicado`), `programado_para` y
  `avisado_en` (idempotencia del aviso, para la fase narrachat). El cliente ve **el último
  publicado**.
- `admin_emails` — los emails del equipo. Al primer login, el rol admin se asigna solo.
- `pedidos` — lo que entra por la landing: demos (`demo_persona|demo_empresa`) y reportes
  (`reporte`), con el WhatsApp normalizado, el correo y el resto del formulario en `datos`.
  Escribe solo la RPC `enviar_pedido`; lee el rol admin (§7).

La seguridad es RLS de Postgres: al navegador solo llega **el cliente logueado** y **solo
semanas publicadas** (el equivalente del `/api/data` del checklist — nunca datos de otro
cliente). El `codigo` de la URL es ruteo, no seguridad. Borradores y programados son del equipo.

## 2 · Encendido (una sola vez)

1. **Aplicar la migración** `supabase/migrations/20260717150000_suscripciones_y_tableros.sql`.
   - Con CLI: `supabase db push` · o pegarla en el SQL Editor del dashboard de Supabase.
   - Incluye el **flip automático** `programado → publicado` con **pg_cron** (cada 5 min).
     Si la extensión no está habilitada en el proyecto, el bloque avisa y sigue: se habilita
     en Database → Extensions → `pg_cron` y se re-ejecuta el último bloque del archivo.
2. **Auth de Supabase** (dashboard → Authentication) — el acceso es por email:
   la pantalla manda **un código de 6 dígitos + un magic link** en el mismo correo.
   El código es el camino principal (funciona en cualquier dispositivo y no lo rompe
   el escaneo de links del correo); el link es el atajo. Para que funcione:
   - **SMTP propio (obligatorio para producción)**: el email built-in de Supabase manda
     **2 emails/hora y solo a miembros del equipo del proyecto** — a un cliente real el
     código no le llega nunca y aparece `email rate limit exceeded`. En
     **Authentication → Emails → SMTP Settings** configurar un proveedor (Resend es lo
     más rápido: dominio verificado + API key como password SMTP). Después, en
     **Authentication → Rate Limits**, subir «Rate limit for sending emails»
     (con SMTP propio arranca en 30/hora; 100–200/hora está bien para empezar).
     Si el proveedor tiene "link/click tracking", **apagarlo** (reescribe los links y
     rompe el magic link).
   - **Plantilla «Magic Link»** (Authentication → Emails → Templates): tiene que incluir
     `{{ .Token }}` (el código de 6 dígitos). Cuerpo sugerido:

     ```html
     <h2>Tu acceso a narraglobal</h2>
     <p>Tu código de acceso es:</p>
     <p style="font-size:28px;letter-spacing:6px;font-weight:700">{{ .Token }}</p>
     <p>Ponelo en la pantalla de acceso y entrás. Vence en 1 hora.</p>
     <p>¿Estás en el mismo dispositivo? Podés entrar directo:
        <a href="{{ .ConfirmationURL }}">abrir mi tablero</a>.</p>
     ```
   - En **URL Configuration**: Site URL `https://narraglobal.com`, y en Additional Redirect
     URLs agregar `https://narraglobal.com/**` (y `http://localhost:8080/**` para desarrollo).
   - Dejar **habilitado el signup** del proveedor Email (Allow new users to sign up): la
     cuenta del cliente se crea sola en su primer login; si se deshabilita, los clientes
     nuevos ven «Ese email no tiene una cuenta habilitada».
   - La pantalla ya respeta el cooldown de reenvío (60 s) y, si el proyecto queda
     momentáneamente al límite de envíos, deja entrar igual con el último código emitido
     (vale 1 hora).
3. **Admins**: `nicolassespindola@gmail.com` ya queda sembrado en `admin_emails`. Para sumar a Lisandro:
   `insert into public.admin_emails (email) values ('email-de-lisandro@…');`
   (si ya se había logueado antes de agregarlo, repetir login y listo).
   Desde el back office, el botón **NarraChat ↗** abre el admin del bot de WhatsApp ya logueado,
   sin otro email (`/admin/auth/handoff` en narraglobal-narrachat). La URL sale de
   `VITE_NARRACHAT_URL` (default `https://narraglobal-whatsapp-agent.vercel.app`).
4. **Marca del tablero**: la muda del 15-09 lleva el wordmark como SVG inline y el zócalo
   con los nombres en texto, así que de `public/tablero/` sólo usa `marca/favicon-azul.png`.
   Las carpetas `logos/`, `medios/` y `fotos/` quedaron de la muda anterior y ya no las
   referencia nada.

## 3 · El ritual (alta manual + semana a semana)

El alta automática la hace el webhook de Lemon Squeezy (§5) cuando el cliente paga.
El alta manual sigue igual de válida — demos, cortesías, acuerdos especiales — y es
exactamente el mismo circuito para el cliente (código por email → `/alta` → tablero):

1. Entrar a `narraglobal.com/admin` (magic link al email del equipo).
2. **+ Nueva suscripción** → nombre como se muestra, email, teléfono, plan, estado y el
   **pulso** (día + hora del aviso; Ciro: dom 09:00). El código de URL y el token se
   generan solos. **Copiar link** para pasárselo al cliente.
3. En **Tableros →**: **+ Nueva semana** y pegar el `datos.js` entero: la emisión de
   `emit_tablero.py` (`window.NARRA_RANKING = {…}`) con el bloque de Lisandro debajo (meta del
   cliente, porqués, instrucción, siluetas). También acepta el JSON puro.
4. **Validar** (`schema_version` 2, TOPS con una sola fila `you:1` por cancha, las series de
   SEMANA, los textos de Lisandro…) y **Ver como cliente** (la vista previa renderiza el
   tablero real).
5. **Guardar borrador** → sábado: **Programar…** (sugiere el próximo pulso del cliente)
   → el domingo la base lo pasa a **publicado** sola. ¿Apuro? **Publicar ya**.

El plan de la suscripción (`base`, `pro`, `demo` con su vencimiento) vive en el store y lo
usa la antesala; **el producto ya no lo lee**: Narra ID es un solo acceso con todo el tablero
abierto, y la muda del 15-09 no tiene contador de cortesía ni `?plan=`.

**El formato del datos.js.** El validador acepta sólo la emisión `schema_version: 2` del
10-09 (`TOPS`, `PIEZAS`, `SEMANA`…). Lo que el motor no produce va en `null` con su `origen` y
la plantilla lo resuelve sola, así que es **error** sólo lo que saldría roto o vacío (sin
TOPS, sin fila `you:1`, dos `you:1` en una cancha, una serie con texto, un GEO sin `vb`/`d`) y
es **aviso** lo que sale con un guión o con el texto por defecto (los porqués y la instrucción
de Lisandro vacíos, `meta.nota` cargada —el cliente ve la franja rosa—, `meta.desde` sin
rótulo). Un `datos.js` del tablero anterior (`window.NARRA` con `piezas`, `censo`, `series`,
`qc`, `pool`) se rechaza con un mensaje que lo dice: la muda nueva no lo lee. Las semanas que
quedaron **publicadas** en ese formato no se convierten solas: hasta que se vuelvan a cargar
con la emisión nueva, el cliente ve un aviso en el lugar del tablero
(`prepararTablero` lo detecta) en vez de una pantalla vacía.

Reglas de experiencia que ya se cumplen: el cliente **nunca ve una pantalla muerta** —
sin login le pide el email; con el **alta pendiente** (`alta_completada_en` vacío y no
pausada, sin importar el estado) lo lleva a completar su alta (`/alta/{código}`);
sin tablero publicado entra a la **antesala** (§3.1), que le muestra sus datos y la fecha
concreta de su primera entrega; pausado ve cómo reactivar por WhatsApp.

### La antesala del tablero (sin semana publicada)

`src/components/tablero/Antesala.tsx` + `src/styles/espera.css`. La condición es exacta,
no una ventana de tiempo: **alta completa y ninguna semana publicada**. Normalmente es el
tramo entre el alta y la primera entrega —cuando más entran a mirar—, pero también le toca
a quien se quedó sin semana publicada porque la carga se demoró.

Antes era una tarjeta con la fecha de entrega y un botón «Salir»: quien volvía el martes
—y el miércoles— encontraba exactamente lo mismo, sin nada suyo adentro y sin nada para
hacer. Ahora entra al **shell del tablero** (la misma barra con su email y Salir) y ve:

- **La entrega**, con cuenta regresiva viva (se recalcula sola cada 30 s) y el botón para
  agendarla en su calendario. La cuenta va contra el **pulso prometido** —el primero
  después del alta, `pulsoPrometido()`— y no contra el próximo pulso: si el equipo no llegó
  a publicar a horario, la pantalla dice que la entrega está en cierre en vez de correr la
  promesa a la semana que viene (a las 09:05 del domingo prometido decía «faltan 6 días»).
  El pulso se resuelve en la **zona de la suscripción** (`tz`), no en la del navegador: el
  cliente de viaje sigue viendo la hora de su país, y el link de calendario manda la misma
  zona en `ctz`.
- **La línea de tiempo**: alta completa ✓ → NarraNoise® midiendo su línea de base (en
  curso) → su primera lectura, con fecha.
- **Su Narra ID**: los @ que medimos por red, su cancha (categoría + de dónde comunica y
  para dónde), a quiénes mira de cerca, su pulso, su suscripción, su email de acceso y su
  WhatsApp. Todo read-only —el cliente no puede escribir su fila (RLS)— con un link de
  WhatsApp que abre el mensaje ya tipeado para que el equipo corrija lo que esté mal.
  **Este es el punto**: la ventana entre el alta y la primera entrega es cuando conviene
  descubrir un @ mal escrito, no después de tirar el pull de Apify.
- **Qué va a ver** el día de su pulso y qué puede hacer mientras tanto: subir material a
  la carpeta compartida y escribirle a Lisandro.

Dos cosas de esta pantalla salen del **producto**, no de la landing, y hay que moverlas
cuando se reemplace la muda:

- **Los nombres de las secciones** (`BLOQUES` en `Antesala.tsx`) espejan la navegación del
  tablero del 15-09: `01 Tu semana` (la pieza que más gente movió · tu mejor pieza · ya
  cargado en el asistente), `02 Tu competencia` (lo que funcionó en tu ciudad, provincia y
  país · tu puesto en cada top 10) y `03 Tus packs` (tu llamado con Lisandro · taller y mesa
  chica).
- **La suscripción no tiene escalones**: el producto es Narra ID, un solo acceso con todo el
  tablero abierto (la muda del 15-09 no lee ningún plan). En el store
  sobreviven las etiquetas viejas, así que `base` y `pro` se muestran los dos como
  **Narra ID**, y `demo` es la **cortesía** con su vencimiento. Nombrar un "Pro" acá sería
  prometer un escalón que el tablero ya no tiene.

Si el alta figura completa pero no hay ni @ ni categoría (una fila marcada a mano en el
back office, un cliente viejo), en vez de una grilla de guiones muestra un solo pedido:
«todavía no tenemos tus perfiles públicos» + WhatsApp para pasarlos.

Los enlaces de contacto (WhatsApp del equipo, WhatsApp de Lisandro, carpeta de material)
viven en `src/lib/enlaces.ts`, compartidos con `/alta`.

Y una regla de no-retroceso: quien **termina el alta se queda en su confirmación**. Al
tablero va cuando lo pide («Ir a mi tablero»), nunca empujado por la app. Antes lo
empujaba: `/alta` releía la suscripción con cada evento de auth de Supabase (refresh de
token, volver a la pestaña — p. ej. al agendar el pulso o escribirle a Lisandro, que
abren otra pestaña), veía el `alta_completada_en` recién escrito y redirigía a
`/suscripcion`, donde sin tablero publicado aparecía «tu tablero se está preparando».
En medio del wizard, esa misma relectura pisaba el nombre y el WhatsApp ya tipeados.
Las pantallas con sesión dependen del **id de usuario**, no del objeto `sesion`.

### El alta post-login (`/alta/{código}`)

Migraciones `20260718120000_alta_onboarding.sql` → `20260724130000_alta_pendiente_sin_borrador.sql`.
El cliente que pagó entra en `borrador`; al abrir su tablero se lo redirige al wizard.
Guarda los **campos confirmados** (no la conversación) en columnas de `suscripciones`:
`pais_de`, `pais_para`, `categoria`, `redes` (jsonb `[{red,usuario}]`), `competidores`
(jsonb; el wizard ya no lo pide —la competencia la define el elenco, territorio en política
y vertical en negocios— y manda `[]`: la columna queda para las altas viejas),
`equipo_tamano`, `equipo_telefono`, `alta_completada_en`. Pedimos **solo los @
públicos** — nunca login a las redes.

Tres cosas del wizard que conviene tener presentes:

- **Enter avanza.** Los botones muestran «↵» desde siempre, pero los campos no viven
  dentro de un `<form>` y la tecla no hacía nada. El listener va en el `document` y no en
  el div del wizard: en los pasos sin input (país, equipo) el foco queda
  en el `<body>`, fuera del árbol de React. Con el foco en un botón o un link, Enter
  aprieta ese botón y no salta el paso.
- **El código de país del WhatsApp se elige** (paso 7) y arranca en el país del paso 2.
  Estaba clavado en `+54 9`: un cliente de México o España terminaba con el teléfono
  guardado mal — y por ahí es por donde le habla el Asistente IA y le llega el aviso
  semanal. «Otro país» deja escribir el número completo con su código.
- **El WhatsApp del compañero vale solo.** El paso 8 lo pide sin volver a preguntar si
  trabaja con equipo, así que el número de quien había marcado «trabajo solo» en el paso 6
  se descartaba en silencio. Ahora, si carga un número, se guarda y el equipo queda en 1.

Al terminar, el wizard llama a la función **`completar_alta(p_codigo, p_datos)`** —
`SECURITY DEFINER`, valida el email del login y que el **alta esté pendiente**
(`alta_completada_en` vacío y no pausada), escribe solo los campos del alta, y si venía
en `borrador` lo promueve a `activo` (los demás estados se conservan). Así el cliente
**no** recibe un `UPDATE` amplio sobre su fila (no puede tocar `plan`/`estado`/`demo_expira`).
En el back office, cada suscripción muestra un panel **read-only "Datos del alta"** para
confirmar los @ antes de tirar el pull de Apify.

## 4 · Lo que viene (fases siguientes, no incluido acá)

Mapea a la sección 1 del `ALTA-checklist`:

- **Lemon Squeezy**: LISTO — webhook de ciclo de vida completo (§5). El checkout ya no
  está en la landing (§6): el link se manda a mano cuando cierra la demo (§7). Lo que
  sigue de esta fase es solo cosmética de LS (branding del checkout, email de recibo).
- **Correo de bienvenida** (Resend/Postmark o el built-in de LS): 1 CTA a narrachat.
- **narrachat / alta conversacional** (repo `narraglobal-narrachat`): matchea el `token`,
  captura teléfono + @, confirma horario → `estado='activo'`. Guarda campos, no el chat.
- **Aviso semanal por WhatsApp**: template utilitario aprobado por Meta; se dispara con el
  flip a publicado usando `avisado_en` para no mandar dos veces; fallback a mail.
- **Apify / backfill** → `estado='con_historico'` → primera semana publicada → `live`.
- **Multi-usuario por cliente**: pregunta abierta del checklist; hoy el modelo es un email
  por suscripción.

## 5 · Encender el webhook de Lemon Squeezy

La función `supabase/functions/lemonsqueezy-webhook/` reemplaza el alta manual del
§3 y acompaña el ciclo de vida del cobro: cuando alguien paga, LS le pega, crea la
fila en `suscripciones` sola, y después la mantiene (cancela, vence, retoma).

1. **Aplicar la migración** `20260724150000_lemon_squeezy_suscripcion.sql`
   (`supabase db push` o SQL Editor): suma las columnas `ls_*` (identidad y estado del
   cobro en LS) y el índice único de email (un email = una suscripción, cierra la
   carrera de reintentos del webhook).
2. **Desplegar la función**: `supabase functions deploy lemonsqueezy-webhook`.
   Queda en `https://aydtxqhtkcyytsamervs.functions.supabase.co/lemonsqueezy-webhook`.
   El `config.toml` ya la marca `verify_jwt = false` (la llama LS, no el navegador;
   la seguridad la da la firma HMAC dentro de la función).
3. **Secrets** (dashboard → Edge Functions → Secrets, o `supabase secrets set`):
   - `LEMONSQUEEZY_WEBHOOK_SECRET` — el signing secret del webhook en LS **(obligatorio)**.
   - `LS_VARIANT_PRO` / `LS_VARIANT_BASE` — los `variant_id` **numéricos** de cada plan
     (opcional pero recomendado; sin ellos el alta mapea por nombre de producto —
     contiene "pro" → `pro` — y los cambios de plan desde el portal de LS no se
     sincronizan).
   - `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta la plataforma sola.
4. **En Lemon Squeezy** (Settings → Webhooks → +): pegar la URL de arriba, generar el
   **signing secret** (el mismo del paso 3) y suscribir estos eventos:
   `order_created`, `subscription_created`, `subscription_updated`,
   `subscription_cancelled`, `subscription_resumed`, `subscription_expired`,
   `subscription_paused`, `subscription_unpaused`, `subscription_payment_success`.
   Con "Send test" (o simulando eventos en test mode) se valida la firma end-to-end.
   Ojo: test mode y live mode tienen webhooks **separados** — crear el de live al
   activar la store. Las compras de test quedan marcadas (`ls_test_mode`) y se ven
   como «LS test» en el back office.

Qué hace, evento por evento (la firma `X-Signature`, HMAC-SHA256 hex, se verifica
siempre sobre el body crudo):

| Evento LS | Efecto en el store |
|---|---|
| `order_created` / `subscription_created` | Alta en `borrador` (nombre + email + plan; `codigo` y `token` se generan solos). Si el email ya existe: sincroniza `ls_*`; y si estaba `pausado`, **lo reactiva** (recompra = intención del cliente). |
| `subscription_cancelled` | **No pausa**: el cliente pagó hasta `ends_at`. Queda `ls_estado='cancelled'` + `ls_termina_en` visibles en el back office; LS manda `subscription_expired` cuando de verdad termina. |
| `subscription_expired` / `subscription_paused` | `estado='pausado'`. |
| `subscription_resumed` / `subscription_unpaused` | Reactiva: vuelve a `activo` (o a `borrador` si nunca completó el alta, para que onboardee). |
| `subscription_updated` | Sincroniza `ls_estado`, `ls_renueva_en`, `ls_termina_en`; pausa si el status quedó terminal (`unpaid`/`expired`/`paused`); actualiza el plan si cambió la variante (solo con `LS_VARIANT_*` configurados). **Nunca des-pausa** una pausa puesta por el equipo. |
| `subscription_payment_*` | Solo identidad (el payload es la factura, no la suscripción). |
| Resto | 200 e ignorado. |

## 6 · El checkout, fuera de la landing

Desde la landing de septiembre 2026 el Narra ID **no se compra desde la home**: el hero
pide una **demo sin cargo** (`/posicion`, §7) y la placa del Narra ID muestra el precio
sin botón de pago. El link de checkout de Lemon Squeezy se manda a mano (WhatsApp)
cuando cierra la demo; el webhook (§5) crea el `borrador` igual que antes.

Por eso `VITE_LS_CHECKOUT_URL` y `VITE_MP_CHECKOUT_URL` ya no se leen en ningún lado:
si siguen cargadas en Vercel no molestan, y se pueden borrar.

Lo que sigue vigente en LS:

1. El link que se manda es el **Share → Copy link** del producto. Sirve cualquiera de los
   dos formatos — `https://<store>.lemonsqueezy.com/buy/<uuid>` o
   `https://<store>.lemonsqueezy.com/checkout/buy/<uuid>` (es el UUID de la variante,
   no el id numérico). Nunca una URL con `/checkout/?cart=…`: esa es de un solo uso,
   atada a una sesión de compra.
2. En el producto → **Confirmation modal**, el botón del recibo apunta a
   `https://narraglobal.com/entrar` (texto sugerido: «Entrar a mi tablero»). Así el loop
   queda cerrado: paga → «Entrar a mi tablero» → pide su código por email → onboarding
   `/alta` → «tu primera entrega llega el …».

**La ventana entre el pago y la fila.** El webhook crea la suscripción unos segundos
después del pago, y el cliente que viene del recibo puede llegar a `/entrar` antes que su
fila. Por eso `/entrar` no dictamina de una: reintenta la búsqueda cinco veces
(0 · 2 · 3 · 5 · 8 s) mostrando «Activando tu suscripción…» y recién ahí muestra «No
encontramos tu suscripción», ahora con **Volver a intentar**. Y una consulta que falla
(red, 500) ya no se lee como «esta cuenta no tiene nada»: `/entrar`, `/alta` y
`/suscripcion` distinguen el error de la fila ausente y ofrecen reintentar, en vez de
mandar a soporte a alguien por un corte de dos segundos.

El circuito completo del cliente que paga solo:
pago en LS → webhook crea el `borrador` → el cliente entra desde el recibo (o desde
`/entrar`) con el código de su email → la web lo lleva al wizard `/alta/{codigo}` →
al terminar ve la fecha de su primera entrega → el equipo carga la semana en `/admin`
→ el domingo se publica y el cliente ve su tablero.

## 7 · Los pedidos de la landing (demo y reporte)

1. **Aplicar la migración** `supabase/migrations/20260916143725_pedidos_demo_y_reporte.sql`
   (CLI `supabase db push` o el SQL Editor del dashboard). Crea `pedidos`, la RPC
   `enviar_pedido` y la política de admins. Hasta que esté aplicada, los formularios
   muestran el error y ofrecen mandar el pedido por WhatsApp: nadie queda colgado, pero
   no queda registro.
2. **`/posicion?tipo=persona|empresa`** — la demo del Narra ID. Paso 1, el elenco
   (política: país, provincia, ciudad y cargo · negocios: país, sector, empresa y las
   cuentas que se miden). Paso 2, la cuenta (solo en política: en negocios ya vino en el
   paso 1), el WhatsApp, el correo y quién lo pide. La rama llega elegida desde el switch
   del hero (Política / Negocios) y se puede cambiar arriba de la tarjeta.
3. **`/reporte`** — el reporte Octubre 2026 — Narrativa ARG: nombre, correo, WhatsApp (obligatorio) y rol.
   La edición viaja en `datos.edicion` (`EDICION` en `Reporte.tsx`); los pedidos previos sin
   ese campo se rotulan por fecha en el back office (Santa Fe hasta el 25-09, después Paraguay).
4. **Qué guarda `enviar_pedido`**: `tipo`, `telefono` normalizado (`+<dígitos>`: con eso el
   back office abre el chat directo), `email` y `datos` con el resto del formulario. Valida
   en el servidor (WhatsApp en formato internacional explícito, con el «+» y el código de
   país, correo en la demo, cuenta o empresa según la rama), corta al bot que llena el campo trampa y tolera **5 pedidos por teléfono cada
   24 h**. No hay INSERT directo: la clave anon solo puede ejecutar la función.
5. **`/activar`** — la puerta del Narra ID (USD 1,000 / mes, IVA incluido). Requiere la migración
   `20261020120000_pedido_narra_id.sql` (tipo `narra_id` y la columna `pagado_en`). Guarda el pedido y
   muestra su número corto (`#3F9A2C`) y tres links fijos, que viven en `src/lib/enlaces.ts`:
   `MP_NARRA_ID` (la suscripción de Mercado Pago, en pesos: el precio queda congelado para el que se
   suscribe; para subirlo a los nuevos se crea un plan nuevo y se cambia el link), el botón de
   **suscripción de PayPal** (`PAYPAL_CLIENT_ID` y `PAYPAL_PLAN_NARRA_ID`; si el SDK no carga queda el
   link directo del plan) y el WhatsApp de Lisandro para efectivo. La suscripción de PayPal viaja con el
   número de pedido en `custom_id` y, al aprobarse, `registrar_suscripcion_paypal` anota su id (`I-…`)
   en `datos.paypal_suscripcion`. El sitio no confirma pagos solo: se cruza el aviso de MP o PayPal con
   el correo y el número de pedido, se aprieta **Marcar pagado** en el back office y se hace el alta con
   «+ Nueva suscripción».
6. **Dónde se ven**: en `/admin`, abajo del store de clientes, la tabla «Pedidos de demo y
   reporte» con fecha, tipo, WhatsApp (link al chat), correo y detalle. La demo promete
   **48 horas hábiles** por WhatsApp y el alta del tablero al correo: esa alta se crea a
   mano con «+ Nueva suscripción» (plan demo) y se manda el link como siempre.

## 8 · El correo de bienvenida

Cuando un pedido del Narra ID está **pagado**, el back office muestra **Mail de bienvenida**:
abre el correo del equipo (`mailto:`) con el asunto y el cuerpo ya escritos —el link para
agendar la videollamada de bienvenida con Lisandro (`AGENDA_BIENVENIDA` en
`src/lib/enlaces.ts`), qué sigue y el acceso en `/entrar`—. El texto vive en
`src/lib/correos.ts`. La versión con marca, para cuando haya envío automático (Resend), está en
`docs/correos/bienvenida.html` con variables `{{nombre}}`, `{{email}}`, `{{numero}}` y
`{{elenco}}`: si cambia el texto, cambiarlo en los dos lados.
