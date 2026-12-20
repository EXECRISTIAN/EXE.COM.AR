-- Desde dónde miran: país, provincia y ciudad APROXIMADAS de cada visita (las calcula Cloudflare en exe.com.ar/__geo).
-- No se guarda la IP ni nada que identifique a la persona: solo el nombre de la provincia y la ciudad.
alter table public.analytics_events
  add column if not exists geo_country text check (geo_country is null or geo_country ~ '^[A-Z]{2}$'),
  add column if not exists geo_region  text check (geo_region is null or length(geo_region) <= 60),
  add column if not exists geo_city    text check (geo_city is null or length(geo_city) <= 60);
create index if not exists analytics_events_geo on public.analytics_events (at, geo_region) where geo_region is not null;

create or replace function public.track(p_events jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; n int := 0; v text; q text;
begin
  if jsonb_typeof(p_events) is distinct from 'array' then return 0; end if;
  for e in select * from jsonb_array_elements(p_events) limit 20 loop
    v := lower(e->>'visitor');
    continue when v is null or v !~ '^[a-z0-9]{8,32}$';
    continue when e->>'type' not in ('view', 'product', 'add', 'cart', 'wa', 'search');
    q := case when e->>'type' = 'search' then left(lower(btrim(regexp_replace(coalesce(e->>'query', ''), '\s+', ' ', 'g'))), 80) end;
    continue when e->>'type' = 'search' and length(q) < 2;
    if n = 0 and (select count(*) from analytics_events where visitor = v and at > now() - interval '1 hour') >= 300 then return 0; end if;
    if n = 0 and (select count(*) from analytics_events where at > now() - interval '1 hour') >= 5000 then return 0; end if;
    insert into analytics_events (visitor, type, product_id, device, os, browser, source, campaign, province, amount, query, geo_country, geo_region, geo_city)
    values (v, e->>'type', left(e->>'product_id', 120),
      case when e->>'device' in ('mobile', 'desktop', 'tablet') then e->>'device' end,
      left(e->>'os', 20), left(e->>'browser', 20), left(e->>'source', 40), left(e->>'campaign', 60), left(e->>'province', 40),
      case when (e->>'amount') ~ '^\d{1,12}(\.\d+)?$' then (e->>'amount')::numeric end, q,
      case when upper(e->>'geo_country') ~ '^[A-Z]{2}$' then upper(e->>'geo_country') end,
      nullif(left(btrim(e->>'geo_region'), 60), ''), nullif(left(btrim(e->>'geo_city'), 60), ''));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.track(jsonb) from public;
grant execute on function public.track(jsonb) to anon, authenticated;

-- Resumen para el panel: provincias, ciudades, países y qué productos miran desde cada provincia
create or replace function public.geo_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  tz text := 'America/Argentina/Buenos_Aires';
  a timestamptz := (p_from::timestamp at time zone tz);
  b timestamptz := ((p_to + 1)::timestamp at time zone tz);
begin
  if not public.has_perm('analytics.read') then raise exception 'Sin permiso'; end if;
  return jsonb_build_object(
    'regions', coalesce((select jsonb_agg(jsonb_build_object('name', x.geo_region, 'people', x.people, 'views', x.views) order by x.people desc)
      from (select geo_region, count(distinct visitor) people, count(*) filter (where type = 'product') views from analytics_events
            where at >= a and at < b and geo_country = 'AR' and geo_region is not null group by 1) x), '[]'),
    'cities', coalesce((select jsonb_agg(jsonb_build_object('name', x.geo_city, 'region', x.geo_region, 'people', x.people) order by x.people desc)
      from (select geo_city, geo_region, count(distinct visitor) people from analytics_events
            where at >= a and at < b and geo_country = 'AR' and geo_city is not null group by 1, 2 order by 3 desc limit 30) x), '[]'),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', x.geo_country, 'people', x.people) order by x.people desc)
      from (select geo_country, count(distinct visitor) people from analytics_events
            where at >= a and at < b and geo_country is not null group by 1) x), '[]'),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', x.product_id, 'name', p.name, 'region', x.geo_region, 'people', x.people) order by x.people desc)
      from (select product_id, geo_region, count(distinct visitor) people from analytics_events
            where at >= a and at < b and type = 'product' and geo_country = 'AR' and geo_region is not null and product_id is not null
            group by 1, 2 order by 3 desc limit 400) x left join products p on p.id = x.product_id), '[]'),
    'without', (select count(distinct visitor) from analytics_events where at >= a and at < b and geo_country is null)
  );
end $$;
revoke execute on function public.geo_summary(date, date) from public, anon;
grant execute on function public.geo_summary(date, date) to authenticated;
