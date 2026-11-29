#!/usr/bin/env bash
# Copia de seguridad comprimida de la base de datos. Uso: npm run db:backup  (requiere pg_dump)
# Programarla a diario con cron, p. ej.: 0 2 * * * cd /ruta/sinergia && npm run db:backup
set -euo pipefail
: "${DATABASE_URL:?Define DATABASE_URL}"
mkdir -p backups
archivo="backups/sinergia_$(date +%Y%m%d_%H%M%S).dump"
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="$archivo"
# conserva las últimas 30 copias
ls -1t backups/sinergia_*.dump | tail -n +31 | xargs -r rm --
echo "Copia creada: $archivo"
echo "Restaurar: pg_restore --clean --no-owner --dbname=\"\$DATABASE_URL\" $archivo"
