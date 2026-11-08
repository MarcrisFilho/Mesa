import { VALID_NEX } from './progression.js'

// Rótulos das Tabelas 1.3–1.5 fornecidas pelo usuário. Não concedem efeitos.
const labels={
 combatente:[
  'Ataque especial (2 PE, +5)','Habilidade de trilha','Poder de combatente','Aumento de atributo',
  'Ataque especial (3 PE, +10)','Poder de combatente','Grau de treinamento','Habilidade de trilha',
  'Poder de combatente','Aumento de atributo, versatilidade','Ataque especial (4 PE, +15)',
  'Poder de combatente','Habilidade de trilha','Grau de treinamento','Poder de combatente',
  'Aumento de atributo','Ataque especial (5 PE, +20)','Poder de combatente',
  'Aumento de atributo','Habilidade de trilha'
 ],
 especialista:[
  'Eclético, perito (2 PE, +1d6)','Habilidade de trilha','Poder de especialista','Aumento de atributo',
  'Perito (3 PE, +1d8)','Poder de especialista','Grau de treinamento',
  'Engenhosidade (veterano), habilidade de trilha','Poder de especialista',
  'Aumento de atributo, versatilidade','Perito (4 PE, +1d10)','Poder de especialista',
  'Habilidade de trilha','Grau de treinamento','Engenhosidade (expert), poder de especialista',
  'Aumento de atributo','Perito (5 PE, +1d12)','Poder de especialista',
  'Aumento de atributo','Habilidade de trilha'
 ],
 ocultista:[
  'Escolhido pelo Outro Lado (1º círculo)','Habilidade de trilha','Poder de ocultista',
  'Aumento de atributo','Escolhido pelo Outro Lado (2º círculo)','Poder de ocultista',
  'Grau de treinamento','Habilidade de trilha','Poder de ocultista',
  'Aumento de atributo, versatilidade','Escolhido pelo Outro Lado (3º círculo)',
  'Poder de ocultista','Habilidade de trilha','Grau de treinamento','Poder de ocultista',
  'Aumento de atributo','Escolhido pelo Outro Lado (4º círculo)','Poder de ocultista',
  'Aumento de atributo','Habilidade de trilha'
 ]
}

export const progressionMilestones=classId=>labels[classId]?.map((label,index)=>({nex:VALID_NEX[index],label}))??[]
