-- ============================================================
-- Campo `checkout` nos funis.
--
-- Links de checkout (pay.*, order.*, */checkout/*, plataformas
-- como ClickBank, BuyGoods, CartPanda...) deixam de ir para
-- dom_final / dom_final_full e passam a ficar nesta coluna
-- (texto, uma URL por linha).
--
-- RODAR NO SQL EDITOR DO SUPABASE ANTES DO DEPLOY: o app passa
-- a enviar `checkout` em todo upsert e o Supabase recusa o
-- salvamento se a coluna não existir.
--
-- Registros antigos ficam com checkout = NULL e continuam
-- funcionando (o app lê NULL como vazio). Seguro rodar mais
-- de uma vez.
-- ============================================================

alter table public.funis add column if not exists checkout text;
