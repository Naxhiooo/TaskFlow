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

export const emailService = {
  sendInvitationEmail: async (to: string, inviterName: string, projectName: string, token: string): Promise<void> => {
    const joinUrl    = `${env.cors.frontendUrl}/projects/join?token=${token}`;
    const declineUrl = `${env.cors.frontendUrl}/projects/join?token=${token}&action=decline`;

    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: `${inviterName} te invitó a "${projectName}" en TaskFlow`,
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">Tienes una nueva invitación</h2>
          <p><strong>${inviterName}</strong> te invitó a colaborar en el proyecto <strong>"${projectName}"</strong>.</p>
          <div style="margin: 28px 0; display: flex; gap: 12px;">
            <a href="${joinUrl}"
               style="display:inline-block; padding: 12px 28px;
                      background: #6c63ff; color: #fff; border-radius: 8px;
                      text-decoration: none; font-weight: 600; margin-right: 12px;">
              Aceptar invitación
            </a>
            <a href="${declineUrl}"
               style="display:inline-block; padding: 12px 28px;
                      background: transparent; color: #888; border-radius: 8px;
                      text-decoration: none; font-weight: 600; border: 1px solid #ddd;">
              Rechazar
            </a>
          </div>
          <p style="color: #888; font-size: 13px;">
            El enlace expira en 7 días. Si no conoces a ${inviterName}, ignora este correo.
          </p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
          <p style="color: #aaa; font-size: 12px;">TaskFlow — Gestión de proyectos</p>
        </div>
      `,
    });
  },


  sendVerificationEmail: async (to: string, name: string, token: string): Promise<void> => {
    const verifyUrl = `${env.cors.frontendUrl}/auth/verify-email?token=${token}`;

    await transporter.verify().catch((err) => { throw new Error(`SMTP connection failed: ${err.message}`); });
    await transporter.sendMail({
      from:    env.smtp.from,
      to,
      subject: 'Verifica tu cuenta — TaskFlow',
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a2e;">
          <h2 style="color: #6c63ff;">¡Bienvenido a TaskFlow, ${name}!</h2>
          <p>Gracias por registrarte. Para activar tu cuenta, haz clic en el siguiente botón:</p>
          <a href="${verifyUrl}"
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
};
