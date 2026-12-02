export const IMAGE_SOURCE_LIMIT=32*1024*1024
export const IMAGE_PIXEL_LIMIT=24_000_000

export const imageProfiles={
 cover:{label:'Capa da campanha',mode:'cover',width:1600,height:900,transparency:false,adjustable:true,qualities:[.9,.78,.65],thumbnailSide:460},
 sceneCover:{label:'Capa da cena',mode:'cover',width:1200,height:675,transparency:false,adjustable:true,qualities:[.91,.82,.72],thumbnailSide:460},
 portrait:{label:'Retrato do personagem',mode:'cover',width:900,height:1200,transparency:true,adjustable:true,qualities:[.92,.84,.76],thumbnailSide:240},
 token:{label:'Token',mode:'contain',width:512,height:512,transparency:true,adjustable:true,qualities:[.94,.88,.8],thumbnailSide:320},
 creation:{label:'Imagem da Criação',mode:'contain',width:800,height:800,transparency:true,adjustable:true,qualities:[.9,.82,.72],thumbnailSide:200},
 clue:{label:'Imagem da pista',mode:'free',maxSide:1600,maxPixels:2_560_000,transparency:true,adjustable:false,qualities:[.94,.88,.8],thumbnailSide:320,protectDetails:true},
 map:{label:'Mapa da cena',mode:'free',maxSide:8192,maxPixels:16_000_000,minSide:100,transparency:true,adjustable:false,qualities:[.92,.87,.82],protectDetails:true},
 other:{label:'Imagem',mode:'free',maxSide:1600,maxPixels:2_560_000,transparency:true,adjustable:false,qualities:[.9,.82,.72],thumbnailSide:320}
}

export function imageProfile(name){
 return imageProfiles[name]??imageProfiles.other
}
