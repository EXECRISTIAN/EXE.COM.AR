// Supermoderador y Panel → Aprobaciones.
//
// · Supermoderador (rol con "needs_approval"): ve el panel como un administrador, pero cada cambio que intenta se
//   convierte en un PEDIDO DE CAMBIO con el detalle de qué quiere modificar y cómo. La base de datos igual le niega
//   cualquier escritura (has_perm solo vale en lecturas), así que esto no se puede saltear tocando el navegador.
// · Administrador (permiso changes.approve): ve los pedidos con el antes y el después, y al APROBAR el panel ejecuta
//   exactamente esas operaciones con la sesión del administrador (pasan por todos sus controles normales).
(() => {
  const A = window.EXE_ADMIN;
  if (!A) return;
  const { esc, $ } = A;
  const WRITE = new Set(["insert", "update", "upsert", "delete"]);
  const FILTERS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "is", "in", "contains", "match", "not", "or", "filter"]);
  // Lo de seguridad de la propia sesión (verificación en dos pasos, dispositivos) nunca se convierte en pedido
  const PASS_TABLES = new Set(["session_devices", "login_qr", "mfa_link_codes", "mfa_approvers", "security_events"]);
  const PASS_RPC = /(mfa|session|device|dispositivo|login|staff|request_change|cancel_change|list_changes|readonly_rpcs|my_)/i;
  const LABEL = {
    products: "Productos", product_costs: "Costos de productos", product_sources: "Links de compra", site_blocks: "Página web",
    fx_settings: "Dólar", orders: "Pedidos", order_items: "Ítems de pedidos", email_templates: "Emails automáticos",
    promo_codes: "Códigos de descuento", promo_settings: "Códigos personales", panel_vocab: "Vocabulario del panel",
    integrations: "Integraciones", finance_modules: "Finanzas", expenses: "Gastos", designs: "Diseños", reports: "Reportes",
    report_settings: "Reportes automáticos", outlet_settings: "Outlet", outlet_grades: "Grados outlet", offers: "Ofertas de clientes",
  };
  const ACTION = { insert: "agregar", update: "modificar", upsert: "guardar", delete: "borrar" };
  const short = (v, n = 160) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + "…" : s; };

  // ---------- Texto legible de una operación ("qué y cómo") ----------
  function describe(op) {
    if (op.kind === "rpc") return `Acción "${op.fn}"${op.args && Object.keys(op.args).length ? `: ${short(op.args, 300)}` : ""}`;
    const w = op.calls.find(([m]) => WRITE.has(m)) || [];
    const where = op.calls.filter(([m]) => FILTERS.has(m)).map(([m, a]) => (m === "eq" ? `${a[0]} = ${short(a[1], 60)}` : `${a[0]} ${m} ${short(a.slice(1), 60)}`)).join(", ");
    const vals = w[1] && w[1][0];
    const what = vals == null ? "" : Array.isArray(vals) ? `${vals.length} fila(s): ${short(vals, 300)}`
      : Object.entries(vals).map(([k, v]) => `${k} → ${short(v, 80)}`).join("; ");
    return `${LABEL[op.table] || op.table}: ${ACTION[w[0]] || w[0]}${what ? ` (${what})` : ""}${where ? ` donde ${where}` : ""}`;
  }

  // ---------- Supermoderador: los cambios se juntan y se envían como un pedido ----------
  let queue = [], timer = null;
  function propose(op) {
    return new Promise((resolve) => { queue.push({ op, resolve }); clearTimeout(timer); timer = setTimeout(flush, 500); });
  }
  async function flush() {
    const items = queue; queue = [];
    if (!items.length) return;
    const summary = items.map((x, i) => `${items.length > 1 ? `${i + 1}. ` : ""}${describe(x.op)}`).join("\n");
    const reason = await askReason(summary);
    const done = (error) => items.forEach((x) => x.resolve({ data: null, error, count: null, status: 202 }));
    if (reason === null) return done({ message: "Cambio cancelado: no se envió el pedido.", code: "CANCELLED" });
    const ops = items.map((x) => x.op);
    const { data, error } = await A.be.sb.__rpc("request_change", { p_summary: summary, p_reason: reason, p_ops: ops, p_section: location.hash.slice(1, 60) });
    if (error) return done({ message: error.message });
    toast(`📨 Pedido #${data} enviado. El cambio se aplica cuando lo apruebe un administrador.`);
    done({ message: `📨 Pedido de cambio #${data} enviado para aprobación (todavía no se aplicó).`, code: "PENDING_APPROVAL" });
    badge();
  }
  function askReason(summary) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog"); d.className = "confirm ap-dialog";
      d.innerHTML = `<form method="dialog"><h2>Pedido de cambio</h2>
        <p class="ed-hint">Tu usuario necesita aprobación: esto se envía al administrador y se aplica cuando lo apruebe.</p>
        <pre class="ap-sum">${esc(summary)}</pre>
        <label class="field">¿Por qué querés hacer este cambio? (opcional)<textarea name="r" rows="3" maxlength="1000"></textarea></label>
        <div class="ap-acts"><button class="btn btn-primary" value="ok">Enviar pedido</button><button class="btn btn-outline" value="no">Cancelar</button></div></form>`;
      document.body.appendChild(d); d.showModal();
      d.addEventListener("close", () => { const ok = d.returnValue === "ok"; const r = d.querySelector("textarea").value; d.remove(); resolve(ok ? r : null); });
    });
  }
  function toast(t) {
    const n = document.createElement("div"); n.className = "ap-toast"; n.textContent = t; document.body.appendChild(n);
    setTimeout(() => n.classList.add("in"), 10); setTimeout(() => { n.classList.remove("in"); setTimeout(() => n.remove(), 400); }, 6000);
  }

  // Envuelve el cliente: lecturas igual que siempre; escrituras → pedido
  function recorder(op, run) {
    const p = new Proxy(function () {}, {
      get(_, k) {
        if (k === "then") return (ok, ko) => (op.kind === "rpc" || op.calls.some(([m]) => WRITE.has(m)) ? propose(op) : run(op)).then(ok, ko);
        if (k === "catch") return (ko) => p.then(undefined, ko);
        if (k === "finally") return (f) => p.then((v) => { f(); return v; }, (e) => { f(); throw e; });
        return (...args) => { op.calls.push([k, JSON.parse(JSON.stringify(args))]); return p; };
      },
    });
    return p;
  }
  async function install() {
    const sb = A.be.sb; if (sb.__rpc) return;
    const from = sb.from.bind(sb), rpc = sb.rpc.bind(sb);
    sb.__from = from; sb.__rpc = rpc;
    const { data: ro } = await rpc("readonly_rpcs");
    const readonly = new Set(ro || []);
    const replay = (op) => { let q = op.kind === "rpc" ? rpc(op.fn, op.args, op.opts) : from(op.table); for (const [m, a] of op.calls) q = q[m](...a); return q; };
    sb.from = (table) => (PASS_TABLES.has(table) ? from(table) : recorder({ kind: "from", table, calls: [] }, replay));
    sb.rpc = (fn, args, opts) => (readonly.has(fn) || PASS_RPC.test(fn) ? rpc(fn, args, opts)
      : recorder({ kind: "rpc", fn, args: args ? JSON.parse(JSON.stringify(args)) : {}, calls: [] }, replay));
    const b = document.createElement("p"); b.className = "notice info ap-banner";
    b.innerHTML = "🛡️ Sos <b>supermoderador</b>: podés ver todo y proponer cambios. Cada cambio se envía como pedido y se aplica cuando lo aprueba un administrador. Seguí su estado en <a href=\"#aprobaciones\">Aprobaciones</a>.";
    document.querySelector(".admin-main")?.insertBefore(b, $("view"));
  }

  // ---------- Panel → Aprobaciones ----------
  const ST = { pending: "⏳ Pendiente", approved: "✅ Aprobado", rejected: "❌ Rechazado", failed: "⚠️ Falló al aplicar", cancelled: "🚫 Cancelado" };
  let filter = "pending", list = [];
  const canApprove = () => A.perms.has("changes.approve") && !A.proposer;
  async function before(op) {
    // Valores actuales de lo que se quiere modificar (para mostrar "antes → después")
    if (op.kind !== "from") return null;
    const w = op.calls.find(([m]) => WRITE.has(m)); if (!w || w[0] !== "update" || !w[1][0]) return null;
    const cols = Object.keys(w[1][0]); let q = A.be.sb.from(op.table).select(cols.join(","));
    for (const [m, a] of op.calls) if (FILTERS.has(m)) q = q[m](...a);
    const { data } = await q.limit(5); return data;
  }
  async function card(c) {
    let diff = "";
    if (c.status === "pending" && canApprove()) {
      for (const op of c.ops) {
        const rows = await before(op).catch(() => null); if (!rows || !rows.length) continue;
        const after = op.calls.find(([m]) => m === "update")[1][0];
        diff += `<div class="tbl-scroll"><table class="table ap-diff"><tr><th>${esc(LABEL[op.table] || op.table)}</th><th>Antes</th><th>Después</th></tr>${
          Object.keys(after).map((k) => `<tr${JSON.stringify(rows[0][k]) !== JSON.stringify(after[k]) ? ' class="ap-chg"' : ""}><td>${esc(k)}</td><td>${esc(short(rows[0][k], 200))}</td><td><b>${esc(short(after[k], 200))}</b></td></tr>`).join("")}</table></div>`;
      }
    }
    return `<article class="panel ap-card" data-id="${c.id}">
      <header class="of-head"><div><b>#${c.id}</b> · ${new Date(c.created_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} · ${esc(c.requester_name || c.requester || "")}${c.section ? ` · <small>sección ${esc(c.section)}</small>` : ""}</div>
        <span class="pill ap-st-${esc(c.status)}">${ST[c.status] || esc(c.status)}</span></header>
      <div><b>Qué quiere cambiar y cómo:</b><pre class="ap-sum">${esc(c.summary)}</pre></div>
      ${diff}
      ${c.reason ? `<p><b>Motivo:</b> ${esc(c.reason)}</p>` : ""}
      ${c.decision_note ? `<p><b>Nota de la decisión:</b> ${esc(c.decision_note)}</p>` : ""}
      ${c.result && c.status === "failed" ? `<p class="notice error">${esc(c.result)}</p>` : ""}
      ${c.status === "pending" && canApprove() ? `<form class="of-manage ap-decide"><input name="note" maxlength="1000" placeholder="Nota (opcional; se la ve quien pidió)">
        <button class="btn btn-primary" value="approve">Aprobar y aplicar</button><button class="btn btn-outline" value="reject">Rechazar</button><span class="of-msg"></span></form>` : ""}
      ${c.status === "pending" && A.proposer ? `<button type="button" class="link-btn" data-ap-cancel="${c.id}">Cancelar pedido</button>` : ""}
    </article>`;
  }
  A.views.aprobaciones = async function () {
    if (A.demo) list = [{ id: 1, created_at: new Date().toISOString(), requester_name: "Bernardo", status: "pending", section: "editar/rtx-3090",
      summary: "Productos: modificar (price → 1550000; stock → 2) donde id = rtx-3090", reason: "Bajó el precio del proveedor", ops: [] }];
    else { const { data, error } = await A.be.sb.rpc("list_changes", { p_status: null }); if (error) throw error; list = data || []; }
    const shown = filter === "todas" ? list : list.filter((c) => c.status === filter);
    const tab = (k, t) => `<button type="button" class="btn ${filter === k ? "btn-primary" : "btn-outline"}" data-ap-filter="${k}">${t}</button>`;
    const n = (s) => list.filter((c) => c.status === s).length;
    return `<p class="ed-hint" style="margin-top:0">${canApprove() ? "Pedidos de cambio de los supermoderadores. <b>Aprobar</b> aplica el cambio con tu usuario; <b>Rechazar</b> lo descarta." : "Tus pedidos de cambio y su estado. Se aplican cuando los aprueba un administrador."}</p>
      <div class="of-filters">${tab("pending", `Pendientes (${n("pending")})`)}${tab("approved", "Aprobados")}${tab("rejected", "Rechazados")}${tab("failed", "Con error")}${tab("todas", `Todos (${list.length})`)}</div>
      ${shown.length ? (await Promise.all(shown.map(card))).join("") : `<p class="notice info">No hay pedidos en esta lista.</p>`}`;
  };
  A.views.aprobaciones.after = () => {
    const v = $("view");
    v.querySelectorAll("[data-ap-filter]").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.apFilter; A.route(); }));
    v.querySelectorAll("[data-ap-cancel]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await A.be.sb.rpc("cancel_change", { p_id: Number(b.dataset.apCancel) }); if (error) return alert(error.message); A.route(); badge();
    }));
    v.querySelectorAll(".ap-decide").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const act = e.submitter?.value, id = Number(f.closest(".ap-card").dataset.id), m = f.querySelector(".of-msg");
      const c = list.find((x) => x.id === id); if (!c || A.demo) return (m.textContent = "Demo: no se aplica");
      f.querySelectorAll("button").forEach((b) => (b.disabled = true));
      const note = f.note.value;
      if (act === "reject") {
        const { error } = await A.be.sb.rpc("decide_change", { p_id: id, p_status: "rejected", p_note: note });
        m.textContent = error ? error.message : "Rechazado"; return setTimeout(() => { A.route(); badge(); }, 600);
      }
      // Aprobar: se ejecuta cada operación con la sesión del administrador, en orden
      m.textContent = "Aplicando…"; let fail = null, okN = 0;
      for (const op of c.ops) {
        let q = op.kind === "rpc" ? A.be.sb.rpc(op.fn, op.args) : A.be.sb.from(op.table);
        for (const [mm, a] of op.calls || []) q = q[mm](...a);
        const r = await q.then((x) => x, (er) => ({ error: er }));
        if (r.error) { fail = `Paso ${okN + 1}: ${r.error.message}`; break; }
        okN++;
      }
      const res = fail ? `${fail}${okN ? ` (los ${okN} pasos anteriores sí se aplicaron)` : ""}` : `Aplicado: ${okN} paso(s)`;
      const { error } = await A.be.sb.rpc("decide_change", { p_id: id, p_status: fail ? "failed" : "approved", p_note: note, p_result: res });
      m.textContent = error ? error.message : fail ? `⚠️ ${res}` : "✅ Aprobado y aplicado";
      setTimeout(() => { A.route(); badge(); }, 900);
    }));
  };

  // Cantidad de pendientes en el menú
  async function badge() {
    const a = document.querySelector('.side-nav [href="#aprobaciones"]'); if (!a || A.demo) return;
    const { data } = await A.be.sb.rpc("list_changes", { p_status: "pending" });
    let s = a.querySelector(".ap-badge"); const n = (data || []).length;
    if (!s) { s = document.createElement("span"); s.className = "ap-badge"; a.appendChild(s); }
    s.textContent = n; s.hidden = !n;
  }
  window.EXE_APPROVALS = { install, badge };
})();
