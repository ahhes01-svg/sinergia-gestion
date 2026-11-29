# Sinergia | Gestión Comercial — Arquitectura y modelo de datos

## 1. Decisiones principales

| Tema | Decisión | Motivo |
|---|---|---|
| Interfaz | **Astro 7** en modo servidor (SSR) con islas de JavaScript solo donde hay interacción (formulario de venta, tablas, gráficos) | Páginas rápidas, HTML renderizado en servidor, poco JS en el navegador |
| Backend / API | Endpoints REST en `src/pages/api/**` que solo llaman a la capa de **servicios** (`src/server/services`) | Separación clara: la UI nunca toca la base de datos |
| Base de datos | **PostgreSQL 16** con el cliente **postgres.js** (consultas con plantillas siempre parametrizadas) y migraciones SQL versionadas | Relacional, sin inyección SQL, SQL explícito y legible |
| Autenticación | Propia: contraseñas con **scrypt** (Node crypto, sal por usuario), sesiones en tabla `sesiones` con token aleatorio guardado como hash SHA‑256, cookie `HttpOnly`, `Secure`, `SameSite=Lax` | Sin dependencias externas, revocable desde el servidor |
| Permisos | Middleware que exige sesión + función `requirePermiso()` en cada servicio. El rol **Vendedor** queda filtrado por su `promotor_id` en la propia consulta SQL | Los permisos se aplican en backend, no ocultando botones |
| Validación | **Zod**: el mismo esquema valida en el navegador y otra vez en el servidor | Mensajes claros y una sola fuente de reglas |
| Reportes | Consultas SQL agregadas + exportación **Excel (exceljs)**, **CSV (UTF‑8 con BOM)** y **PDF (pdfkit)** generadas en servidor | Fechas y números con formato real, no texto |
| Auditoría | Tabla `auditoria` con usuario, acción, entidad, cambios (antes/después en JSON), motivo, IP y fecha | Trazabilidad de quién creó, editó, validó o anuló |
| Despliegue | Vercel (adaptador Node) + PostgreSQL gestionado (Neon) — o cualquier servidor Node + PostgreSQL | Copias de seguridad automáticas del proveedor + script `pg_dump` |

## 2. Modelo multiusuario (roles)

| Permiso | Administrador | Supervisor | Vendedor/Promotor |
|---|:-:|:-:|:-:|
| Registrar ventas | ✓ | ✓ | ✓ (siempre a su nombre como promotor) |
| Ver ventas | todas | todas | solo las suyas |
| Editar ventas | todas | todas | solo las suyas en Borrador/Registrada/Observada |
| Validar / observar | ✓ | ✓ | — |
| Anular (con motivo) | ✓ | ✓ | — |
| Pagos | ✓ | ✓ | registrar en sus ventas |
| Alumnos | ✓ | ✓ | solo alumnos de sus ventas |
| Promotores, ranking | ✓ | ✓ | solo sus resultados |
| Catálogos | ✓ | lectura | lectura |
| Usuarios y configuración | ✓ | — | — |
| Reportes | todos | todos | solo sus datos |
| Auditoría | ✓ | ✓ | — |

Tres responsabilidades separadas en cada venta: **promotor real** (`promotor_id`), **usuario que registra** (`registrado_por`) y **usuario que modifica/valida** (`actualizado_por`, `validado_por`).

## 3. Modelo de datos

```
usuarios ──< sesiones
   │ └──< tokens_recuperacion
   │ (promotor_id opcional) ──> promotores
   │
alumnos ──< ventas >── promotores
             │  ├─> ciclos, programas, certificaciones, modalidades,
             │  │   duraciones, promociones, origenes_referido
             │  ├──< venta_cursos >── cursos
             │  └──< pagos >── conceptos_inversion
             │
auditoria (entidad, entidad_id, acción, cambios JSON, usuario)
```

### Tablas

- **usuarios**: id, usuario (único), correo (único), nombre, rol (`admin|supervisor|vendedor`), promotor_id, password_hash, activo, ultimo_acceso, creado/actualizado.
- **sesiones**: id (hash del token), usuario_id, expira, recordar, ip, user_agent, creado.
- **tokens_recuperacion**: hash, usuario_id, expira, usado.
- **promotores**: id, codigo (único), nombres, apellidos, dni (único, 8 dígitos), celular, correo, estado (`activo|inactivo`).
- **alumnos**: id, dni (único), apellidos, nombres, correo, celular, telefono_referencia, parentesco_referencia, ciudad, sector (`publico|privado|otros`), profesion, grado_academico, edad, direccion, creado/actualizado/por.
- **Catálogos** (todos con `codigo`, `nombre`, `activo`, orden): `ciclos` (+fecha_inicio), `programas` (+certificacion y duración por defecto), `cursos` (+programa opcional), `certificaciones`, `duraciones` (+meses), `modalidades` (+requiere_cuotas), `promociones`, `conceptos_inversion`, `origenes_referido`.
- **ventas**: id, numero (secuencia, único), tipo_comprobante (`boleta|factura`), origen_referido_id, fecha_registro, promotor_id, ciclo_id, alumno_id, programa_id, certificacion_id, modalidad_id, duracion_id, fecha_inicio, promocion_id, dia_pago_mensual, fecha_primer_pago, monto_mensualidad, numero_cuotas, monto_matricula, monto_total (calculado), se_inscribe_con, observaciones_economicas, observaciones, estado (`borrador|registrada|pendiente_validacion|validada|observada|anulada`), motivo_estado, registrado_por, actualizado_por, validado_por, validado_en, creado, actualizado.
- **venta_cursos**: venta_id + curso_id (varios cursos por venta).
- **pagos**: id, venta_id, concepto_id, monto, fecha_vencimiento, fecha_deposito, codigo_operacion, estado (`pendiente|pagado|anulado`), observaciones, registrado_por, creado.
- **auditoria**: id, usuario_id, accion (`crear|editar|validar|observar|anular|login|…`), entidad, entidad_id, cambios (JSONB), motivo, ip, creado.

Reglas clave:
- Las ventas **no se eliminan**: se anulan con motivo; la anulación también anula pagos pendientes y queda auditada.
- Un alumno existe una sola vez (DNI único); cada venta lo referencia. Los cambios de datos personales se auditan.
- Las cuotas mensuales se generan automáticamente al registrar una venta financiada (N cuotas desde la fecha del primer pago), y cada pago tiene estado propio.

## 4. Estructura del código

```
src/
  pages/            páginas Astro (login, dashboard, ventas, alumnos, …)
  pages/api/        endpoints REST (solo validan entrada y llaman servicios)
  components/       componentes de interfaz reutilizables
  layouts/          layout de la app (sidebar) y del login
  islands/          scripts interactivos (formulario, tablas, gráficos)
  server/
    db/             conexión y migraciones SQL
    auth/           contraseñas, sesiones, permisos
    services/       lógica de negocio por módulo
    validation/     esquemas Zod compartidos
    reports/        consultas de reportes y exportadores
  middleware.ts     sesión y protección de rutas
scripts/            migrar, sembrar, respaldo
```

## 5. Caso de prueba: venta N.º 93

La semilla carga los catálogos necesarios (CIC‑80, SA.OBS2, CURSO7, CURSO19, UNSLG, FINANCIADO, 6 MESES, PROFESIONAL REGULAR, MATRÍCULA, COMMUNITY MANAGER) y la promotora Celomit Huamán (DNI 76687963). La venta se registra mediante el formulario y la API, y una prueba automática verifica almacenamiento, validaciones y ficha.
