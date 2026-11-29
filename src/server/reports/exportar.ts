import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { Columna, Reporte } from './definiciones.ts';

export type Formato = 'xlsx' | 'csv' | 'pdf';
const ZONA = 'America/Lima';

const aFecha = (v: unknown) => (v instanceof Date ? v : typeof v === 'string' ? new Date(v.length === 10 ? v + 'T12:00:00' : v) : null);
const fmtFecha = (v: unknown, hora = false) => {
  const d = aFecha(v);
  if (!d || isNaN(+d)) return '';
  return new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', ...(hora ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }).format(d).replace(',', '');
};
const fmtMoneda = (n: unknown) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n ?? 0));

function textoCelda(c: Columna, v: unknown): string {
  if (v == null) return '';
  switch (c.tipo) {
    case 'fecha': return fmtFecha(v);
    case 'fechahora': return fmtFecha(v, true);
    case 'moneda': return fmtMoneda(v);
    case 'porcentaje': return (Number(v) * 100).toFixed(1) + ' %';
    default: return String(v);
  }
}

export interface MetaExport { subtitulo?: string; generadoPor?: string }

export async function exportarReporte(rep: Reporte, formato: Formato, meta: MetaExport = {}): Promise<{ body: Uint8Array; tipo: string; ext: string }> {
  if (formato === 'csv') return { body: csv(rep), tipo: 'text/csv; charset=utf-8', ext: 'csv' };
  if (formato === 'xlsx') return { body: await xlsx(rep, meta), tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
  return { body: await pdf(rep, meta), tipo: 'application/pdf', ext: 'pdf' };
}

/** CSV UTF-8 con BOM (Excel lo abre con tildes correctas). Fechas ISO y números sin separador de miles. */
function csv(rep: Reporte): Uint8Array {
  const esc = (s: string) => (/[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const valor = (c: Columna, v: unknown) => {
    if (v == null) return '';
    if (c.tipo === 'moneda') return Number(v).toFixed(2);
    if (c.tipo === 'porcentaje') return (Number(v) * 100).toFixed(2);
    if (c.tipo === 'entero') return String(v);
    if (c.tipo === 'fecha') return fmtFecha(v);
    if (c.tipo === 'fechahora') return fmtFecha(v, true);
    return String(v);
  };
  const lineas = [rep.columnas.map((c) => esc(c.tipo === 'porcentaje' ? c.titulo + ' (%)' : c.titulo)).join(',')];
  for (const f of rep.filas) lineas.push(rep.columnas.map((c) => esc(valor(c, f[c.clave]))).join(','));
  return new TextEncoder().encode('﻿' + lineas.join('\r\n') + '\r\n');
}

async function xlsx(rep: Reporte, meta: MetaExport): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sinergia | Gestión Comercial';
  wb.created = new Date();
  const ws = wb.addWorksheet(rep.titulo.slice(0, 31).replace(/[\\/*?:[\]]/g, ''), { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.mergeCells(1, 1, 1, rep.columnas.length);
  ws.getCell(1, 1).value = `Instituto Sinergia — ${rep.titulo}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF12355B' } };
  ws.mergeCells(2, 1, 2, rep.columnas.length);
  ws.getCell(2, 1).value = [meta.subtitulo, meta.generadoPor && `Generado por ${meta.generadoPor} el ${fmtFecha(new Date(), true)}`].filter(Boolean).join(' · ');
  ws.getCell(2, 1).font = { size: 10, color: { argb: 'FF5B6675' } };
  const header = ws.getRow(4);
  rep.columnas.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.titulo;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12355B' } };
    cell.alignment = { vertical: 'middle', horizontal: c.tipo === 'texto' ? 'left' : 'right' };
  });
  header.height = 20;
  const numFmt: Partial<Record<Columna['tipo'], string>> = { moneda: '#,##0.00', entero: '0', porcentaje: '0.0%', fecha: 'dd/mm/yyyy', fechahora: 'dd/mm/yyyy hh:mm' };
  rep.filas.forEach((f, r) => {
    const row = ws.getRow(5 + r);
    rep.columnas.forEach((c, i) => {
      const v = f[c.clave];
      const cell = row.getCell(i + 1);
      if (v == null) return;
      if (c.tipo === 'fecha' || c.tipo === 'fechahora') {
        const d = aFecha(v)!;
        // Excel no maneja zonas: se escribe la hora local de Lima
        const local = new Date(d.toLocaleString('en-US', { timeZone: ZONA }));
        cell.value = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes()));
      } else if (c.tipo === 'texto') cell.value = String(v);
      else cell.value = Number(v);
      if (numFmt[c.tipo]) cell.numFmt = numFmt[c.tipo]!;
    });
  });
  if (rep.totales && rep.filas.length) {
    const row = ws.getRow(5 + rep.filas.length);
    row.getCell(1).value = 'TOTAL';
    rep.columnas.forEach((c, i) => {
      if (rep.totales![c.clave] != null && i > 0) { row.getCell(i + 1).value = rep.totales![c.clave]; row.getCell(i + 1).numFmt = numFmt[c.tipo] ?? ''; }
    });
    row.font = { bold: true };
    row.eachCell((cell) => { cell.border = { top: { style: 'thin', color: { argb: 'FF12355B' } } }; });
  }
  rep.columnas.forEach((c, i) => {
    const largo = Math.max(c.titulo.length, ...rep.filas.slice(0, 500).map((f) => textoCelda(c, f[c.clave]).length));
    ws.getColumn(i + 1).width = Math.min(Math.max(largo + 2, 10), 60);
  });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rep.filas.length, column: rep.columnas.length } };
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

function pdf(rep: Reporte, meta: MetaExport): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const horizontal = rep.columnas.length > 6;
    const doc = new PDFDocument({ size: 'A4', layout: horizontal ? 'landscape' : 'portrait', margin: 40, bufferPages: true, info: { Title: rep.titulo, Author: 'Instituto Sinergia' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);

    const ancho = doc.page.width - 80;
    const AZUL = '#12355B';
    doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(9).text('INSTITUTO SINERGIA', 40, 40, { characterSpacing: 1.5 });
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#111827').text(rep.titulo, 40, 54);
    doc.font('Helvetica').fontSize(9).fillColor('#5B6675')
      .text([meta.subtitulo, meta.generadoPor && `Generado por ${meta.generadoPor} · ${fmtFecha(new Date(), true)}`].filter(Boolean).join('   ·   '), 40, 76);

    // anchos proporcionales: texto más ancho que números
    const pesos = rep.columnas.map((c) => (c.tipo === 'texto' ? (c.clave === 'motivo' ? 3 : 2.2) : c.tipo === 'fechahora' ? 1.4 : 1));
    const suma = pesos.reduce((a, b) => a + b, 0);
    const anchos = pesos.map((p) => (p / suma) * ancho);
    let y = 100;
    const filaAlto = 18;

    const encabezado = () => {
      doc.rect(40, y, ancho, filaAlto).fill(AZUL);
      let x = 40;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
      rep.columnas.forEach((c, i) => {
        doc.text(c.titulo, x + 4, y + 5, { width: anchos[i] - 8, align: c.tipo === 'texto' ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += anchos[i];
      });
      y += filaAlto;
    };
    const fila = (valores: string[], negrita = false, zebra = false) => {
      if (y + filaAlto > doc.page.height - 50) { doc.addPage(); y = 40; encabezado(); }
      if (zebra) doc.rect(40, y, ancho, filaAlto).fill('#F3F5F8');
      let x = 40;
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#111827');
      rep.columnas.forEach((c, i) => {
        doc.text(valores[i], x + 4, y + 5, { width: anchos[i] - 8, align: c.tipo === 'texto' ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += anchos[i];
      });
      y += filaAlto;
    };
    encabezado();
    if (!rep.filas.length) {
      doc.font('Helvetica').fontSize(9).fillColor('#5B6675').text('No hay registros en el rango seleccionado.', 40, y + 8);
    }
    rep.filas.forEach((f, idx) => fila(rep.columnas.map((c) => textoCelda(c, f[c.clave])), false, idx % 2 === 1));
    if (rep.totales && rep.filas.length) {
      doc.moveTo(40, y).lineTo(40 + ancho, y).strokeColor(AZUL).lineWidth(1).stroke();
      fila(rep.columnas.map((c, i) => (i === 0 ? 'TOTAL' : rep.totales![c.clave] != null ? textoCelda(c, rep.totales![c.clave]) : '')), true);
    }
    const rango = doc.bufferedPageRange();
    for (let i = 0; i < rango.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7.5).fillColor('#8A94A3')
        .text(`Página ${i + 1} de ${rango.count}`, 40, doc.page.height - 30, { width: ancho, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
