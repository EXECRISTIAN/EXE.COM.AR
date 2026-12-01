// "Vendé o permutá tu hardware": el cliente (con cuenta) carga uno o más artículos con cantidad, precio por unidad
// y detalles. La oferta la guarda la base (submit_offer) y EXE la ve en el panel → Ofertas de clientes.
(() => {
  const $ = (id) => document.getElementById(id);
  const be = window.EXE_BACKEND;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = (n) => "$" + Math.round(Number(n || 0)).toLocaleString("es-AR");
  const num = (v) => { const t = String(v ?? "").replace(/[^\d,]/g, "").replace(",", "."); const n = t ? Number(t) : NaN; return isFinite(n) ? n : NaN; };
  const STATUS = { nueva: "Recibida", contactado: "Te contactamos", aceptada: "Aceptada", rechazada: "No aceptada", cerrada: "Cerrada" };
  const form = $("sellForm");

  function renum() {
    const items = [...$("sellItems").children];
    items.forEach((f, i) => { f.querySelector(".n").textContent = items.length > 1 ? i + 1 : ""; f.querySelector(".sell-del").hidden = items.length < 2; });
    total();
  }
  function addItem(focus) {
    const f = $("itemTpl").content.firstElementChild.cloneNode(true);
    f.querySelector(".sell-del").addEventListener("click", () => { f.remove(); renum(); });
    $("sellItems").append(f); renum();
    if (focus) f.querySelector("[name=title]").focus();
  }
  function total() {
    let sum = 0, units = 0;
    for (const f of $("sellItems").children) {
      const q = Math.max(1, parseInt(f.querySelector("[name=qty]").value, 10) || 1), p = num(f.querySelector("[name=unit_price]").value);
      f.querySelector(".sell-sub").textContent = q > 1 && p > 0 ? `${q} unidades × ${money(p)} = ${money(q * p)}` : "";
      units += q; if (p > 0) sum += q * p;
    }
    $("sellTotal").textContent = sum > 0 ? `Total pedido: ${money(sum)} (${units} ${units === 1 ? "unidad" : "unidades"})` : "";
  }
  $("sellItems").addEventListener("input", total);
  // Precio con puntos de miles mientras se escribe
  $("sellItems").addEventListener("change", (e) => {
    if (e.target.name === "unit_price") { const n = num(e.target.value); if (n > 0) e.target.value = n.toLocaleString("es-AR"); }
  });
  $("addItem").addEventListener("click", () => addItem(true));
  form.addEventListener("change", (e) => { if (e.target.name === "mode") $("wantsField").hidden = e.target.value === "venta"; });

  function msg(t, kind = "error") { const m = $("sellMsg"); m.textContent = t; m.className = `notice ${kind}`; m.hidden = !t; }

  form.addEventListener("submit", async (e) => {
    e.preventDefault(); msg("");
    const fd = new FormData(form);
    const items = [...$("sellItems").children].map((f) => ({
      category: f.querySelector("[name=category]").value,
      title: f.querySelector("[name=title]").value.trim(),
      qty: parseInt(f.querySelector("[name=qty]").value, 10),
      unit_price: num(f.querySelector("[name=unit_price]").value),
      condition: f.querySelector("[name=condition]").value,
      details: f.querySelector("[name=details]").value.trim(),
    }));
    const bad = items.findIndex((i) => i.title.length < 2 || !(i.qty >= 1 && i.qty <= 100) || !(i.unit_price >= 0));
    if (bad >= 0) {
      const f = $("sellItems").children[bad];
      const el = items[bad].title.length < 2 ? "title" : !(items[bad].qty >= 1 && items[bad].qty <= 100) ? "qty" : "unit_price";
      f.querySelector(`[name=${el}]`).focus();
      return msg(`Revisá el artículo ${bad + 1}: falta ${el === "title" ? "la marca y el modelo" : el === "qty" ? "la cantidad (1 a 100)" : "el precio por unidad"}.`);
    }
    const phone = String(fd.get("phone") || "").replace(/[^\d+]/g, "");
    if (String(fd.get("contact_name") || "").trim().length < 2) { form.contact_name.focus(); return msg("Escribí tu nombre."); }
    if (!/^\+?\d{8,15}$/.test(phone)) { form.phone.focus(); return msg("Revisá el teléfono: con código de área, sin 0 ni 15 (ej: 11 2345-6789)."); }
    const btn = $("sellSend"); btn.disabled = true; btn.textContent = "Enviando…";
    const offer = { mode: fd.get("mode"), wants: fd.get("mode") === "venta" ? "" : fd.get("wants"), description: fd.get("description"),
      contact_name: fd.get("contact_name"), phone, city: fd.get("city"), contact_pref: fd.get("contact_pref") };
    const { error } = await be.sb.rpc("submit_offer", { p_offer: offer, p_items: items });
    btn.disabled = false; btn.textContent = "Enviar oferta";
    if (error) return msg(error.message);
    $("doneTel").textContent = fd.get("phone");
    form.hidden = true; $("sellDone").hidden = false; $("sellDone").scrollIntoView({ behavior: "smooth", block: "center" });
    loadMine();
  });
  $("sellAgain").addEventListener("click", () => {
    const keep = { contact_name: form.contact_name.value, phone: form.phone.value, city: form.city.value, contact_pref: form.contact_pref.value };
    form.reset(); for (const k in keep) form[k].value = keep[k];
    $("sellItems").innerHTML = ""; addItem(); $("wantsField").hidden = true;
    $("sellDone").hidden = true; form.hidden = false;
  });

  async function loadMine() {
    const { data } = await be.sb.rpc("my_offers");
    const list = data || [];
    $("myOffers").innerHTML = list.length ? `<h2 class="sell-h2">Mis ofertas</h2><ul class="sell-mine">${list.map((o) => `<li>
      <div><b>#${o.id}</b> · ${new Date(o.created_at).toLocaleDateString("es-AR")} <span class="pill of-st-${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span></div>
      <small>${o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${esc(i.title)} (${money(i.unit_price)} c/u)`).join(" · ")}</small>
      ${["nueva", "contactado"].includes(o.status) ? `<button type="button" class="link-btn" data-cancel="${o.id}">Retirar oferta</button>` : ""}</li>`).join("")}</ul>` : "";
  }
  $("myOffers").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-cancel]")?.dataset.cancel; if (!id) return;
    if (e.target.dataset.sure !== "1") { e.target.dataset.sure = "1"; e.target.textContent = "¿Seguro? Tocá de nuevo para retirarla"; return; }
    const { error } = await be.sb.rpc("cancel_my_offer", { p_id: Number(id) });
    if (error) alert(error.message); loadMine();
  });

  (async () => {
    if (!be) { $("sellOffline").hidden = false; return; }
    const user = await be.user().catch(() => null);
    if (!user) { $("sellGuest").hidden = false; return; }
    addItem();
    const { data: p } = await be.sb.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle();
    if (p?.full_name) form.contact_name.value = p.full_name;
    if (p?.phone) form.phone.value = p.phone;
    form.hidden = false;
    loadMine();
  })();
})();
