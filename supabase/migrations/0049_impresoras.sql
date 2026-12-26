-- Panel → 🖨️ Impresoras: acceso a impresoras.exe.com.ar solo para el rol "administrador".
--
-- Cómo funciona:
--  1. El panel pide un pase (printer_ticket). Exige lo mismo que cualquier acción de administrador: sesión viva y
--     verificación en dos pasos vigente. El pase dura 60 segundos y sirve una sola vez.
--  2. impresoras.exe.com.ar canjea el pase (printer_redeem) por una sesión propia de ese navegador.
--  3. Mientras se usa, consulta printer_check cada pocos segundos. Se corta si: se le saca el rol, se suspende la
--     cuenta, se cierra la sesión de la web (acá o a distancia) o vence la verificación (staff_reverify_hours).
--
-- El supermoderador NO entra (needs_approval), y tampoco otro rol aunque se le tilde el permiso.
-- En la base se guarda solo la huella (sha256) de pases y sesiones: leer las tablas no sirve para entrar.

insert into public.permissions (key, description) values
  ('printers.access', 'Entrar a las impresoras 3D (funciona solo con el rol administrador)')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
  select id, 'printers.access' from public.roles where name = 'administrador'
on conflict do nothing;

create table if not exists public.printer_tickets (
  hash text primary key,
  user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null,
  expires_at timestamptz not null default now() + interval '60 seconds'
);
create table if not exists public.printer_sessions (
  hash text primary key,
  user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists printer_tickets_user on public.printer_tickets (user_id);
create index if not exists printer_sessions_user on public.printer_sessions (user_id);
alter table public.printer_tickets enable row level security;
alter table public.printer_sessions enable row level security;
-- Sin políticas ni permisos: solo se usan desde las funciones de abajo
revoke all on public.printer_tickets, public.printer_sessions from public, anon, authenticated;

create or replace function public._printer_hash(p text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;

-- Hasta cuándo puede usar las impresoras esta sesión de la web (null = no puede)
create or replace function public._printer_until(p_uid uuid, p_sid uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(z.t) + make_interval(hours => (select staff_reverify_hours from security_settings where id = 1))
    from (
      select greatest(c.created_at, c.updated_at) t from auth.mfa_amr_claims c
       where c.session_id = p_sid and c.authentication_method = 'totp'
      union all
      select q.decided_at from login_qr q where q.session_id = p_sid and q.user_id = p_uid and q.status = 'approved'
    ) z
   where public._session_alive_for(p_uid, p_sid)
     and exists (select 1 from user_roles ur join roles r on r.id = ur.role_id join role_permissions rp on rp.role_id = r.id
                  where ur.user_id = p_uid and r.name = 'administrador' and not r.needs_approval
                    and rp.permission_key = 'printers.access')
$$;

-- Panel: pide un pase de un solo uso
create or replace function public.printer_ticket() returns text
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_sid uuid := public._sid(); t text;
begin
  if not public._has_perm_for(v_uid, v_sid, auth.jwt() ->> 'aal', public._req_ip(), 'printers.access')
     or coalesce(public._printer_until(v_uid, v_sid) <= now(), true) then
    raise exception 'Solo un administrador verificado puede entrar a las impresoras' using errcode = '42501';
  end if;
  delete from printer_tickets where expires_at < now() or user_id = v_uid;
  delete from printer_sessions where expires_at < now();
  t := encode(extensions.gen_random_bytes(32), 'hex');
  insert into printer_tickets (hash, user_id, session_id) values (public._printer_hash(t), v_uid, v_sid);
  return t;
end $$;

-- impresoras.exe.com.ar: canjea el pase por una sesión (null = pase inválido, usado o vencido)
create or replace function public.printer_redeem(p_ticket text) returns text
language plpgsql security definer set search_path = public as $$
declare k printer_tickets; v_until timestamptz; s text;
begin
  if p_ticket is null or p_ticket !~ '^[0-9a-f]{64}$' then return null; end if;
  delete from printer_tickets where hash = public._printer_hash(p_ticket) returning * into k;
  if k.hash is null or k.expires_at < now() then return null; end if;
  v_until := public._printer_until(k.user_id, k.session_id);
  if v_until is null or v_until <= now() then return null; end if;
  s := encode(extensions.gen_random_bytes(32), 'hex');
  insert into printer_sessions (hash, user_id, session_id, expires_at) values (public._printer_hash(s), k.user_id, k.session_id, v_until);
  insert into security_events (user_id, actor, event) values (k.user_id, k.user_id, 'printers.open');
  return s;
end $$;

-- impresoras.exe.com.ar: ¿sigue habilitada? Devuelve los segundos que quedan (0 = no)
create or replace function public.printer_check(p_session text) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((
    select greatest(0, floor(extract(epoch from least(s.expires_at, public._printer_until(s.user_id, s.session_id)) - now())))::int
      from printer_sessions s
     where p_session ~ '^[0-9a-f]{64}$' and s.hash = public._printer_hash(p_session)
       and public._printer_until(s.user_id, s.session_id) is not null), 0)
$$;

create or replace function public.printer_logout(p_session text) returns void
language sql security definer set search_path = public as $$
  delete from printer_sessions where p_session ~ '^[0-9a-f]{64}$' and hash = public._printer_hash(p_session)
$$;

revoke all on function public._printer_hash(text), public._printer_until(uuid, uuid), public.printer_ticket(),
  public.printer_redeem(text), public.printer_check(text), public.printer_logout(text) from public, anon, authenticated;
grant execute on function public.printer_ticket() to authenticated;
-- Las llama el servidor de las impresoras sin clave secreta: sin un pase o sesión válidos (256 bits al azar) no devuelven nada
grant execute on function public.printer_redeem(text), public.printer_check(text), public.printer_logout(text) to anon;
