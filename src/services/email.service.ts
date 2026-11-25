import dotenv from 'dotenv';
dotenv.config({ quiet: true }); // carregar as variáveis de ambiente (EMAIL_*) do .env

// biblioteca para enviar e-mail
import nodemailer from 'nodemailer';

// Dados de um e-mail: para quem, assunto e o corpo em texto e em HTML
export interface EmailMessage {
  to: string;
  subject: string;
  text: string; // versão texto puro (quebra de linha com \n)
  html: string; // versão HTML (quebra de linha com <br>)
}

/**
 * Envia um e-mail usando as credenciais SMTP do .env
 * (em desenvolvimento, as do Mailtrap: o e-mail cai numa caixa de teste).
 * Lança um erro se a configuração estiver incompleta ou se o envio falhar.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  const { EMAIL_FROM, EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS } = process.env;

  if (!EMAIL_FROM || !EMAIL_HOST || !EMAIL_PORT || !EMAIL_USER || !EMAIL_PASS) {
    throw new Error(
      'Configuração de e-mail incompleta no .env (EMAIL_FROM, EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS)',
    );
  }

  // a porta vem do .env como texto: converte para número
  const port = Number(EMAIL_PORT);

  // conexão (transporter) com o servidor de e-mail
  const transporter = nodemailer.createTransport({
    host: EMAIL_HOST,
    port,
    // secure: true só na porta 465 (conexão já criptografada desde o início).
    // Nas portas 587 e 2525 fica false e a conexão é criptografada depois (STARTTLS)
    secure: port === 465,
    auth: {
      user: EMAIL_USER,
      pass: EMAIL_PASS,
    },
    // se o servidor de e-mail não responder, desiste em 10 s em vez de travar a requisição
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  // envia o e-mail
  await transporter.sendMail({
    from: EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

// Escapa os caracteres especiais do HTML (<, >, &, aspas). Usado em dados que vêm
// do usuário (como o nome) antes de colocá-los no corpo HTML do e-mail
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
