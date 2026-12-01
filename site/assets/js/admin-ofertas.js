// Panel → Ofertas de clientes (permiso offers.manage): lo que los clientes ofrecen vender o permutar.
// Un toque en el número abre WhatsApp sin agendar el contacto (wa.me) o llama (tel:).
(() => {
  const A = window.EXE_ADMIN;
  const { esc, money } = A;
  const STATUS = { nueva: "🆕 Nueva", contactado: "💬 Contactado", aceptada: "✅ Aceptada", rechazada: "❌ Rechazada", cerrada: "📁 Cerrada" };
  const MODE = { venta: "Vende", permuta: "Permuta", ambas: "Vende o permuta" };
  const COND = { nuevo: "Nuevo", como_nuevo: "Como nuevo", usado: "Usado, funciona bien", con_detalles: "Usado, con detalles", para_reparar: "Para reparar" };
  const PREF = { whatsapp: "WhatsApp", llamada: "Llamada", cualquiera: "WhatsApp o llamada" };
  let filter = "abiertas", list = [];

  // Número argentino → formato internacional para WhatsApp (54 9 + área + número, sin 0 ni 15)
  function waNumber(p) {
    let d = String(p || "").replace(/\D/g, "");
    if (String(p).trim().startsWith("+") || d.startsWith("54")) { d = d.replace(/^54(?!9)/, "549"); return d; }
    d = d.replace(/^0/, "");
    const m = d.match(/^(\d{2,4})15(\d{6,8})$/); if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2];
    return "549" + d;
  }
  const telHref = (p) => "tel:" + (String(p).trim().startsWith("+") ? "+" : "") + String(p).replace(/\D/g, "");
  const waHref = (o) => `https://wa.me/${waNumber(o.phone)}?text=${encodeURIComponent(`Hola ${o.contact_name.split(" ")[0]}, te escribimos de EXE por la oferta #${o.id} que nos hiciste (${o.items.map((i) => (i.qty > 1 ? `${i.qty}× ` : "") + i.title).join(", ")}).`)}`;

  function demo() {
    return [{ id: 3, created_at: "2026-11-30T14:10:00Z", status: "nueva", mode: "ambas", wants: "RTX 4070 Super", description: "Vienen de una PC de diseño, todas con caja.", contact_name: "Martín López", phone: "1123456789", contact_pref: "whatsapp", city: "Quilmes", email: "martin@mail.com",
      items: [{ category: "Placas de video", title: "ASUS Dual RTX 3070 8GB", qty: 4, unit_price: 350000, condition: "usado", details: "Sin minería, 1 año de uso, temperaturas 65°" }, { category: "Fuentes", title: "Corsair RM750", qty: 1, unit_price: 80000, condition: "como_nuevo", details: "" }] },
      { id: 2, created_at: "2026-11-28T10:00:00Z", status: "contactado", mode: "venta", contact_name: "Lucía Fernández", phone: "+5493415556677", contact_pref: "llamada", city: "Rosario", email: "lu@mail.com", admin_note: "Quedó en mandar fotos",
        items: [{ category: "Procesadores", title: "Ryzen 5 5600X", qty: 1, unit_price: 120000, condition: "usado", details: "Con cooler original" }] }];
  }
  async function load() {
    if (A.demo) return (list = demo());
    const { data, error } = await A.be.sb.rpc("admin_list_offers");
    if (error) throw error;
    return (list = data || []);
  }

  const card = (o) => {
    const tot = o.items.reduce((n, i) => n + i.qty * Number(i.unit_price), 0), units = o.items.reduce((n, i) => n + i.qty, 0);
    return `<article class="panel of-card" data-id="${o.id}">
      <header class="of-head"><div><b>#${o.id}</b> · ${new Date(o.created_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} · <span class="of-mode">${MODE[o.mode] || o.mode}</span></div>
        <span class="pill of-st-${esc(o.status)}">${STATUS[o.status] || esc(o.status)}</span></header>
      <div class="of-contact">
        <div><b>${esc(o.contact_name)}</b>${o.city ? ` · ${esc(o.city)}` : ""}<br><small>${esc(o.email || "")} · prefiere ${PREF[o.contact_pref] || "WhatsApp"}</small></div>
        <div class="of-btns">
          <a class="btn of-wa" href="${esc(waHref(o))}" target="_blank" rel="noopener">💬 WhatsApp</a>
          <a class="btn btn-outline of-tel" href="${esc(telHref(o.phone))}">📞 ${esc(o.phone)}</a>
        </div>
      </div>
      ${o.wants ? `<p class="of-wants">🔁 <b>Quiere a cambio:</b> ${esc(o.wants)}</p>` : ""}
      <div class="tbl-scroll"><table class="table of-items"><tr><th>Artículo</th><th>Estado</th><th>Cant.</th><th>Precio c/u</th><th>Subtotal</th></tr>
        ${o.items.map((i) => `<tr><td><small>${esc(i.category)}</small><br><b>${esc(i.title)}</b>${i.details ? `<div class="of-det">${esc(i.details)}</div>` : ""}</td><td>${COND[i.condition] || esc(i.condition)}</td><td>${i.qty}</td><td>${money(i.unit_price)}</td><td>${money(i.qty * i.unit_price)}</td></tr>`).join("")}
        <tr class="of-tot"><td colspan="2">Total pedido</td><td>${units}</td><td></td><td><b>${money(tot)}</b></td></tr></table></div>
      ${o.description ? `<p class="of-desc"><b>Descripción:</b> ${esc(o.description)}</p>` : ""}
      <form class="of-manage"><select name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === o.status ? "selected" : ""}>${v}</option>`).join("")}</select>
        <input name="note" maxlength="2000" placeholder="Nota interna (solo la ve el equipo)" value="${esc(o.admin_note || "")}">
        <button class="btn btn-primary">Guardar</button><span class="of-msg"></span></form>
    </article>`;
  };

  A.views.ofertas = async function () {
    await load();
    const open = (o) => ["nueva", "contactado"].includes(o.status);
    const shown = filter === "abiertas" ? list.filter(open) : filter === "todas" ? list : list.filter((o) => o.status === filter);
    const nNew = list.filter((o) => o.status === "nueva").length;
    const tab = (k, t) => `<button type="button" class="btn ${filter === k ? "btn-primary" : "btn-outline"}" data-of-filter="${k}">${t}</button>`;
    return `<p class="ed-hint" style="margin-top:0">Lo que los clientes te ofrecen vender o permutar desde <a href="../vender.html" target="_blank">exe.com.ar/vender.html</a>. Tocá <b>WhatsApp</b> para escribirles sin agendar el número, o el número para llamar.</p>
      <div class="of-filters">${tab("abiertas", `Pendientes (${list.filter(open).length})`)}${tab("nueva", `Nuevas (${nNew})`)}${tab("aceptada", "Aceptadas")}${tab("rechazada", "Rechazadas")}${tab("todas", `Todas (${list.length})`)}</div>
      ${shown.length ? shown.map(card).join("") : `<p class="notice info">No hay ofertas ${filter === "todas" ? "todavía" : "en esta lista"}.</p>`}`;
  };
  A.views.ofertas.after = () => {
    const v = A.$("view");
    v.querySelectorAll("[data-of-filter]").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.ofFilter; A.route(); }));
    v.querySelectorAll(".of-manage").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = Number(f.closest(".of-card").dataset.id), m = f.querySelector(".of-msg");
      if (A.demo) { m.textContent = "✓ Guardado (demo)"; return; }
      const { error } = await A.be.sb.rpc("admin_update_offer", { p_id: id, p_status: f.status.value, p_note: f.note.value });
      m.textContent = error ? error.message : "✓ Guardado";
      if (!error) setTimeout(() => A.route(), 700);
    }));
    // Al tocar WhatsApp o llamar, una oferta "nueva" pasa sola a "contactado"
    v.querySelectorAll(".of-wa, .of-tel").forEach((a) => a.addEventListener("click", () => {
      const c = a.closest(".of-card"), o = list.find((x) => x.id === Number(c.dataset.id));
      if (o && o.status === "nueva" && !A.demo) A.be.sb.rpc("admin_update_offer", { p_id: o.id, p_status: "contactado", p_note: o.admin_note || "" }).then(() => {});
    }));
  };
})();
