// Senha temporária criada por "Esqueci minha senha". Fica só nesta aba (sessionStorage) até a troca,
// para a tela de nova senha não pedir a senha atual, que a pessoa não conhece.
const key = 'mesa-recovery-password'
export function saveRecoveryPassword(value) {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    /* armazenamento indisponível */
  }
}
export function readRecoveryPassword() {
  try {
    return sessionStorage.getItem(key) || ''
  } catch {
    return ''
  }
}
export function clearRecoveryPassword() {
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* armazenamento indisponível */
  }
}
