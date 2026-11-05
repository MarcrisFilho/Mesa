# Registro de decisões — MESA

## 04/11/2026 — Nome do projeto
Nome de trabalho adotado: **MESA**, aprovado informalmente pelo idealizador. Atualização da capa do documento mestre fica para revisão futura.

## Versão inicial do código — 0.1
A implementação inicial entrega a base de autenticação, perfis, biblioteca pessoal, campanhas e convite com cópia de ficha. O tabletop, o catálogo oficial verificado e tokens automáticos permanecem **requisitos futuros**, sem remoção do escopo definido no PDF.

## Questões pendentes
Revisão do catálogo autorizado de Ordem Paranormal RPG e Sobrevivendo ao Horror; logs de auditoria; escolhas detalhadas de permissões; política de upload de imagens; fluxos de exclusão e recuperação; limites de Storage/Realtime e otimização de custos.

## 05/11/2026 — CHG-001 — autenticação privada (implementada localmente, aceite remoto pendente)

Por solicitação do proprietário, substituído o cadastro público e a conta com alternância livre de papéis por sete contas independentes provisionadas administrativamente, login por username e permissões admin/master/player. Mestre Marcris é admin; Mestre Carlos é master; cinco contas são player. Troca de senha inicial é obrigatória. Impacta R-01, R-02 e autorização dos demais requisitos; o Documento Mestre permanece preservado. Migração 001 já aplicada e imutável nesta entrega; alterações em 002. Backend em Edge Function e controle de acesso live no PostgreSQL. Procedimentos e limites de validação em AUTH_PRIVADA.md. Nenhuma migração, publicação ou criação de conta remota executada.
