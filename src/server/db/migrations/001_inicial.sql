-- Sinergia | Gestión Comercial — esquema inicial
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE rol_usuario AS ENUM ('admin', 'supervisor', 'vendedor');
CREATE TYPE estado_promotor AS ENUM ('activo', 'inactivo');
CREATE TYPE sector_alumno AS ENUM ('publico', 'privado', 'otros');
CREATE TYPE tipo_comprobante AS ENUM ('boleta', 'factura');
CREATE TYPE estado_venta AS ENUM ('borrador', 'registrada', 'pendiente_validacion', 'validada', 'observada', 'anulada');
CREATE TYPE estado_pago AS ENUM ('pendiente', 'pagado', 'anulado');

-- ---------- Promotores ----------
CREATE TABLE promotores (
  id          serial PRIMARY KEY,
  codigo      varchar(20)  NOT NULL UNIQUE,
  nombres     varchar(120) NOT NULL,
  apellidos   varchar(120) NOT NULL,
  dni         char(8)      NOT NULL UNIQUE CHECK (dni ~ '^[0-9]{8}$'),
  celular     varchar(15),
  correo      varchar(160),
  estado      estado_promotor NOT NULL DEFAULT 'activo',
  creado_en   timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

-- ---------- Usuarios y sesiones ----------
CREATE TABLE usuarios (
  id            serial PRIMARY KEY,
  usuario       varchar(60)  NOT NULL UNIQUE,
  correo        varchar(160) NOT NULL UNIQUE,
  nombre        varchar(160) NOT NULL,
  rol           rol_usuario  NOT NULL,
  promotor_id   int REFERENCES promotores(id),
  password_hash text NOT NULL,
  activo        boolean NOT NULL DEFAULT true,
  ultimo_acceso timestamptz,
  intentos_fallidos int NOT NULL DEFAULT 0,
  bloqueado_hasta timestamptz,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vendedor_con_promotor CHECK (rol <> 'vendedor' OR promotor_id IS NOT NULL)
);

CREATE TABLE sesiones (
  id          char(64) PRIMARY KEY,          -- SHA-256 del token
  usuario_id  int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_en   timestamptz NOT NULL,
  recordar    boolean NOT NULL DEFAULT false,
  ip          varchar(64),
  user_agent  text,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sesiones_usuario_idx ON sesiones(usuario_id);

CREATE TABLE tokens_recuperacion (
  id          char(64) PRIMARY KEY,
  usuario_id  int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_en   timestamptz NOT NULL,
  usado_en    timestamptz,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

-- ---------- Catálogos ----------
CREATE TABLE certificaciones (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(160) NOT NULL,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE duraciones (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(80) NOT NULL,
  meses int NOT NULL CHECK (meses > 0),
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE programas (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(200) NOT NULL,
  certificacion_id int REFERENCES certificaciones(id),
  duracion_id int REFERENCES duraciones(id),
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE cursos (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(200) NOT NULL,
  programa_id int REFERENCES programas(id),
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE ciclos (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(120) NOT NULL,
  fecha_inicio date,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE modalidades (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(80) NOT NULL,
  genera_cuotas boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE promociones (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(120) NOT NULL,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE conceptos_inversion (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(80) NOT NULL,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);
CREATE TABLE origenes_referido (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nombre varchar(120) NOT NULL,
  activo boolean NOT NULL DEFAULT true, orden int NOT NULL DEFAULT 0
);

-- ---------- Alumnos ----------
CREATE TABLE alumnos (
  id serial PRIMARY KEY,
  dni        char(8) NOT NULL UNIQUE CHECK (dni ~ '^[0-9]{8}$'),
  apellidos  varchar(120) NOT NULL,
  nombres    varchar(120) NOT NULL,
  correo     varchar(160),
  celular    varchar(15),
  telefono_referencia   varchar(15),
  parentesco_referencia varchar(60),
  ciudad     varchar(120),
  sector     sector_alumno,
  profesion  varchar(120),
  grado_academico varchar(60),
  edad       int CHECK (edad IS NULL OR (edad BETWEEN 14 AND 100)),
  direccion  varchar(255),
  creado_por int REFERENCES usuarios(id),
  actualizado_por int REFERENCES usuarios(id),
  creado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX alumnos_nombre_trgm ON alumnos USING gin ((apellidos || ' ' || nombres) gin_trgm_ops);

-- ---------- Ventas ----------
CREATE SEQUENCE ventas_numero_seq START 1;

CREATE TABLE ventas (
  id serial PRIMARY KEY,
  numero int NOT NULL UNIQUE DEFAULT nextval('ventas_numero_seq'),
  tipo_comprobante tipo_comprobante,
  origen_referido_id int REFERENCES origenes_referido(id),
  fecha_registro timestamptz NOT NULL DEFAULT now(),
  promotor_id int REFERENCES promotores(id),
  ciclo_id int REFERENCES ciclos(id),
  alumno_id int REFERENCES alumnos(id),
  programa_id int REFERENCES programas(id),
  certificacion_id int REFERENCES certificaciones(id),
  modalidad_id int REFERENCES modalidades(id),
  duracion_id int REFERENCES duraciones(id),
  fecha_inicio date,
  promocion_id int REFERENCES promociones(id),
  fecha_primer_pago date,
  monto_mensualidad numeric(10,2) CHECK (monto_mensualidad IS NULL OR monto_mensualidad >= 0),
  numero_cuotas int CHECK (numero_cuotas IS NULL OR numero_cuotas > 0),
  monto_total numeric(10,2) NOT NULL DEFAULT 0,
  se_inscribe_con varchar(200),
  observaciones_economicas text,
  observaciones text,
  estado estado_venta NOT NULL DEFAULT 'borrador',
  motivo_estado text,
  registrado_por int NOT NULL REFERENCES usuarios(id),
  actualizado_por int REFERENCES usuarios(id),
  validado_por int REFERENCES usuarios(id),
  validado_en timestamptz,
  anulado_por int REFERENCES usuarios(id),
  anulado_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ventas_fecha_idx ON ventas(fecha_registro);
CREATE INDEX ventas_promotor_idx ON ventas(promotor_id);
CREATE INDEX ventas_alumno_idx ON ventas(alumno_id);
CREATE INDEX ventas_estado_idx ON ventas(estado);

CREATE TABLE venta_cursos (
  venta_id int NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
  curso_id int NOT NULL REFERENCES cursos(id),
  PRIMARY KEY (venta_id, curso_id)
);

-- ---------- Pagos ----------
CREATE TABLE pagos (
  id serial PRIMARY KEY,
  venta_id int NOT NULL REFERENCES ventas(id),
  concepto_id int NOT NULL REFERENCES conceptos_inversion(id),
  numero_cuota int,
  es_inicial boolean NOT NULL DEFAULT false,
  monto numeric(10,2) NOT NULL CHECK (monto >= 0),
  fecha_vencimiento date,
  fecha_deposito date,
  codigo_operacion varchar(40),
  estado estado_pago NOT NULL DEFAULT 'pendiente',
  observaciones text,
  registrado_por int NOT NULL REFERENCES usuarios(id),
  actualizado_por int REFERENCES usuarios(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pagos_venta_idx ON pagos(venta_id);
CREATE UNIQUE INDEX pagos_operacion_unica ON pagos(codigo_operacion) WHERE codigo_operacion IS NOT NULL AND estado <> 'anulado';

-- ---------- Auditoría ----------
CREATE TABLE auditoria (
  id bigserial PRIMARY KEY,
  usuario_id int REFERENCES usuarios(id),
  accion varchar(40) NOT NULL,
  entidad varchar(40) NOT NULL,
  entidad_id int,
  cambios jsonb,
  motivo text,
  ip varchar(64),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_entidad_idx ON auditoria(entidad, entidad_id);
CREATE INDEX auditoria_fecha_idx ON auditoria(creado_en);
