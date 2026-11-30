-- Tipo de venta: normal (captación nueva) o recuperada (alumno o venta recuperada por el promotor)
CREATE TYPE tipo_venta AS ENUM ('normal', 'recuperada');
ALTER TABLE ventas ADD COLUMN tipo_venta tipo_venta NOT NULL DEFAULT 'normal';
CREATE INDEX ventas_tipo_venta_idx ON ventas (tipo_venta);

-- Datos de recuperación: alumno que no culminó y/o no pagó sus cuotas y vuelve con descuento
CREATE TYPE motivo_recuperacion AS ENUM ('no_culmino', 'no_pago', 'ambos');
ALTER TABLE ventas
  ADD COLUMN venta_origen_id int REFERENCES ventas(id) ON DELETE SET NULL,
  ADD COLUMN programa_anterior varchar(200),
  ADD COLUMN motivo_recuperacion motivo_recuperacion,
  ADD COLUMN descuento numeric(10,2);
CREATE INDEX ventas_origen_idx ON ventas (venta_origen_id);
