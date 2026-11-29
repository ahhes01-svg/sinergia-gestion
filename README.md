# Sinergia | Gestión Comercial

Sistema web para registrar, validar y consultar las ventas e inscripciones del Instituto Sinergia: alumnos, promotores, programas, pagos, reportes y auditoría.

- **Interfaz:** Astro 7 (SSR) con scripts mínimos en el navegador.
- **API:** endpoints REST en `src/pages/api` que delegan en servicios (`src/server/services`).
- **Base de datos:** PostgreSQL (migraciones en `src/server/db/migrations`).
- **Seguridad:** sesiones en servidor con cookie `HttpOnly`, contraseñas con scrypt, permisos por rol aplicados en cada servicio, auditoría de cambios.

Arquitectura y modelo de datos: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Puesta en marcha local

Requisitos: Node.js 22+ y PostgreSQL 14+.

```bash
npm install
cp .env.example .env          # completa DATABASE_URL y ADMIN_PASSWORD
npm run db:migrate            # crea las tablas
npm run db:seed               # catálogos base, promotora de referencia y usuario admin
npm run dev                   # http://localhost:4321
```

Ingresa con el usuario `admin` y la contraseña definida en `ADMIN_PASSWORD`. Desde **Usuarios y permisos** crea supervisores y vendedores (cada vendedor se vincula a un promotor).

## Producción

```bash
npm run build
node ./dist/server/entry.mjs   # usa HOST y PORT; requiere DATABASE_URL
```

- Copias de seguridad: `npm run db:backup` (usa `pg_dump`, conserva las últimas 30). Prográmalo a diario con cron. Si usas un PostgreSQL gestionado (Neon, Supabase, RDS), activa además sus copias automáticas.
- Recuperación de contraseña por correo: configura las variables `SMTP_*`. Sin SMTP, Administración genera el enlace desde *Usuarios y permisos* (ícono de llave).

## Pruebas

```bash
TEST_DATABASE_URL=postgres://.../sinergia_test npm test   # la base de pruebas se reinicia
```

Incluye la venta N.º 93 del registro físico como caso de prueba (todos los campos, cuotas, duplicados, borradores, permisos del vendedor y anulación).

## Roles

| | Administrador | Supervisor | Vendedor / Promotor |
|---|:-:|:-:|:-:|
| Registrar ventas | ✓ | ✓ | ✓ (a su nombre) |
| Ver ventas, alumnos y pagos | todos | todos | solo los suyos |
| Validar, observar, anular | ✓ | ✓ | — |
| Catálogos | ✓ | — | — |
| Usuarios | ✓ | — | — |
| Reportes | generales | generales | sus datos |
