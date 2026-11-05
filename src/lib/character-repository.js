export class RevisionConflict extends Error { constructor(){super('A ficha mudou em outra aba, foi removida ou seu acesso foi revogado. Seu rascunho foi preservado. Recarregue para comparar.');this.name='RevisionConflict'} }
export function createCharacterRepository(client) {
 const checked = async query => {const result=await query; if(result.error) throw result.error; return result.data}
 return {
  load: (table,id) => checked(client.from(table).select('*').eq('id',id).single()),
  async save(table,row,payload) {
   const data=await checked(client.from(table).update(payload).eq('id',row.id).eq('revision',row.revision).select('*').maybeSingle())
   if(!data) throw new RevisionConflict()
   return data
  },
  async remove(table,row) {
   const data=await checked(client.from(table).delete().eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle())
   if(!data) throw new RevisionConflict()
  },
  list: (table,column,id) => checked(client.from(table).select('*').eq(column,id).order('created_at',{ascending:true})),
  insert: (table,payload) => checked(client.from(table).insert(payload).select('*').single()),
 }
}
