// Panel → Analítica (permiso analytics.read). Datos de la analítica propia y anónima de la tienda
// (función track() en la base) + provincias de los pedidos. El resumen lo arma la base (analytics_summary).
(() => {
  const A = window.EXE_ADMIN;
  const { esc, money, $ } = A;
  const sb = () => A.be.sb;
  const PERIODS = { hoy: "Hoy", "7dias": "7 días", mes: "Este mes", "mes-pasado": "Mes pasado", anio: "Este año" };
  const DAY = 86400000;
  const iso = (d) => d.toLocaleDateString("sv");
  const at = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const fmt = (n) => Number(n || 0).toLocaleString("es-AR");
  let period = "mes", sel = null;

  function range() {
    const now = new Date(), t = iso(now);
    if (period === "hoy") return [t, t];
    if (period === "7dias") return [iso(new Date(now - 6 * DAY)), t];
    if (period === "mes-pasado") return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))];
    if (period === "anio") return [t.slice(0, 5) + "01-01", t];
    return [t.slice(0, 8) + "01", t];
  }

  // Mapa de Argentina en cuadrículas (una celda por provincia, ubicada aproximadamente donde está)
  const PROVS = [["JUJ", "Jujuy", 1, 0], ["SAL", "Salta", 2, 0], ["FOR", "Formosa", 3, 0], ["MIS", "Misiones", 5, 0],
    ["CAT", "Catamarca", 1, 1], ["TUC", "Tucumán", 2, 1], ["CHA", "Chaco", 3, 1], ["COR", "Corrientes", 4, 1],
    ["LRI", "La Rioja", 1, 2], ["SDE", "Santiago del Estero", 2, 2], ["SFE", "Santa Fe", 3, 2], ["ERI", "Entre Ríos", 4, 2],
    ["SJU", "San Juan", 0, 3], ["CBA", "Córdoba", 2, 3], ["CABA", "CABA", 4, 3],
    ["MZA", "Mendoza", 0, 4], ["SLU", "San Luis", 1, 4], ["BSAS", "Buenos Aires", 3, 4],
    ["NQN", "Neuquén", 0, 5], ["LPA", "La Pampa", 1, 5], ["RNE", "Río Negro", 1, 6], ["CHU", "Chubut", 1, 7], ["SCR", "Santa Cruz", 1, 8], ["TDF", "Tierra del Fuego", 1, 9]];
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\b(provincia de|pcia\.?|prov\.?)\s*/g, "").trim();
  const ALIAS = { "buenos aires f.d.": "CABA", "buenos aires fd": "CABA", "federal district": "CABA", "capital federal": "CABA", "ciudad autonoma de buenos aires": "CABA", "caba": "CABA", "c.a.b.a.": "CABA", "bs as": "Buenos Aires", "bs. as.": "Buenos Aires", "buenos aires": "Buenos Aires", "tierra del fuego": "Tierra del Fuego", "santiago del estero": "Santiago del Estero" };
  const provName = (s) => { const n = norm(s); return ALIAS[n] || (PROVS.find((p) => norm(p[1]) === n) || [])[1] || null; };

  function demo() {
    const days = [], [f, t] = range();
    for (let d = at(f), i = 0; iso(d) <= t; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), i++) days.push({ d: iso(d), n: 40 + ((i * 37) % 60) + (d.getDay() % 6 === 0 ? 30 : 0) });
    const visits = days.reduce((s, x) => s + x.n, 0);
    return {
      kpis: { visits, people: Math.round(visits * 0.6), wa: Math.round(visits * 0.03), mobile: Math.round(visits * 0.6 * 0.74), p_visits: Math.round(visits * 0.82), p_people: Math.round(visits * 0.51), p_wa: Math.round(visits * 0.027) },
      by_day: days,
      funnel: { product: Math.round(visits * 0.6), add: Math.round(visits * 0.28), cart: Math.round(visits * 0.1), wa: Math.round(visits * 0.03) },
      devices: { mobile: 74, desktop: 21, tablet: 5 }, os: { Android: 58, "iPhone/iPad": 16, Windows: 19, Mac: 4, Linux: 3 }, browsers: { Chrome: 71, Safari: 18, Edge: 6, Samsung: 5 },
      sources: [{ s: "Instagram", n: 38 }, { s: "Google", n: 27 }, { s: "WhatsApp", n: 17 }, { s: "Directo", n: 11 }, { s: "Mercado Libre", n: 7 }],
      campaigns: [{ c: "historia-ig", n: 22 }, { c: "ml-perfil", n: 9 }],
      products: (A.DEMO.products || []).map((p, i) => ({ id: p.id, name: p.name, image: null, views: 800 - i * 200, adds: 70 - i * 20 })),
      searches: [{ q: "rtx 3060", n: 41, people: 33, found: true }, { q: "fuente 650w", n: 27, people: 22, found: true }, { q: "ryzen 5 5600", n: 19, people: 17, found: false }, { q: "notebook", n: 12, people: 11, found: false }],
      geo: { regions: [{ name: "Buenos Aires", people: 412, views: 980 }, { name: "Buenos Aires F.D.", people: 301, views: 702 }, { name: "Cordoba", people: 120, views: 260 }, { name: "Santa Fe", people: 96, views: 210 }, { name: "Mendoza", people: 41, views: 77 }],
        cities: [{ name: "Buenos Aires", region: "Buenos Aires F.D.", people: 301 }, { name: "La Plata", region: "Buenos Aires", people: 88 }, { name: "Córdoba", region: "Cordoba", people: 97 }, { name: "Rosario", region: "Santa Fe", people: 70 }, { name: "Quilmes", region: "Buenos Aires", people: 41 }],
        countries: [{ code: "AR", people: 970 }, { code: "UY", people: 12 }, { code: "US", people: 9 }],
        products: (A.DEMO.products || []).flatMap((p, i) => [{ id: p.id, name: p.name, region: "Buenos Aires", people: 60 - i * 9 }, { id: p.id, name: p.name, region: "Cordoba", people: 20 - i * 4 }]), without: 14 },
      provinces: { "Buenos Aires": 128, CABA: 96, "Córdoba": 41, "Santa Fe": 38, Mendoza: 14, "Entre Ríos": 12, "Tucumán": 11, Salta: 9, "Neuquén": 9, Corrientes: 7, Misiones: 6, "Río Negro": 6 },
    };
  }

  A.views.analitica = async function (p) {
    if (p && PERIODS[p]) period = p;
    const [f, t] = range();
    let r;
    if (A.demo) r = demo();
    else {
      const [a, b] = await Promise.all([sb().rpc("analytics_summary", { p_from: f, p_to: t }), sb().rpc("search_summary", { p_from: f, p_to: t })]);
      if (a.error) throw a.error; r = a.data; r.searches = b.error ? null : b.data || [];
      const g = await sb().rpc("geo_summary", { p_from: f, p_to: t }).then((x) => x, () => ({ error: true }));
      r.geo = g.error ? null : g.data;
    }
    const k = r.kpis || {};
    const delta = (a, b) => { if (!b) return `<span class="vt-delta">sin datos para comparar</span>`; const v = Math.round(((a - b) / b) * 100); return `<span class="vt-delta ${v >= 0 ? "up" : "down"}">${v >= 0 ? "▲" : "▼"} ${Math.abs(v)}% vs período anterior</span>`; };
    const conv = k.people ? (k.wa / k.people) * 100 : 0, mob = k.people ? Math.round((k.mobile / k.people) * 100) : 0;

    // Provincias (se agrupan por nombre normalizado)
    const prov = {};
    Object.entries(r.provinces || {}).forEach(([n, c]) => { const p = provName(n); if (p) prov[p] = (prov[p] || 0) + c; });
    const pmax = Math.max(1, ...Object.values(prov));
    // Mapa real (site/assets/js/mapa-ar.js, Natural Earth). Más pedidos = más intenso. CABA, por chica, va con una llamada.
    const M = window.EXE_MAPA_AR;
    const lvl = (name) => { const v = prov[name] || 0, tt = Math.sqrt(v / pmax); return { v, tt, a: v ? 0.18 + 0.82 * tt : 0 }; };
    const NUDGE = { "CABA": [44, -10], "Jujuy": [2, -4], "Salta": [14, 6], "Tucumán": [0, -2], "Santa Fe": [4, 0] };
    const mapSvg = () => {
      if (!M) return `<div class="an-map">${PROVS.map(([ab, name]) => { const { v } = lvl(name); return `<button type="button" class="an-pv" data-an-prov="${esc(name)}"><b>${ab}</b><small>${v}</small></button>`; }).join("")}</div>`;
      const shapes = PROVS.map(([ab, name]) => { const { v, a } = lvl(name);
        return `<path class="an-prov${sel === name ? " sel" : ""}" d="${M.paths[name] || ""}" style="--a:${a.toFixed(2)}" data-an-prov="${esc(name)}" tabindex="0" role="button" aria-label="${esc(name)}: ${v} pedidos"><title>${esc(name)}: ${v} pedido${v === 1 ? "" : "s"}</title></path>`; }).join("");
      const texts = PROVS.map(([ab, name]) => { const { v, tt } = lvl(name); const [x0, y0] = M.labels[name] || [0, 0]; const [dx, dy] = NUDGE[name] || [0, 0]; const x = x0 + dx, y = y0 + dy;
        const line = name === "CABA" ? `<line x1="${x0}" y1="${y0}" x2="${x - 14}" y2="${y + 4}" class="an-call"/><circle cx="${x0}" cy="${y0}" r="3" class="an-dot" style="--a:${lvl(name).a.toFixed(2)}"/>` : "";
        const dark = tt > 0.45 && name !== "CABA";
        return `${line}<text x="${x}" y="${y}" class="an-lbl${dark ? " on" : ""}"><tspan x="${x}" class="an-ab">${ab}</tspan><tspan x="${x}" dy="12">${v}</tspan></text>`; }).join("");
      return `<svg class="an-svg" viewBox="-4 -4 ${M.w + 60} ${M.h + 8}" role="group" aria-label="Mapa de pedidos por provincia">${shapes}${texts}</svg>`;
    };
    const topProv = Object.entries(prov).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const bar = (label, v, max, shown) => `<div class="an-bar"><span>${esc(label)}</span><i><b style="width:${max ? Math.round((v / max) * 100) : 0}%"></b></i><strong>${shown ?? fmt(v)}</strong></div>`;

    const days = r.by_day || [], dmax = Math.max(1, ...days.map((x) => x.n));
    const fu = r.funnel || {}, fmax = Math.max(1, fu.product || 0);
    const pct = (obj) => { const tot = Object.values(obj || {}).reduce((s, v) => s + v, 0) || 1; return Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).map(([n, v]) => [n, Math.round((v / tot) * 100)]); };
    const dev = pct(r.devices), DEVN = { mobile: "Celular", desktop: "Computadora", tablet: "Tablet" }, DEVC = { mobile: "var(--c0)", desktop: "#7cc0ea", tablet: "#cfe6f6" };
    let acc = 0; const donut = dev.map(([n, v]) => { const s = acc; acc += v; return `${DEVC[n] || "#ccc"} ${s}% ${acc}%`; }).join(",");
    const src = r.sources || [], stot = src.reduce((s, x) => s + x.n, 0) || 1, smax = Math.max(1, ...src.map((x) => x.n));
    const prods = (r.products || []).filter((x) => x.views > 0).slice(0, 6);
    const empty = !k.visits && !Object.keys(prov).length;
    // Búsquedas: de la más repetida a la menos (la base ya las manda ordenadas)
    const srch = r.searches, smaxQ = Math.max(1, ...(srch || []).map((x) => x.n));
    const srchList = srch == null ? '<p class="ed-hint">No se pudieron cargar las búsquedas.</p>'
      : !srch.length ? '<p class="ed-hint">Todavía nadie buscó nada en este período. Se guardan desde el 17/11/2026.</p>'
      : `<div class="an-search">${srch.slice(0, 100).map((x, i) => `<div class="an-sq"><span class="an-sq-n">${i + 1}</span><span class="an-sq-q"><a href="../#buscar/${encodeURIComponent(x.q)}" target="_blank" rel="noopener">${esc(x.q)}</a>${x.found ? "" : ' <span class="pill pending" title="Ningún producto activo coincide: es demanda que hoy no cubrís">sin resultados</span>'}</span><i><b style="width:${Math.round((x.n / smaxQ) * 100)}%"></b></i><strong title="${x.people} persona${x.people === 1 ? "" : "s"}">${fmt(x.n)}</strong></div>`).join("")}</div>
        ${srch.length > 100 ? `<p class="ed-hint">Se muestran las 100 más buscadas de ${srch.length}.</p>` : ""}`;

    // Desde dónde MIRAN (ubicación aproximada de cada visita, por Cloudflare)
    function geoPanel() {
      const G = r.geo;
      if (!G) return `<div class="panel"><h3>📍 Desde dónde miran</h3><p class="ed-hint">Todavía no está activo: falta aplicar en la base la actualización de ubicación (0048).</p></div>`;
      const rg = {}; (G.regions || []).forEach((x) => { const n = provName(x.name) || x.name; rg[n] = rg[n] || { people: 0, views: 0 }; rg[n].people += x.people; rg[n].views += x.views; });
      const regs = Object.entries(rg).sort((a, b) => b[1].people - a[1].people), rmax = regs.length ? regs[0][1].people : 1;
      const cities = (G.cities || []).slice(0, 10), cmax = cities.length ? cities[0].people : 1;
      const byReg = {}; (G.products || []).forEach((x) => { const n = provName(x.region) || x.region; (byReg[n] = byReg[n] || []).push(x); });
      const FLAG = { AR: "Argentina", UY: "Uruguay", CL: "Chile", PY: "Paraguay", BO: "Bolivia", BR: "Brasil", US: "Estados Unidos", ES: "España" };
      const countries = (G.countries || []).map((x) => `${esc(FLAG[x.code] || x.code)} ${fmt(x.people)}`).join(" · ");
      if (!regs.length) return `<div class="panel"><h3>📍 Desde dónde miran</h3><p class="ed-hint">Todavía no hay visitas con ubicación en este período. Se registran desde el 20/12/2026.</p></div>`;
      return `<div class="panel an-geo"><h3>📍 Desde dónde miran</h3><p class="ed-hint">Ubicación aproximada de cada visita (provincia y ciudad, la calcula Cloudflare). No se guarda la IP. Personas distintas en el período.</p>
        <div class="an-geo-cols">
          <div><h4>Provincias</h4>${regs.slice(0, 10).map(([n, v]) => bar(n, v.people, rmax)).join("")}</div>
          <div><h4>Ciudades</h4>${cities.length ? cities.map((x) => bar(x.name, x.people, cmax)).join("") : '<p class="ed-hint">Sin datos.</p>'}</div>
        </div>
        <h4>Qué productos miran en cada provincia</h4>
        <div class="an-geo-prod">${regs.slice(0, 6).map(([n]) => `<div><b>${esc(n)}</b><ol>${(byReg[n] || []).slice(0, 3).map((x) => `<li>${esc(x.name || x.id)} <small>(${fmt(x.people)})</small></li>`).join("") || '<li class="ed-hint">Sin vistas de productos</li>'}</ol></div>`).join("")}</div>
        ${countries ? `<p class="ed-hint">Por país: ${countries}${G.without ? ` · sin ubicación: ${fmt(G.without)}` : ""}</p>` : ""}</div>`;
    }
    return `<p class="ed-hint" style="margin-top:0">Quién visita la tienda, desde dónde compran, con qué dispositivo y de dónde llegan. Anónimo (sin nombre, IP ni GPS) y sin servicios pagos. No cuenta las visitas del equipo de EXE.</p>
      <div class="vt-bar-top">${Object.entries(PERIODS).map(([key, v]) => `<button type="button" class="vt-chip ${period === key ? "on" : ""}" data-an-period="${key}">${v}</button>`).join("")}</div>
      ${empty ? `<p class="notice info">Todavía no hay datos en este período: la medición arrancó el 13/10/2026. Las visitas aparecen a medida que la gente entra a la tienda.</p>` : ""}
      <div class="kpis">
        <div class="kpi"><small>Visitas</small><strong>${fmt(k.visits)}</strong>${delta(k.visits, k.p_visits)}</div>
        <div class="kpi"><small>Personas distintas</small><strong>${fmt(k.people)}</strong>${delta(k.people, k.p_people)}</div>
        <div class="kpi"><small>Pedidos por WhatsApp</small><strong>${fmt(k.wa)}</strong>${delta(k.wa, k.p_wa)}</div>
        <div class="kpi"><small>Conversión</small><strong>${conv.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%</strong><span class="vt-delta">de cada 100 personas, ${Math.round(conv)} piden</span></div>
        <div class="kpi"><small>Desde el celular</small><strong>${mob}%</strong><span class="vt-delta">${100 - mob}% otros dispositivos</span></div>
      </div>
      <div class="an-grid">
        <div class="panel"><h3>🗺️ Desde dónde compran</h3><p class="ed-hint">Pedidos por provincia: la que elige el cliente en el carrito (opcional) y la de los pedidos armados en el panel. Más oscuro = más pedidos.</p>
          <div class="an-mapwrap"><div class="an-mapbox">${mapSvg()}</div>
            <div class="an-leg"><b>${sel ? esc(sel) : "Top provincias"}</b>${sel ? `<p class="ed-hint">${prov[sel] || 0} pedido${prov[sel] === 1 ? "" : "s"} en el período. <button type="button" class="link-btn" data-an-prov="">Ver todas</button></p>`
              : topProv.length ? topProv.map(([n, v]) => bar(n, v, topProv[0][1])).join("") : '<p class="ed-hint">Sin pedidos con provincia todavía.</p>'}
            <div class="an-scale">Menos <i></i> Más</div></div></div></div>
${geoPanel()}
        <div class="panel"><h3>👀 Visitas por día</h3>
          ${days.length ? `<div class="an-spark">${days.map((x) => `<i style="height:${Math.max(2, Math.round((x.n / dmax) * 100))}%" title="${at(x.d).toLocaleDateString("es-AR")}: ${x.n} visitas"></i>`).join("")}</div>` : '<p class="ed-hint">Sin visitas en el período.</p>'}
          <h3 style="margin-top:18px">🛒 Del vistazo al pedido</h3><p class="ed-hint">Personas que llegaron a cada paso.</p>
          <div class="an-funnel">${[["Vieron productos", fu.product], ["Agregaron al carrito", fu.add], ["Abrieron el carrito", fu.cart], ["Enviaron WhatsApp", fu.wa]].map(([l, v]) => `<div><span>${l}</span><i><b style="width:${Math.round(((v || 0) / fmax) * 100)}%"></b></i><strong>${fmt(v)}</strong></div>`).join("")}</div></div>
      </div>
      <div class="an-grid3">
        <div class="panel"><h3>📱 Dispositivos</h3>${dev.length ? `<div class="an-donut" style="background:conic-gradient(${donut})"></div>
          ${dev.map(([n, v]) => `<div class="an-li"><span><i style="background:${DEVC[n] || "#ccc"}"></i>${DEVN[n] || esc(n)}</span><b>${v}%</b></div>`).join("")}
          <p class="ed-hint">${pct(r.os).map(([n, v]) => `${esc(n)} ${v}%`).join(" · ")}<br>Navegador: ${pct(r.browsers).slice(0, 4).map(([n, v]) => `${esc(n)} ${v}%`).join(", ")}</p>` : '<p class="ed-hint">Sin datos.</p>'}</div>
        <div class="panel"><h3>🔗 De dónde llegan</h3><p class="ed-hint">El link que trajo a cada persona la primera vez.</p>
          ${src.length ? src.slice(0, 7).map((x) => bar(x.s, x.n, smax, Math.round((x.n / stot) * 100) + "%")).join("") : '<p class="ed-hint">Sin datos.</p>'}
          ${(r.campaigns || []).length ? `<p class="ed-hint"><b>Links con etiqueta:</b> ${(r.campaigns || []).map((c) => `${esc(c.c)} (${c.n})`).join(" · ")}</p>` : ""}
          <p class="ed-hint">Para saber qué publicación trae gente, compartí links con etiqueta: <code>exe.com.ar/?origen=historia-ig</code></p></div>
        <div class="panel"><h3>🔥 Lo más mirado</h3><p class="ed-hint">Vistas de la ficha → agregados al carrito.</p>
          ${prods.length ? prods.map((x) => `<div class="an-prod">${x.image ? `<img src="${esc(/^(https?:)?\/\//.test(x.image) ? x.image : "../" + x.image)}" alt="">` : "<span></span>"}<span><a href="#editar/${encodeURIComponent(x.id)}">${esc(x.name || x.id)}</a><small>${fmt(x.views)} vistas · ${x.views ? Math.round((x.adds / x.views) * 100) : 0}% al carrito</small></span>${x.views >= 30 && x.adds / x.views < 0.05 ? '<b title="Muy mirado y poco agregado: revisar precio o fotos">⚠️</b>' : ""}</div>`).join("") : '<p class="ed-hint">Sin datos.</p>'}
          <p class="ed-hint">⚠️ = muy mirado y poco agregado: conviene revisar precio o fotos.</p></div>
      </div>
      <div class="panel"><h3>🔎 Lo que buscan en la tienda</h3><p class="ed-hint">Lo que la gente escribió en el buscador, de lo más buscado a lo menos. El número es cuántas veces se buscó. <b>Sin resultados</b> = no tenés ningún producto publicado que coincida: es algo que te piden y hoy no ofrecés.</p>${srchList}</div>
      <div class="an-grid">
        <div class="panel"><h3>📣 Publicidad (opcional)</h3><p class="ed-hint">Las herramientas gratis de Meta y Google sirven para medir anuncios pagos. Solo hacen falta si pautás.</p>
          <div class="an-ads"><span><b>Meta Pixel (Instagram / Facebook)</b><small>Mide qué anuncios traen pedidos</small></span><span class="pill pending">Sin conectar</span></div>
          <div class="an-ads"><span><b>Google Analytics 4</b><small>Visitas y búsquedas de Google</small></span>${(window.SITE_CONFIG || {}).ga4Id ? `<span class="pill paid">Activa · ${esc(window.SITE_CONFIG.ga4Id)}</span>` : '<span class="pill pending">Sin conectar</span>'}</div>
          <div class="an-ads"><span><b>Analítica propia de EXE</b><small>Todo lo de esta página, sin terceros</small></span><span class="pill paid">Activa</span></div>
          <p class="ed-hint">Para conectar Meta o Google: creá la cuenta gratis, pasame el ID (Pixel ID o G-XXXX) y lo agrego junto con el aviso de privacidad para los visitantes.</p></div>
        <div class="panel"><h3>🔒 Privacidad (Ley 25.326)</h3>
          <p class="ed-hint">La analítica propia es anónima: guarda un número al azar por navegador (no se relaciona con la cuenta ni con el nombre), tipo de dispositivo, sistema, navegador, de qué link vino y la provincia solo si la persona la elige en el carrito. No guarda IP ni ubicación por GPS. Por eso no necesita cartel de cookies; si se conecta Meta o Google, se agrega el aviso para aceptar.</p></div>
      </div>`;
  };

  A.views.analitica.after = () => {
    document.querySelectorAll("[data-an-period]").forEach((b) => (b.onclick = () => { const h = `#analitica/${b.dataset.anPeriod}`; location.hash === h ? A.route() : (location.hash = h); }));
    document.querySelectorAll("[data-an-prov]").forEach((b) => {
      b.onclick = () => { sel = b.dataset.anProv && sel !== b.dataset.anProv ? b.dataset.anProv : null; A.route(); };
      if (b.tagName === "path") b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.onclick(); } };
    });
  };
})();
