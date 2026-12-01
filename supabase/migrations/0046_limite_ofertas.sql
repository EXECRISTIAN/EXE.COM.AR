-- Límite anti-spam de "Vendé tu hardware": hasta 5 ofertas por día por cuenta Y por teléfono
-- (así una misma persona no lo saltea creando varias cuentas).
create or replace function public.submit_offer(p_offer jsonb, p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_phone text; it jsonb; n int;
begin
  if auth.uid() is null then raise exception 'Ingresá a tu cuenta para enviar tu oferta'; end if;
  -- Anti-spam: hasta 5 ofertas por día por cuenta (y más abajo, por teléfono)
  select count(*) into n from offers where user_id = auth.uid() and created_at > now() - interval '1 day';
  if n >= 5 then raise exception 'Llegaste al límite de 5 ofertas por día. Probá mañana'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Agregá al menos un artículo'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Máximo 30 artículos por oferta'; end if;
  v_phone := regexp_replace(coalesce(p_offer->>'phone', ''), '[^0-9+]', '', 'g');
  if v_phone !~ '^\+?[0-9]{8,15}$' then raise exception 'Revisá el teléfono (con código de área, sin 0 ni 15)'; end if;
  select count(*) into n from offers where phone = v_phone and created_at > now() - interval '1 day';
  if n >= 5 then raise exception 'Este teléfono ya envió 5 ofertas hoy. Probá mañana'; end if;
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
create index if not exists offers_phone on public.offers (phone, created_at desc);
