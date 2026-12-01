-- "Vendé o permutá tu hardware": clientes registrados le ofrecen productos a EXE (para venderlos o permutarlos).
-- Cada oferta tiene uno o más artículos (con cantidad, precio por unidad y detalles) y los datos de contacto.
-- EXE la ve en el panel (permiso offers.manage) y se comunica por WhatsApp o llamada.
-- Seguridad: nadie escribe directo en las tablas; todo pasa por funciones que validan. Cada cliente ve solo las suyas.
insert into public.permissions (key, description) values
  ('offers.manage', 'Ver y gestionar las ofertas de venta/permuta de clientes')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
  select id, 'offers.manage' from public.roles where name in ('administrador', 'moderador')
on conflict do nothing;

create table if not exists public.offers (
  id            bigserial primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  mode          text not null check (mode in ('venta', 'permuta', 'ambas')),
  wants         text check (wants is null or length(wants) <= 500),          -- qué quiere a cambio (permuta)
  description   text check (description is null or length(description) <= 2000),
  contact_name  text not null check (length(contact_name) between 2 and 120),
  phone         text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  contact_pref  text not null default 'whatsapp' check (contact_pref in ('whatsapp', 'llamada', 'cualquiera')),
  city          text check (city is null or length(city) <= 120),
  status        text not null default 'nueva' check (status in ('nueva', 'contactado', 'aceptada', 'rechazada', 'cerrada')),
  admin_note    text check (admin_note is null or length(admin_note) <= 2000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  handled_by    uuid references auth.users(id)
);
create index if not exists offers_user on public.offers (user_id);
create index if not exists offers_status on public.offers (status, created_at desc);

create table if not exists public.offer_items (
  id          bigserial primary key,
  offer_id    bigint not null references public.offers(id) on delete cascade,
  category    text not null check (length(category) between 1 and 60),
  title       text not null check (length(title) between 2 and 160),       -- marca y modelo
  qty         int not null check (qty between 1 and 100),
  unit_price  numeric(14,2) not null check (unit_price >= 0 and unit_price <= 1e10),
  condition   text not null check (condition in ('nuevo', 'como_nuevo', 'usado', 'con_detalles', 'para_reparar')),
  details     text check (details is null or length(details) <= 2000)
);
create index if not exists offer_items_offer on public.offer_items (offer_id);

alter table public.offers enable row level security;
alter table public.offer_items enable row level security;
revoke all on public.offers, public.offer_items from anon, authenticated;
grant select on public.offers, public.offer_items to authenticated;

create policy offers_ver on public.offers for select
  using (user_id = auth.uid() or public.has_perm('offers.manage'));
create policy offer_items_ver on public.offer_items for select
  using (exists (select 1 from public.offers o where o.id = offer_id and (o.user_id = auth.uid() or public.has_perm('offers.manage'))));

-- El cliente envía su oferta. p_items: [{category, title, qty, unit_price, condition, details}]
create or replace function public.submit_offer(p_offer jsonb, p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_phone text; it jsonb; n int;
begin
  if auth.uid() is null then raise exception 'Ingresá a tu cuenta para enviar tu oferta'; end if;
  -- Anti-spam: hasta 5 ofertas por día por cuenta
  select count(*) into n from offers where user_id = auth.uid() and created_at > now() - interval '1 day';
  if n >= 5 then raise exception 'Ya enviaste varias ofertas hoy. Esperá a que te contactemos o probá mañana'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Agregá al menos un artículo'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Máximo 30 artículos por oferta'; end if;
  v_phone := regexp_replace(coalesce(p_offer->>'phone', ''), '[^0-9+]', '', 'g');
  if v_phone !~ '^\+?[0-9]{8,15}$' then raise exception 'Revisá el teléfono (con código de área, sin 0 ni 15)'; end if;
  if length(btrim(coalesce(p_offer->>'contact_name', ''))) < 2 then raise exception 'Escribí tu nombre'; end if;

  insert into offers (user_id, mode, wants, description, contact_name, phone, contact_pref, city)
  values (auth.uid(),
          coalesce(nullif(p_offer->>'mode', ''), 'venta'),
          nullif(left(btrim(coalesce(p_offer->>'wants', '')), 500), ''),
          nullif(left(btrim(coalesce(p_offer->>'description', '')), 2000), ''),
          left(btrim(p_offer->>'contact_name'), 120),
          v_phone,
          coalesce(nullif(p_offer->>'contact_pref', ''), 'whatsapp'),
          nullif(left(btrim(coalesce(p_offer->>'city', '')), 120), ''))
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    if length(btrim(coalesce(it->>'title', ''))) < 2 then raise exception 'Escribí la marca y el modelo de cada artículo'; end if;
    if coalesce((it->>'qty')::numeric, 0) < 1 then raise exception 'La cantidad tiene que ser al menos 1'; end if;
    if coalesce((it->>'unit_price')::numeric, -1) < 0 then raise exception 'Poné el precio por unidad de cada artículo'; end if;
    insert into offer_items (offer_id, category, title, qty, unit_price, condition, details)
    values (v_id, left(coalesce(nullif(btrim(it->>'category'), ''), 'Otro'), 60), left(btrim(it->>'title'), 160),
            least((it->>'qty')::numeric, 100)::int, (it->>'unit_price')::numeric,
            coalesce(nullif(it->>'condition', ''), 'usado'),
            nullif(left(btrim(coalesce(it->>'details', '')), 2000), ''));
  end loop;

  -- Guarda el teléfono en el perfil si no tenía (así la próxima vez ya aparece cargado)
  update profiles set phone = v_phone where id = auth.uid() and nullif(btrim(phone), '') is null;
  return v_id;
end $$;
revoke all on function public.submit_offer(jsonb, jsonb) from public, anon;
grant execute on function public.submit_offer(jsonb, jsonb) to authenticated;

-- El cliente puede retirar su oferta mientras no esté cerrada
create or replace function public.cancel_my_offer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update offers set status = 'cerrada', updated_at = now()
   where id = p_id and user_id = auth.uid() and status in ('nueva', 'contactado');
  if not found then raise exception 'No se puede retirar esta oferta'; end if;
end $$;
revoke all on function public.cancel_my_offer(bigint) from public, anon;
grant execute on function public.cancel_my_offer(bigint) to authenticated;

-- EXE cambia el estado y deja una nota interna
create or replace function public.admin_update_offer(p_id bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('offers.manage') then raise exception 'Sin permiso'; end if;
  if p_status not in ('nueva', 'contactado', 'aceptada', 'rechazada', 'cerrada') then raise exception 'Estado inválido'; end if;
  update offers set status = p_status, admin_note = nullif(left(btrim(coalesce(p_note, '')), 2000), ''),
         updated_at = now(), handled_by = auth.uid() where id = p_id;
  if not found then raise exception 'Oferta inexistente'; end if;
end $$;
revoke all on function public.admin_update_offer(bigint, text, text) from public, anon;
grant execute on function public.admin_update_offer(bigint, text, text) to authenticated;

-- Listados (con artículos y, para EXE, el email de la cuenta)
create or replace function public.admin_list_offers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object(
      'email', p.email,
      'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]') from offer_items i where i.offer_id = o.id)
    ) order by o.created_at desc), '[]')
  from offers o left join profiles p on p.id = o.user_id
  where public.has_perm('offers.manage');
$$;
revoke all on function public.admin_list_offers() from public, anon;
grant execute on function public.admin_list_offers() to authenticated;

create or replace function public.my_offers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'created_at', o.created_at, 'status', o.status, 'mode', o.mode,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'qty', i.qty, 'unit_price', i.unit_price) order by i.id), '[]')
                from offer_items i where i.offer_id = o.id)) order by o.created_at desc), '[]')
  from offers o where o.user_id = auth.uid() and auth.uid() is not null;
$$;
revoke all on function public.my_offers() from public, anon;
grant execute on function public.my_offers() to authenticated;
