begin;
-- Remove só a função. Nada do que foi importado é apagado.
-- Publique antes o frontend anterior: o atual depende desta função para importar.
drop function public.import_campaign_entities(uuid,jsonb);
commit;
