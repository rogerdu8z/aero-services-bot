// Aero Services — rendu du site vitrine à partir de window.AERO_SITE (généré par scripts/build-site.js).
(function () {
  const data = window.AERO_SITE;
  if (!data) return;
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  // Mini-markdown : **gras**, `code`, sauts de ligne.
  function inline(text) {
    return esc(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }
  function paragraphs(text) {
    return String(text || "").split(/\n+/).map(l => inline(l.trim())).filter(Boolean).join("<br>");
  }

  function bullets(value) {
    const lines = String(value || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const items = lines.map(l => l.replace(/^[•\-*]\s*/, ""));
    if (!items.length) return "";
    return "<ul>" + items.map(i => "<li>" + inline(i) + "</li>").join("") + "</ul>";
  }

  // ------------------------------ Stock ------------------------------
  const stock = String(data.config.stock || "disponible").toLowerCase();
  const pill = $("#stock-pill");
  const stockText = $("#stock-text");
  if (pill && stockText) {
    if (stock === "rupture" || stock === "indisponible" || stock === "out") {
      pill.classList.add("stock-out");
      stockText.textContent = "Stock momentanément indisponible";
    } else if (stock === "attente" || stock === "maintenance" || stock === "wait") {
      pill.classList.add("stock-wait");
      stockText.textContent = "Réapprovisionnement en cours";
    } else {
      stockText.textContent = "Stock disponible";
    }
  }

  // ------------------------------ Cartes cheat ------------------------------
  function shotBlock(cheat) {
    if (cheat.shots && cheat.shots.length) {
      const [main, ...rest] = cheat.shots;
      return `<div class="shots">
        <img class="shot-main" src="./${esc(main)}" alt="${esc(cheat.title)} — aperçu" loading="lazy">
        ${rest.length ? `<div class="shot-row">${rest.map(s => `<img src="./${esc(s)}" alt="${esc(cheat.title)} — capture" loading="lazy">`).join("")}</div>` : ""}
      </div>`;
    }
    return mockPreview(cheat);
  }

  // Aperçu stylisé pour les cheats sans captures (Aero Client — Minecraft).
  function mockPreview(cheat) {
    const feats = cheat.features || [];
    const row = (icon, name, sub, toggle) => `<div class="mc-row">
      <span class="mc-ic">${esc(icon)}</span>
      <div><b>${esc(name)}</b><small>${esc(sub)}</small></div>
      ${toggle ? `<span class="mc-toggle"></span>` : ""}
    </div>`;
    const txt = n => {
      const found = feats.find(f => String(f.name).toLowerCase().includes(n));
      return found ? found.value : "";
    };
    const rows = [
      row("⚙️", "Autoclicker", "1 – 20 CPS · aléatoire", true),
      row("🎯", "Aim Assist", "Vitesse 5 – 180 °/s · FOV 5 – 120°", true),
      row("🎛️", "Confort", "Raccourcis & menu en jeu", true),
      row("🔄", "Mises à jour", "Auto · dernière version", true),
    ].join("");
    const auto = txt("autoclicker");
    const speed = auto.includes("CPS") ? "1 – 20 CPS" : "1 – 20 CPS";
    return `<div class="mc-mock" aria-label="Aperçu Aero Client — Minecraft">
      <div class="mc-bar"><span class="mc-dot"></span><span class="mc-title">Aero Client · Minecraft</span><span class="mc-ver">v${esc(cheat.version || "1.0.0")}</span></div>
      <div class="mc-rows">${rows}</div>
      <div class="mc-slider"><span>Cadence</span><span class="mc-track"><i></i></span><b>${esc(speed)}</b></div>
      <div class="mc-foot"><span>● Injecté · Lunar Client 1.8.9</span><span>Module actif</span></div>
    </div>`;
  }

  function featureList(cheat) {
    if (!cheat.features || !cheat.features.length) return "";
    return `<div class="features">${cheat.features.map((f, idx) => `
      <details class="feature"${idx === 0 ? " open" : ""}>
        <summary><span>${esc(f.name)}</span><span class="chev">+</span></summary>
        ${bullets(f.value)}
      </details>`).join("")}</div>`;
  }

  function priceGrid(cheat) {
    if (!cheat.prices || !cheat.prices.length) return "";
    return `<div class="price-grid">${cheat.prices.map(p => `
      <div class="price-tile${p.best ? " best" : ""}">
        <span class="unit">${esc(p.unit)}</span>
        <span class="amount">${esc(p.price)}</span>
      </div>`).join("")}</div>`;
  }

  function cheatCard(cheat) {
    const invite = data.config.discordInvite || "#";
    const latest = cheat.latest && cheat.latest.version
      ? `<span class="cheat-latest">📝 Dernière maj v${esc(cheat.latest.version)}${cheat.latest.title ? " — " + esc(cheat.latest.title) : ""}</span>`
      : "";
    const label = `${cheat.emoji ? cheat.emoji + " " : ""}Commander ${cheat.label}`;
    return `<article class="cheat-card glass reveal" id="cheat-${esc(cheat.key)}">
      <header class="cheat-head">
        <span class="cheat-emoji">${esc(cheat.emoji || "🎮")}</span>
        <div class="cheat-titles">
          <h3>${esc(cheat.label)}</h3>
          <span class="cheat-game">${esc(cheat.game)}</span>
        </div>
        <span class="ver-pill">v${esc(cheat.version)}</span>
      </header>
      <div class="cheat-body">
        ${shotBlock(cheat)}
        ${cheat.tagline ? `<p class="tagline">${paragraphs(cheat.tagline)}</p>` : ""}
        ${latest}
        ${featureList(cheat)}
        ${priceGrid(cheat)}
        <div class="cheat-cta">
          <a class="btn btn-primary" href="${esc(invite)}" target="_blank" rel="noopener">🛒 Commander</a>
          <a class="btn btn-ghost" href="${esc(invite)}" target="_blank" rel="noopener">💬 Ticket Discord</a>
        </div>
        <p class="cheat-note">Commande via ticket Discord · paiement PayPal entre amis &amp; proches</p>
      </div>
    </article>`;
  }

  const grid = $("#cheat-grid");
  if (grid) grid.innerHTML = (data.cheats || []).map(cheatCard).join("");

  // ------------------------------ Tableau des prix ------------------------------
  const tableHost = $("#price-table");
  if (tableHost && (data.cheats || []).length) {
    const cheats = data.cheats;
    const units = data.units || ["1 jour", "1 semaine", "1 mois", "À vie"];
    const priceOf = (cheat, unit) => (cheat.prices.find(p => p.unit === unit) || {}).price || "—";
    const invite = data.config.discordInvite || "#";
    tableHost.innerHTML = `<div class="table-wrap">
      <table class="price-table">
        <thead>
          <tr>
            <th>Formule</th>
            ${cheats.map(c => `<th>${esc(c.emoji || "")} ${esc(c.short)}<span class="th-ver">v${esc(c.version)}</span></th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${units.map(unit => `<tr>
            <td>${esc(unit)}</td>
            ${cheats.map(c => `<td class="${unit === "À vie" ? "best-cell" : ""}">${esc(priceOf(c, unit))}${unit === "À vie" ? `<span class="tag-best">Best</span>` : ""}</td>`).join("")}
          </tr>`).join("")}
        </tbody>
        <tfoot>
          <tr>
            <td>Passer commande</td>
            ${cheats.map(c => `<td><a class="btn btn-primary btn-sm" href="${esc(invite)}" target="_blank" rel="noopener">🛒 ${esc(c.short)}</a></td>`).join("")}
          </tr>
        </tfoot>
      </table>
    </div>`;
  }

  // ------------------------------ Nav mobile ------------------------------
  const toggle = $("#nav-toggle");
  const nav = $("#nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    nav.addEventListener("click", e => {
      if (e.target.closest("a")) {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // ------------------------------ Reveal au scroll ------------------------------
  const items = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && items.length) {
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });
    items.forEach((el, idx) => { el.style.transitionDelay = Math.min(idx, 4) * 70 + "ms"; io.observe(el); });
  } else {
    items.forEach(el => el.classList.add("in"));
  }
})();
