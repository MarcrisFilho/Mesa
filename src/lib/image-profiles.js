export const IMAGE_SOURCE_LIMIT=32*1024*1024
export const IMAGE_PIXEL_LIMIT=24_000_000

export const imageProfiles={
 cover:{label:'Capa da campanha',mode:'cover',width:1600,height:900,transparency:false,adjustable:true},
 sceneCover:{label:'Capa da cena',mode:'cover',width:1200,height:675,transparency:false,adjustable:true},
 portrait:{label:'Retrato do personagem',mode:'cover',width:900,height:1200,transparency:true,adjustable:true},
 token:{label:'Token',mode:'cover',width:512,height:512,transparency:true,adjustable:true},
 creation:{label:'Imagem da Criação',mode:'contain',width:800,height:800,transparency:true,adjustable:true},
 clue:{label:'Imagem da pista',mode:'free',maxSide:1600,maxPixels:2_560_000,transparency:true,adjustable:false},
 map:{label:'Mapa da cena',mode:'free',maxSide:8192,maxPixels:16_000_000,minSide:100,transparency:true,adjustable:false},
 other:{label:'Imagem',mode:'free',maxSide:1600,maxPixels:2_560_000,transparency:true,adjustable:false}
}

export function imageProfile(name){
 return imageProfiles[name]??imageProfiles.other
}
