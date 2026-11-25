const listeners=new Map()

export function listenResourceActions(scope,listener){
 const group=listeners.get(scope)??new Set()
 group.add(listener);listeners.set(scope,group)
 return()=>{group.delete(listener);if(!group.size)listeners.delete(scope)}
}

export function publishResourceAction(scope,row){
 for(const listener of listeners.get(scope)??[])listener(row)
}
