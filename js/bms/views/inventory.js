/* ============================================================
   INVENTORY
   ============================================================ */

import {
  state, money, num, esc, icon, todayKey, fmtDay, sumBy, debounce,
  matchesSearch, openModal, confirmDialog, toast, createRecord,
  loadAll, logActivity, adjustStock, productById, downloadCSV,
  lowStockProducts, stockValue, printHTML, businessHeader
} from "../core.js";

const filters = { search: "", status: "" };

function stockStatus(product) {
  const qty = num(product.qty);
  const min = num(product.minQty);
  if (qty <= 0) return "out";
  if (qty <= min) return "low";
  return "ok";
}

function visibleProducts() {
  return state.products
    .filter((p) => p.active !== false)
    .filter((p) => {
      if (filters.status && stockStatus(p) !== filters.status) return false;
      return matchesSearch(p, filters.search, ["name", "code", "category", "supplier"]);
    })
    .sort((a, b) => {
      const order = { out: 0, low: 1, ok: 2 };
      const diff = order[stockStatus(a)] - order[stockStatus(b)];
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
}

function openRestockModal(product) {
  const suppliers = state.suppliers.map((s) => s.name);
  openModal({
    title: "Restock product",
    subtitle: product.name,
    body: `
      <div class="alert info" style="margin-bottom:16px">
        ${icon("box", 18)}
        <div>Currently <strong>${num(product.qty)}</strong> in stock · minimum ${num(product.minQty)}</div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="r-qty">Quantity received</label>
          <input type="number" id="r-qty" min="1" step="1" required placeholder="0">
        </div>
        <div class="field">
          <label for="r-cost">Unit cost</label>
          <input type="number" id="r-cost" min="0" step="0.01" value="${num(product.buyPrice)}">
        </div>
        <div class="field">
          <label for="r-supplier">Supplier</label>
          <input list="restock-suppliers" id="r-supplier" value="${esc(product.supplier || "")}" placeholder="Supplier name">
          <datalist id="restock-suppliers">
            ${suppliers.map((s) => `<option value="${esc(s)}"></option>`).join("")}
          </datalist>
        </div>
        <div class="field">
          <label for="r-date">Date received</label>
          <input type="date" id="r-date" max="${todayKey()}" value="${todayKey()}">
        </div>
        <div class="field span-2">
          <label for="r-note">Note (optional)</label>
          <input type="text" id="r-note" placeholder="e.g. Invoice 1042, delivered by owner">
        </div>
      </div>
    `,
    submitLabel: "Add to stock",
    onSubmit: async (form) => {
      const qty = Math.floor(Number(form.querySelector("#r-qty").value) || 0);
      const unitCost = Number(form.querySelector("#r-cost").value) || 0;
      const supplier = form.querySelector("#r-supplier").value.trim();
      const date = form.querySelector("#r-date").value || todayKey();
      const note = form.querySelector("#r-note").value.trim();

      if (qty <= 0) { toast("Enter how many units were received.", "error"); return true; }

      await adjustStock(product.id, qty, {
        type: "in",
        note: note || `Restock${supplier ? ` from ${supplier}` : ""}`,
        date
      });

      await createRecord("purchases", {
        productId: product.id,
        product: product.name,
        qty,
        unitCost,
        total: Number((qty * unitCost).toFixed(2)),
        supplier,
        date,
        employee: state.name,
        createdAt: new Date()
      });

      if (unitCost > 0) {
        await createRecord("expenses", {
          description: `Stock purchase — ${product.name} × ${qty}`,
          amount: Number((qty * unitCost).toFixed(2)),
          category: "Stock Purchase",
          date,
          payment: "Cash",
          employee: state.name,
          createdAt: new Date()
        });
      }

      await logActivity("Stock received", `${product.name} +${qty}${supplier ? ` from ${supplier}` : ""}`, "inventory");
      await loadAll();
      toast(`Added ${qty} unit(s) of ${product.name}.`, "success");
      return false;
    }
  });
}

function openDamageModal(product) {
  openModal({
    title: "Record damaged goods",
    subtitle: product.name,
    body: `
      <div class="alert warn" style="margin-bottom:16px">
        ${icon("warning", 18)}
        <div>Damaged units are removed from available stock and tracked separately.</div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="d-qty">Units damaged</label>
          <input type="number" id="d-qty" min="1" step="1" required placeholder="0" max="${num(product.qty)}">
        </div>
        <div class="field">
          <label for="d-date">Date</label>
          <input type="date" id="d-date" max="${todayKey()}" value="${todayKey()}">
        </div>
        <div class="field span-2">
          <label for="d-reason">Reason</label>
          <select id="d-reason">
            <option>Torn / broken</option>
            <option>Water damage</option>
            <option>Expired</option>
            <option>Lost</option>
            <option>Other</option>
          </select>
        </div>
        <div class="field span-2">
          <label for="d-note">Details (optional)</label>
          <input type="text" id="d-note" placeholder="What happened?">
        </div>
      </div>
    `,
    submitLabel: "Record damage",
    onSubmit: async (form) => {
      const qty = Math.floor(Number(form.querySelector("#d-qty").value) || 0);
      const reason = form.querySelector("#d-reason").value;
      const note = form.querySelector("#d-note").value.trim();
      const date = form.querySelector("#d-date").value || todayKey();

      if (qty <= 0) { toast("Enter how many units were damaged.", "error"); return true; }
      if (qty > num(product.qty)) {
        toast(`Only ${num(product.qty)} unit(s) are in stock.`, "error");
        return true;
      }

      await adjustStock(product.id, -qty, {
        type: "damaged",
        damagedDelta: qty,
        note: [reason, note].filter(Boolean).join(" — "),
        date
      });

      await logActivity("Damaged goods", `${product.name} −${qty} (${reason})`, "inventory");
      await loadAll();
      toast(`${qty} damaged unit(s) recorded.`, "success");
      return false;
    }
  });
}

function openAdjustModal(product) {
  openModal({
    title: "Adjust stock",
    subtitle: product.name,
    body: `
      <div class="form-grid">
        <div class="field">
          <label for="a-qty">Correct quantity</label>
          <input type="number" id="a-qty" min="0" step="1" required value="${num(product.qty)}">
          <span class="hint">Count the shelf and enter the real number.</span>
        </div>
        <div class="field">
          <label for="a-note">Reason</label>
          <input type="text" id="a-note" placeholder="e.g. Stock count correction">
        </div>
      </div>
    `,
    submitLabel: "Save adjustment",
    onSubmit: async (form) => {
      const target = Math.max(0, Math.floor(Number(form.querySelector("#a-qty").value) || 0));
      const note = form.querySelector("#a-note").value.trim();
      const delta = target - num(product.qty);

      if (delta === 0) { toast("The quantity has not changed.", "warn"); return false; }

      await adjustStock(product.id, delta, {
        type: "adjust",
        note: note || "Stock count adjustment"
      });

      await logActivity("Stock adjusted", `${product.name} ${delta > 0 ? "+" : ""}${delta}`, "inventory");
      await loadAll();
      toast("Stock level updated.", "success");
      return false;
    }
  });
}

export async function render(root) {
  const rows = visibleProducts();
  const all = state.products.filter((p) => p.active !== false);
  const low = lowStockProducts();
  const out = all.filter((p) => num(p.qty) <= 0);
  const damaged = sumBy(all, (p) => p.damaged);

  const moves = [...state.stockMoves]
    .sort((a, b) => (b._ts || 0) - (a._ts || 0))
    .slice(0, 15);

  const statusBadge = (product) => {
    const status = stockStatus(product);
    if (status === "out") return `<span class="badge red dot">Out of stock</span>`;
    if (status === "low") return `<span class="badge amber dot">Low stock</span>`;
    return `<span class="badge green dot">In stock</span>`;
  };

  root.innerHTML = `
    <div class="stack">

      ${low.length ? `
        <div class="alert warn">
          ${icon("warning", 18)}
          <div>
            <strong>Restock needed: ${low.length} product${low.length === 1 ? "" : "s"} at or below the minimum level.</strong>
            <div class="small" style="margin-top:3px">
              ${low.slice(0, 5).map((p) => `${esc(p.name)} (${num(p.qty)}/${num(p.minQty)})`).join(" · ")}
              ${low.length > 5 ? ` · +${low.length - 5} more` : ""}
            </div>
          </div>
        </div>
      ` : ""}

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Units in stock</span>
            <span class="kpi-icon blue">${icon("inventory", 16)}</span></div>
          <div class="kpi-value">${sumBy(all, (p) => p.qty).toLocaleString()}</div>
          <div class="kpi-foot">${all.length} product line(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Stock value</span>
            <span class="kpi-icon green">${icon("arrowUp", 16)}</span></div>
          <div class="kpi-value">${money(stockValue())}</div>
          <div class="kpi-foot">At buying price</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Low / out of stock</span>
            <span class="kpi-icon ${low.length ? "red" : "green"}">${icon("warning", 16)}</span></div>
          <div class="kpi-value">${low.length}</div>
          <div class="kpi-foot">${out.length} completely out</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Damaged units</span>
            <span class="kpi-icon red">${icon("box", 16)}</span></div>
          <div class="kpi-value">${damaged}</div>
          <div class="kpi-foot">Recorded all time</div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="i-search" placeholder="Search product, code, supplier…" value="${esc(filters.search)}">
          </div>
          <select id="i-status">
            <option value="">All stock levels</option>
            <option value="out" ${filters.status === "out" ? "selected" : ""}>Out of stock</option>
            <option value="low" ${filters.status === "low" ? "selected" : ""}>Low stock</option>
            <option value="ok" ${filters.status === "ok" ? "selected" : ""}>Healthy</option>
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="i-reset">Reset</button>
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" id="i-export">${icon("download", 15)} Export</button>
          <button type="button" class="btn btn-ghost btn-sm" id="i-print">${icon("print", 15)} Print</button>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Product</th><th>Category</th><th class="num">Qty</th>
                <th class="num">Min</th><th>Supplier</th><th>Status</th><th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="inventory-body">
              ${rows.length ? rows.map((p) => `
                <tr>
                  <td>
                    <div class="cell-strong">${esc(p.name)}</div>
                    <div class="cell-sub">${esc(p.code || "No code")}</div>
                  </td>
                  <td>${esc(p.category)}</td>
                  <td class="num"><strong>${num(p.qty)}</strong></td>
                  <td class="num">${num(p.minQty)}</td>
                  <td class="cell-sub">${esc(p.supplier || "—")}</td>
                  <td>${statusBadge(p)}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn-icon" data-action="restock" data-id="${esc(p.id)}"
                        title="Restock">${icon("plus", 15)}</button>
                      <button type="button" class="btn-icon" data-action="damage" data-id="${esc(p.id)}"
                        title="Record damage">${icon("warning", 15)}</button>
                      <button type="button" class="btn-icon" data-action="adjust" data-id="${esc(p.id)}"
                        title="Adjust">${icon("edit", 15)}</button>
                    </div>
                  </td>
                </tr>
              `).join("") : `<tr><td colspan="7" class="empty">No products match this view. Add products first.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h2>Recent stock movements</h2><p>Restocks, sales, damages and corrections</p></div>
        </div>
        ${moves.length ? `
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr><th>Date</th><th>Product</th><th>Type</th><th class="num">Qty</th><th>Note</th><th>By</th></tr>
              </thead>
              <tbody>
                ${moves.map((m) => `
                  <tr>
                    <td>${esc(fmtDay(m.dateKey, "short"))}</td>
                    <td class="cell-strong">${esc(m.product)}</td>
                    <td>${
                      m.type === "in" ? `<span class="badge green">In</span>` :
                      m.type === "out" ? `<span class="badge blue">Sale</span>` :
                      m.type === "damaged" ? `<span class="badge red">Damaged</span>` :
                      `<span class="badge">Adjustment</span>`
                    }</td>
                    <td class="num">${m.type === "out" || m.type === "damaged" ? "−" : "+"}${num(m.qty)}</td>
                    <td class="cell-sub">${esc(m.note || "—")}</td>
                    <td class="cell-sub">${esc(m.employee || "—")}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        ` : `<div class="empty-state"><p>No stock movements recorded yet.</p></div>`}
      </div>

    </div>
  `;

  const search = root.querySelector("#i-search");
  search.addEventListener("input", debounce(() => { filters.search = search.value; render(root); }, 220));

  const status = root.querySelector("#i-status");
  status.addEventListener("change", () => { filters.status = status.value; render(root); });

  root.querySelector("#i-reset").addEventListener("click", () => {
    filters.search = "";
    filters.status = "";
    render(root);
  });

  root.querySelector("#i-export").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export.", "warn");
    downloadCSV(
      `class-one-inventory-${todayKey()}.csv`,
      ["Product", "Code", "Category", "Quantity", "Minimum", "Buying price", "Selling price", "Supplier", "Status"],
      rows.map((p) => [
        p.name, p.code, p.category, num(p.qty), num(p.minQty),
        num(p.buyPrice).toFixed(2), num(p.sellPrice).toFixed(2), p.supplier,
        stockStatus(p) === "out" ? "Out of stock" : stockStatus(p) === "low" ? "Low" : "In stock"
      ])
    );
  });

  root.querySelector("#i-print").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to print.", "warn");
    const table = `
      <table>
        <thead><tr><th>Product</th><th>Category</th><th class="num">Qty</th><th class="num">Min</th>
          <th>Supplier</th><th class="num">Buy</th><th class="num">Sell</th><th>Status</th></tr></thead>
        <tbody>${rows.map((p) => `<tr>
          <td>${esc(p.name)}</td><td>${esc(p.category)}</td>
          <td class="num">${num(p.qty)}</td><td class="num">${num(p.minQty)}</td>
          <td>${esc(p.supplier || "—")}</td>
          <td class="num">${money(p.buyPrice)}</td><td class="num">${money(p.sellPrice)}</td>
          <td>${stockStatus(p) === "out" ? "Out of stock" : stockStatus(p) === "low" ? "Low" : "In stock"}</td>
        </tr>`).join("")}</tbody>
      </table>`;
    printHTML(`<div class="sheet">${businessHeader("Stock report", `${rows.length} product(s)`)}${table}</div>`);
  });

  root.querySelector("#inventory-body").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const product = productById(button.dataset.id);
    if (!product) return;

    if (button.dataset.action === "restock") openRestockModal(product);
    else if (button.dataset.action === "damage") openDamageModal(product);
    else if (button.dataset.action === "adjust") openAdjustModal(product);
  });
}
