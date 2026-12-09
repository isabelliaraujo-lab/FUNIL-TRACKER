-- ============================================================
-- Fase 2 da Biblioteca de Anúncios
--
-- 1. dominios_biblioteca ganha ad_mais_antigo (date) e midia (text).
--    Nada é renomeado nem removido: quem grava só ads_ativos
--    (o script de automação atual) continua funcionando.
-- 2. Tabela nova contas_biblioteca (chave = ID da página), no mesmo
--    padrão da de domínios. O tipo de `historico` e as políticas de
--    RLS são COPIADOS da dominios_biblioteca no momento em que este
--    script roda.
--
-- Histórico (as duas tabelas):
--   [{ data, hora, anterior, novo, adMaisAntigo, midia }]
--   Entradas antigas sem adMaisAntigo/midia continuam válidas.
--
-- RODAR NO SQL EDITOR DO SUPABASE ANTES DO DEPLOY.
-- Seguro rodar mais de uma vez.
-- ============================================================

-- 1. Domínios ------------------------------------------------------------
alter table public.dominios_biblioteca
  add column if not exists ad_mais_antigo date;

alter table public.dominios_biblioteca
  add column if not exists midia text
  constraint dominios_biblioteca_midia_check check (midia in ('video', 'catalogo', 'misto'));

-- 2. Contas --------------------------------------------------------------
create table if not exists public.contas_biblioteca (
  page_id        text primary key,
  nome           text,
  ads_ativos     integer default 0,
  ad_mais_antigo date,
  midia          text constraint contas_biblioteca_midia_check check (midia in ('video', 'catalogo', 'misto')),
  historico      jsonb default '[]'::jsonb,
  atualizado_em  timestamptz default now()
);

-- historico com o mesmo tipo da dominios_biblioteca (json ou jsonb)
do $$
declare
  tipo text;
begin
  select data_type into tipo
    from information_schema.columns
   where table_schema = 'public' and table_name = 'dominios_biblioteca' and column_name = 'historico';
  if tipo = 'json' then
    alter table public.contas_biblioteca alter column historico drop default;
    alter table public.contas_biblioteca alter column historico type json using historico::json;
    alter table public.contas_biblioteca alter column historico set default '[]'::json;
  end if;
end $$;

-- RLS: liga se estiver ligado na de domínios e copia as políticas dela
do $$
declare
  pol record;
  rls boolean;
begin
  select relrowsecurity into rls from pg_class where oid = 'public.dominios_biblioteca'::regclass;
  if rls then
    execute 'alter table public.contas_biblioteca enable row level security';
  end if;

  for pol in
    select policyname, permissive, roles, cmd, qual, with_check
      from pg_policies
     where schemaname = 'public' and tablename = 'dominios_biblioteca'
  loop
    execute format('drop policy if exists %I on public.contas_biblioteca', pol.policyname);
    execute format(
      'create policy %I on public.contas_biblioteca as %s for %s to %s %s %s',
      pol.policyname,
      pol.permissive,
      pol.cmd,
      (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ') from unnest(pol.roles) as r),
      case when pol.qual       is not null then 'using (' || pol.qual || ')'            else '' end,
      case when pol.with_check is not null then 'with check (' || pol.with_check || ')' else '' end
    );
  end loop;
end $$;

-- Conferência: as políticas das duas tabelas devem aparecer iguais
select tablename, policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'public' and tablename in ('dominios_biblioteca', 'contas_biblioteca')
 order by policyname, tablename;
