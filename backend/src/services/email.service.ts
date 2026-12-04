import nodemailer from 'nodemailer';
import { env } from '../config/env.config';

const transporter = nodemailer.createTransport({
  host: env.smtp.host,
  port: env.smtp.port,
  secure: env.smtp.port === 465,
  auth: {
    user: env.smtp.user,
    pass: env.smtp.pass,
  },
});

// User and project names are chosen by users: every value placed in the HTML goes through this, so a
// name cannot add links, forms or markup to an email sent from TaskFlow's address.
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Names always fit on one line in an email, whatever was stored (names from Google or GitHub, older
// accounts…), so they cannot add lines of their own to the plain-text version.
export const oneLine = (value: string): string =>
  value.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * The invitation for someone without an account: a link to create one, which carries the invitation (in the
 * fragment, which browsers never send to a server). Verifying the new account joins the project.
 */
const sendSignUpInvitation = async (to: string, inviterName: string, projectName: string, token: string): Promise<void> => {
  const signUpUrl = `${env.cors.frontendUrl}/auth/register#invitation=${encodeURIComponent(token)}`;
  const inviter   = escapeHtml(inviterName);
  const project   = escapeHtml(projectName);

  await transporter.sendMail({
    from:    env.smtp.from,
    to,
    subject: `${inviterName} te invitó a "${projectName}" en TaskFlow`,
    text: [
      `${inviterName} te invitó a colaborar en el proyecto "${projectName}" en TaskFlow.`,
      '',
      `Crea tu cuenta con este correo para unirte: ${signUpUrl}`,
      '',
      `Al verificar tu correo entrarás al proyecto. La invitación vence en 7 días. Si no conoces a ${inviterName}, ignora este correo.`,
    ].join('\n'),
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
        <h2 style="color: #6c63ff;">Tienes una nueva invitación</h2>
        <p><strong>${inviter}</strong> te invitó a colaborar en el proyecto <strong>"${project}"</strong> en TaskFlow.</p>
        <p>Crea tu cuenta con este correo: al verificarlo entrarás al proyecto.</p>
        <a href="${escapeHtml(signUpUrl)}"
           style="display:inline-block; margin: 24px 0; padding: 12px 28px;
                  background: #6c63ff; color: #fff; border-radius: 8px;
                  text-decoration: none; font-weight: 600;">
          Crear cuenta y unirme
        </a>
        <p style="color: #888; font-size: 13px;">
          La invitación vence en 7 días. Si no conoces a ${inviter}, ignora este correo.
        </p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
        <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
      </div>
    `,
  });
};

export const emailService = {
  /** Someone with an account gets links to accept or decline; anyone else, a link to create the account. */
  sendInvitationEmail: async (
    to: string, inviterRawName: string, projectRawName: string, token: string, { hasAccount } = { hasAccount: true },
  ): Promise<void> => {
    const inviterName = oneLine(inviterRawName);
    const projectName = oneLine(projectRawName);
    if (!hasAccount) return sendSignUpInvitation(to, inviterName, projectName, token);

    const joinUrl     = `${env.cors.frontendUrl}/projects/join?token=${token}`;
    const declineUrl  = `${env.cors.frontendUrl}/projects/join?token=${token}&action=decline`;
    const inviter     = escapeHtml(inviterName);
    const project     = escapeHtml(projectName);

    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: `${inviterName} te invitó a "${projectName}" en TaskFlow`,
      text: [
        `${inviterName} te invitó a colaborar en el proyecto "${projectName}" en TaskFlow.`,
        '',
        `Aceptar invitación: ${joinUrl}`,
        `Rechazar: ${declineUrl}`,
        '',
        `El enlace expira en 7 días. Si no conoces a ${inviterName}, ignora este correo.`,
      ].join('\n'),
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">Tienes una nueva invitación</h2>
          <p><strong>${inviter}</strong> te invitó a colaborar en el proyecto <strong>"${project}"</strong>.</p>
          <div style="margin: 28px 0; display: flex; gap: 12px;">
            <a href="${escapeHtml(joinUrl)}"
               style="display:inline-block; padding: 12px 28px;
                      background: #6c63ff; color: #fff; border-radius: 8px;
                      text-decoration: none; font-weight: 600; margin-right: 12px;">
              Aceptar invitación
            </a>
            <a href="${escapeHtml(declineUrl)}"
               style="display:inline-block; padding: 12px 28px;
                      background: transparent; color: #888; border-radius: 8px;
                      text-decoration: none; font-weight: 600; border: 1px solid #ddd;">
              Rechazar
            </a>
          </div>
          <p style="color: #888; font-size: 13px;">
            El enlace expira en 7 días. Si no conoces a ${inviter}, ignora este correo.
          </p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
        </div>
      `,
    });
  },


  /** With `invitationToken` (they registered through an invitation), the link carries it: verifying joins the project. */
  sendVerificationEmail: async (to: string, rawName: string, token: string, invitationToken?: string): Promise<void> => {
    const invitation = invitationToken ? `#invitation=${encodeURIComponent(invitationToken)}` : '';
    const verifyUrl = `${env.cors.frontendUrl}/auth/verify-email?token=${token}${invitation}`;
    const name      = oneLine(rawName);

    await transporter.verify().catch((err) => { throw new Error(`SMTP connection failed: ${err.message}`); });
    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: 'Verifica tu cuenta — TaskFlow',
      text: [
        `¡Bienvenido a TaskFlow, ${name}!`,
        '',
        `Para activar tu cuenta, abre este enlace e ingresa la contraseña que elegiste al registrarte: ${verifyUrl}`,
        '',
        'El enlace expira en 24 horas. Si no creaste esta cuenta, ignora este correo.',
      ].join('\n'),
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">¡Bienvenido a TaskFlow, ${escapeHtml(name)}!</h2>
          <p>Gracias por registrarte. Para activar tu cuenta, haz clic en el siguiente botón e ingresa la contraseña que elegiste al registrarte:</p>
          <a href="${escapeHtml(verifyUrl)}"
             style="display:inline-block; margin: 24px 0; padding: 12px 28px;
                    background: #6c63ff; color: #fff; border-radius: 8px;
                    text-decoration: none; font-weight: 600;">
            Verificar mi cuenta
          </a>
          <p style="color: #888; font-size: 13px;">
            El enlace expira en 24 horas. Si no creaste esta cuenta, ignora este correo.
          </p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
        </div>
      `,
    });
  },

  sendPasswordResetEmail: async (to: string, rawName: string, token: string): Promise<void> => {
    // In the fragment, which browsers never send to a server: the token stays out of logs and Referer headers.
    const resetUrl = `${env.cors.frontendUrl}/auth/reset-password#token=${encodeURIComponent(token)}`;
    const name     = oneLine(rawName);

    await transporter.verify().catch((err) => { throw new Error(`SMTP connection failed: ${err.message}`); });
    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: 'Elige una contraseña nueva — TaskFlow',
      text: [
        `Hola, ${name}:`,
        '',
        `Para elegir una contraseña nueva para tu cuenta de TaskFlow, abre este enlace: ${resetUrl}`,
        '',
        'El enlace vence en 1 hora y sirve una sola vez. Si no lo pediste, ignora este correo: tu contraseña actual sigue funcionando.',
      ].join('\n'),
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">Hola, ${escapeHtml(name)}</h2>
          <p>Recibimos un pedido para cambiar la contraseña de tu cuenta de TaskFlow. Para elegir una nueva, haz clic en el siguiente botón:</p>
          <a href="${escapeHtml(resetUrl)}"
             style="display:inline-block; margin: 24px 0; padding: 12px 28px;
                    background: #6c63ff; color: #fff; border-radius: 8px;
                    text-decoration: none; font-weight: 600;">
            Elegir una contraseña nueva
          </a>
          <p style="color: #888; font-size: 13px;">
            El enlace vence en 1 hora y sirve una sola vez. Si no lo pediste, ignora este correo: tu contraseña actual sigue funcionando.
          </p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
        </div>
      `,
    });
  },
};
