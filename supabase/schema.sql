create extension if not exists pgcrypto;

-- 1. Leads capturados por el asistente comercial
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  nombre text not null,
  contacto text not null,
  contacto_normalizado text generated always as (lower(trim(contacto))) stored,
  proyecto text not null,
  presupuesto_cop text not null,
  estado text not null default 'nuevo'
    check (estado in ('nuevo', 'contactado', 'cotizado', 'cerrado', 'descartado')),
  created_at timestamptz not null default now()
);

alter table public.leads
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists project_brief jsonb,
  add column if not exists spec_markdown text,
  add column if not exists attachments_count integer not null default 0;

-- Evita duplicar el mismo contacto dentro de la misma conversación
create unique index if not exists uq_leads_session_contacto
  on public.leads (session_id, contacto_normalizado);

create index if not exists idx_leads_created_at
  on public.leads (created_at desc);

-- 2. Historial de mensajes por session_id para memoria multiturno
create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  session_id text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  source text check (source in ('faq', 'local_ai', 'fallback')),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_session_created
  on public.chat_messages (session_id, created_at desc);

-- 3. Seguridad: bloquear acceso público anon/authenticated (solo backend con service_role)
alter table public.leads enable row level security;
alter table public.chat_messages enable row level security;

revoke all on table public.leads from anon, authenticated;
revoke all on table public.chat_messages from anon, authenticated;
