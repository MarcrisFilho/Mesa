/** Espera uma consulta do Supabase e devolve só os dados; o erro vira exceção. */
export const result = async promise => {
  const {data, error} = await promise
  if (error) throw error
  return data
}
