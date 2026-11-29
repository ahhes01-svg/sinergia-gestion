import nodemailer from 'nodemailer';

/** Envío de correos por SMTP. Si SMTP no está configurado, `correoDisponible()` es false y no se envía nada. */
export const correoDisponible = () => !!(process.env.SMTP_HOST && process.env.SMTP_FROM);

export async function enviarCorreo(para: string, asunto: string, texto: string, html?: string) {
  if (!correoDisponible()) return false;
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await t.sendMail({ from: process.env.SMTP_FROM, to: para, subject: asunto, text: texto, html });
  return true;
}
