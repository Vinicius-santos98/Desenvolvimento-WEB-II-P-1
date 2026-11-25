import { Router, Request, Response } from 'express';
// biblioteca de validação
import * as yup from 'yup';
// biblioteca nativa do Node para gerar chaves aleatórias seguras
import crypto from 'crypto';
import { AppDataSource } from '../data-source';
import { Users } from '../entity/users';
import { AuthError, AuthService } from '../services/auth.service';
import { handleError } from '../services/error.service';
import { escapeHtml, sendEmail } from '../services/email.service';
// middleware que valida o token JWT
import { AuthRequest, verifyToken } from '../middlewares/auth.middleware';
// mesma função de cadastro usada no POST /users
import { createUser } from './users';

const router = Router();

// Login: recebe e-mail e senha no corpo da requisição e devolve
// os dados do usuário com o token de autenticação (JWT)
router.post('/', async (request: Request, response: Response) => {
  try {
    // extrai o e-mail e a senha do corpo da requisição
    // (sem corpo, o Express 5 deixa request.body undefined)
    const { email, password } = request.body ?? {};

    // os dois são obrigatórios e precisam ser texto
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return response.status(400).json({ message: 'E-mail e senha são obrigatórios' });
    }

    // instancia o serviço de autenticação e valida as credenciais
    const authService = new AuthService();
    const userData = await authService.login(email, password);

    return response.status(200).json({
      message: 'Login realizado com sucesso',
      user: userData,
    });
  } catch (error) {
    // e-mail ou senha errados: 401 (não autorizado)
    if (error instanceof AuthError) {
      return response.status(401).json({ message: error.message });
    }

    // qualquer outro erro (banco fora do ar, .env sem JWT_SECRET...) é do servidor
    return handleError(response, error, 'Erro ao realizar login');
  }
});

// Validar o token: o front-end chama para saber se o token guardado ainda vale
// (ex.: ao abrir o sistema, antes de mostrar as telas restritas)
// GET /validate-token   (cabeçalho Authorization: Bearer <token>)
// O verifyToken faz toda a validação: se o token for falso, alterado ou estiver
// expirado, ele já responde 401 e esta função nem é chamada
router.get('/validate-token', verifyToken, (request: AuthRequest, response: Response) => {
  return response.status(200).json({
    message: 'Token válido!',
    // id do usuário dono do token (preenchido pelo verifyToken)
    userId: request.user?.id,
  });
});

// Cadastro público de novo usuário (tela de login > "cadastre-se"): não exige token.
// Usa a mesma função do POST /users, com as mesmas validações
// POST /new-user   body: { "name": "...", "email": "...", "password": "...", "situationId": 1 }
router.post('/new-user', createUser);

// Verifica se o texto é um endereço http(s) válido. O yup.string().url()
// não foi usado porque ele recusa "localhost" (ex.: http://localhost:3000)
function isHttpUrl(value: string | undefined): boolean {
  if (!value) return false;

  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Recuperar senha: gera uma chave única para o usuário e envia por e-mail
// o link para a página de troca de senha
// POST /recover-password
// body: { "email": "...", "urlRecoverPassword": "http://localhost:3000/recover-password" }
router.post('/recover-password', async (request: Request, response: Response) => {
  try {
    // recebe os dados enviados no corpo da requisição
    const data = {
      email: request.body?.email,
      urlRecoverPassword: request.body?.urlRecoverPassword,
    };

    // validação: só o e-mail e a URL
    const schema = yup.object().shape({
      email: yup
        .string()
        .email('O campo e-mail deve ser um e-mail válido')
        .required('O campo e-mail é obrigatório'),
      urlRecoverPassword: yup
        .string()
        .required('O campo URL é obrigatório')
        .test('http-url', 'O campo URL deve ser um endereço válido (http ou https)', isHttpUrl),
    });

    await schema.validate(data, { abortEarly: false });

    const userRepository = AppDataSource.getRepository(Users);

    // busca o usuário pelo e-mail
    const user = await userRepository.findOne({ where: { email: data.email } });

    // se o usuário não for encontrado: 404
    if (!user) {
      return response.status(404).json({ message: 'Usuário não encontrado!' });
    }

    // gera uma chave segura de 64 caracteres: 32 bytes aleatórios em hexadecimal.
    // A cada pedido uma chave nova substitui a anterior
    const key = crypto.randomBytes(32).toString('hex');
    user.recoverPassword = key;

    // salva a chave no banco de dados
    await userRepository.save(user);

    // monta o link: URL recebida + ?email=...&key=...
    // (o URL/searchParams codifica os caracteres especiais do e-mail, como "+" e "@")
    const link = new URL(data.urlRecoverPassword);
    link.searchParams.set('email', data.email);
    link.searchParams.set('key', key);
    const url = link.toString();

    // nome do aplicativo/empresa que assina o e-mail
    const appName = process.env.APP_NAME || 'Baião P1';

    // corpo do e-mail: o mesmo texto em duas versões
    // texto puro (quebra de linha com \n)
    const text =
      `Prezado(a) ${user.name}\n\n` +
      'Informamos que a sua solicitação de alteração de senha foi recebida com sucesso.\n\n' +
      'Clique ou copie o link abaixo para criar uma nova senha em nosso sistema:\n' +
      `${url}\n\n` +
      'Se você não pediu a troca de senha, ignore este e-mail: a sua senha atual continua valendo.\n\n' +
      `Esta mensagem foi enviada a você pela empresa ${appName}.\n` +
      `Você está recebendo porque está cadastrado no banco de dados da empresa ${appName}. ` +
      `Nenhum e-mail enviado pela empresa ${appName} tem arquivos anexados ou solicita o ` +
      'preenchimento de senhas e informações cadastrais.\n';

    // HTML (quebra de linha com <br>). O nome é escapado porque vem do cadastro do usuário
    const safeAppName = escapeHtml(appName);
    const html =
      `Prezado(a) ${escapeHtml(user.name)}<br><br>` +
      'Informamos que a sua solicitação de alteração de senha foi recebida com sucesso.<br><br>' +
      'Clique ou copie o link abaixo para criar uma nova senha em nosso sistema:<br>' +
      `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a><br><br>` +
      'Se você não pediu a troca de senha, ignore este e-mail: a sua senha atual continua valendo.<br><br>' +
      `Esta mensagem foi enviada a você pela empresa ${safeAppName}.<br>` +
      `Você está recebendo porque está cadastrado no banco de dados da empresa ${safeAppName}. ` +
      `Nenhum e-mail enviado pela empresa ${safeAppName} tem arquivos anexados ou solicita o ` +
      'preenchimento de senhas e informações cadastrais.<br>';

    // envia o e-mail para o endereço cadastrado do usuário
    try {
      await sendEmail({ to: user.email, subject: 'Recuperar senha', text, html });
    } catch (error) {
      // o erro completo (credenciais erradas, servidor fora do ar...) fica só no log
      console.error('Erro ao enviar e-mail:', error);

      const adm = process.env.EMAIL_ADM;

      return response.status(500).json({
        message: `E-mail não enviado, tente novamente${adm ? ` ou contate ${adm}` : ''}.`,
      });
    }

    // o link agora vai só por e-mail: a resposta não traz mais o link nem a chave
    return response.status(200).json({
      message: 'E-mail enviado com sucesso. Verifique sua caixa de entrada.',
    });
  } catch (error) {
    // erros de validação do Yup
    if (error instanceof yup.ValidationError) {
      return response.status(400).json({ message: error.errors });
    }

    return handleError(response, error, 'Erro ao gerar o link para recuperar a senha');
  }
});

// regras de validação usadas nas duas rotas abaixo
const emailRule = yup
  .string()
  .typeError('O campo e-mail deve ser um texto')
  .email('O campo e-mail deve ser um e-mail válido')
  .required('O campo e-mail é obrigatório');

const recoverKeyRule = yup
  .string()
  .typeError('A chave deve ser um texto')
  .required('A chave é obrigatória');

// mensagem única para chave errada, e-mail errado ou chave já usada
const INVALID_KEY = 'A chave de recuperar senha é inválida!';

// Validar a chave de recuperação: o front-end chama ao abrir o link do e-mail,
// para saber se pode mostrar o formulário de senha nova
// POST /validate-recover-password
// body: { "email": "...", "recoverPassword": "<key do link>" }
router.post('/validate-recover-password', async (request: Request, response: Response) => {
  try {
    // validação do e-mail e da chave. O validate devolve os valores já como texto
    const schema = yup.object().shape({
      email: emailRule,
      recoverPassword: recoverKeyRule,
    });

    const { email, recoverPassword } = await schema.validate(
      { email: request.body?.email, recoverPassword: request.body?.recoverPassword },
      { abortEarly: false },
    );

    const userRepository = AppDataSource.getRepository(Users);

    // procura o usuário que tem esse e-mail E essa chave
    const user = await userRepository.findOne({ where: { email, recoverPassword } });

    if (!user) {
      return response.status(400).json({ message: INVALID_KEY });
    }

    return response.status(200).json({ message: 'A chave de recuperar senha é válida!' });
  } catch (error) {
    // erros de validação do Yup
    if (error instanceof yup.ValidationError) {
      return response.status(400).json({ message: error.errors });
    }

    return handleError(response, error, 'Erro ao validar a chave de recuperar senha');
  }
});

// Atualizar a senha usando a chave de recuperação (formulário de senha nova)
// PUT /update-password
// body: { "email": "...", "recoverPassword": "<key do link>", "password": "senha nova" }
router.put('/update-password', async (request: Request, response: Response) => {
  try {
    // validação do e-mail, da chave e da senha nova (mesmas regras do cadastro de usuário)
    const schema = yup.object().shape({
      email: emailRule,
      recoverPassword: recoverKeyRule,
      password: yup
        .string()
        .required('O campo senha é obrigatório')
        .min(6, 'O campo senha deve ter no mínimo 6 caracteres'),
    });

    const { email, recoverPassword, password } = await schema.validate(
      {
        email: request.body?.email,
        recoverPassword: request.body?.recoverPassword,
        password: request.body?.password,
      },
      { abortEarly: false },
    );

    const userRepository = AppDataSource.getRepository(Users);

    // confere de novo o e-mail e a chave (a rota pode ser chamada sem passar pela validação)
    const user = await userRepository.findOne({ where: { email, recoverPassword } });

    if (!user) {
      return response.status(400).json({ message: INVALID_KEY });
    }

    // grava a senha nova e apaga a chave (null): ela só pode ser usada uma vez.
    // A entidade criptografa a senha antes de salvar (@BeforeUpdate)
    userRepository.merge(user, { password, recoverPassword: null });

    await userRepository.save(user);

    return response.status(200).json({ message: 'Senha atualizada com sucesso!' });
  } catch (error) {
    // erros de validação do Yup
    if (error instanceof yup.ValidationError) {
      return response.status(400).json({ message: error.errors });
    }

    return handleError(response, error, 'Erro ao atualizar a senha');
  }
});

export default router;
