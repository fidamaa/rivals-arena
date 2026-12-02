-- Rivals Arena — estrutura do banco no Supabase (PostgreSQL)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em RUN.

create table if not exists public.registros (
  ordem         bigint generated always as identity,
  colecao       text not null,          -- jogadores, times, torneios, partidas, noticias, notificacoes, chamados, interessados, resultadosDoJogo, provas
  id            text not null,          -- id do item dentro da coleção
  dados         jsonb not null,         -- o item inteiro
  atualizado_em timestamptz not null default now(),
  primary key (colecao, id)
);

create index if not exists registros_ordem_idx on public.registros (ordem);

-- Segurança em nível de linha (RLS) ligada, com acesso liberado para o site
alter table public.registros enable row level security;

drop policy if exists "site le"      on public.registros;
drop policy if exists "site insere"  on public.registros;
drop policy if exists "site altera"  on public.registros;
drop policy if exists "site apaga"   on public.registros;

create policy "site le"     on public.registros for select to anon, authenticated using (true);
create policy "site insere" on public.registros for insert to anon, authenticated with check (true);
create policy "site altera" on public.registros for update to anon, authenticated using (true) with check (true);
create policy "site apaga"  on public.registros for delete to anon, authenticated using (true);
