import nodemailer from 'nodemailer';
import SMTPTransport from 'nodemailer/lib/smtp-transport';
import { AuthProvider } from '@prisma/client';
import { env } from '../config/env.config';
import { logger } from '../utils/logger.utils';

/**
 * The SMTP connection. It signs in only with a user: Mailpit in development (and a relay on the same machine) takes
 * mail without one. A server that does not answer fails the email in seconds; nodemailer's defaults would wait 2
 * minutes to connect, and 10 on a silent connection.
 */
export const transportOptions = (smtp: typeof env.smtp): SMTPTransport.Options => ({
  host:   smtp.host,
  port:   smtp.port,
  secure: smtp.port === 465,
  ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass } } : {}),
  connectionTimeout: 10_000,
  greetingTimeout:   10_000,
  socketTimeout:     30_000,
});

const transporter = nodemailer.createTransport(transportOptions(env.smtp));

// User and project names are chosen by users: every value placed in the HTML goes through this, so a
// name cannot add links, forms or markup to an email sent from TaskFlow's address.
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Names always fit on one line in an email, whatever was stored (names from Google or GitHub, older
// accounts…), so they cannot add lines of their own to the plain-text version.
export const oneLine = (value: string): string =>
  value.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();

/** A task in the daily due-date email. */
export interface IDueDigestItem {
  taskId:      string;
  title:       string;
  projectId:   string;
  projectName: string;
  /** The due day, YYYY-MM-DD. */
  dueDate:     string;
  kind:        'due_today' | 'overdue';
}

/** "3 dic": a due day, read as the calendar day it is. */
const shortDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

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
  /**
   * Checks once, when the API starts, that the SMTP server answers and takes the credentials, so a wrong setting shows
   * in the log right away. The emails no longer check it each time (one more round trip for each): one that fails is
   * tried again by the email queue.
   */
  checkConnection: async (): Promise<boolean> => {
    const server = `${env.smtp.host}:${env.smtp.port}`;
    try {
      await transporter.verify();
      logger.info(`✅ SMTP server ready (${server})`);
      return true;
    } catch (err) {
      logger.warn(`The SMTP server (${server}) is not ready: emails will fail until it is`, {
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  },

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

  /**
   * Someone tried to register an address that already has an account. The registration answered as it always does,
   * so as not to reveal which addresses have one: the owner learns it here, with how to sign in. With
   * `invitationToken` (they came from an invitation to this address), also the link to accept it once signed in.
   */
  sendAccountExistsEmail: async (
    to: string, rawName: string,
    { signsInWith, invitationToken }: { signsInWith: 'password' | AuthProvider; invitationToken?: string },
  ): Promise<void> => {
    const name      = oneLine(rawName);
    const loginUrl  = `${env.cors.frontendUrl}/auth/login`;
    const forgotUrl = `${env.cors.frontendUrl}/auth/forgot-password`;
    const joinUrl   = invitationToken ? `${env.cors.frontendUrl}/projects/join?token=${encodeURIComponent(invitationToken)}` : null;
    const provider  = ({ GOOGLE: 'Google', GITHUB: 'GitHub' } as Record<string, string>)[signsInWith] ?? 'Google o GitHub';
    const button = (url: string, label: string) => `
          <a href="${escapeHtml(url)}"
             style="display:inline-block; margin: 8px 0; padding: 12px 28px;
                    background: #6c63ff; color: #fff; border-radius: 8px;
                    text-decoration: none; font-weight: 600;">
            ${label}
          </a>`;

    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: 'Ya tienes una cuenta en TaskFlow',
      text: [
        `Hola, ${name}:`,
        '',
        'Alguien, quizá tú, intentó crear una cuenta de TaskFlow con este correo, pero ya tienes una.',
        '',
        ...(signsInWith === 'password'
          ? [`Inicia sesión con tu contraseña: ${loginUrl}`, `Si no la recuerdas, elige una nueva: ${forgotUrl}`]
          : [`Tu cuenta entra con ${provider}: usa ese botón en ${loginUrl}`]),
        ...(joinUrl ? ['', `Después de iniciar sesión, acepta la invitación que te enviaron: ${joinUrl}`] : []),
        '',
        'Si no fuiste tú, ignora este correo: tu cuenta no cambió.',
      ].join('\n'),
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">Hola, ${escapeHtml(name)}</h2>
          <p>Alguien, quizá tú, intentó crear una cuenta de TaskFlow con este correo, pero ya tienes una.</p>
          ${signsInWith === 'password'
            ? `${button(loginUrl, 'Iniciar sesión')}
          <p style="color: #888; font-size: 13px;">
            Si no recuerdas tu contraseña, <a href="${escapeHtml(forgotUrl)}" style="color: #6c63ff;">elige una nueva</a>.
          </p>`
            : `<p>Tu cuenta entra con ${escapeHtml(provider)}: usa ese botón en la página para iniciar sesión.</p>
          ${button(loginUrl, 'Iniciar sesión')}`}
          ${joinUrl ? `<p>Después de iniciar sesión, acepta la invitación que te enviaron:</p>
          ${button(joinUrl, 'Ver la invitación')}` : ''}
          <p style="color: #888; font-size: 13px;">Si no fuiste tú, ignora este correo: tu cuenta no cambió.</p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
        </div>
      `,
    });
  },

  /**
   * The daily email with the user's tasks due today or overdue (F79), each with a link that opens it. The task and
   * project names are the users' own text: escaped in the HTML and kept on one line in the plain text.
   */
  sendDueDigest: async (to: string, rawName: string, items: IDueDigestItem[]): Promise<void> => {
    const name = oneLine(rawName);
    const link = (item: IDueDigestItem) => `${env.cors.frontendUrl}/projects/${item.projectId}?task=${item.taskId}`;
    const late = (item: IDueDigestItem) => (item.kind === 'overdue' ? `, vencía el ${shortDay(item.dueDate)}` : '');
    const groups = [
      { title: 'Vencen hoy',    items: items.filter((i) => i.kind === 'due_today') },
      { title: 'Se vencieron',  items: items.filter((i) => i.kind === 'overdue') },
    ].filter((group) => group.items.length);
    const profileUrl = `${env.cors.frontendUrl}/profile`;

    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: items.length === 1 ? 'Tienes 1 tarea por atender hoy — TaskFlow' : `Tienes ${items.length} tareas por atender hoy — TaskFlow`,
      text: [
        `Hola, ${name}:`,
        '',
        ...groups.flatMap((group) => [
          `${group.title}:`,
          ...group.items.map((i) => `- ${oneLine(i.title)} (${oneLine(i.projectName)}${late(i)}): ${link(i)}`),
          '',
        ]),
        `Puedes cambiar estos avisos en tu perfil: ${profileUrl}`,
      ].join('\n'),
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">Hola, ${escapeHtml(name)}</h2>
          ${groups.map((group) => `
            <h3 style="margin: 20px 0 8px;">${group.title}</h3>
            <ul style="padding-left: 20px; margin: 0;">
              ${group.items.map((i) => `
                <li style="margin-bottom: 6px;">
                  <a href="${escapeHtml(link(i))}" style="color: #6c63ff; font-weight: 600;">${escapeHtml(oneLine(i.title))}</a>
                  <span style="color: #888;">— ${escapeHtml(oneLine(i.projectName))}${escapeHtml(late(i))}</span>
                </li>`).join('')}
            </ul>`).join('')}
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">
            Puedes cambiar estos avisos en <a href="${escapeHtml(profileUrl)}" style="color: #aaa;">tu perfil</a>. TaskFlow — Gestión de proyectos
          </p>
        </div>
      `,
    });
  },

  sendPasswordResetEmail: async (to: string, rawName: string, token: string): Promise<void> => {
    // In the fragment, which browsers never send to a server: the token stays out of logs and Referer headers.
    const resetUrl = `${env.cors.frontendUrl}/auth/reset-password#token=${encodeURIComponent(token)}`;
    const name     = oneLine(rawName);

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
