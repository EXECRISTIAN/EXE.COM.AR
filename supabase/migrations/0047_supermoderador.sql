-- Supermoderador: ve todo como un administrador, pero cada cambio queda como "pedido de cambio" que un
-- administrador (permiso changes.approve) aprueba o rechaza. No puede tocar roles, permisos ni moderación de usuarios.
--
-- Cómo se garantiza (en la base, no solo en la pantalla):
-- · Los roles con needs_approval = true dan permisos SOLO en transacciones de lectura. PostgREST corre en modo
--   "solo lectura" las consultas GET y las funciones STABLE (todas las lecturas del panel); cualquier escritura
--   (insert/update/delete o función que modifica) corre en lectura-escritura y ahí has_perm() devuelve false.
-- · Las funciones del servidor (envíos, ARCA, fabricante, integraciones) usan _has_perm_for, que ignora estos roles.
-- · El pedido guarda la operación tal cual (tabla/función, valores y filtros). Cuando el administrador lo aprueba,
--   el panel la ejecuta con la sesión del ADMINISTRADOR, así que pasa por todos sus controles normales.

alter table public.roles add column if not exists needs_approval boolean not null default false;

insert into public.permissions (key, description) values
  ('changes.approve', 'Aprobar o rechazar los pedidos de cambio de supermoderadores'),
  ('changes.view',    'Ver la sección Aprobaciones (pedidos de cambio)')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
  select r.id, k from public.roles r, unnest(array['changes.approve', 'changes.view']) k where r.name = 'administrador'
on conflict do nothing;

-- Rol nuevo: todos los permisos menos roles, asignar roles, sancionar usuarios y aprobar cambios
insert into public.roles (name, description, needs_approval) values ('supermoderador', 'Ve y propone cambios como un administrador; cada cambio necesita aprobación', true)
on conflict (name) do update set needs_approval = true;
insert into public.role_permissions (role_id, permission_key)
  select r.id, p.key from public.roles r, public.permissions p
   where r.name = 'supermoderador'
     and p.key not in ('roles.manage', 'users.assign_roles', 'users.moderate', 'changes.approve')
on conflict do nothing;

-- Permiso efectivo: por un rol normal, o por un rol con aprobación solo si la transacción es de lectura
create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.staff_session_ok() and exists (
    select 1 from user_roles ur join role_permissions rp on rp.role_id = ur.role_id join roles r on r.id = ur.role_id
    where ur.user_id = auth.uid() and rp.permission_key = p
      and (not r.needs_approval or current_setting('transaction_read_only', true) = 'on'))
$$;

-- Funciones del servidor (siempre hacen cambios): solo roles normales
create or replace function public._has_perm_for(p_uid uuid, p_sid uuid, p_aal text, p_ip text, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select public._staff_ok_for(p_uid, p_sid, p_aal, p_ip) and exists (
    select 1 from user_roles ur join role_permissions rp on rp.role_id = ur.role_id join roles r on r.id = ur.role_id
    where ur.user_id = p_uid and rp.permission_key = p_perm and not r.needs_approval)
$$;

-- ¿Este usuario propone cambios con este permiso (en vez de hacerlos)?
create or replace function public._proposes(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.staff_session_ok() and exists (
    select 1 from user_roles ur join role_permissions rp on rp.role_id = ur.role_id join roles r on r.id = ur.role_id
    where ur.user_id = auth.uid() and rp.permission_key = p and r.needs_approval)
$$;
revoke all on function public._proposes(text) from public, anon;
grant execute on function public._proposes(text) to authenticated;

-- Para la pantalla: ¿mis cambios necesitan aprobación?
create or replace function public.my_needs_approval() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = auth.uid() and r.needs_approval)
     and not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = auth.uid() and not r.needs_approval and r.name <> 'suscriptor')
$$;
revoke all on function public.my_needs_approval() from public, anon;
grant execute on function public.my_needs_approval() to authenticated;

-- Para la pantalla: qué funciones son de solo lectura (esas se ejecutan directo; el resto se convierte en pedido)
create or replace function public.readonly_rpcs() returns text[]
language sql stable security definer set search_path = public as $$
  select array_agg(p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.provolatile in ('s', 'i')
$$;
revoke all on function public.readonly_rpcs() from public, anon;
grant execute on function public.readonly_rpcs() to authenticated;

-- Fotos: el supermoderador puede SUBIR archivos nuevos (no reemplazar ni borrar). Una foto subida no cambia nada
-- en la tienda hasta que se aprueba el cambio del producto o de la página que la usa.
drop policy if exists productos_fotos_proponer on storage.objects;
create policy productos_fotos_proponer on storage.objects for insert
  with check (bucket_id = 'productos' and public._proposes('products.write'));
drop policy if exists sitio_proponer on storage.objects;
create policy sitio_proponer on storage.objects for insert
  with check (bucket_id = 'sitio' and public._proposes('site.edit'));

-- ===== Pedidos de cambio =====
create table if not exists public.change_requests (
  id            bigserial primary key,
  requested_by  uuid not null references auth.users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  section       text check (section is null or length(section) <= 60),           -- sección del panel (#productos, #sitio…)
  summary       text not null check (length(summary) between 1 and 4000),         -- qué y cómo (lo arma el panel)
  reason        text check (reason is null or length(reason) <= 1000),            -- por qué (lo escribe la persona)
  ops           jsonb not null check (jsonb_typeof(ops) = 'array'),               -- operaciones a ejecutar al aprobar
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'failed', 'cancelled')),
  decided_by    uuid references auth.users(id),
  decided_at    timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  result        text check (result is null or length(result) <= 4000)
);
create index if not exists change_requests_status on public.change_requests (status, created_at desc);
alter table public.change_requests enable row level security;
revoke all on public.change_requests from anon, authenticated;
grant select on public.change_requests to authenticated;
create policy change_requests_ver on public.change_requests for select
  using (requested_by = auth.uid() or public.has_perm('changes.approve'));

-- Tablas y funciones que un pedido NUNCA puede tocar (roles, permisos, moderación, los propios pedidos)
create or replace function public._change_forbidden(p_ops jsonb) returns text
language sql immutable as $$
  select string_agg(coalesce(o->>'table', o->>'fn', o->>'name'), ', ')
  from jsonb_array_elements(p_ops) o
  where lower(coalesce(o->>'table', '')) in ('roles', 'role_permissions', 'permissions', 'user_roles', 'change_requests', 'user_sanctions',
                                                 'mfa_approvers', 'mfa_link_codes', 'session_devices', 'login_qr', 'security_events', 'security_settings')
     or lower(coalesce(o->>'fn', '')) ~ '(role|perm|sanction|approve|change_request|decide_change|request_change|session|mfa)'
     or lower(coalesce(o->>'name', '')) ~ '(dispositivo|mfa|seguridad)'
     or coalesce(o->>'kind', '') not in ('from', 'rpc', 'invoke')
$$;

create or replace function public.request_change(p_summary text, p_reason text, p_ops jsonb, p_section text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_bad text; n int;
begin
  if not public.staff_session_ok() then raise exception 'Verificá tu identidad de nuevo'; end if;
  if not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = auth.uid() and r.needs_approval) then
    raise exception 'Tu usuario no necesita aprobación: hacé el cambio directo';
  end if;
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 or jsonb_array_length(p_ops) > 100 then raise exception 'Pedido vacío o demasiado grande'; end if;
  if length(p_ops::text) > 500000 then raise exception 'Pedido demasiado grande'; end if;
  v_bad := public._change_forbidden(p_ops);
  if v_bad is not null then raise exception 'No tenés acceso a esto (roles, permisos y moderación): %', v_bad; end if;
  select count(*) into n from change_requests where requested_by = auth.uid() and created_at > now() - interval '1 day';
  if n >= 300 then raise exception 'Demasiados pedidos hoy'; end if;
  insert into change_requests (requested_by, summary, reason, ops, section)
  values (auth.uid(), left(coalesce(nullif(btrim(p_summary), ''), 'Cambio'), 4000), nullif(left(btrim(coalesce(p_reason, '')), 1000), ''), p_ops, left(p_section, 60))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_change(text, text, jsonb, text) from public, anon;
grant execute on function public.request_change(text, text, jsonb, text) to authenticated;

-- El que pidió puede cancelar mientras esté pendiente
create or replace function public.cancel_change(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update change_requests set status = 'cancelled', decided_at = now() where id = p_id and requested_by = auth.uid() and status = 'pending';
  if not found then raise exception 'No se puede cancelar'; end if;
end $$;
revoke all on function public.cancel_change(bigint) from public, anon;
grant execute on function public.cancel_change(bigint) to authenticated;

-- El administrador registra la decisión (la ejecución la hace el panel con su propia sesión, justo antes)
create or replace function public.decide_change(p_id bigint, p_status text, p_note text default null, p_result text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('changes.approve') then raise exception 'Sin permiso para aprobar'; end if;
  if p_status not in ('approved', 'rejected', 'failed') then raise exception 'Estado inválido'; end if;
  update change_requests set status = p_status, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), result = left(p_result, 4000)
   where id = p_id and status = 'pending';
  if not found then raise exception 'El pedido ya fue resuelto'; end if;
end $$;
revoke all on function public.decide_change(bigint, text, text, text) from public, anon;
grant execute on function public.decide_change(bigint, text, text, text) to authenticated;

-- Lista para el panel (con el email de quien pidió)
create or replace function public.list_changes(p_status text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('requester', p.email, 'requester_name', p.full_name, 'decider', d.email)
         order by c.created_at desc), '[]')
  from change_requests c left join profiles p on p.id = c.requested_by left join profiles d on d.id = c.decided_by
  where (c.requested_by = auth.uid() or public.has_perm('changes.approve'))
    and (p_status is null or c.status = p_status)
    and c.created_at > now() - interval '120 days'
$$;
revoke all on function public.list_changes(text) from public, anon;
grant execute on function public.list_changes(text) to authenticated;
