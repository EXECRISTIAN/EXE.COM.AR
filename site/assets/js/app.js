(() => {
  const cfg = window.SITE_CONFIG;
  const STORAGE_KEY = "exe-cart";
  const PLACEHOLDER = "assets/img/placeholder.svg";
  // Foto que no carga → imagen de reemplazo. Va como listener (no como onerror="…" en el HTML)
  // para que la política de seguridad (CSP) pueda bloquear todo JavaScript escrito dentro del HTML.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    // Miniatura que todavía no existe (foto vieja) → la foto completa
    if (img.dataset.full && img.getAttribute("src") !== img.dataset.full) { img.src = img.dataset.full; return; }
    if (img.hasAttribute("data-fallback")) { img.removeAttribute("data-fallback"); img.src = PLACEHOLDER; }
  }, true);
  const $ = (id) => document.getElementById(id);
  const money = (n) =>
    new Intl.NumberFormat(cfg.locale, { style: "currency", currency: cfg.currency, maximumFractionDigits: 0 }).format(n);
  // Sin foto real: imagen ilustrativa del producto (assets/img/products/muestra/<id>.webp, la genera
  // tools/imagenes_muestra.py); si tampoco existe, el dibujo genérico. Al subir una foto real la reemplaza sola.
  const sampleImg = (p) => `assets/img/products/muestra/${encodeURIComponent(p.id)}.webp`;
  const mainImg = (p) => (p.images && p.images[0]) || p.image || sampleImg(p);
  // Miniatura liviana para las tarjetas (480 px, <foto>-t.webp; ver tools/miniaturas.py y el panel). La ficha usa la foto completa.
  const thumbOf = (u) => (/\.webp$/i.test(u || "") && /(^|\/)assets\/img\/products\/|\/storage\/v1\/object\/public\//.test(u) && !/-t\.webp$/i.test(u) ? u.replace(/\.webp$/i, "-t.webp") : u);
  const thumbImg = (u, attrs) => { const t = thumbOf(u); return `<img src="${esc(t)}"${t !== u ? ` data-full="${esc(u)}"` : ""} ${attrs}>`; };
  // Al público siempre en pesos. Los productos valorados en dólares ya traen el precio en pesos
  // calculado con el dólar del día (lo actualiza la base), así que se muestra ese.
  const priceOf = (p, qty = 1) => money(p.price * qty);
  // Valorados en dólares: debajo del precio en pesos, la conversión (US$ × dólar del día)
  const usdNote = (p) => (p.priceUsd && p.price > 0 ? `<span class="price-usd">US$ ${Number(p.priceUsd).toLocaleString(cfg.locale)} × dólar ${money(Math.round(p.price / p.priceUsd))}</span>` : "");
  const priceLabel = (p) => (p.price > 0 ? priceOf(p) : p.askStock ? "Consultar precio y stock" : "Consultar precio por WhatsApp");
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const waLink = (text) => `https://wa.me/${cfg.whatsappNumber}?text=${encodeURIComponent(text)}`;

  // Inicio y Productos son páginas separadas (index.html / productos.html) con el mismo código.
  // En el inicio no hay catálogo: los links a productos (categorías, marcas, banners) llevan a productos.html.
  const CATALOG = !document.getElementById("catalogStub");
  const PRODUCTS_PAGE = document.body.dataset.page === "productos";
  let products = [];
  let filter = "Todos";
  let query = "";
  let sortBy = "";
  // Grilla: se muestran de a pocos con "Ver más". En "Destacados" van primero los 10 con más interés
  // (clics, agregados al carrito y búsquedas de los últimos 60 días, calculado por la base: popular_products).
  // Se muestra 1 fila completa (4 en compu, 2 en celular) y desde la 2.ª asoma difuminada; "Ver todo" muestra el resto.
  const FIRST_ROWS = PRODUCTS_PAGE ? Infinity : 1;   // en la página de Productos se ven todos
  const MIN_SHOWN = 6;   // como mínimo 6 productos completos antes de "Ver todo" (en celular: 3 filas de 2)
  let rows = FIRST_ROWS, gridKey = "", popular = [];
  const gridCols = () => { const g = $("productGrid"); return Math.max(1, (getComputedStyle(g).gridTemplateColumns || "").split(" ").filter(Boolean).length); };
  const fp = { brands: new Set(), tags: new Set(), min: null, max: null, stock: false, logo: null, ids: null };   // panel "Filtros" (+ logo de marca elegido abajo)
  // Marca por logo: busca sus palabras en la marca o el nombre (ej. el logo NVIDIA encuentra las placas "GeForce" de MSI)
  const brandMatches = (p, bf) => {
    const hay = ` ${`${p.brand || ""} ${p.name || ""}`.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, " ")} `;
    return bf.match.some((m) => hay.includes(` ${m} `));
  };
  let cart = load();
  let promo = { code: "", res: null, sig: "" };   // código de descuento aplicado (ver "Códigos de descuento")

  function load() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; }
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); } catch {}
  }

  /* ---------- Stock ---------- */
  // stock undefined = sin control de stock (siempre disponible, sin límite)
  const tracksStock = (p) => typeof p.stock === "number";
  const showsStock = (p) => tracksStock(p) && (p.showStock ?? cfg.showStock);
  const inCart = (id) => cart.filter((l) => l.id === id).reduce((n, l) => n + l.qty, 0);
  const available = (p) => (tracksStock(p) ? Math.max(0, p.stock - inCart(p.id)) : Infinity);

  // ¿Se puede agregar al carrito? (cartOk = false: si no hay precio o stock, solo se consulta por WhatsApp)
  const needsAsk = (p) => !(p.price > 0) || p.askStock || p.noStock || (tracksStock(p) && p.stock <= 0);
  const blocked = (p) => p.cartOk === false && needsAsk(p);
  const addBtn = (p, attr) => {
    if (blocked(p)) return `<a class="btn btn-primary" href="${esc(waLink(`Hola EXE! Quería consultar precio y disponibilidad de: ${p.name}`))}" target="_blank" rel="noopener">Consultar por WhatsApp</a>`;
    const out = tracksStock(p) && p.stock <= 0;
    return `<button class="btn btn-primary" ${attr}="${esc(p.id)}" ${out ? "disabled" : ""}>${out ? "Sin stock" : "Agregar al carrito"}</button>`;
  };

  /* ---------- Outlet: grados de estado (A / B / C). Sin grado cargado = general "A a C". ---------- */
  // Valores por defecto; si la base responde, se reemplazan por los que se editan en Panel → Grados outlet.
  const OUT = {
    enabled: true, ack: true, warranty: cfg.outletWarrantyMonths || 3,
    base: "Producto usado o reacondicionado, con mantenimiento y pruebas de funcionamiento hechas por EXE.",
    img: "Las imágenes son ilustrativas: el empaque, el color o detalles menores pueden variar sin afectar las características ni el funcionamiento.",
  };
  let GRADES = {
    A: { enabled: true, inList: true, sort: 1, name: "Grado A · Excelente", txt: "Como nuevo: sin marcas de uso a la vista." },
    B: { enabled: true, inList: true, sort: 2, name: "Grado B · Muy bueno", txt: "Puede tener alguna marca leve de uso, como pequeños rayones o desgaste, que no afecta el funcionamiento." },
    C: { enabled: true, inList: true, sort: 3, name: "Grado C · Bueno", txt: "Puede tener marcas de uso visibles o detalles estéticos (rayones, desgaste, alguna tapa o etiqueta faltante). Funciona perfecto." },
    G: { enabled: true, inList: true, sort: 4, name: "Grado A a C · Seleccionado", txt: "Según la unidad, puede estar entre como nuevo y/o con posibles marcas de uso, visibles o no a simple vista. Todas funcionan perfecto.",
      // Solo en "¿Qué significa cada grado?": aclara que este grado lo pone el sistema, no una clasificación a mano
      info: { name: "Grado A a C · Asignado automáticamente", txt: "Es el grado que se asigna automáticamente a las unidades que todavía no fueron clasificadas a mano. Según la unidad, puede estar entre como nuevo y/o con posibles marcas de uso, visibles o no a simple vista. Todas funcionan perfecto." } },
    // D: no aparece en la lista de grados, solo en los productos que lo tienen
    D: { enabled: true, inList: false, sort: 5, name: "Grado D · No funciona", txt: "No funciona y puede estar en cualquier estado. Se vende para repuesto o reparación.", base: "Sin garantía de funcionamiento." },
  };
  const warrantyText = () => (OUT.warranty > 0 ? `Garantía: ${OUT.warranty} ${OUT.warranty === 1 ? "mes" : "meses"}.` : "");
  const baseOf = (g) => g.base || `${OUT.base} ${warrantyText()}`.trim();
  // Grado que se muestra: el cargado o el general (G). Apagado (el sistema o ese grado) = sin información de grado.
  const gradeOf = (p) => { if (!p || !p.outlet || !OUT.enabled) return null; const g = GRADES[p.grade] || GRADES.G; return g && g.enabled ? g : null; };
  const gradesReady = (cfg.supabaseUrl && cfg.supabaseAnonKey ? Promise.all(["outlet_settings?select=*&id=eq.1", "outlet_grades?select=*"].map((q) =>
      fetch(`${cfg.supabaseUrl}/rest/v1/${q}`, { headers: { apikey: cfg.supabaseAnonKey } }).then((r) => (r.ok ? r.json() : Promise.reject()))))
    .then(([[st], rows]) => {
      if (st) Object.assign(OUT, { enabled: st.enabled, ack: st.ack_enabled, warranty: st.warranty_months, base: st.base_text, img: st.img_note });
      if (rows && rows.length) GRADES = Object.fromEntries(rows.map((r) => [r.code, { enabled: r.enabled, inList: r.in_list, sort: r.sort, name: r.name, txt: r.txt,
        info: r.list_name || r.list_txt ? { name: r.list_name || r.name, txt: r.list_txt || r.txt } : null, base: r.own_base || null }]));
    }) : Promise.reject()).catch(() => {});
  /* ---------- Integraciones (Panel → Integraciones) ----------
     Cada una se prende y apaga desde el panel. Apagada, o si la base no responde = la tienda queda como sin esa función
     (envío: solo se coordina por WhatsApp; pago: solo pedido por WhatsApp). No depende de config.js. */
  const INTEG = { envios: false, mercadopago: false };
  const integReady = (cfg.supabaseUrl && cfg.supabaseAnonKey
    ? fetch(`${cfg.supabaseUrl}/rest/v1/integrations?select=key,enabled`, { headers: { apikey: cfg.supabaseAnonKey } })
        .then((r) => (r.ok ? r.json() : [])).then((rows) => { for (const r of rows || []) if (r.key in INTEG) INTEG[r.key] = r.enabled === true; })
    : Promise.resolve()).catch(() => {});
  // Bloque de estado para la ficha del producto
  function outletInfo(p) {
    if (!p.outlet) return "";
    const g = gradeOf(p);
    if (!g) return `<p class="pd-condition"><span class="tag-outlet">Outlet</span> ${esc(p.condition || "")}</p>`;
    return `<div class="pd-condition"><p><span class="tag-outlet">Outlet</span> <b>${esc(g.name)}</b>${p.condition ? ` · ${esc(p.condition)}` : ""}</p>
      <p>${esc(g.txt)} ${esc(baseOf(g))}</p>
      <button type="button" class="link-btn" data-grades>¿Qué significa cada grado?</button></div>`;
  }

  function stockBadge(p) {
    if (p.askStock) return p.price > 0 ? `<span class="stock ask">Consultar stock</span>` : "";
    if (p.noStock) return `<span class="stock low">Sin stock · a pedido</span>`;
    if (!tracksStock(p)) return "";
    if (p.stock <= 0) return `<span class="stock out">Sin stock</span>`;
    if (!showsStock(p)) return `<span class="stock ok">En stock</span>`;
    const cls = p.stock <= cfg.lowStockThreshold ? "low" : "ok";
    return `<span class="stock ${cls}">${p.stock <= cfg.lowStockThreshold ? (p.stock === 1 ? "¡Última unidad!" : "¡Últimas " + p.stock + " unidades!") : p.stock + " disponibles"}</span>`;
  }

  /* ---------- Catálogo ---------- */
  // Íconos de las categorías (SVG de trazo, toman el color del texto). Una categoría nueva sin ícono se muestra solo con texto.
  const CAT_ICONS = {
    todos: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    procesador: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".5"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    mother: '<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="6" y="6" width="5" height="5" rx=".5"/><path d="M14 6h4M14 9h4M6 14h12M6 17h8"/>',
    placa: '<rect x="2" y="6" width="20" height="11" rx="2"/><circle cx="8" cy="11.5" r="3"/><circle cx="16" cy="11.5" r="3"/><path d="M5 17v3M9 17v2M13 17v2"/>',
    gabinete: '<rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="15" r="3"/><path d="M9 6h6M9 9h6"/>',
    fuente: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="10" cy="12" r="4"/><path d="M10 8v8M6 12h8M17 9v6"/>',
    memoria: '<rect x="2" y="7" width="20" height="9" rx="1.5"/><path d="M6 10v3M10 10v3M14 10v3M18 10v3M5 16v2M9 16v2M15 16v2M19 16v2"/>',
    refrig: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.5"/><path d="M12 10.5C11 7 12 4.5 14 4M13.5 12c3.5-1 6 0 6.5 2M12 13.5c1 3.5 0 6-2 6.5M10.5 12c-3.5 1-6 0-6.5-2"/>',
    pc: '<rect x="2" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h6M9 14v4"/><rect x="18" y="4" width="4" height="14" rx="1"/><path d="M19.5 7h1"/>',
    monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    almacen: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h6M7 14h3"/><circle cx="17" cy="12" r="1"/>',
    perif: '<rect x="2" y="7" width="14" height="10" rx="2"/><path d="M5 10h1M8 10h1M11 10h1M5 14h7"/><rect x="18" y="8" width="4" height="8" rx="2"/>',
  };
  const CAT_MATCH = [[/^todos$/i, "todos"], [/procesad|cpu/i, "procesador"], [/mother|placa madre|tarjeta madre/i, "mother"], [/placa.*video|gpu|gr[aá]fic/i, "placa"],
    [/gabinete/i, "gabinete"], [/fuente/i, "fuente"], [/memoria|\bram\b/i, "memoria"], [/refrig|cooler|disipad/i, "refrig"], [/pc arm|consola/i, "pc"],
    [/monitor/i, "monitor"], [/disco|ssd|almacen/i, "almacen"], [/perif|teclado|mouse|auricular/i, "perif"]];
  const catIcon = (c) => { const m = CAT_MATCH.find(([re]) => re.test(c)); return m ? `<svg class="chip-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CAT_ICONS[m[1]]}</svg>` : ""; };
  function renderFilters() {
    if (!CATALOG) return;
    const cats = ["Todos", ...new Set(products.map((p) => p.category).filter(Boolean))];
    $("filters").innerHTML = cats
      .map((c) => `<button class="chip${c === filter ? " active" : ""}" data-cat="${esc(c)}">${catIcon(c)}${esc(c)}</button>`)
      .join("");
  }

  // Gabinetes: se venden vacíos salvo que la descripción diga que incluye componentes
  const caseOnly = (p) => /gabinete/i.test(p.category || "") && !/(^|[^o]\s)incluye\s+(componentes|fuente|placa|procesador)/i.test(p.description || "");
  const CASE_NOTE = "el gabinete solo no incluye componentes dentro";
  // Procesadores: ¿tienen gráficos integrados? Sale de la ficha; si no figura, por el nombre (los "F" no tienen).
  // Devuelve true / false, o null si no es un procesador.
  function cpuIgpu(p) {
    if (!/proces/i.test(p.category || "")) return null;
    for (const g of p.specs || []) for (const [k, v] of g.rows || []) if (/gr[aá]ficos integrados|chipset gpu/i.test(k)) return !/^no\b/i.test(String(v).trim());
    return !/\b\d{4,5}f\b|\bkf\b|sin gr[aá]ficos/i.test(p.name);
  }
  const igpuNote = (p) => { const g = cpuIgpu(p); return g === null ? "" : `<span class="igpu ${g ? "si" : "no"}">${g ? "✔ Con video integrado" : "✖ Sin video integrado: necesita placa de video"}</span>`; };
  function cardHtml(p, i) {
    return `
    <article class="card reveal" style="--d:${(i % 4) * 0.08}s">
      <a class="card-media" href="#producto/${encodeURIComponent(p.id)}" aria-label="Ver detalles de ${esc(p.name)}">
        ${thumbImg(mainImg(p), `alt="${esc(p.name)}" loading="lazy" decoding="async" data-fallback`)}
        ${p.images && p.images[1] ? thumbImg(p.images[1], 'class="alt" alt="" loading="lazy" decoding="async"') : ""}
        ${p.category ? `<span class="tag">${esc(p.category)}</span>` : ""}
        ${p.outlet ? `<span class="tag tag-outlet">Outlet</span>` : ""}
        ${p.images && p.images.length > 1 ? `<span class="img-count" aria-hidden="true">${p.images.length} fotos</span>` : ""}
      </a>
      ${shareActs(p.id)}
      <div class="card-body">
        ${p.brand ? `<button class="tag-brand" type="button" data-brand-tag="${esc(p.brand)}" title="Ver todos los productos ${esc(p.brand)}">Marca: ${esc(p.brand)}</button>` : ""}
        <h3><a href="#producto/${encodeURIComponent(p.id)}">${esc(p.name)}</a></h3>
        <div class="price${p.price > 0 ? "" : " price-ask"}">${priceLabel(p)}</div>${usdNote(p)}
        ${p.price > 0 ? `<span class="price-note">Consultar precio final</span>` : ""}
        ${p.condition ? `<span class="condition">Estado: ${esc(p.condition)}</span>` : ""}
        ${igpuNote(p)}
        ${(p.tags || []).length ? `<div class="p-tags">${p.tags.filter((t) => t !== "Outlet").map((t) => `<button type="button" class="p-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : ""}
        ${stockBadge(p)}
        ${p.variants ? `<select data-variant="${esc(p.id)}" aria-label="Variante">${p.variants.map((v) => `<option>${esc(v)}</option>`).join("")}</select>` : ""}
        ${addBtn(p, "data-add")}
        <a class="card-more" href="#producto/${encodeURIComponent(p.id)}">Ver detalles${p.specs ? " y especificaciones" : ""}</a>
      </div>
    </article>`;
  }

  /* ---------- Búsqueda sin resultado: ofrecer algo compatible ---------- */
  // Si el cliente busca un modelo que no tenemos (ej. "i7 9700k" o "rtx 3060"), deducimos el socket / la memoria
  // o la fuente recomendada y mostramos lo publicado que le sirve. Las claves son las mismas de "Compatibilidad".
  function intelSocket(n) {
    const g = Math.floor(n / 1000);
    if (n >= 10000) return g <= 11 ? "LGA1200" : g <= 14 ? "LGA1700" : null;
    return g === 2 || g === 3 ? "LGA1155" : g === 4 ? "LGA1150" : g >= 6 && g <= 9 ? "LGA1151" : null;
  }
  // Fuente recomendada (W) por placa de video, según el fabricante
  const GPU_PSU = [[/(rtx|gtx)\s*(\d{4})/, (m) => {
    const n = +m[2], tier = n % 100, gen = Math.floor(n / 100);
    if (gen <= 16) return tier >= 60 ? 450 : 350;
    return tier >= 90 ? 850 : tier >= 80 ? 750 : tier >= 70 ? 650 : 550;
  }], [/rx\s*(\d{4})/, (m) => { const tier = +m[1] % 1000; return tier >= 900 ? 800 : tier >= 800 ? 750 : tier >= 700 ? 650 : 500; }]];
  function searchHints(q) {
    const s = q.toLowerCase().replace(/[-_]/g, " ");
    const keys = new Set(); let watts = 0, what = "";
    const sock = s.match(/\b(lga\s?\d{4}|am[345])\b/); if (sock) { keys.add(sock[1].replace(/\s/, "").toUpperCase()); what = "socket"; }
    const ddr = s.match(/\bddr([345])\b/); if (ddr) { keys.add("DDR" + ddr[1]); what ||= "memoria"; }
    const intel = s.match(/\bi[3579]\s?(\d{4,5})|\b(?:celeron|pentium)?\s?g(\d{4})\b/);
    if (intel) { const n = +(intel[1] || intel[2]); const k = intel[2] ? (n >= 5900 ? "LGA1200" : "LGA1151") : intelSocket(n); if (k) { keys.add(k); what = "cpu"; } }
    const ryzen = s.match(/\bryzen\s?[3579]?\s?(\d{4})|\bathlon\s?(\d{3,4})/);
    if (ryzen) { const n = +(ryzen[1] || ryzen[2]); keys.add(ryzen[2] || n < 7000 ? "AM4" : "AM5"); what = "cpu"; }
    for (const [re, f] of GPU_PSU) { const m = s.match(re); if (m) { watts = f(m); what = "gpu"; break; } }
    return { keys, watts, what };
  }
  const psuWatts = (p) => { const m = /(\d{3,4})\s?w\b/i.exec(p.name); return m ? +m[1] : 0; };
  // Antes de mandar la consulta por WhatsApp, el cliente elige qué tipo de producto busca:
  // así el mensaje llega con contexto ("Busco una placa de video: 7900") sin tener que repreguntar.
  const ASK_CATS = [["Procesador", "un procesador"], ["Placa de video", "una placa de video"], ["Motherboard", "un motherboard"],
    ["Memoria RAM", "memoria RAM"], ["Almacenamiento", "almacenamiento (SSD / disco)"], ["Fuente", "una fuente"], ["Gabinete", "un gabinete"],
    ["Cooler / ventilador", "un cooler o ventilador"], ["Monitor", "un monitor"], ["Periférico", "un periférico (teclado, mouse, auriculares…)"],
    ["PC armada / notebook", "una PC armada o notebook"], ["Otro", "este producto"]];
  const askHtml = (q) => `<div class="ask-cat"><p>¿Qué tipo de producto es? Elegí una opción y te respondemos por WhatsApp:</p>
    <div class="ask-cat-list">${ASK_CATS.map(([label, txt]) => `<a class="chip" href="${esc(waLink(`Hola EXE! Busco ${txt}: ${q}. ¿Lo tienen o algo parecido?`))}" target="_blank" rel="noopener">${esc(label)}</a>`).join("")}</div></div>`;
  // Productos relacionados para lo buscado (como "relacionados" de Mercado Libre): primero lo compatible con
  // lo encontrado o con el modelo buscado (socket, memoria, fuente recomendada), después lo parecido.
  function relatedFor(q, found) {
    if (!q) return { items: [], why: "" };
    const seen = new Set(found.map((p) => p.id)), out = [], add = (p) => { if (!seen.has(p.id)) { seen.add(p.id); out.push(p); } };
    const { keys, watts } = searchHints(q);
    found.forEach((p) => (p.compat || []).forEach((k) => keys.add(k)));
    const foundCats = new Set(found.map((p) => p.category));
    let why = "";
    if (keys.size) {
      products.filter((p) => !foundCats.has(p.category) && (p.compat || []).some((k) => keys.has(k))).forEach(add);
      products.filter((p) => foundCats.has(p.category) && (p.compat || []).some((k) => keys.has(k))).forEach(add);
      why = `compatibles (${[...keys].join(" · ")})`;
    }
    if (watts) {
      products.filter((p) => /fuente/i.test(p.category || "") && psuWatts(p) >= watts).sort((a, b) => psuWatts(a) - psuWatts(b)).forEach(add);
      why ||= `fuentes recomendadas (${watts} W o más)`;
    }
    const l = q.toLowerCase();
    const fam = /\bi[3579]\b|\bcore\b|intel/.test(l) ? /intel/i : /ryzen|amd/.test(l) ? /amd|ryzen/i : null;
    if (fam) products.filter((p) => /procesador/i.test(p.category || "") && fam.test(p.name)).forEach(add);
    if (/rtx|gtx|nvidia|geforce|radeon|\brx\b|placa de video/.test(l)) products.filter((p) => /placa/i.test(p.category || "")).forEach(add);
    // Lo que suele ir junto (una fuente con una placa de video, un gabinete con una fuente…)
    const NEXT = { "Fuentes": ["Placas de video", "Gabinetes"], "Placas de video": ["Fuentes"], "Gabinetes": ["Fuentes", "Refrigeración"],
      "Procesadores": ["Motherboards", "Refrigeración"], "Motherboards": ["Procesadores", "Memorias RAM"], "Memorias RAM": ["Motherboards"] };
    foundCats.forEach((c) => (NEXT[c] || []).forEach((n) => products.filter((p) => p.category === n).forEach(add)));
    found.forEach((f) => products.filter((p) => p.category === f.category).forEach(add));   // de la misma categoría
    return { items: out.slice(0, 16), why };
  }
  function renderRelated(found) {
    const box = $("relatedRow"); if (!box) return;
    const { items, why } = relatedFor(query.trim(), found);
    box.hidden = !items.length;
    if (!items.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="rel-head"><h3>Productos relacionados</h3>${why ? `<span>${esc(why)}</span>` : ""}
        <div class="rel-nav"><button type="button" class="icon-btn" data-rel-step="-1" aria-label="Anteriores"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button type="button" class="icon-btn" data-rel-step="1" aria-label="Siguientes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 5l7 7-7 7"/></svg></button></div></div>
      <div class="rel-track" id="relTrack">${items.map((p, i) => cardHtml(p, i)).join("")}</div>`;
    observeReveals();
  }

  $("relatedRow")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rel-step]"); if (!b) return;
    const t = $("relTrack"); t.scrollBy({ left: Number(b.dataset.relStep) * t.clientWidth * 0.9, behavior: "smooth" });
  });
  function renderProducts() {
    if (!CATALOG) return;
    const q = query.toLowerCase();
    // Todos los filtros menos la categoría (sirve también para contar cuántos productos hay en cada categoría)
    const rest = products.filter(
      (p) => (!q || `${p.name} ${p.brand || ""} ${p.category || ""} ${(p.tags || []).join(" ")}`.toLowerCase().includes(q)) &&
        (!fp.brands.size || fp.brands.has(p.brand)) &&
        (!fp.tags.size || (p.tags || []).some((t) => fp.tags.has(t))) &&
        (fp.min == null || (p.price > 0 && p.price >= fp.min)) &&
        (fp.max == null || (p.price > 0 && p.price <= fp.max)) &&
        (!fp.stock || (tracksStock(p) && available(p) > 0)) &&
        (!fp.logo || brandMatches(p, fp.logo)) &&
        (!fp.ids || fp.ids.has(p.id))
    );
    const list = rest.filter((p) => filter === "Todos" || p.category === filter);
    // Número de productos de cada categoría en los filtros (según la búsqueda y los filtros activos)
    document.querySelectorAll("#filters .chip[data-cat]").forEach((chip) => {
      const c = chip.dataset.cat, n = c === "Todos" ? rest.length : rest.filter((p) => p.category === c).length;
      let badge = chip.querySelector(".chip-count");
      if (!badge) { badge = document.createElement("span"); badge.className = "chip-count"; chip.appendChild(badge); }
      badge.textContent = n;
      chip.classList.toggle("chip-empty", n === 0);
      chip.setAttribute("aria-label", `${c}: ${n} ${n === 1 ? "producto" : "productos"}`);
    });
    const byPrice = (p) => (p.price > 0 ? p.price : Infinity);   // "Consultar" siempre al final
    if (sortBy === "price-asc") list.sort((a, b) => byPrice(a) - byPrice(b));
    if (sortBy === "price-desc") list.sort((a, b) => (b.price || -1) - (a.price || -1));
    if (sortBy === "name-asc") list.sort((a, b) => a.name.localeCompare(b.name, "es"));
    if (sortBy === "name-desc") list.sort((a, b) => b.name.localeCompare(a.name, "es"));
    if (!sortBy && popular.length) {
      const rank = new Map(popular.map((id, i) => [id, i]));
      const top = list.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
      list.splice(0, list.length, ...top, ...list.filter((p) => !rank.has(p.id)));
    }
    // Si cambió la búsqueda, un filtro o el orden, se vuelve a mostrar desde los primeros
    const key = JSON.stringify([filter, q, sortBy, [...fp.brands], [...fp.tags], fp.min, fp.max, fp.stock, fp.logo && fp.logo.brand, fp.ids && [...fp.ids]]);
    if (key !== gridKey) { gridKey = key; rows = FIRST_ROWS; }
    // Solo la vista inicial del catálogo va de a poco: si buscan o filtran, se muestran todos los resultados
    const browsing = !q && filter === "Todos" && !fp.brands.size && !fp.tags.size && fp.min == null && fp.max == null && !fp.stock && !fp.logo && !fp.ids;
    const cols = gridCols(), shown = browsing && rows !== Infinity ? Math.max(rows, Math.ceil(MIN_SHOWN / cols)) * cols : list.length, rest_n = list.length - shown;
    $("productGrid").innerHTML = list.length
      ? list.slice(0, shown).map(cardHtml).join("") + (rest_n > 0 ? `${list.slice(shown, shown + cols).map((p, j) => cardHtml(p, j).replace(/^(\s*<\w+)/, '$1 inert aria-hidden="true" data-peek')).join("")}<div class="grid-more"><button type="button" class="btn btn-outline" id="allProducts">Ver todo <small>(${list.length})</small></button><span class="grid-more-arrows" aria-hidden="true"><svg viewBox="0 0 24 14"><path d="M3 2l9 9 9-9"/></svg><svg viewBox="0 0 24 14"><path d="M3 2l9 9 9-9"/></svg><svg viewBox="0 0 24 14"><path d="M3 2l9 9 9-9"/></svg></span></div>` : "")
      : fp.logo
        ? `<p class="empty-state">Todavía no tenemos productos ${esc(fp.logo.brand)} publicados.<br><a href="${esc(waLink(`Hola EXE! Busco productos ${fp.logo.brand}. ¿Qué tienen disponible?`))}" target="_blank" rel="noopener">Consultanos por WhatsApp</a> y te conseguimos lo que buscás.</p>`
        : query ? `<div class="sugg-head"><p class="empty-state">No encontramos «${esc(query)}» publicado${relatedFor(query.trim(), []).items.length ? ". Abajo te mostramos productos relacionados" : ", pero te lo podemos conseguir"}.</p>${askHtml(query)}</div>` : `<p class="empty-state">No encontramos productos con ese criterio.</p>`;
    renderRelated(list);
    observeReveals();
  }

  /* ---------- Ficha de producto: galería + especificaciones ---------- */
  // Se abre con #producto/<id> (se puede compartir el link). Esc, la X o el fondo la cierran.
  let pdProduct = null, pdIndex = 0, pdOpenedByClick = false;
  const pdImages = (p) => (p.images && p.images.length ? p.images : [p.image || sampleImg(p)]);
  function pdSetImage(i) {
    const imgs = pdImages(pdProduct);
    pdIndex = (i + imgs.length) % imgs.length;
    const main = $("pdMain");
    main.src = imgs[pdIndex];
    main.alt = `${pdProduct.name} — foto ${pdIndex + 1} de ${imgs.length}`;
    document.querySelectorAll(".pd-thumbs button").forEach((b, k) => b.setAttribute("aria-current", String(k === pdIndex)));
    const c = $("pdCounter"); if (c) c.textContent = `${pdIndex + 1} / ${imgs.length}`;
  }
  // Compatibles: otros productos de distinta categoría que comparten una clave de compatibilidad
  // (socket, tipo de memoria…), agrupados por categoría. Se cargan en el panel → producto → "Compatibilidad".
  function relatedHtml(p) {
    const keys = new Set(p.compat || []);
    if (!keys.size) return "";
    const rel = products.filter((x) => x.id !== p.id && x.category !== p.category && (x.compat || []).some((k) => keys.has(k)));
    if (!rel.length) return "";
    const groups = {};
    rel.forEach((x) => (groups[x.category || "Otros"] ||= []).push(x));
    return `<section class="pd-related" aria-label="Productos compatibles">
      <h3 class="pd-specs-title">Compatible con</h3>
      <p class="pd-related-note">${[...keys].map(esc).join(" · ")} — como referencia, confirmá con nosotros antes de comprar.</p>
      ${Object.entries(groups).map(([cat, list]) => `<div class="pd-rel-group"><h4>${esc(cat)}</h4><div class="pd-rel-list">${list.slice(0, 8).map((x) => `
        <a class="pd-rel" href="#producto/${encodeURIComponent(x.id)}" data-rel="${esc(x.id)}"><img src="${esc(mainImg(x))}" alt="" loading="lazy" data-fallback><span>${esc(x.name)}</span><b>${esc(priceLabel(x))}</b></a>`).join("")}</div></div>`).join("")}
    </section>`;
  }
  function openProduct(id) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    stat("product", { product_id: id });
    pdProduct = p;
    const imgs = pdImages(p), out = tracksStock(p) && p.stock <= 0;
    const waAsk = waLink(`Hola EXE! Quería consultar por: ${p.name}`);
    $("pd").innerHTML = `
      <button class="pd-close icon-btn" id="pdClose" aria-label="Cerrar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="pd-gallery">
        <div class="pd-stage">
          <img id="pdMain" src="${esc(imgs[0])}" alt="" data-fallback>
          ${shareActs(p.id, " sh-pulse")}
          ${imgs.length > 1 ? `
            <button class="pd-nav prev" data-pd-step="-1" aria-label="Foto anterior"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 5l-7 7 7 7"/></svg></button>
            <button class="pd-nav next" data-pd-step="1" aria-label="Foto siguiente"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 5l7 7-7 7"/></svg></button>
            <span class="pd-counter" id="pdCounter"></span>` : ""}
        </div>
        ${imgs.length > 1 ? `<div class="pd-thumbs">${imgs.map((src, k) => `<button data-pd-img="${k}" aria-label="Ver foto ${k + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
      </div>
      <div class="pd-info">
        ${p.brand ? `<button class="tag-brand" type="button" data-brand-tag="${esc(p.brand)}" title="Ver todos los productos ${esc(p.brand)}">Marca: ${esc(p.brand)}</button>` : ""}
        <h2 id="pdName">${esc(p.name)}</h2>
        <div class="price${p.price > 0 ? "" : " price-ask"}">${priceLabel(p)}</div>${usdNote(p)}
        ${p.price > 0 ? `<span class="price-note">Consultá el precio final actualizado</span>` : ""}
        ${outletInfo(p)}
        ${(p.tags || []).length ? `<div class="p-tags">${p.tags.map((t) => `<button type="button" class="p-tag" data-tag="${esc(t)}" data-close-pd>${esc(t)}</button>`).join("")}</div>` : ""}
        <div class="pd-admin" id="pdAdmin" hidden></div>
        ${igpuNote(p)}
        ${stockBadge(p)}
        ${p.variants ? `<label class="field">Variante<select id="pdVariant">${p.variants.map((v) => `<option>${esc(v)}</option>`).join("")}</select></label>` : ""}
        <div class="pd-actions">
          ${out || blocked(p) ? "" : `<div class="pd-qty-row"><label for="pdQty">Cantidad</label>
            <div class="qty-stepper">
              <button type="button" data-pd-qty="-1" aria-label="Restar una unidad">−</button>
              <input id="pdQty" type="number" inputmode="numeric" min="1" max="${Math.min(99, available(p))}" value="1" aria-label="Cantidad de unidades">
              <button type="button" data-pd-qty="1" aria-label="Sumar una unidad">+</button>
            </div></div>`}
          ${addBtn(p, "data-pd-add")}
          <a class="btn btn-outline" href="${esc(waAsk)}" target="_blank" rel="noopener">Consultar por WhatsApp</a>
        </div>
        ${caseOnly(p) ? `<p class="pd-note">⚠️ Se vende solo el gabinete: ${CASE_NOTE}.</p>` : ""}
        ${p.description ? `<div class="pd-desc">${esc(p.description)}</div>` : ""}
        <p class="pd-illus">Las imágenes presentadas son puramente ilustrativas.</p>
        <h3 class="pd-specs-title">Especificaciones</h3>
        ${p.specs && p.specs.length
          ? p.specs.map((s, k) => `<details class="pd-spec"${k === 0 ? " open" : ""}><summary>${esc(s.title)}</summary>
              <table>${s.rows.map(([key, val]) => `<tr><th>${esc(key)}</th><td>${esc(val)}</td></tr>`).join("")}</table></details>`).join("")
          : `<p class="pd-nospecs">La ficha técnica de este producto está en revisión. Consultanos por WhatsApp y te pasamos todos los datos.</p>`}
        ${relatedHtml(p)}
      </div>`;
    pdSetImage(0); pdSetQty(1); adminSources(p.id);
    $("pdOverlay").hidden = false;
    requestAnimationFrame(() => $("pdOverlay").classList.add("show"));
    document.body.classList.add("no-scroll");
    $("pdClose").focus();
  }
  function closeProduct(fromHash) {
    if ($("pdOverlay").hidden) return;
    $("pdOverlay").classList.remove("show");
    document.body.classList.remove("no-scroll");
    setTimeout(() => { $("pdOverlay").hidden = true; }, 250);
    pdProduct = null;
    if (!fromHash) {
      if (pdOpenedByClick) history.back();
      else history.replaceState(null, "", location.pathname + location.search + "#productos");
    }
    pdOpenedByClick = false;
  }
  function routeProduct() {
    const m = location.hash.match(/^#producto\/(.+)$/);
    if (m) openProduct(decodeURIComponent(m[1])); else closeProduct(true);
  }
  window.addEventListener("hashchange", routeProduct);
  // Links desde otras páginas (ej. la 404): #buscar/<texto> filtra el catálogo y #carrito abre el pedido.
  function routeSearch() {
    const m = location.hash.match(/^#buscar\/(.*)$/);
    if (m && !CATALOG) { location.replace("productos.html" + location.hash); return; }
    if (m) {
      query = decodeURIComponent(m[1]).trim(); $("search").value = query; renderProducts();
      history.replaceState(null, "", location.pathname + location.search + "#productos");
      $("productos").scrollIntoView();
    } else if (location.hash === "#carrito") {
      history.replaceState(null, "", location.pathname + location.search);
      $("cartOpen").click();
    }
  }
  window.addEventListener("hashchange", routeSearch);

  /* ---------- Solo administradores: precio de referencia y link de compra ----------
     Los links NO están en products.json (es público): viven en Supabase (tabla product_sources, RLS products.write).
     Supabase solo se carga si hay una sesión iniciada en este navegador. */
  let adminApi = null, userApi = null;   // userApi: cliente de Supabase si hay sesión (códigos de descuento)
  const hasSession = (() => { try { return Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k)); } catch { return false; } })();
  const loadScript = (src) => new Promise((ok, fail) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
  const adminReady = hasSession && cfg.supabaseUrl
    ? loadScript("assets/vendor/supabase-js-2.117.2.min.js")
        .then(() => loadScript("assets/js/backend.js"))
        .then(async () => {
          const be = window.EXE_BACKEND; if (!be) return;
          if (await be.user().catch(() => null)) userApi = be.sb;
          const perms = await be.permissions();
          if (perms.has("products.write")) adminApi = be.sb;
        }).catch(() => {})
    : Promise.resolve();
  /* ---------- Analítica propia (anónima) ----------
     Un número al azar por navegador (no se relaciona con la cuenta), tipo de dispositivo, sistema, navegador y de qué
     link vino (primera visita o ?origen=...). Sin IP, nombre ni GPS. Se envía a la base con la función track().
     No se cuenta al equipo de EXE (con acceso al panel) ni las vistas previas del editor. */
  // ¿Es del equipo de EXE (acceso al panel)? Se resuelve antes de mandar cualquier evento.
  const staffReady = adminReady.then(async () => { try { const be = window.EXE_BACKEND; return !!(be && (await be.permissions()).has("dashboard.access")); } catch (e) { return false; } });
  const stat = (() => {
    const q = [], rnd = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    const store = (k, v) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch (e) { return v || null; } };
    const visitor = (store("exe-v") || store("exe-v", rnd())).replace(/[^a-z0-9]/g, "").slice(0, 32);
    const ua = navigator.userAgent || "";
    const device = /iPad|Tablet|(Android(?!.*Mobile))/i.test(ua) || (/Mac/.test(navigator.platform || "") && navigator.maxTouchPoints > 1) ? "tablet" : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "desktop";
    const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(navigator.platform || "") && navigator.maxTouchPoints > 1) ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Otro";
    const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Otro";
    // De dónde llegó: ?origen=xxx (links con etiqueta) o el sitio anterior. Se guarda el primero (primera visita).
    const params = new URLSearchParams(location.search);
    const camp = (params.get("origen") || params.get("utm_campaign") || params.get("utm_source") || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 60);
    let ref = ""; try { ref = document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) {}
    const srcOf = (h) => !h || h === location.hostname ? "" : /instagram/.test(h) ? "Instagram" : /facebook|fb\.com|messenger/.test(h) ? "Facebook" : /google\./.test(h) ? "Google"
      : /whatsapp|wa\.me/.test(h) ? "WhatsApp" : /mercadoli(bre|vre)/.test(h) ? "Mercado Libre" : /tiktok/.test(h) ? "TikTok" : /youtube|youtu\.be/.test(h) ? "YouTube" : /(^|\.)(x|twitter|t)\.(com|co)$/.test(h) ? "X / Twitter" : "Otro sitio";
    // Etiquetas como "historia-ig", "fb-promo", "wa-estado", "ml-perfil": se reconoce la red por la palabra
    const has = (re) => new RegExp(`(^|[-_])(${re})([-_]|$)`).test(camp);
    const fromCamp = has("ig|insta|instagram") ? "Instagram" : has("fb|face|facebook") ? "Facebook" : has("wa|whats|whatsapp") ? "WhatsApp"
      : has("ml|mercado|mercadolibre") ? "Mercado Libre" : has("tt|tiktok") ? "TikTok" : has("yt|youtube") ? "YouTube" : has("google|gads") ? "Google" : camp ? "Link con etiqueta" : "";
    const src = fromCamp || srcOf(ref);
    const first = store("exe-src") || (src ? store("exe-src", src) : null);
    if (camp) store("exe-camp", camp);
    const off = window.parent !== window || !cfg.supabaseUrl || !visitor || /[?&]demo=1/.test(location.search);
    // Ubicación aproximada (provincia y ciudad), la calcula Cloudflare en exe.com.ar/__geo. No se guarda la IP.
    const geoReady = off || !/(^|\.)exe\.com\.ar$/.test(location.hostname) ? Promise.resolve({}) : (() => {
      try { const c = sessionStorage.getItem("exe-geo"); if (c) return Promise.resolve(JSON.parse(c)); } catch (e) { /* nada */ }
      return fetch("/__geo", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((g) => {
        const o = { geo_country: g.country || null, geo_region: g.region || null, geo_city: g.city || null };
        try { sessionStorage.setItem("exe-geo", JSON.stringify(o)); } catch (e) { /* nada */ }
        return o;
      }).catch(() => ({}));
    })();
    let timer;
    function flush() {
      timer = null; if (!q.length || off) return;
      const batch = q.splice(0, 20);
      Promise.all([staffReady, geoReady]).then(([staff, geo]) => {
        batch.forEach((ev) => Object.assign(ev, geo));
        if (staff || adminApi) return;   // el equipo de EXE no suma visitas
        fetch(`${cfg.supabaseUrl}/rest/v1/rpc/track`, { method: "POST", keepalive: true,
          headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}` },
          body: JSON.stringify({ p_events: batch }) }).catch(() => {});
      });
    }
    function track(type, extra = {}) {
      ga(type, extra);
      if (off) return;
      q.push({ visitor, type, device, os, browser, source: src || first || null, campaign: camp || store("exe-camp") || null, ...extra });
      if (!timer) timer = setTimeout(flush, 1500);
    }
    addEventListener("pagehide", flush);
    return track;
  })();
  stat("view");

  /* ---------- Google Analytics 4 (opcional) con aviso de cookies ----------
     Se activa poniendo el ID en config.js (ga4Id). Solo carga si la persona toca "Aceptar"; si rechaza,
     no se carga nada de Google (la analítica propia, anónima, sigue igual). El equipo de EXE no se mide. */
  function ga(type, extra) {
    if (!window.gtag || !gaOn) return;
    const p = extra.product_id && products.find((x) => x.id === extra.product_id);
    const item = p ? { items: [{ item_id: p.id, item_name: p.name, item_brand: p.brand || undefined, item_category: p.category || undefined, price: Number(p.price) || undefined }], currency: "ARS", value: Number(p.price) || undefined } : {};
    const ev = { product: ["view_item", item], add: ["add_to_cart", item], cart: ["view_cart", {}], wa: ["generate_lead", { currency: "ARS", value: Number(extra.amount) || undefined }], search: ["search", { search_term: extra.query }] }[type];
    if (ev) window.gtag("event", ev[0], ev[1]);
  }
  let gaOn = false;
  (function cookies() {
    const id = /^G-[A-Z0-9]{4,20}$/.test(cfg.ga4Id || "") ? cfg.ga4Id : "";
    if (!id || window.parent !== window) return;
    const KEY = "exe-cookies", get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
    const set = (v) => { try { localStorage.setItem(KEY, v); } catch (e) {} };
    const load = () => staffReady.then((staff) => {
      if (staff || adminApi || gaOn) return;
      gaOn = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", id, { anonymize_ip: true });
      const sc = document.createElement("script"); sc.async = true; sc.src = `https://www.googletagmanager.com/gtag/js?id=${id}`; document.head.appendChild(sc);
    });
    const banner = () => {
      if ($("cookieBar")) return;
      const el = document.createElement("div");
      el.id = "cookieBar"; el.className = "cookie-bar"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Aviso de cookies");
      el.innerHTML = `<p>Usamos cookies de Google Analytics para saber cómo se usa la tienda y mejorarla. No guardan tu nombre ni datos de contacto. ¿Las aceptás?</p>
        <div class="cookie-acts"><button type="button" class="btn btn-outline" data-ck="no">Rechazar</button><button type="button" class="btn btn-primary" data-ck="si">Aceptar</button></div>`;
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-ck]"); if (!b) return;
        const was = get(); set(b.dataset.ck); el.remove();
        if (b.dataset.ck === "si") load();
        else if (was === "si") location.reload();   // si antes había aceptado, recargar para que Google deje de medir
      });
      document.body.appendChild(el);
    };
    const prefs = $("cookiePrefs"); if (prefs) { prefs.hidden = false; prefs.onclick = banner; }
    const v = get();
    if (v === "si") load();
    else if (v !== "no") staffReady.then((staff) => { if (!staff && !adminApi) setTimeout(banner, 1200); });
  })();


  async function adminSources(id) {
    await adminReady;
    const cur = (v, c) => (c === "USD" ? "US$ " + Number(v).toLocaleString("es-AR") : money(v));
    const box = $("pdAdmin"); if (!box || !adminApi) return;
    const { data } = await adminApi.from("product_sources").select("store,url,ref_price,currency,ship_cost,ship_currency,margin,sale_price,delivery_note,checked_at").eq("product_id", id).order("ref_price");
    if (!data || !data.length) { box.innerHTML = `<b>Solo admins</b> · Sin precio de referencia cargado todavía.`; box.hidden = false; return; }
    box.innerHTML = `<b>Solo admins · precio de referencia</b>` + data.map((d) =>
      `<div class="pd-admin-row">${d.url ? `<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.store)}</a>` : `<b>${esc(d.store)}</b>`}
        <span>Compra ${cur(d.ref_price, d.currency)}${d.ship_cost == null ? " · envío a consultar" : Number(d.ship_cost) === 0 ? " · envío gratis" : ` + envío ${cur(d.ship_cost, d.ship_currency)}`}${d.sale_price ? ` → venta ${money(d.sale_price)} (+${Math.round(d.margin * 100)} %)` : ""}</span>
        <small>${d.delivery_note ? esc(d.delivery_note) + " · " : ""}revisado ${new Date(d.checked_at).toLocaleDateString("es-AR")}</small></div>`).join("");
    box.hidden = false;
  }

  // Cantidad en la ficha: entre 1 y el stock disponible (máx. 99)
  const pdQty = () => { const i = $("pdQty"); return i ? Math.max(1, parseInt(i.value, 10) || 1) : 1; };
  function pdSetQty(n) {
    const i = $("pdQty"); if (!i) return;
    const max = Number(i.max) || 99;
    i.value = Math.min(max, Math.max(1, Math.round(n) || 1));
    i.previousElementSibling.disabled = i.value <= 1;
    i.nextElementSibling.disabled = i.value >= max;
  }
  $("pdOverlay").addEventListener("change", (e) => { if (e.target.id === "pdQty") pdSetQty(pdQty()); });
  $("pdOverlay").addEventListener("click", (e) => {
    if (e.target === $("pdOverlay") || e.target.closest("#pdClose")) return closeProduct();
    const rel = e.target.closest("[data-rel]");
    if (rel) { e.preventDefault(); history.replaceState(null, "", "#producto/" + encodeURIComponent(rel.dataset.rel)); openProduct(rel.dataset.rel); $("pd").scrollTop = $("pdOverlay").scrollTop = 0; return; }
    const step = e.target.closest("[data-pd-step]"); if (step) return pdSetImage(pdIndex + Number(step.dataset.pdStep));
    const th = e.target.closest("[data-pd-img]"); if (th) return pdSetImage(Number(th.dataset.pdImg));
    const q = e.target.closest("[data-pd-qty]"); if (q) return pdSetQty(pdQty() + Number(q.dataset.pdQty));
    const addBtn = e.target.closest("[data-pd-add]");
    if (addBtn) { add(addBtn.dataset.pdAdd, $("pdVariant") ? $("pdVariant").value : null, pdQty()); pdSetQty(1); renderProducts(); }
  });
  document.addEventListener("keydown", (e) => {
    if ($("pdOverlay").hidden) return;
    if (e.key === "Escape") closeProduct();
    else if (e.key === "ArrowRight") pdSetImage(pdIndex + 1);
    else if (e.key === "ArrowLeft") pdSetImage(pdIndex - 1);
  });
  // Táctil en la ficha: la foto sigue al dedo; al soltar entra la siguiente/anterior desde el costado.
  // Con una sola foto el arrastre tiene resistencia y rebota (indica que no hay más).
  let pdDrag = null;
  $("pdOverlay").addEventListener("touchstart", (e) => {
    if (!e.target.closest(".pd-stage") || e.touches.length > 1) return;
    pdDrag = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, axis: null };
  }, { passive: true });
  $("pdOverlay").addEventListener("touchmove", (e) => {
    if (!pdDrag) return;
    const dx = e.touches[0].clientX - pdDrag.x, dy = e.touches[0].clientY - pdDrag.y;
    if (!pdDrag.axis) { if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; pdDrag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; }
    if (pdDrag.axis !== "x") return;
    const single = pdImages(pdProduct).length < 2;
    pdDrag.dx = single ? dx * 0.25 : dx;
    const img = $("pdMain"); img.style.transition = "none"; img.style.transform = `translateX(${pdDrag.dx}px)`;
  }, { passive: true });
  const pdEnd = () => {
    if (!pdDrag) return;
    const { dx, t } = pdDrag, img = $("pdMain"), w = img.clientWidth, speed = Math.abs(dx) / Math.max(1, Date.now() - t);
    pdDrag = null;
    const change = pdImages(pdProduct).length > 1 && (Math.abs(dx) > w * 0.2 || (speed > 0.4 && Math.abs(dx) > 20));
    img.style.transition = "transform .22s ease, opacity .22s ease";
    if (!change) { img.style.transform = ""; return; }   // vuelve a su lugar (rebote)
    const dir = dx < 0 ? 1 : -1;
    img.style.transform = `translateX(${-dir * w}px)`; img.style.opacity = "0";
    setTimeout(() => {
      pdSetImage(pdIndex + dir);
      img.style.transition = "none"; img.style.transform = `translateX(${dir * w * 0.4}px)`;
      void img.offsetWidth;
      img.style.transition = "transform .22s ease, opacity .22s ease"; img.style.transform = ""; img.style.opacity = "";
    }, 180);
  };
  $("pdOverlay").addEventListener("touchend", pdEnd);
  $("pdOverlay").addEventListener("touchcancel", pdEnd);
  // Miniaturas: sombra en el borde que tiene más fotos para deslizar
  const pdThumbsFade = (el) => { el.classList.toggle("fade-l", el.scrollLeft > 2); el.classList.toggle("fade-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 2); };
  $("pdOverlay").addEventListener("scroll", (e) => { if (e.target.classList && e.target.classList.contains("pd-thumbs")) pdThumbsFade(e.target); }, true);
  new MutationObserver(() => { const t = document.querySelector(".pd-thumbs"); if (t) pdThumbsFade(t); }).observe($("pd"), { childList: true });
  // Marcas: tocar la cinta la pausa (como el hover en PC) para poder ver o tocar un logo
  const logoStrip = document.querySelector(".logos");
  if (logoStrip) {
    let resume;
    logoStrip.addEventListener("touchstart", () => { clearTimeout(resume); logoStrip.classList.add("paused"); }, { passive: true });
    logoStrip.addEventListener("touchend", () => { resume = setTimeout(() => logoStrip.classList.remove("paused"), 1500); });
  }
  document.addEventListener("click", (e) => { if (e.target.closest('a[href^="#producto/"]')) pdOpenedByClick = true; }, true);

  /* ---------- Carrito ---------- */
  function add(id, variant, qty = 1) {
    stat("add", { product_id: id });
    const p = products.find((x) => x.id === id);
    if (!p) return;
    if (available(p) <= 0) return toast("No hay más stock disponible de este producto");
    const n = Math.min(qty, available(p));
    const line = cart.find((l) => l.id === id && l.variant === variant);
    if (line) line.qty += n;
    else cart.push({ id, variant, qty: n });
    if (n < qty) { save(); renderCart(); return toast(`Solo había ${n} disponible${n > 1 ? "s" : ""}: se agregó${n > 1 ? "ron" : ""} al carrito`); }
    save(); renderCart();
    const badge = $("cartCount");
    badge.classList.remove("bump"); void badge.offsetWidth; badge.classList.add("bump");
    toast(n > 1 ? `${n} unidades agregadas al carrito` : "Agregado al carrito");
  }

  function renderCart() {
    // Descarta líneas de productos que ya no existen y recorta cantidades que superen el stock actual.
    cart = cart.filter((l) => products.some((p) => p.id === l.id));
    const lines = cart.map((l) => ({ ...l, product: products.find((p) => p.id === l.id) }));
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const total = lines.reduce((n, l) => n + l.qty * (l.product.price || 0), 0);
    const hasConsult = lines.some((l) => !(l.product.price > 0));
    $("cartCount").textContent = count;
    // Con productos en dólares, el total se estima en pesos con el dólar del día
    const anyUsd = lines.some((l) => l.product.priceUsd);
    $("cartTotal").textContent = total ? (anyUsd ? "≈ " : "") + money(total) + (hasConsult ? " + a consultar" : "") : hasConsult ? "A consultar" : money(0);
    promoShow(total, anyUsd, hasConsult);
    if (promo.code && promo.sig !== cartSig()) promoRecheck();
    $("sendWa").disabled = count === 0;
    // Pago online: solo con la integración prendida, productos con precio y en stock, y sin código de descuento
    // (los códigos se usan pidiendo por WhatsApp). Si no se cumple, el botón no aparece y todo queda como siempre.
    $("payMp").hidden = !(INTEG.mercadopago && count > 0 && !promo.res
      && lines.every((l) => l.product.price > 0 && !l.product.noStock && !l.product.askStock));
    // Vista previa de lo que se comparte (fotos + cantidad + total) y botones de compartir solo con productos
    $("cartShareBox").hidden = $("cartActs").hidden = count === 0;
    if (count) {
      $("cartPrevImgs").innerHTML = lines.slice(0, 4).map((l) => `<img src="${esc(mainImg(l.product))}" alt="" data-fallback>`).join("");
      $("cartPrevTitle").textContent = `Tu presupuesto · ${count} producto${count === 1 ? "" : "s"}`;
      $("cartPrevSub").textContent = `${total ? "Total " + (anyUsd ? "≈ " : "") + money(total) + (hasConsult ? " + a consultar" : "") : "Precio a consultar"} · exe.com.ar`;
    }
    $("cartItems").innerHTML = lines.length
      ? lines.map((l, i) => `
        <li>
          <img src="${esc(mainImg(l.product))}" alt="" data-fallback>
          <div class="info">${esc(l.product.name)}
            <small>${l.variant ? esc(l.variant) + " · " : ""}${priceLabel(l.product)}${l.product.noStock ? " · a pedido" : l.product.askStock ? " · stock a consultar" : ""}${caseOnly(l.product) ? ` · ${CASE_NOTE}` : ""}</small>
          </div>
          <div class="qty">
            <button data-dec="${i}" aria-label="Restar">−</button>
            <span>${l.qty}</span>
            <button data-inc="${i}" aria-label="Sumar" ${available(l.product) <= 0 ? "disabled" : ""}>+</button>
          </div>
        </li>`).join("")
      : `<li class="cart-empty">Tu carrito está vacío</li>`;
    return { lines, total, hasConsult };
  }

  // ---------- Envío (Envia.com) ----------
  let shipping = null; // { carrier, service, label, cp, cost, sig }
  let shipOptions = [];
  let shipOn = false;   // se prende solo si la integración "envios" está activa en el panel
  integReady.then(() => { shipOn = INTEG.envios; $("ship").hidden = !shipOn; renderCart(); });
  async function shipApi(payload) {
    const r = await fetch(`${cfg.supabaseUrl}/functions/v1/envios`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}` },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Error al cotizar");
    return data;
  }
  function renderShip() {
    $("shipOpts").innerHTML = shipOptions.length
      ? shipOptions.map((o, i) => `<label><input type="radio" name="ship" value="${i}"> ${esc(o.carrier)} · ${esc(o.descripcion)}${o.dias ? ` <small>(${esc(o.dias)})</small>` : ""} <b>${money(o.precio)}</b></label>`).join("")
      : `<small>No hay tarifas para ese código postal. Te cotizamos por WhatsApp.</small>`;
  }
  {
    $("shipQuote").onclick = async () => {
      const cp = $("shipCp").value.trim();
      if (!/^\d{4}$/.test(cp)) return toast("Ingresá un código postal de 4 dígitos");
      if (!cart.length) return toast("Agregá productos al carrito");
      $("shipQuote").disabled = true; shipping = null;
      $("shipOpts").innerHTML = "<small>Cotizando…</small>";
      try { shipOptions = (await shipApi({ action: "quote", cp, items: cart.map((l) => ({ id: l.id, qty: l.qty })) })).options || []; renderShip(); }
      catch (e) { $("shipOpts").innerHTML = `<small>${esc(e.message)}</small>`; }
      finally { $("shipQuote").disabled = false; }
    };
    $("shipOpts").onchange = (e) => {
      const o = shipOptions[Number(e.target.value)];
      shipping = { carrier: o.carrier, service: o.service, label: `${o.carrier} · ${o.descripcion}`, cp: $("shipCp").value.trim(), cost: o.precio, sig: cartSig() };
    };
  }

  const cartSig = () => cart.map((l) => `${l.id}:${l.variant || ""}:${l.qty}`).join("|");

  /* ---------- Códigos de descuento ----------
     Solo con cuenta. La base calcula el descuento con los precios reales (promo_check) y, al enviar el pedido,
     registra el uso y devuelve un número de verificación que va en el mensaje de WhatsApp (promo_redeem). */
  const promoItems = () => cart.map((l) => ({ id: l.id, qty: l.qty }));
  const promoMsg = (t, kind) => { const m = $("promoMsg"); m.hidden = !t; m.className = `promo-msg ${kind || ""}`; m.innerHTML = t || ""; };
  function promoOpen(open = true) { $("promoRow").hidden = !open; $("promoToggle").setAttribute("aria-expanded", String(open)); if (open) $("promoCode").focus(); }
  function promoShow(total, anyUsd, hasConsult) {
    const r = promo.res, on = !!(r && r.ok && cart.length);
    $("promoLine").hidden = !on; $("promoToggle").hidden = on; $("cartTotalLbl").textContent = on ? "Total con descuento" : "Total estimado";
    if (!on) return;
    $("promoLbl").textContent = `Código ${r.code} (${r.label})`;
    $("promoAmt").textContent = "−" + money(r.discount);
    $("cartTotal").textContent = (anyUsd ? "≈ " : "") + money(Math.max(0, total - r.discount)) + (hasConsult ? " + a consultar" : "");
  }
  async function promoApi(fn, code) {
    await adminReady;
    if (!userApi) throw new Error("login");
    const { data, error } = await userApi.rpc(fn, { p_code: code, p_items: promoItems() });
    if (error) throw new Error(error.message);
    return data;
  }
  async function promoApply(code) {
    code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code) return promoMsg("Escribí el código.", "err");
    if (!cart.length) return promoMsg("Agregá productos al carrito para usar el código.", "err");
    $("promoApply").disabled = true; promoMsg("Verificando…");
    try {
      const r = await promoApi("promo_check", code);
      if (!r.ok) { promo = { code: "", res: null, sig: "" }; promoMsg(esc(r.error), "err"); }
      else { promo = { code, res: r, sig: cartSig() }; promoMsg(`✓ Código aplicado: ${esc(r.label)}`, "ok"); promoOpen(false); }
    } catch (e) {
      promoMsg(e.message === "login" || /cuenta/.test(e.message) ? `Para usar un código tenés que <a href="cuenta.html">ingresar a tu cuenta</a> (o crear una, es gratis).` : esc(e.message), "err");
    }
    $("promoApply").disabled = false;
    renderCart();
  }
  let promoTimer;
  function promoRecheck() {   // el carrito cambió: el descuento se vuelve a calcular en la base
    promo.sig = cartSig(); clearTimeout(promoTimer);
    if (!cart.length) return;
    promoTimer = setTimeout(async () => {
      try { const r = await promoApi("promo_check", promo.code); promo.res = r.ok ? r : null; if (!r.ok) { promoMsg(esc(r.error), "err"); promo.code = ""; } }
      catch (e) { promo.res = null; promo.code = ""; }
      renderCart();
    }, 400);
  }
  function promoRemove() { promo = { code: "", res: null, sig: "" }; promoMsg(""); renderCart(); }
  // Link con código (ej. exe.com.ar/?codigo=ABC123): queda escrito en el carrito para aplicarlo
  try {
    const qc = new URLSearchParams(location.search).get("codigo");
    if (qc) { localStorage.setItem("exe-codigo", qc.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20)); }
    const saved = localStorage.getItem("exe-codigo");
    if (saved) { $("promoCode").value = saved; promoOpen(false); $("promoRow").hidden = false; }
  } catch (e) {}

  function buildMessage() {
    const { lines, total, hasConsult } = renderCart();
    // Si el carrito cambió después de cotizar, la tarifa ya no vale.
    if (shipping && shipping.sig !== cartSig()) { shipping = null; $("shipOpts").innerHTML = "<small>El carrito cambió: volvé a calcular el envío.</small>"; }
    const name = $("customerName").value.trim();
    const note = $("customerNote").value.trim();
    const rows = lines.map((l) => {
      const sub = l.product.price > 0 ? priceOf(l.product, l.qty) : "a consultar";
      const tag = l.product.noStock ? " (a pedido)" : l.product.askStock ? " (consultar stock)" : "";
      const empty = caseOnly(l.product) ? ` (${CASE_NOTE})` : "";
      return `• ${l.qty} x ${l.product.name}${l.variant ? ` (${l.variant})` : ""}${tag}${empty} — ${sub}`;
    });
    return [
      `Hola EXE! ${name ? `Soy ${name}. ` : ""}Quiero hacer este pedido:`,
      "",
      ...rows,
      "",
      total ? `${promo.res ? "Subtotal" : "*Total estimado"}: ${money(total)}${promo.res ? "" : "*"}${lines.some((l) => l.product.priceUsd) ? " (en pesos, con el dólar del día)" : ""}${hasConsult ? " (+ productos a consultar)" : ""}` : "*Precio a consultar*",
      promo.res ? `Código de descuento ${promo.res.code} (${promo.res.label}): −${money(promo.res.discount)}` : "",
      promo.res ? `*Total con descuento: ${money(Math.max(0, total - promo.res.discount))}*${hasConsult ? " (+ productos a consultar)" : ""}` : "",
      promo.res && promo.res.check ? `Verificación del código: #${promo.res.check}` : "",
      $("customerProv").value ? `Provincia: ${$("customerProv").value}` : "",
      shipping ? `Envío ${shipping.label} (CP ${shipping.cp}): ${money(shipping.cost)} — cotización estimada` : "",
      note ? `\nNota: ${note}` : "",
      ...outletAckLines(lines),
    ].filter((x, i, all) => x !== "" || all[i - 1] !== "").join("\n").trim();   // sin líneas vacías repetidas
  }

  function toggleCart(open) {
    $("cart").classList.toggle("open", open);
    if (open && cart.length) stat("cart");
    if (open && cart.length) pulse($("cartActs"));
    $("cart").setAttribute("aria-hidden", String(!open));
    $("overlay").classList.toggle("show", open);
  }

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  /* ---------- Compartir (producto y presupuesto) ----------
     Si el dispositivo tiene menú nativo de compartir (Android, iPhone/iPad, Mac, Windows con Chrome/Edge) se usa ese:
     muestra las apps que la persona tiene instaladas. Si no (ej. Linux o Firefox de escritorio), se abre un menú propio. */
  const siteBase = () => location.origin + location.pathname.replace(/[^/]*$/, "");
  function sharePlatform() {
    const ua = navigator.userAgent || "", pf = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    if (/iPhone|iPad|iPod/.test(ua) || (/Mac/.test(pf) && navigator.maxTouchPoints > 1)) return "ios";
    if (/Mac/.test(pf)) return "mac";
    if (/Android/.test(ua)) return "android";
    if (/Win/.test(pf)) return "windows";
    return "linux";
  }
  const PLATFORM = sharePlatform();
  document.documentElement.dataset.platform = PLATFORM;
  // Ícono de compartir de cada sistema: Apple (caja con flecha arriba), Windows (caja con flecha curva), Android/Linux (3 nodos)
  const SHARE_ICON = `<svg class="share-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${
    PLATFORM === "ios" || PLATFORM === "mac" ? '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/>'
    : PLATFORM === "windows" ? '<path d="M14 5l5 4-5 4"/><path d="M19 9h-6a6 6 0 0 0-6 6v1"/><path d="M4 11v9h14v-3"/>'
    : '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>'}</svg>`;

  const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';
  const CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  // Botones redondos "Copiar link" y "Compartir" (sobre la foto del producto y arriba del carrito).
  // Sombra marcada + se levantan al pasar el mouse + se hunden al tocar; extra " sh-pulse" = laten 2 veces al aparecer.
  function shareActs(id, extra = "") {
    const n = esc(products.find((x) => x.id === id)?.name || "este producto");
    return `<div class="sh-acts${extra}"><button type="button" class="sh-btn" data-copy-product="${esc(id)}" aria-label="Copiar link de ${n}"><span class="sh-tip">Copiar link</span>${COPY_ICON}</button>`
      + `<button type="button" class="sh-btn" data-share-product="${esc(id)}" aria-label="Compartir ${n}"><span class="sh-tip">Compartir</span>${SHARE_ICON}</button></div>`;
  }
  // Copia solo el link y lo confirma: el botón se pone verde con ✓ y aparece "Link copiado".
  async function copyLink(url, btn) {
    try { await navigator.clipboard.writeText(url); }
    catch (e) { return shareMenu({ title: "Copiar link", text: "", url }); }   // sin permiso de portapapeles: se muestra el link para copiarlo
    toast("✓ Link copiado");
    flashOk(btn);
  }
  // Confirmación en el botón: verde con ✓ por un momento (copiar y compartir)
  function flashOk(btn) {
    if (!btn || btn.classList.contains("ok")) return;
    const old = btn.innerHTML;
    btn.classList.add("ok"); btn.querySelector("svg").outerHTML = CHECK_ICON;
    setTimeout(() => { btn.classList.remove("ok"); btn.innerHTML = old; }, 1400);
  }
  // Link con vista previa propia (foto y nombre del producto en Facebook/WhatsApp): /p/<id>/ redirige a la ficha
  const productUrl = (id) => `${siteBase()}p/${encodeURIComponent(id)}/`;
  const budgetUrl = () => `${siteBase()}#presupuesto/${cart.map((l) => [l.id, l.qty, l.variant || ""].map(encodeURIComponent).join("~")).join(".")}`;
  // Vuelve a disparar el latido (ej. cada vez que se abre el carrito)
  function pulse(el) { if (!el) return; el.classList.remove("sh-pulse"); void el.offsetWidth; el.classList.add("sh-pulse"); }

  function shareMenu(data, btn) {
    let dlg = $("shareDlg");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "shareDlg"; dlg.className = "share-dlg";
      document.body.appendChild(dlg);
      dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-share-close]")) dlg.close(); });
    }
    const t = encodeURIComponent(data.text), u = encodeURIComponent(data.url), both = encodeURIComponent(`${data.text}\n${data.url}`);
    const opts = [
      ["WhatsApp", `https://wa.me/?text=${both}`, "#25d366"],
      ["Telegram", `https://t.me/share/url?url=${u}&text=${t}`, "#229ed9"],
      ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${u}`, "#1877f2"],
      ["X", `https://x.com/intent/post?text=${t}&url=${u}`, "#111"],
      ["Email", `mailto:?subject=${encodeURIComponent(data.title)}&body=${both}`, "#6b7280"],
    ];
    dlg.innerHTML = `<div class="share-box" role="document">
        <div class="share-head"><b>${esc(data.title)}</b><button type="button" class="icon-btn" data-share-close aria-label="Cerrar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="share-grid">${opts.map(([n, href, c]) => `<a href="${esc(href)}" target="_blank" rel="noopener" style="--c:${c}"><span>${esc(n[0])}</span>${esc(n)}</a>`).join("")}
          <button type="button" data-copy style="--c:#0084d6"><span>⧉</span>Copiar</button></div>
        <input class="share-url" readonly value="${esc(data.url)}" aria-label="Link para compartir">
      </div>`;
    // Al elegir una app del menú, el botón que lo abrió confirma con ✓
    dlg.querySelectorAll(".share-grid a").forEach((a) => a.addEventListener("click", () => { flashOk(btn); dlg.close(); }));
    dlg.querySelector("[data-copy]").onclick = async () => {
      const txt = `${data.text}\n${data.url}`;
      try { await navigator.clipboard.writeText(txt); toast("Copiado: pegalo donde quieras"); flashOk(btn); }
      catch (e) { const i = dlg.querySelector(".share-url"); i.select(); document.execCommand && document.execCommand("copy"); toast("Link seleccionado para copiar"); }
    };
    dlg.showModal();
  }
  async function share(data, btn) {
    if (navigator.share) {
      try { await navigator.share({ title: data.title, text: data.text, url: data.url }); flashOk(btn); toast("✓ Compartido"); return; }
      catch (e) { if (e && e.name === "AbortError") return; }   // la persona canceló: no hacer nada
    }
    shareMenu(data, btn);
  }
  function shareProduct(id, btn) {
    const p = products.find((x) => x.id === id); if (!p) return;
    share({ title: p.name, text: `Mirá este producto en EXE: ${p.name} — ${priceLabel(p)}`, url: productUrl(p.id) }, btn);
  }
  // Presupuesto: el link lleva los productos del carrito; quien lo abre los puede cargar en su carrito con un toque.
  function shareBudget() {
    const btn = $("cartShare");
    if (!cart.length) return toast("Agregá productos al carrito para compartir el presupuesto");
    const { lines, total, hasConsult } = renderCart();
    const rows = lines.map((l) => `• ${l.qty} x ${l.product.name}${l.variant ? ` (${l.variant})` : ""} — ${l.product.price > 0 ? priceOf(l.product, l.qty) : "a consultar"}`);
    const text = ["Presupuesto EXE:", ...rows, total ? `Total estimado: ${money(total)}${lines.some((l) => l.product.priceUsd) ? " (en pesos, con el dólar del día)" : ""}${hasConsult ? " (+ productos a consultar)" : ""}` : "Precio a consultar"].join("\n");
    share({ title: "Presupuesto EXE", text, url: budgetUrl() }, btn);
  }
  function routeBudget() {
    const m = location.hash.match(/^#presupuesto\/(.+)$/);
    if (!m || !products.length) return;
    const items = m[1].split(".").slice(0, 50).map((x) => x.split("~").map((v) => { try { return decodeURIComponent(v); } catch (e) { return ""; } }))
      .map(([id, q, v]) => ({ id, qty: Math.max(1, Math.min(99, parseInt(q, 10) || 1)), variant: v || null }))
      .filter((it) => products.some((p) => p.id === it.id));
    history.replaceState(null, "", location.pathname + location.search + "#productos");
    if (!items.length) return toast("El presupuesto compartido ya no tiene productos disponibles");
    if (!confirm(`Te compartieron un presupuesto con ${items.length} producto${items.length > 1 ? "s" : ""}. ¿Lo cargo en tu carrito?`)) return;
    items.forEach((it) => add(it.id, it.variant, it.qty));
    toggleCart(true);
  }
  window.addEventListener("hashchange", routeBudget);

  /* ---------- Armador de PC (#armador) ---------- */
  // Paso a paso: cada lista muestra solo lo compatible con lo ya elegido, usando las claves de "Compatibilidad"
  // (socket LGA/AM, memoria DDR) y la fuente recomendada para la placa de video. Al final: carrito o WhatsApp.
  const PC_STEPS = [
    { key: "cpu", label: "Procesador", short: "Procesador", cat: /procesador/i, ic: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>' },
    { key: "mb", label: "Motherboard", short: "Mother", cat: /mother/i, ic: '<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="6" height="6"/><path d="M16 7v10M7 17h6"/>' },
    { key: "ram", label: "Memoria RAM", short: "Memoria", cat: /memoria/i, ic: '<rect x="2" y="7" width="20" height="9" rx="1"/><path d="M6 16v3M10 16v3M14 16v3M18 16v3M6 10v3M10 10v3M14 10v3M18 10v3"/>' },
    { key: "disk", label: "Almacenamiento", short: "Almacenamiento", cat: /almacen|ssd|disco/i, ic: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h.01M11 15h6"/>' },
    { key: "gpu", label: "Placa de video", short: "Placa de video", cat: /placa/i, optional: true, ic: '<rect x="2" y="6" width="20" height="11" rx="2"/><circle cx="9" cy="11.5" r="3"/><circle cx="16" cy="11.5" r="2"/><path d="M5 17v3"/>' },
    { key: "psu", label: "Fuente", short: "Fuente", cat: /fuente/i, ic: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>' },
    { key: "case", label: "Gabinete", short: "Gabinete", cat: /gabinete/i, ic: '<rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="15" r="2.5"/><path d="M9 6h6"/>' },
    { key: "cool", label: "Refrigeración", short: "Cooler", cat: /refrig|cooler/i, optional: true, ic: '<circle cx="12" cy="12" r="9"/><path d="M12 12c0-4 3-6 5-5M12 12c4 0 6 3 5 5M12 12c0 4-3 6-5 5M12 12c-4 0-6-3-5-5"/>' },
    { key: "otros", label: "Otros (monitor, periféricos, accesorios)", short: "Otros", cat: /^otros$|monitor|perif|accesor|teclado|mouse|auricular/i, optional: true, multi: true, ic: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>' },
  ];
  let pc = {}, pcStep = 0, pcBrand = "", pcSort = "cheap", pcInfo = null, pcBurst = -1, pcBarX = 0;
  // Barra de pasos en celular: "center" = el paso actual siempre queda en el centro (los pasos se deslizan hacia él);
  // "edge" = los primeros quedan a la izquierda y la barra se mueve recién cuando el paso actual se iría de la pantalla
  const PC_BAR_MODE = "edge";
  const sockets = (p) => (p && p.compat ? p.compat.filter((k) => /^(LGA\d+|AM\d)$/.test(k)) : []);
  const ddrOf = (p) => (p && p.compat ? p.compat.filter((k) => /^DDR\d$/.test(k)) : []);
  // Sin datos de un lado no se descarta (se avisa que hay que confirmarlo)
  const shares = (a, b) => !a.length || !b.length || a.some((k) => b.includes(k));
  const gpuWatts = (g) => { const s = g.name.toLowerCase(); for (const [re, f] of GPU_PSU) { const m = s.match(re); if (m) return f(m); } return 0; };
  function pcFits(step, p, ctx = pc) {
    const { cpu, mb, ram, gpu, cool } = ctx;
    if (step === "cpu") return shares(sockets(p), sockets(mb));
    if (step === "mb") return shares(sockets(p), sockets(cpu)) && shares(ddrOf(p), ddrOf(ram)) && (!cool || shares(sockets(p), sockets(cool)));
    if (step === "ram") return shares(ddrOf(p), ddrOf(mb));
    if (step === "cool" && p.id === STOCK_COOL) return cpuCooler(cpu);
    if (step === "cool") return shares(sockets(p), sockets(cpu || mb));
    if (step === "psu" && gpu) { const w = gpuWatts(gpu); return !w || !psuWatts(p) || psuWatts(p) >= w; }
    return true;
  }
  const pcPick = () => PC_STEPS.flatMap((s) => pc[s.key] || []);
  const pcAvail = (s) => products.some((p) => s.cat.test(p.category || ""));
  // Mensaje de presupuesto: todos los pasos, también lo que falta o no hay
  function pcMsg() {
    const total = pcPick().reduce((t, p) => t + p.price, 0);
    const line = (s) => { const v = pc[s.key];
      if (s.multi && v) return v.map((p) => `• ${s.short}: ${p.name} (${money(p.price)})`);
      if (v) return [`• ${s.label}: ${v.name} (${v.price ? money(v.price) : "incluido"})`];
      return [`• ${s.label}: ${pcAvail(s) ? "sin elegir (omitido por ahora)" : "no hay publicado en la web"}${s.optional ? " · opcional" : ""}`]; };
    const miss = PC_STEPS.filter((s) => !pc[s.key] && !s.optional).map((s) => s.label);
    return ["Hola EXE! Armé esta PC en la web:", "", ...PC_STEPS.flatMap(line), "", `Total de lo elegido: ${money(total)}`,
      ...pcNotes().map((t) => t.replace(/^✔ /, "✅ ")),
      ...(miss.length ? [`Me falta: ${miss.join(", ")}. ¿Me pasan opciones?`] : []), "¿Me confirman stock y compatibilidad?"].join("\n");
  }
  // ¿El procesador trae cooler? Se lee de la ficha (fila "Cooler" / "Incluye cooler")
  const cpuCooler = (p) => !!p && (p.specs || []).some((g) => (g.rows || []).some(([k, v]) => /cooler/i.test(k) && /^s[ií]/i.test(String(v).trim())));
  const STOCK_COOL = "__cooler-del-cpu";
  const stockCool = (cpu) => ({ ...cpu, id: STOCK_COOL, name: "Uso el cooler que viene con el procesador", price: 0, variants: null, brand: "" });
  function pcNotes() {
    const n = [], { cpu, mb, ram, gpu, psu } = pc;
    const sk = sockets(cpu).find((k) => sockets(mb).includes(k));
    if (cpu && mb) n.push(sk ? `✔ Procesador y mother compatibles (${sk})` : "⚠ Confirmá con nosotros el socket del procesador y el mother");
    const dd = ddrOf(mb).find((k) => ddrOf(ram).includes(k));
    if (mb && ram) n.push(dd ? `✔ Memoria compatible (${dd})` : "⚠ Confirmá con nosotros el tipo de memoria");
    if (gpu) { const w = gpuWatts(gpu); if (w) n.push(psu && psuWatts(psu) ? `✔ Fuente de ${psuWatts(psu)} W (para esta placa se recomiendan ${w} W o más)` : `Para esta placa se recomienda una fuente de ${w} W o más`); }
    if (cpu && cpuIgpu(cpu) === false && !gpu) n.push("⚠ Este procesador no tiene video integrado: necesitás una placa de video");
    return n;
  }
  // Etiquetas cortas de cada tarjeta (socket, memoria, formato, WiFi, potencia)
  function pcTags(p) {
    const t = [...(p.compat || [])];
    const n = p.name;
    if (/\bwi-?fi\b/i.test(n)) t.push("WiFi");
    const f = n.match(/\b(m-?atx|micro-?atx|mini-?itx|e?atx)\b/i); if (f) t.push(f[1].toUpperCase().replace("MICRO-ATX", "M-ATX"));
    const w = psuWatts(p); if (w && /fuente/i.test(p.category || "")) t.push(`${w} W`);
    const g = n.match(/(\d+)\s?gb/i); if (g) t.push(`${g[1]} GB`);
    if (p.id === STOCK_COOL) return ["Sin costo extra"];
    if (/proces/i.test(p.category || "") && cpuCooler(p)) t.unshift("Trae cooler");
    if (cpuIgpu(p) !== null) t.unshift(cpuIgpu(p) ? "Video integrado" : "Sin video");
    return [...new Set(t)].slice(0, 4);
  }
  // Por qué no sirve con lo ya elegido (se muestra en la tarjeta apagada)
  function pcWhy(step, p) {
    const { cpu, mb, ram, gpu } = pc;
    if (step === "psu" && gpu) return `Chica para esta placa: ${psuWatts(p)} W (se recomiendan ${gpuWatts(gpu)} W)`;
    if (step === "ram" || (step === "mb" && ram && !shares(ddrOf(p), ddrOf(ram)))) return `No compatible: ${ddrOf(p).join(" / ") || "otra memoria"}`;
    return `No compatible: ${sockets(p).join(" / ") || "otro socket"}`;
  }
  const pcShort = (p) => p.name.replace(/^(procesador|motherboard|mother|placa de video|fuente|gabinete|memoria|cooler cpu)\s+/i, "").replace(/\s*\(.*?\)\s*/g, " ").trim();
  // Año de lanzamiento: de la ficha ("Año de lanzamiento") o por palabras clave del nombre
  const specVal = (p, re) => { for (const g of p.specs || []) for (const [k, v] of g.rows || []) if (re.test(k)) return String(v); return ""; };
  function pcYear(p) {
    const y = +specVal(p, /año|lanzamiento/i); if (y) return y;
    const n = p.name.toLowerCase(); let m;
    if ((m = n.match(/core ultra \d+ (\d)\d{2}/))) return 2022 + +m[1];
    if ((m = n.match(/\bi[3579]-?(1[0-4]|[2-9])\d{3}/))) { const g = +m[1]; return { 2: 2011, 3: 2012, 4: 2013, 5: 2015, 6: 2015, 7: 2017, 8: 2017, 9: 2018, 10: 2020, 11: 2021, 12: 2021, 13: 2022, 14: 2023 }[g]; }
    if ((m = n.match(/\b(?:pentium gold |celeron )?g(\d)\d{3}/))) return { 4: 2016, 5: 2018, 6: 2020, 7: 2021 }[m[1]] + (/g59/.test(n) ? 2 : 0) || 0;
    if ((m = n.match(/ryzen [3579] (\d)\d{3}/))) return { 1: 2017, 2: 2018, 3: 2019, 4: 2020, 5: 2020, 7: 2022, 8: 2024, 9: 2024 }[m[1]];
    if ((m = n.match(/rtx\s?(\d{2})\d{2}/))) return { 20: 2018, 30: 2020, 40: 2022, 50: 2025 }[m[1]];
    if ((m = n.match(/gtx\s?(\d{2})\d{2}/))) return { 10: 2016, 16: 2019 }[m[1]] || 2014;
    if ((m = n.match(/rx\s?(\d)\d{3}/))) return { 5: 2019, 6: 2020, 7: 2022, 9: 2025 }[m[1]];
    if (/rx\s?5\d0\b/.test(n)) return 2017;
    if ((m = n.match(/\b[zbhxa](\d)(\d)0[a-z]?\b/))) { const k = +(m[1] + m[2]); return ({ 87: 2024, 85: 2024, 79: 2022, 76: 2023, 70: 2023, 69: 2021, 67: 2022, 66: 2021, 65: 2022, 61: 2021, 62: 2022, 59: 2021, 57: 2019, 56: 2021, 55: 2020, 51: 2021, 49: 2020, 47: 2019, 46: 2020, 45: 2018, 41: 2020, 39: 2018, 37: 2017, 36: 2018, 32: 2017, 31: 2018, 30: 2017 })[k] || 0; }
    if (/ddr5/.test(n)) return 2022; if (/ddr4/.test(n)) return 2016; if (/ddr3/.test(n)) return 2010;
    return 0;
  }
  // Rendimiento estimado (para ordenar dentro de la misma categoría)
  function pcPerf(p) {
    const n = p.name.toLowerCase(), y = pcYear(p) || 2015, age = 1 + (y - 2000) * 0.08, c = p.category || "";
    if (/proces/i.test(c)) {
      const th = +(specVal(p, /hilos/i).split("/").pop() || 0) || +specVal(p, /^hilos$/i) || +(specVal(p, /núcleos \/ hilos/i).split("/")[1] || 0) || 4;
      const ghz = parseFloat((specVal(p, /turbo/i) || specVal(p, /frecuencia/i) || "0").replace(",", ".")) || 3;
      return th * (ghz > 100 ? ghz / 1000 : ghz) * age * (/x3d/.test(n) ? 1.25 : 1);
    }
    if (/placa/i.test(c)) {
      let m = n.match(/(?:rtx|gtx)\s?(\d{2})(\d{2})/), tier = m ? +m[2] : 0;
      if (!m && (m = n.match(/rx\s?\d(\d)\d{2}/))) tier = +m[1] * 10;
      if (!m && (m = n.match(/rx\s?5(\d)0/))) tier = +m[1] * 10;
      return (tier || 50) * age * (/ti\b|super|xtx?\b/.test(n) ? 1.12 : 1);
    }
    if (/fuente/i.test(c)) return psuWatts(p) * (/gold|platinum|titanium/.test(n) ? 1.15 : /bronze/.test(n) ? 1.05 : 1);
    if (/memoria/i.test(c)) { const gb = +(n.match(/(\d+)\s?gb/) || [0, 8])[1], mhz = +(n.match(/(\d{4})\s?mhz/) || [0, 2400])[1]; return gb * mhz; }
    if (/mother/i.test(c)) { const t = /\b[zx]\d{3}/.test(n) ? 3 : /\bb\d{3}/.test(n) ? 2 : 1; return t * age; }
    return p.price;
  }
  const PC_SORTS = [["cheap", "Más baratos"], ["exp", "Más caros"], ["new", "Más nuevos"], ["perf", "Mejor rendimiento"]];
  // Selector de tema dentro del armador: copia del del pie (misma preferencia guardada)
  const pcThemeHtml = () => {
    const sw = $("themeSwitch"); if (!sw) return "";
    return `<div class="theme-switch" data-pc-theme role="radiogroup" aria-label="Tema de la página" data-mode="${sw.dataset.mode}">${sw.innerHTML}</div>`;
  };
  // El contenido del armador se desplaza dentro de .pcb-scroll; el selector de tema queda debajo, sin taparlo
  const pcTop = () => { const sc = $("pcb").querySelector(".pcb-scroll"); if (sc) sc.scrollTop = 0; };
  /* ---------- Armados sugeridos y guardar el armado ----------
     Se prenden y apagan desde el panel → Página web → Funciones (tabla site_blocks, page "funciones"). Apagadas por defecto. */
  const PC_FEAT = { sugeridos: false, guardar: false };
  fetch(`${cfg.supabaseUrl}/rest/v1/site_blocks?select=id,active&page=eq.funciones`, { headers: { apikey: cfg.supabaseAnonKey } })
    .then((r) => (r.ok ? r.json() : [])).then((rows) => {
      rows.forEach((b) => { if (b.id === "armador-sugeridos") PC_FEAT.sugeridos = !!b.active; if (b.id === "armador-guardar") PC_FEAT.guardar = !!b.active; });
      if (!$("pcOverlay").hidden) { pcRestore(); renderPc(); }
    }).catch(() => {});
  const PC_SAVE_KEY = "exe-armado";
  function pcSave() {
    if (!PC_FEAT.guardar) return;
    const ids = {}; PC_STEPS.forEach((s) => { const v = pc[s.key]; if (v) ids[s.key] = s.multi ? v.map((x) => x.id) : v.id; });
    try { localStorage.setItem(PC_SAVE_KEY, JSON.stringify({ ids, step: pcStep })); } catch (e) { /* sin almacenamiento: no se guarda */ }
  }
  let pcRestored = false;
  function pcRestore() {
    if (!PC_FEAT.guardar || pcRestored || !products.length) return;
    pcRestored = true;
    let d = null; try { d = JSON.parse(localStorage.getItem(PC_SAVE_KEY) || "null"); } catch (e) { /* nada guardado */ }
    if (!d || !d.ids || Object.keys(pc).length) return;
    const byId = (id) => products.find((x) => x.id === id);
    PC_STEPS.forEach((s) => {
      const v = d.ids[s.key]; if (!v) return;
      if (s.multi) { const a = v.map(byId).filter(Boolean); if (a.length) pc[s.key] = a; }
      else if (v === STOCK_COOL) { if (cpuCooler(pc.cpu)) pc.cool = stockCool(pc.cpu); }
      else { const p = byId(v); if (p) pc[s.key] = p; }
    });
    pcStep = Math.min(PC_STEPS.length, Math.max(0, +d.step || 0));
  }
  // Arma una PC con lo que hay publicado: paso a paso elige entre lo compatible según el criterio del armado
  const hasIgpu = (p) => cpuIgpu(p) !== false;
  const PC_PRESETS = [
    { id: "oficina", name: "PC de oficina", desc: "Lo más económico, con video integrado", skip: ["gpu", "otros"], pick: (k, list) => (k === "cpu" ? list.filter(hasIgpu) : list).sort((a, b) => a.price - b.price)[0] },
    { id: "gamer", name: "PC gamer", desc: "Con placa de video y buen procesador", skip: ["otros"], need: ["gpu"], pick: (k, list) => (["cpu", "gpu"].includes(k) ? list.sort((a, b) => pcPerf(b) - pcPerf(a)) : list.sort((a, b) => a.price - b.price))[0] },
    { id: "tope", name: "Lo mejor que hay", desc: "Lo de mayor rendimiento en cada paso", skip: ["otros"], pick: (k, list) => list.sort((a, b) => pcPerf(b) - pcPerf(a) || b.price - a.price)[0] },
  ];
  function pcBuild(pre) {
    const out = {};
    for (const s of PC_STEPS) {
      if (pre.skip.includes(s.key)) continue;
      let list = products.filter((p) => s.cat.test(p.category || "") && p.price > 0 && pcFits(s.key, p, out));
      if (s.key === "cool" && cpuCooler(out.cpu)) { out.cool = stockCool(out.cpu); continue; }
      const p = list.length ? pre.pick(s.key, list) : null;
      if (p) out[s.key] = s.multi ? [p] : p;
    }
    return out.cpu && out.mb && (pre.need || []).every((k) => out[k]) ? out : null;
  }
  function renderPc() {
    const total = pcPick().reduce((t, p) => t + p.price, 0);
    const step = PC_STEPS[pcStep];
    const all = step ? products.filter((p) => step.cat.test(p.category || "")) : [];
    const brands = [...new Set(all.map((p) => p.brand).filter(Boolean))].sort();
    if (pcBrand && !brands.includes(pcBrand)) pcBrand = "";
    const shown = all.filter((p) => !pcBrand || p.brand === pcBrand);
    // Solo se filtra por lo elegido en pasos anteriores: así se puede cambiar lo ya elegido
    // (si el cambio choca con algo de un paso posterior, eso se quita y se avisa)
    const prior = step ? Object.fromEntries(PC_STEPS.slice(0, pcStep).filter((s) => pc[s.key]).map((s) => [s.key, pc[s.key]])) : {};
    const ok = shown.filter((p) => pcFits(step.key, p, prior)), bad = shown.filter((p) => !pcFits(step.key, p, prior));
    const by = (a, b) => pcSort === "new" ? pcYear(b) - pcYear(a) || pcPerf(b) - pcPerf(a)
      : pcSort === "perf" ? pcPerf(b) - pcPerf(a) : pcSort === "exp" ? b.price - a.price : a.price - b.price;
    ok.sort(by); bad.sort(by);
    if (step && step.key === "cool" && cpuCooler(pc.cpu)) ok.unshift(stockCool(pc.cpu));
    const notes = pcNotes(), burst = pcBurst, next = PC_STEPS[pcStep + 1], picked = step && pc[step.key];
    const isSel = (p) => !!picked && (step.multi ? picked.some((x) => x.id === p.id) : picked.id === p.id);
    const skip = ok.length ? "Omitir por ahora" : "Omitir";
    const keys = step ? [...new Set(ok.flatMap((p) => step.key === "mb" || step.key === "cool" || step.key === "cpu" ? sockets(p) : step.key === "ram" ? ddrOf(p) : []))] : [];
    const card = (p, fits) => `<div class="pcc-w"><button type="button" class="pcc${isSel(p) ? " sel" : ""}${fits ? "" : " off"}"${fits ? ` data-pc-sel="${esc(p.id)}"` : ' disabled aria-disabled="true"'}>
        ${isSel(p) ? '<span class="pcc-ok" aria-hidden="true">✔</span>' : ""}
        <span class="pcc-img"><img src="${esc(mainImg(p))}" alt="" loading="lazy" data-fallback></span>
        <span class="pcc-b"><span class="pcc-n">${esc(pcShort(p))}</span>
          <span class="pcc-tags">${fits ? pcTags(p).map((t) => `<span>${esc(t)}</span>`).join("") : `<span class="no">${esc(pcWhy(step.key, p))}</span>`}</span>
          ${p.id === STOCK_COOL ? "" : `<span class="pcc-i" data-pc-info="${esc(p.id)}">Ver detalles</span>`}
          <b>${p.id === STOCK_COOL ? "Incluido · $0" : money(p.price)}</b></span></button></div>`;
    // Ficha del producto dentro del armador (sin salir)
    const info = pcInfo && products.find((x) => x.id === pcInfo);
    const infoHtml = (p) => { const imgs = pdImages(p), fits = pcFits(step.key, p);
      return `<section class="pcb-opts pcb-info" aria-label="Detalles de ${esc(p.name)}">
        <div class="pci-head"><button type="button" class="link-btn" data-pc-back>← Volver a ${esc(step.short.toLowerCase())}</button>
          <button type="button" class="pci-x" data-pc-back aria-label="Cerrar detalles y volver a ${esc(step.short.toLowerCase())}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="pci-grid"><div class="pci-gal"><img id="pciMain" src="${esc(imgs[0])}" alt="" data-fallback>
          ${imgs.length > 1 ? `<div class="pci-th">${imgs.map((src, k) => `<button type="button" data-pci-img="${esc(src)}" aria-label="Ver foto ${k + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}</div>
        <div class="pci-txt"><h3>${esc(p.name)}</h3><b class="pci-price">${money(p.price)}</b>
          ${outletInfo(p)}
          <span class="pcc-tags">${fits ? pcTags(p).map((t) => `<span>${esc(t)}</span>`).join("") : `<span class="no">${esc(pcWhy(step.key, p))}</span>`}</span>
          ${fits ? `<button type="button" class="btn btn-primary" data-pc-sel="${esc(p.id)}">${isSel(p) ? "✔ Elegido" : "Elegir este"}</button>` : ""}</div></div>
        ${p.description ? `<div class="pd-desc">${esc(p.description)}</div>` : ""}
        ${(p.specs || []).map((g, k) => `<details class="pd-spec"${k === 0 ? " open" : ""}><summary>${esc(g.title)}</summary><table>${g.rows.map(([a, v]) => `<tr><th>${esc(a)}</th><td>${esc(v)}</td></tr>`).join("")}</table></details>`).join("")}
      </section>`; };
    pcBurst = -1;
    const keep = ($("pcb").querySelector(".pcb-scroll") || {}).scrollTop || 0;
    $("pcb").innerHTML = `
      <div class="pcb-scroll">
      <button class="pd-close icon-btn" id="pcClose" aria-label="Cerrar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="pcb-top"><h2 id="pcTitle">Armá tu PC</h2><p>Tocá una opción. Solo te dejamos elegir lo que es compatible con lo que ya elegiste.</p>
        ${PC_FEAT.sugeridos ? (() => { const ok = PC_PRESETS.map((pr) => [pr, pcBuild(pr)]).filter(([, b]) => b);
          return ok.length ? `<div class="pcb-pre"><span>Armados sugeridos:</span>${ok.map(([pr, b]) => `<button type="button" class="pcb-pre-b" data-pc-preset="${pr.id}" title="${esc(pr.desc)}"><b>${esc(pr.name)}</b><small>${money(PC_STEPS.flatMap((s) => b[s.key] || []).reduce((t, p) => t + p.price, 0))}</small></button>`).join("")}</div>` : ""; })() : ""}
        <nav class="pcb-bar" aria-label="Pasos">${PC_STEPS.map((s, i) => `<button type="button" class="pcb-st${i === pcStep ? " on" : ""}${i === burst ? " burst" : ""}${pc[s.key] ? " done" : ""}" data-pc-go="${i}"${i === pcStep ? ' aria-current="step"' : ""}>
          <i>${pc[s.key] && i !== pcStep ? "✔" : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${s.ic}</svg>`}</i>${esc(s.short)}</button>`).join("")}</nav></div>
      <div class="pcb-main">
        ${step && info ? infoHtml(info) : step ? `<section class="pcb-opts" aria-label="Opciones de ${esc(step.label)}">
          <div class="pcb-fl">
            ${brands.length > 1 ? `<button type="button" class="chip${pcBrand ? "" : " active"}" data-pc-brand="">Todos</button>${brands.map((b) => `<button type="button" class="chip${pcBrand === b ? " active" : ""}" data-pc-brand="${esc(b)}">${esc(b)}</button>`).join("")}` : ""}
            <label class="pcb-sort">Ordenar<select data-pc-sort>${PC_SORTS.map(([k, t]) => `<option value="${k}"${k === pcSort ? " selected" : ""}>${t}</option>`).join("")}</select></label>
            <small>${ok.length} ${ok.length === 1 ? "compatible" : "compatibles"}${keys.length && pcStep ? ` con ${esc(keys.join(" · "))}` : ""}${step.optional ? " · opcional" : ""}${step.multi ? " · podés elegir varios" : ""}</small>
          </div>
          ${ok.length ? `<div class="pcc-grid">${ok.map((p) => card(p, true)).join("")}</div>`
            : `<p class="pcb-empty">No tenemos ${esc(step.label.toLowerCase())} ${bad.length ? "compatible con lo que elegiste" : "publicado"}. <a href="${esc(waLink(`Hola EXE! Estoy armando una PC y busco ${step.label.toLowerCase()}${pc.cpu ? ` para ${pc.cpu.name}` : ""}.`))}" target="_blank" rel="noopener">Consultanos por WhatsApp</a> o seguí con el próximo paso.</p>`}
        </section>` : `<section class="pcb-opts pcb-done"><h3>¡Listo! Revisá tu PC</h3><p>Podés agregar todo al carrito o mandárnosla por WhatsApp para que te confirmemos stock y precio final.</p></section>`}
        <aside class="pcb-sum"><h3>Tu PC</h3>
          <ul class="pcb-items">${PC_STEPS.map((s, i) => { const v = pc[s.key], p = s.multi && v ? { ...v[0], name: v.map((x) => pcShort(x)).join(" + ") } : v;
            return `<li>${p ? `<img src="${esc(mainImg(p))}" alt="" loading="lazy" data-fallback>` : `<button type="button" class="pcb-ph" data-pc-go="${i}" aria-label="Elegir ${esc(s.label)}">+</button>`}
              <span><small>${esc(s.label)}</small><strong${p ? "" : ' class="muted"'}>${p ? esc(s.multi ? p.name : pcShort(p)) : i === pcStep ? "Eligiendo…" : s.optional ? "Opcional" : "Falta elegir"}</strong></span>
              ${p ? `<button type="button" class="link-btn" data-pc-del="${s.key}" aria-label="Quitar ${esc(s.label)}">✕</button>` : ""}</li>`; }).join("")}</ul>
          ${notes.length ? `<ul class="pcb-notes">${notes.map((t) => `<li class="${t.startsWith("✔") ? "ok" : "warn"}">${esc(t)}</li>`).join("")}</ul>` : ""}
          <div class="pcb-total"><span>Total</span><b>${money(total)}</b></div>
          <div class="pcb-actions">
            ${step ? `<button type="button" class="btn btn-primary" data-pc-go="${pcStep + 1}">${next ? `${picked ? "Siguiente" : skip}: ${esc(next.short)} →` : picked ? "Terminar →" : `${skip} y terminar →`}</button>`
              : `<button type="button" class="btn btn-primary" id="pcCart"${pcPick().length ? "" : " disabled"}>Agregar todo al carrito</button>`}
            <a class="btn btn-outline" href="${esc(waLink(pcMsg()))}" target="_blank" rel="noopener"${pcPick().length ? "" : ' aria-disabled="true" tabindex="-1"'}>Enviar por WhatsApp</a>
            ${step && pcPick().length ? `<button type="button" class="link-btn" id="pcCart">Agregar al carrito lo elegido</button>` : ""}
            ${pcPick().length ? `<button type="button" class="link-btn" id="pcReset">Empezar de nuevo</button>` : ""}
          </div>
          <p class="pd-illus">Te confirmamos stock, precio final y compatibilidad antes de cerrar la compra.</p>
        </aside>
      </div>
      </div>`;
    // Selector de tema fuera del diálogo, debajo de todo (sin barra y sin tapar nada)
    $("pcTheme").innerHTML = `<div class="pcb-theme"><span>Tema</span>${pcThemeHtml()}</div>`;
    $("pcb").querySelector(".pcb-scroll").scrollTop = keep;
    // Desliza la barra de pasos (desde donde estaba) para que el paso actual quede a la vista
    const bar = $("pcb").querySelector(".pcb-bar"), on = bar && bar.querySelector(".pcb-st.on");
    if (bar) {
      bar.classList.toggle("centered", PC_BAR_MODE === "center");
      bar.scrollLeft = pcBarX;
      bar.addEventListener("scroll", () => { pcBarX = bar.scrollLeft; }, { passive: true });
      if (on && bar.scrollWidth > bar.clientWidth) {
        const target = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
        const max = bar.scrollWidth - bar.clientWidth;
        const left = Math.max(0, Math.min(max, target));
        const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
        requestAnimationFrame(() => bar.scrollTo({ left, behavior: smooth ? "smooth" : "auto" }));
      }
    }
    pcSave();
  }
  function openPc() {
    pcRestore();
    renderPc();
    $("pcOverlay").hidden = false;
    requestAnimationFrame(() => $("pcOverlay").classList.add("show"));
    document.body.classList.add("no-scroll");
  }
  function closePc(fromHash) {
    if ($("pcOverlay").hidden) return;
    $("pcOverlay").classList.remove("show");
    document.body.classList.remove("no-scroll");
    setTimeout(() => { $("pcOverlay").hidden = true; }, 250);
    if (!fromHash) history.replaceState(null, "", location.pathname + location.search + "#productos");
  }
  const routePc = () => (location.hash === "#armador" ? openPc() : closePc(true));
  window.addEventListener("hashchange", routePc);
  $("pcOverlay").addEventListener("click", (e) => {
    if (e.target === $("pcOverlay") || e.target.closest("#pcClose")) return closePc();
    const go = e.target.closest("[data-pc-go]");
    if (go) { pcStep = Math.min(PC_STEPS.length, Math.max(0, +go.dataset.pcGo)); pcBrand = ""; pcInfo = null; pcBurst = pcStep; renderPc(); pcTop(); return; }
    const th0 = e.target.closest("[data-pc-theme] button[data-mode]");
    if (th0) { applyTheme(th0.dataset.mode); renderPc(); return; }
    const pre = e.target.closest("[data-pc-preset]");
    if (pre) { const b = pcBuild(PC_PRESETS.find((x) => x.id === pre.dataset.pcPreset)); if (b) { pc = b; pcStep = PC_STEPS.length; pcInfo = null; renderPc(); pcTop(); toast("Listo: te armamos una PC. Podés cambiar lo que quieras tocando cada paso"); } return; }
    const inf = e.target.closest("[data-pc-info]");
    if (inf) { pcInfo = inf.dataset.pcInfo; renderPc(); pcTop(); return; }
    const sel = e.target.closest("[data-pc-sel]");
    if (sel) {
      const step = PC_STEPS[pcStep], p = sel.dataset.pcSel === STOCK_COOL ? stockCool(pc.cpu) : products.find((x) => x.id === sel.dataset.pcSel);
      if (step.multi) { const a = (pc[step.key] || []).filter((x) => x.id !== p.id); if (a.length === (pc[step.key] || []).length) a.push(p); if (a.length) pc[step.key] = a; else delete pc[step.key]; renderPc(); return; }
      // Tocar de nuevo el elegido lo quita
      if (pc[step.key] && pc[step.key].id === p.id) { delete pc[step.key]; renderPc(); return; }
      pc[step.key] = p;
      // Si lo nuevo deja incompatible algo ya elegido en otro paso, se quita (y se avisa)
      PC_STEPS.forEach((s) => { if (s.key !== step.key && pc[s.key] && !pcFits(s.key, pc[s.key])) { toast(`Quitamos ${s.label.toLowerCase()}: no es compatible`); delete pc[s.key]; } });
      if (pc.cool && pc.cool.id === STOCK_COOL) pc.cool = stockCool(pc.cpu);
      pcInfo = null; renderPc();
      // Sigue solo al próximo paso (una pausa corta para ver el ✔)
      const at = pcStep;
      setTimeout(() => { if (pcStep === at && !pcInfo) { pcStep++; pcBrand = ""; pcBurst = pcStep; renderPc(); pcTop(); } }, 450);
      return;
    }
    if (e.target.closest("[data-pc-back]")) { pcInfo = null; renderPc(); return; }
    const th = e.target.closest("[data-pci-img]");
    if (th) { $("pciMain").src = th.dataset.pciImg; return; }
    const br = e.target.closest("[data-pc-brand]");
    if (br) { pcBrand = br.dataset.pcBrand; renderPc(); return; }
    if (e.target.closest("[data-pc-sort]")) return;
    const del = e.target.closest("[data-pc-del]");
    if (del) { delete pc[del.dataset.pcDel]; renderPc(); return; }
    if (e.target.closest("#pcReset")) { pc = {}; pcStep = 0; pcInfo = null; try { localStorage.removeItem(PC_SAVE_KEY); } catch (er) { /* nada */ } renderPc(); return; }
    if (e.target.closest("#pcCart")) { pcPick().filter((p) => p.id !== STOCK_COOL).forEach((p) => add(p.id, p.variants ? p.variants[0] : null)); closePc(); toggleCart(true); }
  });
  $("pcOverlay").addEventListener("change", (e) => { if (e.target.matches("[data-pc-sort]")) { pcSort = e.target.value; renderPc(); } });
  document.addEventListener("keydown", (e) => e.key === "Escape" && !$("pcOverlay").hidden && closePc());

  // Productos: filtros que vienen en el link (?cat=, ?marca=, ?ids=, ?q=) desde el inicio o desde otras páginas
  function applyParams() {
    if (!CATALOG) return;
    const u = new URLSearchParams(location.search);
    const cat = u.get("cat"), marca = u.get("marca"), ids = u.get("ids"), q = u.get("q");
    if (cat && products.some((p) => p.category === cat)) { filter = cat; renderFilters(); renderProducts(); }
    if (q) { query = q.trim().slice(0, 80); $("search").value = query; renderProducts(); }
    if (ids) { fp.ids = new Set(ids.split(",").filter(Boolean)); updateFilters(); }
    if (marca) showBrand(marca);
  }
  // Inicio: cualquier link "a productos" (categoría, marca, selección o el genérico) abre la página de Productos
  if (!CATALOG) document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href="#productos"], a[data-filter], a[data-brand-tag], a[data-dz-ids], button[data-brand-tag]');
    if (!a || e.defaultPrevented) return;
    const u = new URLSearchParams();
    if (a.dataset.filter) u.set("cat", a.dataset.filter);
    if (a.dataset.brandTag) u.set("marca", a.dataset.brandTag);
    if (a.dataset.dzIds) u.set("ids", a.dataset.dzIds);
    e.preventDefault(); e.stopImmediatePropagation();
    location.href = "productos.html" + (u.toString() ? "?" + u : "");
  }, true);

  /* ---------- Eventos ---------- */
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button, a[data-filter]");
    if (!t) return;
    if (t.dataset.add) {
      const sel = document.querySelector(`[data-variant="${CSS.escape(t.dataset.add)}"]`);
      add(t.dataset.add, sel ? sel.value : null);
      renderProducts();
    } else if (t.dataset.inc) {
      const l = cart[+t.dataset.inc];
      const p = products.find((x) => x.id === l.id);
      if (available(p) > 0) { l.qty++; save(); renderCart(); }
    } else if (t.dataset.dec) {
      const i = +t.dataset.dec;
      if (--cart[i].qty <= 0) cart.splice(i, 1);
      save(); renderCart();
    } else if (t.dataset.cat) {
      filter = t.dataset.cat; renderFilters(); renderProducts();
    } else if (t.dataset.filter) {
      filter = products.some((p) => p.category === t.dataset.filter) ? t.dataset.filter : "Todos";
      renderFilters(); renderProducts();
    }
  });

  // Lo que se escribe en el buscador se guarda (anónimo) cuando la persona deja de tipear, para verlo en el panel
  let searchTimer, lastSearch = "";
  const logSearch = (v) => { v = v.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80); if (v.length >= 2 && v !== lastSearch) { lastSearch = v; stat("search", { query: v }); } };
  $("search").addEventListener("input", (e) => {
    query = e.target.value.trim(); renderProducts();
    clearTimeout(searchTimer); searchTimer = setTimeout(() => logSearch(query), 1500);
  });
  // Si cambia la cantidad de columnas (girar el celular, achicar la ventana) se recalculan las filas
  let lastCols = 0;
  addEventListener("resize", () => { const c = gridCols(); if (lastCols && c !== lastCols && products.length) renderProducts(); lastCols = c; });
  $("productGrid").addEventListener("click", (e) => {
    if (!e.target.closest("#allProducts")) return;
    const c = gridCols(), first = Math.max(rows, Math.ceil(MIN_SHOWN / c)) * c; rows = Infinity; renderProducts();
    const next = $("productGrid").children[first]; if (next) next.querySelector("a, button")?.focus({ preventScroll: true });
  });

  /* ---------- Filtros y orden ---------- */
  function renderTagOptions() {
    const tags = [...new Set(products.flatMap((p) => p.tags || []))].sort((a, b) => a.localeCompare(b, "es"));
    $("fpTagsBox").hidden = !tags.length;
    $("fpTags").innerHTML = tags.map((t) => `<label class="fp-check"><input type="checkbox" value="${esc(t)}"${fp.tags.has(t) ? " checked" : ""}> ${esc(t)}</label>`).join("");
  }
  function renderBrandOptions() {
    renderTagOptions();
    const brands = [...new Set(products.map((p) => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    $("fpBrands").innerHTML = brands.map((b) =>
      `<label class="fp-check"><input type="checkbox" value="${esc(b)}"${fp.brands.has(b) ? " checked" : ""}> ${esc(b)}</label>`).join("");
  }
  function updateFilters() {
    const n = fp.brands.size + fp.tags.size + (fp.min != null || fp.max != null ? 1 : 0) + (fp.stock ? 1 : 0) + (fp.logo ? 1 : 0);
    $("activeBrand").hidden = !fp.logo && !fp.ids;
    $("activeBrand").innerHTML = (fp.logo ? `<button type="button" class="chip active" id="clearLogo" aria-label="Quitar filtro de marca ${esc(fp.logo.brand)}">Marca: ${esc(fp.logo.brand)} <span aria-hidden="true">✕</span></button>` : "") +
      (fp.ids ? `<button type="button" class="chip active" id="clearSel" aria-label="Ver todos los productos">Selección (${fp.ids.size}) <span aria-hidden="true">✕</span></button>` : "");
    $("filtersCount").hidden = !n; $("filtersCount").textContent = n;
    renderProducts();
  }
  const numOrNull = (v) => (v === "" || isNaN(+v) ? null : Math.max(0, +v));
  function toggleFilters(open) {
    $("filtersPanel").hidden = !open; $("filtersBtn").setAttribute("aria-expanded", open);
  }
  $("filtersBtn").onclick = () => toggleFilters($("filtersPanel").hidden);
  $("fpDone").onclick = () => { toggleFilters(false); $("filtersBtn").focus(); };   // "Listo" = cerrar el panel (los filtros quedan aplicados)
  $("filtersPanel").addEventListener("input", (e) => {
    const t = e.target;
    if (t.closest("#fpBrands")) t.checked ? fp.brands.add(t.value) : fp.brands.delete(t.value);
    if (t.closest("#fpTags")) t.checked ? fp.tags.add(t.value) : fp.tags.delete(t.value);
    if (t.id === "fpMin") fp.min = numOrNull(t.value);
    if (t.id === "fpMax") fp.max = numOrNull(t.value);
    if (t.id === "fpStock") fp.stock = t.checked;
    updateFilters();
  });
  $("fpClear").onclick = () => {
    fp.brands.clear(); fp.tags.clear(); fp.min = fp.max = null; fp.stock = false; fp.logo = null; fp.ids = null;
    $("fpMin").value = $("fpMax").value = ""; $("fpStock").checked = false;
    renderBrandOptions(); updateFilters();
  };
  // Etiquetas "Marca: X" y logos de marcas: muestran solo esa marca y llevan al catálogo
  function showBrand(name) {
    const logo = (cfg.brandLogos || []).find((l) => (l.brand || l.name) === name);
    const known = products.some((p) => p.brand === name);
    fp.brands.clear(); fp.logo = null; filter = "Todos"; query = ""; $("search").value = "";
    if (known) fp.brands.add(name);
    else fp.logo = { brand: name, match: logo && logo.match ? logo.match : [name.toLowerCase()] };
    renderFilters(); renderBrandOptions(); updateFilters();
    $("productos").scrollIntoView({ behavior: "smooth" });
  }
  document.addEventListener("click", (e) => {
    const tg = e.target.closest("[data-tag]");
    if (tg) {
      if (!$("pdOverlay").hidden) closeProduct();
      fp.tags.clear(); fp.tags.add(tg.dataset.tag); renderBrandOptions(); updateFilters();
      return $("productos").scrollIntoView({ behavior: "smooth" });
    }
    const sel = e.target.closest("[data-dz-ids], #clearSel");
    if (sel) {
      e.preventDefault();
      fp.ids = sel.id === "clearSel" ? null : new Set(sel.dataset.dzIds.split(",").filter(Boolean));
      if (fp.ids) { filter = "Todos"; renderFilters(); }
      updateFilters();
      return fp.ids && $("productos").scrollIntoView({ behavior: "smooth" });
    }
    const t = e.target.closest("[data-brand-tag], #clearLogo");
    if (!t) return;
    if (t.id === "clearLogo") { fp.logo = null; return updateFilters(); }
    if (!$("pdOverlay").hidden) closeProduct();
    showBrand(t.dataset.brandTag);
  });

  // Menú "Ordenar por" con el estilo del sitio (reemplaza el <select> nativo)
  const sortBtn = $("sortBtn"), sortMenu = $("sortMenu");
  const sortOpts = [...sortMenu.querySelectorAll("[role=option]")];
  function toggleSort(open) {
    sortMenu.hidden = !open; sortBtn.setAttribute("aria-expanded", open);
    if (open) (sortOpts.find((o) => o.getAttribute("aria-selected") === "true") || sortOpts[0]).focus();
  }
  function pickSort(o) {
    sortBy = o.dataset.sort;
    sortOpts.forEach((x) => x.setAttribute("aria-selected", x === o));
    $("sortLabel").textContent = sortBy ? o.textContent : "Ordenar por";
    toggleSort(false); sortBtn.focus(); renderProducts();
  }
  sortOpts.forEach((o) => (o.tabIndex = -1));
  sortBtn.onclick = () => toggleSort(sortMenu.hidden);
  sortMenu.addEventListener("click", (e) => { const o = e.target.closest("[role=option]"); if (o) pickSort(o); });
  sortMenu.addEventListener("keydown", (e) => {
    const i = sortOpts.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); sortOpts[Math.min(i + 1, sortOpts.length - 1)].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sortOpts[Math.max(i - 1, 0)].focus(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (i >= 0) pickSort(sortOpts[i]); }
    else if (e.key === "Escape" || e.key === "Tab") { toggleSort(false); if (e.key === "Escape") sortBtn.focus(); }
  });
  document.addEventListener("click", (e) => { if (!sortMenu.hidden && !e.target.closest(".sort-wrap")) toggleSort(false); });
  $("cartOpen").onclick = () => toggleCart(true);
  $("cartClose").onclick = () => toggleCart(false);
  $("overlay").onclick = () => toggleCart(false);
  document.addEventListener("keydown", (e) => e.key === "Escape" && $("pdOverlay").hidden && toggleCart(false));
  $("cartShare").querySelector("svg").outerHTML = SHARE_ICON;   // ícono de compartir del sistema de quien mira
  $("cartShare").onclick = shareBudget;
  $("cartPrev").onclick = shareBudget;
  $("cartCopy").onclick = (e) => { if (cart.length) copyLink(budgetUrl(), e.currentTarget); };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-copy-product]"); if (b) copyLink(productUrl(b.dataset.copyProduct), b); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-share-product]"); if (b) shareProduct(b.dataset.shareProduct, b); });
  $("cartClear").onclick = () => { cart = []; shipping = null; if (shipOn) $("shipOpts").innerHTML = ""; save(); renderCart(); renderProducts(); };
  /* ---------- Confirmación obligatoria del estado de los productos outlet antes de enviar el pedido ---------- */
  let ackSig = "";
  const outletLines = (lines) => (OUT.ack ? lines.filter((l) => gradeOf(l.product)) : []);
  function outletAckLines(lines) {
    const o = outletLines(lines); if (!o.length || ackSig !== cartSig()) return [];
    return ["", "Estado de los productos outlet (leído y aceptado):",
      ...o.map((l) => { const g = gradeOf(l.product); return `• ${l.product.name}: ${g.name}${l.product.condition ? `, ${l.product.condition}` : ""}. ${g.txt} ${baseOf(g)}`; }),
      OUT.img];
  }
  const ackDialog = $("ackDialog");
  let afterAck = sendOrder;   // qué hacer después de "Leí y acepto": enviar por WhatsApp o pagar online
  $("sendWa").onclick = () => askAck(sendOrder);
  $("payMp").onclick = () => askAck(payOnline);
  function askAck(next) {
    afterAck = next;
    const o = outletLines(renderCart().lines);
    if (!o.length || ackSig === cartSig()) return next();
    $("ackList").innerHTML = o.map((l) => { const g = gradeOf(l.product);
      return `<li><b>${esc(l.product.name)}</b><span class="ack-grade">${esc(g.name)}${l.product.condition ? ` · ${esc(l.product.condition)}` : ""}</span><small>${esc(g.txt)} ${esc(baseOf(g))}</small></li>`; }).join("");
    $("ackBase").hidden = true;
    $("ackImg").textContent = OUT.img;
    $("ackCheck").checked = false; $("ackOk").disabled = true;
    ackDialog.showModal();
  }
  $("ackCheck").onchange = (e) => { $("ackOk").disabled = !e.target.checked; };
  $("ackCancel").onclick = () => ackDialog.close();
  $("ackOk").onclick = () => { if (!$("ackCheck").checked) return; ackSig = cartSig(); ackDialog.close(); afterAck(); };
  ackDialog.addEventListener("click", (e) => { if (e.target === ackDialog) ackDialog.close(); });
  // "¿Qué significa cada grado?"
  const gradesDialog = $("gradesDialog");
  function renderGradesList() {
    const list = Object.values(GRADES).filter((g) => g.enabled && g.inList).sort((a, b) => a.sort - b.sort);
    $("gradesList").innerHTML = list.map((g) => { const x = g.info || g; return `<li><b>${esc(x.name)}</b><small>${esc(x.txt)}</small></li>`; }).join("");
    const own = list.filter((g) => g.base).map((g) => `${(g.info || g).name}: ${g.base}`);
    $("gradesBase").textContent = [`${OUT.base} ${warrantyText()}`.trim(), ...own, OUT.img].join(" ");
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-grades]")) { e.preventDefault(); renderGradesList(); gradesDialog.showModal(); } });
  $("gradesClose").onclick = () => gradesDialog.close();
  gradesDialog.addEventListener("click", (e) => { if (e.target === gradesDialog) gradesDialog.close(); });

  // Pago online con Mercado Pago: la base arma el pedido con precios reales y la función devuelve el link de pago.
  async function payOnline() {
    await Promise.all([adminReady, integReady]);
    if (!INTEG.mercadopago) return toast("El pago online no está disponible ahora");
    if (!userApi) { toast("Ingresá a tu cuenta para pagar online"); return setTimeout(() => { location.href = "cuenta.html"; }, 900); }
    const btn = $("payMp"); btn.disabled = true;
    try {
      const { data: { session } } = await userApi.auth.getSession();
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/pagos`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "checkout", name: $("customerName").value.trim(), items: cart.map((l) => ({ id: l.id, qty: l.qty, variant: l.variant || "" })) }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.url) throw new Error(data.error || "No se pudo iniciar el pago");
      location.href = data.url;
    } catch (e) { toast(e.message); }
    finally { btn.disabled = false; }
  }

  async function sendOrder() {
    stat("wa", { province: $("customerProv").value || null, amount: Math.round(renderCart().total) || null });
    if (!promo.code) return window.open(waLink(buildMessage()), "_blank", "noopener");
    // Con código: la base registra el uso y da el número de verificación antes de abrir WhatsApp.
    const w = window.open("about:blank", "_blank");   // se abre ya (si no, el navegador lo bloquea por esperar)
    try {
      const r = await promoApi("promo_redeem", promo.code);
      if (!r.ok) { if (w) w.close(); promo = { code: "", res: null, sig: "" }; promoMsg(esc(r.error) + " El pedido no se envió: revisalo y volvé a tocar Enviar.", "err"); return renderCart(); }
      promo.res = r; promo.sig = cartSig();
    } catch (e) { if (w) w.close(); promoMsg(esc(e.message), "err"); return; }
    const url = waLink(buildMessage());
    if (w) { w.opener = null; w.location.href = url; } else window.open(url, "_blank", "noopener");
  }
  $("promoToggle").onclick = () => promoOpen($("promoRow").hidden);
  $("promoApply").onclick = () => promoApply($("promoCode").value);
  $("promoCode").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); promoApply($("promoCode").value); } });
  $("promoCode").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
  $("promoRemove").onclick = promoRemove;

  /* ---------- Header / menú ---------- */
  // ---------- Tema: claro / automático / oscuro ----------
  // "auto" no guarda nada y deja que el CSS siga al sistema (prefers-color-scheme).
  const themeSwitch = $("themeSwitch");
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const MODES = ["light", "auto", "dark"];
  const syncThemeMeta = () => {
    const t = document.documentElement.dataset.theme;
    const dark = t === "dark" || (t !== "light" && darkQuery.matches);
    if (themeMeta) themeMeta.content = dark ? "#05070b" : "#ffffff";
  };
  function applyTheme(mode, save = true) {
    const root = document.documentElement;
    if (mode === "auto") delete root.dataset.theme; else root.dataset.theme = mode;
    if (save) { try { mode === "auto" ? localStorage.removeItem("exe-theme") : localStorage.setItem("exe-theme", mode); } catch (e) {} }
    document.querySelectorAll("#themeSwitch, [data-theme-copy]").forEach((sw) => (sw.dataset.mode = mode));
    document.querySelectorAll("#themeSwitch button, [data-theme-copy] button").forEach((b) => {
      const on = b.dataset.mode === mode;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    syncThemeMeta();
  }
  // Copia del selector al final del menú del celular (las 3 líneas)
  $("nav").insertAdjacentHTML("beforeend", `<div class="nav-theme"><span>Tema</span><div class="theme-switch" data-theme-copy role="radiogroup" aria-label="Tema de la página" data-mode="auto">${themeSwitch.innerHTML}</div></div>`);
  $("nav").querySelector("[data-theme-copy]").addEventListener("click", (e) => { const b = e.target.closest("button[data-mode]"); if (b) applyTheme(b.dataset.mode); });
  let storedTheme = null;
  try { storedTheme = localStorage.getItem("exe-theme"); } catch (e) {}
  applyTheme(MODES.includes(storedTheme) ? storedTheme : "auto", false);
  themeSwitch.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) applyTheme(b.dataset.mode);
  });
  themeSwitch.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = MODES[Math.min(2, Math.max(0, MODES.indexOf(themeSwitch.dataset.mode) + step))];
    applyTheme(next);
    themeSwitch.querySelector(`[data-mode="${next}"]`).focus();
  });
  darkQuery.addEventListener("change", syncThemeMeta);

  // ---------- Botón flotante de WhatsApp: visible / oculto (preferencia guardada en este dispositivo) ----------
  const waSwitch = $("waSwitch");
  function applyWa(mode, save = true) {
    if (mode === "off") document.documentElement.dataset.waFloat = "off"; else delete document.documentElement.dataset.waFloat;
    if (save) { try { mode === "off" ? localStorage.setItem("exe-wa-float", "off") : localStorage.removeItem("exe-wa-float"); } catch (e) {} }
    waSwitch.dataset.mode = mode;
    waSwitch.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.mode === mode;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  if (waSwitch) {
    let storedWa = null;
    try { storedWa = localStorage.getItem("exe-wa-float"); } catch (e) {}
    applyWa(storedWa === "off" ? "off" : "on", false);
    waSwitch.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) applyWa(b.dataset.mode); });
    waSwitch.addEventListener("keydown", (e) => {
      const next = { ArrowLeft: "off", ArrowUp: "off", ArrowRight: "on", ArrowDown: "on" }[e.key];
      if (!next) return;
      e.preventDefault(); applyWa(next); waSwitch.querySelector(`[data-mode="${next}"]`).focus();
    });
  }

  const header = $("header");
  const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  $("menuToggle").onclick = () => $("nav").classList.toggle("open");
  $("nav").addEventListener("click", (e) => e.target.tagName === "A" && $("nav").classList.remove("open"));

  // Link activo según la sección visible
  const navLinks = [...document.querySelectorAll(".nav a")];
  // Se marca la última sección cuyo comienzo ya pasó la línea del 40% de la pantalla (así las secciones cortas,
  // como Marcas, también se marcan al pasar). Al llegar al final de la página se marca la última (Contacto).
  const spied = navLinks.map((a) => [a, a.hash && document.querySelector(a.hash)]).filter(([, s]) => s);
  let spyRaf = 0;
  const spy = () => {
    spyRaf = 0;
    const line = innerHeight * 0.4, atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let cur = PRODUCTS_PAGE ? null : spied[0];
    for (const it of spied) if (it[1].getBoundingClientRect().top <= line) cur = it;
    if (atEnd) cur = spied[spied.length - 1];
    // Links a otra página: "Productos" queda marcado en su página mientras no se esté en una sección (ej. Contacto)
    navLinks.forEach((a) => a.classList.toggle("active", cur ? a === cur[0] : a.classList.contains("nav-here")));
  };
  if (spied.length) { addEventListener("scroll", () => { if (!spyRaf) spyRaf = requestAnimationFrame(spy); }, { passive: true }); addEventListener("resize", spy); spy(); }

  /* ---------- Carrusel principal ---------- */
  const track = $("heroTrack");
  // Siempre avanza en el mismo sentido: al final del último pasa a una copia del primero y salta sin animación al real
  // Orden automático (pedido de Cristian 16/11): el primer banner aparece una vez y después el resto da
  // HERO_LAPS vueltas antes de volver a él. Funciona igual si se agregan o quitan banners.
  const HERO_LAPS = 3;
  let slideCount = 0, current = 0, timer, dots = [], cloneTarget = 0, laps = 0;
  // Controles: 0 = diseño original (píldora redonda) y 1 … 4 = diseños con el estilo del logo (styles.css, .ctl-N).
  // El recorrido empieza en el primer banner: cada vez que se completa una vuelta HACIA ADELANTE (del último banner al
  // primero, solo o con la flecha → / deslizando) entra el juego de botones siguiente: original → 1 → 2 → 3 → 4 → original…
  // Al revés: pasar del primero al último hacia atrás (flecha ← o deslizando) vuelve al juego anterior.
  // Moverse dentro de la vuelta o tocar un punto no cambia el diseño.
  const CTL_STYLES = 5, heroNav = $("heroNav");
  let ctl = 0;
  function nextCtl(step = 1) {
    heroNav.classList.remove(`ctl-${ctl}`, "ctl-in");
    ctl = (ctl + step + CTL_STYLES) % CTL_STYLES;
    void heroNav.offsetWidth;   // reinicia la animación de entrada
    if (ctl) heroNav.classList.add(`ctl-${ctl}`);
    heroNav.classList.add("ctl-in");
  }
  // Marca el indicador activo, los ya vistos (barra de progreso) y el contador "01 / 03"
  function markDot(k) {
    dots.forEach((d, j) => { d.classList.toggle("active", j === k); d.classList.toggle("done", j < k); });
    const pad = (n) => String(n).padStart(2, "0");
    $("heroCount").innerHTML = slideCount ? `<b>${pad(k + 1)}</b><small>/ ${pad(slideCount)}</small>` : "";
  }
  // La copia al final del carrusel muestra el banner al que se va a llegar (el primero o el segundo),
  // así el paso desde el último siempre se anima hacia adelante.
  const setClone = (t) => {
    const c = track.querySelector(".hero-clone"); if (!c || cloneTarget === t) return;
    c.innerHTML = track.children[t].innerHTML; c.querySelectorAll("a").forEach((a) => (a.tabIndex = -1)); cloneTarget = t;
  };
  const moveTo = (i, animate = true) => {
    track.style.transition = animate ? "" : "none";
    track.style.transform = `translateX(-${i * 100}%)`;
    if (!animate) void track.offsetWidth;   // aplica la posición antes de volver a animar
  };
  function go(i) {
    if (!slideCount) return;
    if (i < 0) { setClone(0); moveTo(slideCount, false); i = slideCount - 1; nextCtl(-1); }   // hacia atrás desde el primero: parte de la copia y vuelve al juego anterior
    if (i >= slideCount) { setClone(0); nextCtl(); }   // avance manual desde el último: vuelve al primero (vuelta completa)
    current = Math.min(i, slideCount);
    moveTo(current);
    markDot(current === slideCount ? cloneTarget : current);
  }
  track.addEventListener("transitionend", (e) => {
    if (e.target === track && current === slideCount) { current = cloneTarget; moveTo(current, false); }
  });
  function autoNext() {
    if (current === slideCount) { current = cloneTarget; moveTo(current, false); }   // por si no llegó el fin de la animación
    if (current < slideCount - 1) return go(current + 1);
    if (slideCount < 3) return go(current + 1);         // con 2 banners no hay "resto" para repetir
    laps++;
    const t = laps >= HERO_LAPS ? 0 : 1;               // después de las vueltas, el primero; si no, el segundo
    if (t === 0) laps = 0;
    setClone(t);
    current = slideCount; moveTo(current);
    markDot(t);
    if (t === 0) nextCtl();   // volvió al primer banner: terminó el recorrido completo
  }
  const play = () => { clearInterval(timer); if (slideCount > 1) timer = setInterval(autoNext, 5000); };
  // Se puede volver a llamar si el panel cambió las imágenes del carrusel
  function setupHero() {
    track.querySelectorAll(".hero-clone").forEach((c) => c.remove());
    slideCount = track.children.length; current = 0; cloneTarget = 0; laps = 0;
    if (slideCount > 1) {
      const clone = track.children[0].cloneNode(true);
      clone.classList.add("hero-clone"); clone.setAttribute("aria-hidden", "true");
      clone.querySelectorAll("a").forEach((a) => (a.tabIndex = -1));
      track.appendChild(clone);
    }
    $("dots").innerHTML = Array.from({ length: slideCount }, (_, i) => `<button aria-label="Imagen ${i + 1}"${i === 0 ? ' class="active"' : ""}><i></i></button>`).join("");
    dots = [...$("dots").children];
    dots.forEach((d, i) => d.addEventListener("click", () => { go(i); play(); }));
    $("heroNav").hidden = slideCount < 2;
    moveTo(0, false); markDot(0); play();
  }
  const settle = () => { if (current === slideCount) { current = cloneTarget; moveTo(current, false); } };
  $("heroPrev").onclick = () => { settle(); go(current - 1); play(); };
  $("heroNext").onclick = () => { settle(); go(current + 1); play(); };
  // Táctil: el carrusel sigue al dedo (touchstart/touchmove/touchend) y al soltar decide por distancia o velocidad
  // (un "flick" rápido alcanza aunque sea corto). El CSS deja el scroll vertical al navegador (touch-action: pan-y).
  let drag = null;
  track.addEventListener("touchstart", (e) => {
    if (slideCount < 2 || e.touches.length > 1) return;
    clearInterval(timer);
    if (current === slideCount) { current = cloneTarget; moveTo(current, false); }   // si quedó en la copia, pasa al real
    setClone(0);
    drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, axis: null };
  }, { passive: true });
  track.addEventListener("touchmove", (e) => {
    if (!drag) return;
    const dx = e.touches[0].clientX - drag.x, dy = e.touches[0].clientY - drag.y;
    if (!drag.axis) { if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; }
    if (drag.axis !== "x") return;   // gesto vertical: es scroll de la página
    // Desde el primero hacia la derecha se usa la copia del final (se ve igual) para mostrar el último a la izquierda
    if (current === 0 && dx > 0) current = slideCount; else if (current === slideCount && dx < 0) current = 0;
    drag.dx = dx;
    track.style.transition = "none";
    track.style.transform = `translateX(calc(-${current * 100}% + ${dx}px))`;
  }, { passive: true });
  const endDrag = () => {
    if (!drag) return;
    const { dx, t } = drag, w = track.parentElement.clientWidth, speed = Math.abs(dx) / Math.max(1, Date.now() - t);
    drag = null;
    if (Math.abs(dx) > 8) track.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); }, { capture: true, once: true });   // no abrir links al arrastrar
    go(Math.abs(dx) > w * 0.18 || (speed > 0.4 && Math.abs(dx) > 20) ? current + (dx < 0 ? 1 : -1) : current);
    play();
  };
  track.addEventListener("touchend", endDrag);
  track.addEventListener("touchcancel", endDrag);
  setupHero();

  /* ---------- Página editable desde el panel (tabla site_blocks) ----------
     Cada sección del inicio tiene data-block="id". Supabase dice el orden, cuáles se muestran y su contenido;
     las secciones nuevas (texto, imagen, imagen + texto, aviso) se crean acá. Si Supabase no responde, queda el HTML. */
  const src = (u) => esc(u || "");
  // Versiones chicas generadas para las imágenes propias del inicio (el celular baja la que le corresponde).
  const RESP = { "assets/img/hero-asus-amd-500-400.webp": [640, 960, 1280], "assets/img/hero-asus-z790.webp": [640, 960, 1280], "assets/img/categoria-01.webp": [528, 800], "assets/img/categoria-02.webp": [528, 800], "assets/img/categoria-03.webp": [528, 800] };
  const srcsetOf = (u, full, sizes) => { const w = RESP[u]; return w ? ` srcset="${w.map((n) => `${src(u.replace(/\.webp$/, `-${n}.webp`))} ${n}w`).join(", ")}, ${src(u)} ${full}w" sizes="${sizes}"` : ""; };
  const linkOf = (d) => (d.link ? `href="${src(d.link)}"${/^https?:/.test(d.link) ? ' target="_blank" rel="noopener"' : ""}` : d.filter ? `href="#productos" data-filter="${esc(d.filter)}"` : "");
  const renderers = {
    hero(el, d) {
      if (!d.slides || !d.slides.length) return;
      track.innerHTML = d.slides.map((sl, i) => `<div class="hero-slide">${sl.link ? `<a ${linkOf(sl)}>` : ""}<img src="${src(sl.img)}"${srcsetOf(sl.img, 1920, "100vw")} alt="${esc(sl.alt || "")}" width="1920" height="655"${i ? ' loading="lazy"' : ' fetchpriority="high"'}>${sl.link ? "</a>" : ""}</div>`).join("");
      setupHero();
    },
    tarjetas(el, d) {
      if (!d.cards) return;
      el.innerHTML = d.cards.map((c, i) => `<article class="brand-card reveal" style="--d:${i * 0.12}s${c.pos ? `;--pos:${esc(c.pos)}` : ""}"><picture>${c.img_mobile ? `<source media="(max-width: 767px)" srcset="${src(c.img_mobile)}">` : ""}<img src="${src(c.img)}"${srcsetOf(c.img, 1056, "(max-width: 767px) 100vw, 33vw")} alt="${esc(c.alt || "")}" width="1056" height="1110" loading="lazy"></picture>${c.text ? `<a ${linkOf(c) || 'href="#productos"'} class="btn btn-banner">${esc(c.text)}</a>` : ""}</article>`).join("");
    },
    catalogo(el, d) {
      const h = el.querySelector(".section-head"); if (!h) return;
      if (d.title && !PRODUCTS_PAGE && h.querySelector("h2")) h.querySelector("h2").textContent = d.title;
      // Texto del catálogo: se muestra u oculta y se ubica desde el panel (Página web → Catálogo de productos)
      const p = $("catalogText"); if (!p) return;
      if (d.text !== undefined) p.textContent = d.text;
      const show = d.text_show === "si" && !!p.textContent.trim();
      p.hidden = !show;
      if (!show) return;
      const pos = d.text_pos || "debajo del título";
      p.classList.toggle("catalog-note", pos === "debajo de los productos");
      if (pos === "arriba del título") h.insertBefore(p, h.querySelector("h2"));
      else if (pos === "debajo de los productos") { const g = $("productGrid"); g.parentNode.insertBefore(p, g.nextSibling); }
      else h.appendChild(p);
    },
    banner(el, d) {
      const a = el.querySelector(".wide-banner"); if (!a) return;
      if (d.img) a.style.backgroundImage = `url("${String(d.img).replace(/"/g, "")}")`;
      a.setAttribute("aria-label", d.alt || "");
      a.removeAttribute("data-filter"); a.removeAttribute("target");
      if (d.link) { a.href = d.link; if (/^https?:/.test(d.link)) { a.target = "_blank"; a.rel = "noopener"; } }
      else { a.href = "#productos"; if (d.filter) a.dataset.filter = d.filter; }
    },
    beneficios(el, d) {
      const feats = el.querySelectorAll(".feature"); if (!d.items) return;
      d.items.forEach((it, i) => { const f = feats[i]; if (!f) return; f.querySelector("h3").textContent = it.title || ""; f.querySelector("p").textContent = it.text || ""; });
      feats.forEach((f, i) => (f.hidden = i >= d.items.length));
    },
    // Botón "Marcas" del menú: oculto salvo que se active en el panel (Página web → Carrusel de logos de marcas)
    logos(el, d) { document.querySelectorAll("[data-nav-marcas]").forEach((x) => (x.hidden = d.menu_link !== "si")); },
    contacto(el, d) {
      const c = el.querySelector(".contact-card"); if (!c) return;
      if (d.title) c.querySelector("h2").textContent = d.title;
      if (d.text !== undefined) c.querySelector("p").textContent = d.text;
      if (d.button) $("waDirect").textContent = d.button;
    },
  };
  const creators = {
    texto: (d) => `<div class="container cms-text reveal">${d.title ? `<h2>${esc(d.title)}</h2><span class="divider"></span>` : ""}${d.text ? `<p>${esc(d.text)}</p>` : ""}${d.button_text ? `<a class="btn btn-primary" ${linkOf({ link: d.button_link }) || 'href="#productos"'}>${esc(d.button_text)}</a>` : ""}</div>`,
    imagen: (d) => `<div class="container cms-img reveal">${d.img ? `${d.link ? `<a ${linkOf(d)}>` : ""}<img src="${src(d.img)}" alt="${esc(d.alt || "")}" loading="lazy">${d.link ? "</a>" : ""}` : ""}</div>`,
    imagen_texto: (d) => `<div class="container cms-it reveal${d.side === "derecha" ? " rev" : ""}"><div>${d.img ? `<img src="${src(d.img)}" alt="${esc(d.alt || "")}" loading="lazy">` : ""}</div><div>${d.title ? `<h2>${esc(d.title)}</h2>` : ""}${d.text ? `<p>${esc(d.text)}</p>` : ""}${d.button_text ? `<a class="btn btn-primary" ${linkOf({ link: d.button_link }) || 'href="#productos"'}>${esc(d.button_text)}</a>` : ""}</div></div>`,
    espaciador: (d) => `<div class="cms-spacer${d.line === "si" ? " line" : ""}" aria-hidden="true"></div>`,
    aviso: (d) => `<div class="cms-aviso">${d.link ? `<a ${linkOf(d)}>` : ""}${esc(d.text || "")}${d.link ? "</a>" : ""}</div>`,
  };
  // Estilo de cada sección (panel → Página web → Estilo). Todo validado: colores #rrggbb y números acotados.
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "");
  const num = (v, a, b) => { const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, Math.round(n))) : null; };
  const textOn = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111111" : "#ffffff"; };
  function applyStyle(el, d, type) {
    const st = d.style || {}, css = el.style;
    ["--sec-pt", "--sec-pb", "--sec-bg-l", "--sec-bg-d", "--sec-fg-l", "--sec-fg-d", "--sec-r", "--sp-h", "--sp-hm", "--sp-line"].forEach((k) => css.removeProperty(k));
    el.classList.remove("cms-styled", "has-pad", "has-bg", "cms-full", "cms-narrow", "cms-round", "al-left", "al-center", "al-right", "hide-mob", "hide-desk");
    const pt = num(st.pt, 0, 240), pb = num(st.pb, 0, 240);
    if (pt != null || pb != null) { el.classList.add("cms-styled", "has-pad"); css.setProperty("--sec-pt", `${pt ?? 0}px`); css.setProperty("--sec-pb", `${pb ?? 0}px`); }
    const bl = hex(st.bg), bd = hex(st.bg_dark) || bl;
    if (bl || bd) { el.classList.add("cms-styled", "has-bg"); css.setProperty("--sec-bg-l", bl || "transparent"); css.setProperty("--sec-bg-d", bd || "transparent");
      css.setProperty("--sec-fg-l", hex(st.fg) || (bl ? textOn(bl) : "inherit")); css.setProperty("--sec-fg-d", hex(st.fg_dark) || (bd ? textOn(bd) : "inherit")); }
    if (st.width === "completo") el.classList.add("cms-styled", "cms-full");
    if (st.width === "angosto") el.classList.add("cms-styled", "cms-narrow");
    const r = num(st.radius, 0, 60); if (r) { el.classList.add("cms-styled", "cms-round"); css.setProperty("--sec-r", `${r}px`); }
    if (["left", "center", "right"].includes(st.align)) el.classList.add("cms-styled", `al-${st.align}`);
    if (st.hide_mobile) el.classList.add("hide-mob");
    if (st.hide_desktop) el.classList.add("hide-desk");
    if (type === "espaciador") { css.setProperty("--sp-h", `${num(d.height, 0, 400) ?? 40}px`); css.setProperty("--sp-hm", `${num(d.height_mobile, 0, 400) ?? num(d.height, 0, 400) ?? 24}px`);
      if (hex(d.line_color)) css.setProperty("--sp-line", hex(d.line_color)); }
  }
  // Editor visual: tamaños de cada capa (sección / contenedor / tarjeta) y sombras por capas. Todo validado y acotado.
  // Capas: sección = el bloque entero; contenedor = su .container; tarjeta = la única caja dentro del contenedor (si la hay).
  function cmsLayers(el) {
    const cont = el.querySelector(":scope > .container") || el.querySelector(".container");
    const card = cont && cont.children.length === 1 ? cont.firstElementChild : null;
    return { sec: el, cont: cont || null, card };
  }
  const SHADOW_LAYERS = ["sec", "cont", "card"];
  function shadowCss(list, layer) {
    return (Array.isArray(list) ? list : []).slice(0, 8).filter((s) => s && s.on !== false && s.layer === layer).map((s) => {
      const c = hex(s.color) || "#000000", a = (num(s.a, 0, 100) ?? 40) / 100;
      const rgba = `rgba(${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)},${a})`;
      return `${s.inset ? "inset " : ""}${num(s.x, -200, 200) ?? 0}px ${num(s.y, -200, 200) ?? 0}px ${num(s.blur, 0, 300) ?? 0}px ${num(s.spread, -100, 150) ?? 0}px ${rgba}`;
    }).join(", ");
  }
  function applyBox(el, st) {
    (el.__cmsProps || []).forEach(([n, k]) => n.style.removeProperty(k));
    const set = []; el.__cmsProps = set;
    const put = (n, k, v) => { if (!n || v == null || v === "") return; n.style.setProperty(k, v, "important"); set.push([n, k]); };
    const L = cmsLayers(el);
    const px = (v, a, b) => { const n = num(v, a, b); return n == null ? null : `${n}px`; };
    put(L.sec, "min-height", st.sec_h ? px(st.sec_h, 0, 1600) : null);
    put(L.sec, "margin-top", st.sec_mt != null && st.sec_mt !== "" ? px(st.sec_mt, -300, 400) : null);
    put(L.sec, "margin-bottom", st.sec_mb != null && st.sec_mb !== "" ? px(st.sec_mb, -300, 400) : null);
    if (L.cont) put(L.cont, "max-width", st.cont_w ? px(st.cont_w, 200, 2400) : null);
    if (L.card) {
      const w = num(st.card_w, 10, 100); put(L.card, "width", w ? `${w}%` : null); if (w) put(L.card, "margin-inline", "auto");
      put(L.card, "min-height", st.card_h ? px(st.card_h, 0, 1600) : null);
      put(L.card, "padding-block", st.card_py != null && st.card_py !== "" ? px(st.card_py, 0, 300) : null);
      put(L.card, "padding-inline", st.card_px != null && st.card_px !== "" ? px(st.card_px, 0, 300) : null);
      put(L.card, "border-radius", st.card_r != null && st.card_r !== "" ? px(st.card_r, 0, 120) : null);
    }
    SHADOW_LAYERS.forEach((k) => { const sh = shadowCss(st.shadows, k); if (sh) put(L[k], "box-shadow", sh); });
    // "Sobresalir": la sección queda por encima de sus vecinas y no recorta sus sombras.
    if (st.over) { put(L.sec, "position", "relative"); put(L.sec, "z-index", "5"); put(L.sec, "overflow", "visible"); if (L.cont) put(L.cont, "overflow", "visible"); }
  }
  // Vista previa del editor visual (solo dentro del panel, en un iframe del mismo sitio): expone applySite para los cambios en vivo.
  if (window.parent !== window && /[?&]cms-edit=1/.test(location.search)) {
    try { if (window.parent.location.origin === location.origin) window.EXE_CMS = { applySite, cmsLayers }; } catch (e) { /* otro origen: nada */ }
  }
  function applySite(blocks) {
    const main = document.querySelector("main");
    document.querySelectorAll("[data-block-cms]").forEach((el) => el.remove());
    blocks.sort((a, b) => a.position - b.position).forEach((b) => {
      let el = document.querySelector(`[data-block="${CSS.escape(b.id)}"]`);
      if (!el && creators[b.type] && !PRODUCTS_PAGE) {
        el = document.createElement("section");
        el.className = b.type === "aviso" ? "cms-aviso-wrap" : "cms-block"; el.dataset.block = b.id; el.dataset.blockCms = "";
        el.innerHTML = creators[b.type](b.data || {});
      } else if (el && renderers[b.type]) { try { renderers[b.type](el, b.data || {}); } catch (e) { /* si un bloque falla, queda el contenido original */ } }
      if (!el) return;
      try { applyStyle(el, b.data || {}, b.type); applyBox(el, (b.data || {}).style || {}); } catch (e) { /* estilo inválido: se ignora */ }
      el.hidden = !b.active;
      main.appendChild(el);   // reordena según la posición
    });
    observeReveals();
    designZones();
  }
  /* ---------- Zonas tocables de las imágenes hechas en el editor (tabla designs) ----------
     Una imagen publicada desde el editor vive en .../disenos/...; si tiene enlaces, se dibujan encima como links
     transparentes (en % de la imagen, así sirven a cualquier tamaño). Solo se piden a la base si hay alguna. */
  const zoneCache = new Map();   // url → hotspots
  const zoneImgs = () => [...document.querySelectorAll("main img")].filter((i) => /\/disenos\/[^/]+\.webp/.test(i.getAttribute("src") || ""));
  async function designZones() {
    try {
      if (!cfg.supabaseUrl) return;
      const urls = [...new Set(zoneImgs().map((i) => i.getAttribute("src")))].filter((u) => !zoneCache.has(u)).slice(0, 30);
      if (urls.length) {
        const list = urls.map((u) => `"${u.replace(/["\\]/g, "")}"`).join(",");
        const r = await fetch(`${cfg.supabaseUrl}/rest/v1/designs?select=image_url,hotspots&image_url=in.(${encodeURIComponent(list)})`, { headers: { apikey: cfg.supabaseAnonKey } });
        const rows = r.ok ? await r.json() : [];
        urls.forEach((u) => zoneCache.set(u, []));
        rows.forEach((d) => zoneCache.set(d.image_url, Array.isArray(d.hotspots) ? d.hotspots : []));
      }
      paintZones();
    } catch (e) { /* sin zonas: la imagen sigue funcionando como antes */ }
  }
  const pct = (v) => `${Math.max(0, Math.min(100, Number(v) * 100 || 0)).toFixed(3)}%`;
  function zoneAttrs(k) {
    const v = String(k.v ?? "");
    switch (k.t) {
      case "product": return `href="#producto/${encodeURIComponent(v)}"`;
      case "products": return `href="#productos" data-dz-ids="${esc((Array.isArray(k.v) ? k.v : []).slice(0, 60).map(String).join(","))}"`;
      case "category": return `href="#productos" data-filter="${esc(v)}"`;
      case "brand": return `href="#productos" data-brand-tag="${esc(v)}"`;
      case "section": return v === "carrito" ? 'href="#" data-dz-cart="1"' : `href="#${v === "inicio" ? "" : esc(v.replace(/[^\w-]/g, ""))}"`;
      case "url": return /^https?:\/\/[^\s"<>]+$/i.test(v) ? `href="${esc(v)}"${k.tab ? ' target="_blank" rel="noopener"' : ""}` : "";
      case "whatsapp": return `href="${esc(waLink(v || "Hola EXE!"))}" target="_blank" rel="noopener"`;
      default: return "";
    }
  }
  function paintZones() {
    zoneImgs().forEach((img) => {
      const hs = zoneCache.get(img.getAttribute("src")) || [];
      const host = (img.closest("a") || img).parentElement;
      if (!host) return;
      let layer = host.querySelector(":scope > .dz-layer");
      if (!hs.length) { if (layer) layer.remove(); return; }
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      if (!layer) { layer = document.createElement("div"); layer.className = "dz-layer"; host.appendChild(layer); }
      layer.innerHTML = hs.slice(0, 40).map((h) => {
        const k = h.link || {}, attrs = zoneAttrs(k); if (!attrs) return "";
        const p = k.t === "product" ? products.find((x) => x.id === k.v) : null;
        if (k.t === "product" && k.hide && (!p || (tracksStock(p) && p.stock <= 0))) return "";
        const label = h.label || (p ? p.name : "Ver más");
        return `<a class="dz" ${attrs} style="left:${pct(h.x)};top:${pct(h.y)};width:${pct(h.w)};height:${pct(h.h)}" aria-label="${esc(label)}" title="${esc(label)}">${k.price && p ? `<span class="dz-price">${esc(priceLabel(p))}</span>` : ""}</a>`;
      }).join("");
      const place = () => Object.assign(layer.style, { left: img.offsetLeft + "px", top: img.offsetTop + "px", width: img.offsetWidth + "px", height: img.offsetHeight + "px" });
      place();
      if (!img.__dzObs && window.ResizeObserver) { img.__dzObs = new ResizeObserver(place); img.__dzObs.observe(img); }
    });
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-dz-cart]")) { e.preventDefault(); $("cartOpen").click(); } });
  /* ---------- Animaciones de entrada ---------- */
  const revealer = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); revealer.unobserve(en.target); } });
  }, { threshold: 0.12 });
  // Tarjetas de productos: aparecen antes de entrar en pantalla, así siempre se asoma la fila siguiente
  // y el cliente ve que hay más productos abajo (antes quedaba un hueco vacío hasta llegar)
  const cardRevealer = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); cardRevealer.unobserve(en.target); } });
  }, { threshold: 0, rootMargin: "0px 0px 260px 0px" });
  function observeReveals() {
    document.querySelectorAll(".reveal:not(.in)").forEach((el) => (el.classList.contains("card") ? cardRevealer : revealer).observe(el));
  }
  observeReveals();

  if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
    fetch(`${cfg.supabaseUrl}/rest/v1/site_blocks?select=id,type,position,active,data&page=eq.inicio&order=position`, { headers: { apikey: cfg.supabaseAnonKey } })
      .then((r) => (r.ok ? r.json() : Promise.reject())).then((rows) => { if (rows.length && !(window.EXE_CMS && window.EXE_CMS.draft)) applySite(rows); }).catch(() => {});
  }

  /* ---------- Contenido de config ---------- */
  const logos = cfg.brandLogos || [];
  // Carrusel de logos sin cortes en cualquier ancho (16:9, 21:9, 32:9…): cada mitad del track se repite hasta
  // cubrir la pantalla y la animación corre -50 %. Solo se recalcula si cambia la cantidad de copias necesarias.
  const logoBtn = (l, hidden) => `<button type="button" class="logo-btn" data-brand-tag="${esc(l.brand || l.name)}"${hidden ? ' tabindex="-1" aria-hidden="true"' : ""} title="Ver productos ${esc(l.brand || l.name)}" aria-label="Ver productos ${esc(l.brand || l.name)}"><img src="${esc(darkTheme() && l.srcDark ? l.srcDark : l.src)}" alt="${hidden ? "" : esc(l.name)}" width="150" height="134" decoding="async"></button>`;
  let logoCopies = 0;
  // Tema oscuro (elegido o del sistema): usa la versión srcDark de cada logo; si cambia el tema, se vuelven a armar.
  function darkTheme() { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; }
  const relogos = () => { logoCopies = 0; buildLogos(); };
  new MutationObserver(relogos).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", relogos);
  function buildLogos() {
    const track = $("logos"); if (!logos.length) return;
    const itemW = track.firstElementChild ? track.firstElementChild.getBoundingClientRect().width : Math.min(240, Math.min(1400, innerWidth) / 5);
    const copies = Math.max(1, Math.ceil(innerWidth / (itemW * logos.length)));   // copias por mitad
    if (copies === logoCopies) return;
    logoCopies = copies;
    const half = Array.from({ length: copies }, (_, c) => logos.map((l) => logoBtn(l, c > 0)).join("")).join("");
    track.innerHTML = half + half.replace(/<button type="button" class="logo-btn"(?![^>]*aria-hidden)/g, '<button type="button" class="logo-btn" tabindex="-1" aria-hidden="true"');
    track.style.setProperty("--logos-dur", `${Math.round(25 * copies)}s`);   // misma velocidad sin importar las copias
  }
  buildLogos(); buildLogos();   // la 2.ª pasada mide el ancho real de cada logo
  let logosTimer; addEventListener("resize", () => { clearTimeout(logosTimer); logosTimer = setTimeout(buildLogos, 250); });
  const waHello = waLink("Hola EXE! Quería hacer una consulta.");
  $("waDirect").href = waHello; $("waFloat").href = waHello; $("waFooter").href = waHello;
  $("mailFooter").href = `mailto:${cfg.email}`; $("mailFooter").textContent = cfg.email;
  $("socials").innerHTML = Object.entries(cfg.socials || {})
    .filter(([, url]) => url)
    .map(([name, url]) => `<a class="btn btn-outline" href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`).join("");
  $("year").textContent = new Date().getFullYear();

  /* ---------- Datos ---------- */
  // Catálogo: primero Supabase (lo que se edita en el panel se ve al instante); si falla, la copia products.json.
  // ask_price / ask_stock: mostrar "Consultar"; cart_ok: sin precio/stock se puede igual agregar al carrito
  // (sin stock + cart_ok = "a pedido", sin límite); hide_no_stock: no se muestra si el stock llega a 0.
  const fromDb = (r) => ({
    id: r.id, name: r.name, brand: r.brand, category: r.category, description: r.description, price: r.ask_price ? 0 : Number(r.price) || 0,
    // Valorado en dólares: el precio en pesos sigue al dólar del día (la tienda siempre muestra pesos)
    ...(!r.ask_price && r.price_usd != null && Number(r.price_usd) > 0 ? { priceUsd: Number(r.price_usd) } : {}),
    askStock: !!r.ask_stock, cartOk: r.cart_ok !== false, noStock: !r.ask_stock && r.show_stock && r.stock <= 0 && r.cart_ok !== false,
    ...(r.show_stock && !r.ask_stock && !(r.stock <= 0 && r.cart_ok !== false) ? { stock: r.stock } : {}), images: r.images && r.images.length ? r.images : (r.image ? [r.image] : []),
    specs: r.specs && r.specs.length ? r.specs : undefined, outlet: r.outlet, condition: r.condition, grade: r.grade || null, weightKg: Number(r.weight_kg) || 1,
    variants: r.variants && r.variants.length ? r.variants : undefined, tags: r.tags || [], compat: r.compat || [],
  });
  const loadDb = () => {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return Promise.reject();
    const cols = "id,name,brand,category,description,price,price_usd,stock,show_stock,image,images,specs,outlet,condition,grade,weight_kg,variants,tags,compat,ask_price,ask_stock,cart_ok,hide_no_stock";
    return fetch(`${cfg.supabaseUrl}/rest/v1/products?select=${cols}&active=eq.true&order=sort.asc,name.asc`, { headers: { apikey: cfg.supabaseAnonKey } })
      .then((r) => (r.ok ? r.json() : Promise.reject())).then((rows) => (rows.length ? rows.filter((r) => !(r.hide_no_stock && r.show_stock && r.stock <= 0)).map(fromDb) : Promise.reject()));
  };
  const loadJson = () => fetch("data/products.json", { cache: "no-cache" }).then((r) => r.json())
    .then((data) => data.filter((p) => p.active !== false));   // "active": false = sin stock: no se muestra ni se puede pedir
  // Datos estructurados para Google (tienda + lista de productos con precio y disponibilidad).
  // "Consultar precio" no publica precio; la foto y el link apuntan a la ficha del producto.
  function structuredData() {
    const base = location.origin + location.pathname.replace(/[^/]*$/, "");
    const abs = (u) => (u && /^https?:/.test(u) ? u : base + (u || "").replace(/^\.?\//, ""));
    const items = products.slice(0, 100).map((p, i) => {
      const prod = { "@type": "Product", name: p.name, url: `${base}p/${encodeURIComponent(p.id)}/`, sku: p.id,
        ...(p.brand ? { brand: { "@type": "Brand", name: p.brand } } : {}), ...(p.category ? { category: p.category } : {}),
        ...(p.images && p.images[0] ? { image: abs(p.images[0]) } : {}), ...(p.description ? { description: String(p.description).slice(0, 500) } : {}) };
      if (p.price > 0) prod.offers = { "@type": "Offer", priceCurrency: "ARS", price: p.price,
        availability: typeof p.stock === "number" && p.stock <= 0 ? "https://schema.org/OutOfStock" : p.noStock ? "https://schema.org/BackOrder" : "https://schema.org/InStock",
        itemCondition: p.outlet ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
        // Devoluciones: 10 días de arrepentimiento (Ley 24.240, art. 34), por correo o en el local; mismo dato que tools/share_pages.py
        hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy", applicableCountry: "AR", returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
          merchantReturnDays: 10, returnMethod: ["https://schema.org/ReturnByMail", "https://schema.org/ReturnInStore"], returnFees: "https://schema.org/FreeReturn" } };
      return { "@type": "ListItem", position: i + 1, item: prod };
    });
    const data = [{ "@context": "https://schema.org", "@type": "Store", name: "EXE", url: base, image: abs("assets/img/favicon.jpg"), telephone: "+54 9 11 3009 5254", email: "ventas@exe.com.ar", address: { "@type": "PostalAddress", addressCountry: "AR" } },
      { "@context": "https://schema.org", "@type": "ItemList", name: "Productos de EXE", itemListElement: items }];
    let s = document.getElementById("ldJson");
    if (!s) { s = document.createElement("script"); s.type = "application/ld+json"; s.id = "ldJson"; document.head.appendChild(s); }
    s.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
  }
  const loadPopular = () => !cfg.supabaseUrl ? Promise.resolve([]) : fetch(`${cfg.supabaseUrl}/rest/v1/rpc/popular_products`, { method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}` }, body: "{}" })
    .then((r) => (r.ok ? r.json() : [])).then((ids) => (Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : [])).catch(() => []);
  const popularReady = loadPopular();
  Promise.all([loadDb().catch(loadJson), gradesReady, popularReady.then((ids) => { popular = ids; })]).then(([data]) => data)
    // Los productos sin precio cargado no se muestran en la tienda (siguen en el panel; aparecen solos al ponerles precio)
    .then((data) => { products = data.filter((p) => Number(p.price) > 0); renderFilters(); renderBrandOptions(); renderProducts(); renderCart(); applyParams(); routeProduct(); routeBudget(); routeSearch(); routePc(); paintZones(); try { structuredData(); } catch (e) { /* no afecta la tienda */ } })
    .catch(() => { $("productGrid").innerHTML = `<p class="empty-state">No se pudieron cargar los productos.</p>`; });
})();

/* Al achicar/agrandar la ventana (o si cambia el alto de algo de arriba), mantener quieto lo que el
   usuario estaba mirando: sin saltos ni efecto de "scroll" hacia otra sección. */
(() => {
  let anchor = null, top = 0, lock = 0, t;
  const pick = () => {
    if (Date.now() < lock) return;
    if (scrollY < 10) { anchor = null; return; }
    const hh = (document.querySelector(".site-header") || {}).offsetHeight || 70;
    const el = document.elementFromPoint(innerWidth / 2, hh + 20);
    if (el && el !== document.body && el !== document.documentElement) { anchor = el; top = el.getBoundingClientRect().top; }
  };
  const fix = () => {
    if (!anchor || !anchor.isConnected) return;
    const d = anchor.getBoundingClientRect().top - top;
    if (Math.abs(d) > 1) { lock = Date.now() + 300; scrollTo({ top: scrollY + d, behavior: "instant" }); }
  };
  addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(pick, 120); }, { passive: true });
  addEventListener("resize", () => { lock = Date.now() + 500; fix(); });
  if (window.ResizeObserver) new ResizeObserver(() => { if (Date.now() < lock) fix(); }).observe(document.body);
  pick();
})();
