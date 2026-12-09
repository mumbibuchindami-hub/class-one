/* ============================================================
   PRODUCTS
   ============================================================ */

import {
  state, can, money, num, esc, icon, todayKey, fmtDay, sumBy,
  matchesSearch, openModal, confirmDialog, toast, createRecord,
  updateRecord, removeRecord, loadAll, logActivity, downloadCSV,
  debounce, PRODUCT_CATEGORIES
} from "../core.js";

const filters = { search: "", category: "" };

function filteredProducts() {
  return state.products
    .filter((p) => {
      if (filters.category && p.category !== filters.category) return false;
      return matchesSearch(p, filters.search, ["name", "code", "category", "supplier"]);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function supplierOptions(selected) {
  return [
    `<option value="">No supplier</option>`,
    ...state.suppliers.map((s) => `
      <option value="${esc(s.name)}" ${s.name === selected ? "selected" : ""}>${esc(s.name)}</option>
    `)
  ].join("");
}

function openProductModal(product) {
  openModal({
    title: product ? "Edit product" : "Add a product",
    subtitle: product ? product.name : "Everything you sell or keep in stock",
    body: `
      <div class="form-grid">
        <div class="field span-2">
          <label for="p-name">Product name</label>
          <input type="text" id="p-name" required placeholder="e.g. A4 Exercise Book 200 pages"
            value="${esc(product ? product.name : "")}">
        </div>
        <div class="field">
          <label for="p-code">Product code</label>
          <input type="text" id="p-code" placeholder="e.g. EXB-A4-200"
            value="${esc(product ? product.code : "")}">
        </div>
        <div class="field">
          <label for="p-category">Category</label>
          <select id="p-category">
            ${PRODUCT_CATEGORIES.map((c) => `
              <option ${((product && product.category) || "Stationery") === c ? "selected" : ""}>${c}</option>
            `).join("")}
          </select>
        </div>
        <div class="field">
          <label for="p-buy">Buying price</label>
          <input type="number" id="p-buy" min="0" step="0.01" value="${product ? num(product.buyPrice) : ""}">
        </div>
        <div class="field">
          <label for="p-sell">Selling price</label>
          <input type="number" id="p-sell" min="0" step="0.01" required value="${product ? num(product.sellPrice) : ""}">
        </div>
        <div class="field">
          <label for="p-qty">Quantity in stock</label>
          <input type="number" id="p-qty" min="0" step="1" value="${product ? num(product.qty) : 0}">
        </div>
        <div class="field">
          <label for="p-min">Minimum stock level</label>
          <input type="number" id="p-min" min="0" step="1"
            value="${product ? num(product.minQty) : num(state.settings.lowStockDefault)}">
          <span class="hint">You are warned when stock drops to this level.</span>
        </div>
        <div class="field">
          <label for="p-supplier">Supplier</label>
          <select id="p-supplier">${supplierOptions(product ? product.supplier : "")}</select>
        </div>
        <div class="field">
          <label for="p-date">Date added</label>
          <input type="date" id="p-date" value="${esc((product && product.dateAdded) || todayKey())}">
        </div>
      </div>
    `,
    submitLabel: product ? "Save changes" : "Add product",
    onSubmit: async (form) => {
      const name = form.querySelector("#p-name").value.trim();
      const sellPrice = Number(form.querySelector("#p-sell").value);
      if (!name) { toast("Enter the product name.", "error"); return true; }
      if (!Number.isFinite(sellPrice) || sellPrice <= 0) { toast("Enter a valid selling price.", "error"); return true; }

      const buyPrice = Number(form.querySelector("#p-buy").value) || 0;
      if (buyPrice > sellPrice) {
        toast("Buying price is higher than the selling price — check the figures.", "warn");
      }

      const payload = {
        name,
        code: form.querySelector("#p-code").value.trim(),
        category: form.querySelector("#p-category").value,
        buyPrice,
        sellPrice,
        qty: Math.max(0, Math.floor(Number(form.querySelector("#p-qty").value) || 0)),
        minQty: Math.max(0, Math.floor(Number(form.querySelector("#p-min").value) || 0)),
        supplier: form.querySelector("#p-supplier").value,
        dateAdded: form.querySelector("#p-date").value || todayKey(),
        active: true
      };

      if (product) {
        await updateRecord("products", product.id, payload);
        await logActivity("Product edited", `${name}`, "products");
        toast("Product updated.", "success");
      } else {
        await createRecord("products", { ...payload, damaged: 0, createdAt: new Date() });
        await logActivity("Product added", `${name} · ${money(sellPrice)}`, "products");
        toast("Product added.", "success");
      }

      await loadAll();
      return false;
    }
  });
}

export async function render(root) {
  const rows = filteredProducts();
  const low = rows.filter((p) => num(p.qty) <= num(p.minQty));
  const totalValue = sumBy(rows, (p) => num(p.qty) * num(p.buyPrice));

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-primary" id="new-product">
          ${icon("plus", 16)} Add product
        </button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-products">
            ${icon("download", 15)} Export CSV
          </button>
          <a class="btn btn-ghost btn-sm" href="#/inventory">${icon("inventory", 15)} Inventory</a>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Products</span>
            <span class="kpi-icon">${icon("products", 16)}</span></div>
          <div class="kpi-value">${rows.length}</div>
          <div class="kpi-foot">In the catalogue</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Stock value</span>
            <span class="kpi-icon green">${icon("inventory", 16)}</span></div>
          <div class="kpi-value">${money(totalValue)}</div>
          <div class="kpi-foot">At buying price</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Below minimum</span>
            <span class="kpi-icon ${low.length ? "red" : "green"}">${icon("warning", 16)}</span></div>
          <div class="kpi-value">${low.length}</div>
          <div class="kpi-foot">Need restocking</div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="p-search" placeholder="Search product, code, supplier…" value="${esc(filters.search)}">
          </div>
          <select id="p-filter-category">
            <option value="">All categories</option>
            ${PRODUCT_CATEGORIES.map((c) => `<option ${filters.category === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
          <span class="spacer"></span>
          <span class="small muted">${rows.length} product(s)</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Product</th><th>Category</th>
                <th class="num">Buy</th><th class="num">Sell</th>
                <th class="num">Qty</th><th class="num">Min</th>
                <th>Supplier</th><th>Status</th><th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="product-body">
              ${rows.length ? rows.map((p) => {
                const qty = num(p.qty);
                const min = num(p.minQty);
                const status = qty <= 0
                  ? `<span class="badge red dot">Out of stock</span>`
                  : qty <= min
                    ? `<span class="badge amber dot">Low stock</span>`
                    : `<span class="badge green dot">In stock</span>`;
                return `
                  <tr>
                    <td>
                      <div class="cell-strong">${esc(p.name)}</div>
                      <div class="cell-sub">${esc(p.code || "No code")} · added ${esc(fmtDay(p.dateAdded, "short"))}</div>
                    </td>
                    <td>${esc(p.category)}</td>
                    <td class="num">${money(p.buyPrice)}</td>
                    <td class="num money">${money(p.sellPrice)}</td>
                    <td class="num"><strong>${qty}</strong></td>
                    <td class="num">${min}</td>
                    <td class="cell-sub">${esc(p.supplier || "—")}</td>
                    <td>${status}</td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn-icon" data-action="edit" data-id="${esc(p.id)}"
                          title="Edit">${icon("edit", 15)}</button>
                        <button type="button" class="btn-icon danger" data-action="delete" data-id="${esc(p.id)}"
                          title="Delete">${icon("trash", 15)}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="9" class="empty">No products yet. Add your first product to start tracking stock.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#new-product").addEventListener("click", () => openProductModal(null));

  const search = root.querySelector("#p-search");
  search.addEventListener("input", debounce(() => { filters.search = search.value; render(root); }, 220));

  const category = root.querySelector("#p-filter-category");
  category.addEventListener("change", () => { filters.category = category.value; render(root); });

  root.querySelector("#export-products").addEventListener("click", () => {
    if (!rows.length) return toast("There is nothing to export.", "warn");
    downloadCSV(
      `class-one-products-${todayKey()}.csv`,
      ["Product", "Code", "Category", "Buying price", "Selling price", "Quantity", "Minimum", "Supplier", "Date added"],
      rows.map((p) => [
        p.name, p.code, p.category, num(p.buyPrice).toFixed(2), num(p.sellPrice).toFixed(2),
        num(p.qty), num(p.minQty), p.supplier, p.dateAdded
      ])
    );
  });

  root.querySelector("#product-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const product = state.products.find((p) => p.id === button.dataset.id);
    if (!product) return;

    if (button.dataset.action === "edit") {
      openProductModal(product);
      return;
    }

    if (button.dataset.action === "delete") {
      const ok = await confirmDialog({
        title: "Delete this product?",
        message: `"${product.name}" will be removed from the catalogue. Past sales that mention it are kept.`,
        confirmLabel: "Delete product",
        danger: true
      });
      if (!ok) return;

      try {
        await removeRecord("products", product.id);
        await logActivity("Product deleted", product.name, "products");
        await loadAll();
        toast("Product deleted.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not delete this product. " + (error.message || ""), "error");
      }
    }
  });
}
