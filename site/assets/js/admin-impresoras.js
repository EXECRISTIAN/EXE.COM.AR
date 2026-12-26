// Panel → 🖨️ Impresoras (permiso printers.access, solo el rol administrador).
// Abre impresoras.exe.com.ar con un pase de un solo uso que da la base (printer_ticket, migración 0049).
// El pase viaja después del "#": no llega a ningún servidor ni queda en registros, y vence en 60 segundos.
// La seguridad está en la base y en el servidor de las impresoras: este archivo solo muestra el botón.
(() => {
  const A = window.EXE_ADMIN;
  const { $ } = A;
  const HOST = "https://impresoras.exe.com.ar";

  A.views.impresoras = async function () {
    return `<div class="panel"><h3>Ender 3 V2 Neo y Ender 3 V2</h3>
      <p>Ver el estado, subir archivos, imprimir, pausar y cancelar desde cualquier computadora o celular.</p>
      <p><button type="button" class="btn btn-primary" id="prnOpen">Abrir impresoras</button></p>
      <p class="notice error" id="prnMsg" role="alert" hidden></p></div>
      <p class="notice info">Solo entran los usuarios con el rol <b>administrador</b> y verificación en dos pasos. Si cerrás la sesión de la web o se le saca el rol a alguien, el acceso se corta en segundos. Lo que se está imprimiendo sigue.</p>`;
  };

  A.views.impresoras.after = () => {
    const btn = $("prnOpen"), msg = $("prnMsg");
    const say = (t) => { msg.hidden = !t; msg.textContent = t || ""; };
    btn.onclick = async () => {
      say("");
      if (A.demo) return say("Modo demo: acá se abrirían las impresoras.");
      // La pestaña se abre en el mismo clic: si se abre después de esperar a la base, el navegador la bloquea.
      const tab = window.open("", "_blank");
      if (tab) tab.opener = null;
      btn.disabled = true;
      try {
        const { data, error } = await A.be.sb.rpc("printer_ticket");
        if (error) throw error;
        const url = `${HOST}/__entrar#t=${encodeURIComponent(data)}`;
        if (tab) tab.location.replace(url); else location.href = url;
      } catch (e) {
        if (tab) tab.close();
        if (e.code === "42501" && await verifyAgain()) say("Identidad confirmada. Tocá de nuevo «Abrir impresoras».");
        else say(e.message || "No se pudo abrir. Probá de nuevo.");
      } finally { btn.disabled = false; }
    };
  };

  // Venció la verificación (12 h) con el panel abierto: se pide el código sin perder la pantalla
  async function verifyAgain() {
    const st = window.EXE_MFA && await window.EXE_MFA.staffStatus().catch(() => null);
    if (!st || st.verified || !st.alive) return false;
    const d = document.createElement("dialog"); d.className = "confirm"; document.body.appendChild(d); d.showModal();
    const ok = await window.EXE_MFA.staffGate(d).catch(() => false);
    d.remove();
    return ok;
  }
})();
