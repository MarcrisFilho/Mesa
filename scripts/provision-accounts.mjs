import {createClient} from '@supabase/supabase-js'
import {officialAccounts} from '../supabase/functions/_shared/account.js'
import {backendKeys, apiKeyFetch} from '../supabase/functions/_shared/keys.js'
import {aliasPlan} from './lib/gmail-aliases.mjs'
import {secretPrompt} from './lib/secret-prompt.mjs'
import {runAccounts} from './lib/managed-provisioning.mjs'

async function main() {
  const flags = new Set(process.argv.slice(2))
  if ([...flags].some(f => !['--apply', '--validate', '--check-logins', '--verify-aliases'].includes(f)))
    throw new Error('FLAGS_INVALID')
  const apply = flags.has('--apply'),
    validate = flags.has('--validate')
  if (flags.has('--check-logins') && !validate) throw new Error('FLAGS_INVALID')
  if (!apply && !validate) {
    console.log('Plano local somente. Nenhuma chamada remota; aliases e credenciais não são impressos.')
    if (process.env.MESA_ADMIN_EMAIL) aliasPlan(process.env.MESA_ADMIN_EMAIL)
    for (const a of officialAccounts) console.log(`${a.display_name}: ${a.username} (${a.role})`)
    return
  }
  // Dupla opção explícita para provisionar e testar aliases usando somente contas oficiais.
  if (apply && (!flags.has('--verify-aliases') || validate)) throw new Error('CONFIRM_ALIAS_VERIFICATION_REQUIRED')
  const {SUPABASE_URL: url, MESA_ADMIN_EMAIL: base} = process.env
  const keys = backendKeys(process.env)
  // No --apply só as contas criadas agora têm o login conferido; as existentes não pedem senha.
  const checkLogins = flags.has('--check-logins')
  if (!url || !keys.adminKey || ((apply || checkLogins) && !keys.publicKey)) throw new Error('ENV_REQUIRED')
  const plan = aliasPlan(base)
  const options = key => ({
    auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
    global: {fetch: apiKeyFetch(key)},
  })
  const admin = createClient(url, keys.adminKey, options(keys.adminKey))
  console.log(
    apply
      ? 'Operação autorizada pelas flags: criar apenas contas oficiais ausentes, associar e verificar o login de cada conta criada. Contas existentes não são alteradas nem pedem senha. Não há exclusões.'
      : checkLogins
        ? 'Verificação de contas existentes: gera e encerra somente sessões desta validação.'
        : 'Verificação administrativa somente leitura; não cria usuários nem sessões.'
  )
  const complete = await runAccounts({
    admin,
    authClient: () => createClient(url, keys.publicKey, options(keys.publicKey)),
    plan,
    apply,
    checkLogins,
    prompt: secretPrompt,
    report: (a, status) => console.log(`${a.display_name}: ${status}.`),
  })
  if (!complete) {
    console.log('Verificação incompleta: nenhuma compatibilidade total foi confirmada.')
    process.exitCode = 1
  }
}
const friendlyErrors = {
  PASSWORD_INPUT:
    'Senha recusada: as duas digitações precisam ser iguais e ter de 12 a 72 caracteres. A conta dessa senha não foi criada; rode o comando de novo e ele cria só as que faltam.',
  TTY_REQUIRED: 'Rode o comando diretamente em um terminal interativo para digitar as senhas.',
  CANCELLED: 'Operação cancelada. Contas já criadas continuam; a reexecução cria só as que faltam.',
}
main().catch(error => {
  // Nunca imprimir exceções do SDK: podem conter e-mails, tokens ou corpo de requisição.
  // Só códigos internos conhecidos ganham mensagem específica.
  const friendly = friendlyErrors[error?.message]
  if (friendly) {
    console.error(friendly)
    process.exitCode = 1
    return
  }
  console.error(
    'Operação interrompida. Verifique configuração, flags, credenciais e identidades no Dashboard. Não exclua nem recrie usuários automaticamente. Nenhuma senha, e-mail ou chave foi impressa.'
  )
  process.exitCode = 1
})
