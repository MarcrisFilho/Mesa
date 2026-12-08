// Endpoint aposentado. O histórico antigo permanece no banco; novos ataques são
// rolados na ficha sem alvo e sem alteração automática de recursos de terceiros.
export function createTabletopCombatHandler() {
  return async function handle() {
    return new Response(JSON.stringify({error: 'Combate dirigido no tabletop foi removido.'}), {
      status: 410,
      headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
    })
  }
}
