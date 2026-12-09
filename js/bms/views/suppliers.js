/* ============================================================
   SUPPLIERS
   ============================================================ */

import {
  state, money, num, esc, icon, todayKey, sumBy, matchesSearch, debounce,
  openModal, confirmDialog, toast, createRecord, updateRecord, removeRecord,
  loadAll, logActivity, printHTML, businessHeader, downloadCSV
} from "../core.js";

const filters = { search: "" };

function productsFor(name) {
  return state.products.filter((p) => p.supplier === name);
}

function visibleSuppliers() {
  return [...state.suppliers]
    .filter((s) => matchesSearch(s, filters.search, ["name", "contact", "phone", "email", "address"]))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function openSupplierModal(supplier) {
  openModal({
    title: supplier ? "Edit supplier" : "Add a supplier",
    subtitle: supplier ? supplier.name : "Keep track of who you buy stock from",
    body: `
      <div class="form-grid">
        <div class="field span-2">
          <label for="su-name">Supplier / business name</label>
          <input type="text" id="su-name" required value="${esc(supplier ? supplier.name : "")}"
            placeholder="e.g. Lusaka Book Distributors">
        </div>
        <div class="field">
          <label for="su-contact">Contact person</label>
          <input type="text" id="su-contact" value="${esc(supplier ? supplier.contact : "")}">
        </div>
        <div class="field">
          <label for="su-phone">Phone</label>
          <input type="tel" id="su-phone" value="${esc(supplier ? supplier.phone : "")}" placeholder="097 000 0000">
        </div>
        <div class="field">
          <label for="su-email">Email</label>
          <input type="email" id="su-email" value="${esc(supplier ? supplier.email : "")}">
        </div>
        <div class="field">
          <label for="su-address">Address</label>
          <input type="text" id="su-address" value="${esc(supplier ? supplier.address : "")}">
        </div>
        <div class="field span-2">
          <label for="su-notes">Notes</label>
          <textarea id="su-notes" placeholder="Delivery days, payment terms, discounts…">${esc(supplier ? supplier.notes : "")}</textarea>
        </div>
      </div>
    `,
    submitLabel: supplier ? "Save changes" : "Add supplier",
    onSubmit: async (form) => {
      const name = form.querySelector("#su-name").value.trim();
      if (!name) { toast("Enter the supplier name.", "error"); return true; }

      const payload = {
        name,
        contact: form.querySelector("#su-contact").value.trim(),
        phone: form.querySelector("#su-phone").value.trim(),
        email: form.querySelector("#su-email").value.trim(),
        address: form.querySelector("#su-address").value.trim(),
        notes: form.querySelector("#su-notes").value.trim(),
        active: true
      };

      if (supplier) {
        await updateRecord("suppliers", supplier.id, payload);
        /* Keep the product records pointing at the new name. */
        if (supplier.name !== name) {
          await Promise.all(
            productsFor(supplier.name).map((p) => updateRecord("products", p.id, { supplier: name }))
          );
        }
        await logActivity("Supplier edited", name, "suppliers");
        toast("Supplier updated.", "success");
      } else {
        await createRecord("suppliers", { ...payload, createdAt: new Date() });
        await logActivity("Supplier added", name, "suppliers");
        toast("Supplier added.", "success");
      }

      await loadAll();
      return false;
    }
  });
}

export async function render(root) {
  const rows = visibleSuppliers();
  const linked = state.products.filter((p) => p.supplier);
  const stockValueBySupplier = sumBy(linked, (p) => num(p.qty) * num(p.buyPrice));

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-primary" id="new-supplier">
          ${icon("plus", 16)} Add supplier
        </button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-suppliers">
            ${icon("download", 15)} Export CSV
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="print-suppliers">
            ${icon("print", 15)} Print
          </button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Suppliers</span>
            <span class="kpi-icon">${icon("suppliers", 16)}</span></div>
          <div class="kpi-value">${state.suppliers.length}</div>
          <div class="kpi-foot">On your list</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Products supplied</span>
            <span class="kpi-icon blue">${icon("products", 16)}</span></div>
          <div class="kpi-value">${linked.length}</div>
          <div class="kpi-foot">Linked to a supplier</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Supplier stock value</span>
            <span class="kpi-icon green">${icon("inventory", 16)}</span></div>
          <div class="kpi-value">${money(stockValueBySupplier)}</div>
          <div class="kpi-foot">At buying price</div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="s-search" placeholder="Search supplier, contact, phone…" value="${esc(filters.search)}">
          </div>
          <span class="spacer"></span>
          <span class="small muted">${rows.length} supplier(s)</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Supplier</th><th>Contact</th><th>Phone</th><th>Email</th>
                <th class="num">Products</th><th>Supplies</th><th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="supplier-body">
              ${rows.length ? rows.map((s) => {
                const products = productsFor(s.name);
                return `
                  <tr>
                    <td>
                      <div class="cell-strong">${esc(s.name)}</div>
                      <div class="cell-sub">${esc(s.address || "No address")}</div>
                    </td>
                    <td>${esc(s.contact || "—")}</td>
                    <td>${s.phone ? `<a href="tel:${esc(s.phone)}">${esc(s.phone)}</a>` : "—"}</td>
                    <td>${s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : "—"}</td>
                    <td class="num">${products.length}</td>
                    <td class="cell-sub">
                      ${products.length
                        ? products.slice(0, 2).map((p) => esc(p.name)).join(", ") + (products.length > 2 ? "…" : "")
                        : "—"}
                    </td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn-icon" data-action="edit" data-id="${esc(s.id)}"
                          title="Edit">${icon("edit", 15)}</button>
                        <button type="button" class="btn-icon danger" data-action="delete" data-id="${esc(s.id)}"
                          title="Delete">${icon("trash", 15)}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="7" class="empty">No suppliers yet. Add the businesses you buy stock from.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#new-supplier").addEventListener("click", () => openSupplierModal(null));

  const search = root.querySelector("#s-search");
  search.addEventListener("input", debounce(() => { filters.search = search.value; render(root); }, 220));

  root.querySelector("#export-suppliers").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export.", "warn");
    downloadCSV(
      `class-one-suppliers-${todayKey()}.csv`,
      ["Supplier", "Contact", "Phone", "Email", "Address", "Products", "Notes"],
      rows.map((s) => [s.name, s.contact, s.phone, s.email, s.address, productsFor(s.name).length, s.notes])
    );
  });

  root.querySelector("#print-suppliers").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to print.", "warn");
    const table = `
      <table>
        <thead><tr><th>Supplier</th><th>Contact</th><th>Phone</th><th>Email</th>
          <th class="num">Products</th><th>Notes</th></tr></thead>
        <tbody>${rows.map((s) => `<tr>
          <td>${esc(s.name)}</td><td>${esc(s.contact || "—")}</td><td>${esc(s.phone || "—")}</td>
          <td>${esc(s.email || "—")}</td><td class="num">${productsFor(s.name).length}</td>
          <td>${esc(s.notes || "—")}</td>
        </tr>`).join("")}</tbody>
      </table>`;
    printHTML(`<div class="sheet">${businessHeader("Supplier list", `${rows.length} supplier(s)`)}${table}</div>`);
  });

  root.querySelector("#supplier-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const supplier = state.suppliers.find((s) => s.id === button.dataset.id);
    if (!supplier) return;

    if (button.dataset.action === "edit") {
      openSupplierModal(supplier);
      return;
    }

    if (button.dataset.action === "delete") {
      const linkedCount = productsFor(supplier.name).length;
      const ok = await confirmDialog({
        title: "Delete this supplier?",
        message: linkedCount
          ? `"${supplier.name}" supplies ${linkedCount} product(s). Those products will keep the name but lose the link.`
          : `"${supplier.name}" will be removed from your supplier list.`,
        confirmLabel: "Delete supplier",
        danger: true
      });
      if (!ok) return;

      try {
        await Promise.all(
          productsFor(supplier.name).map((p) => updateRecord("products", p.id, { supplier: "" }))
        );
        await removeRecord("suppliers", supplier.id);
        await logActivity("Supplier deleted", supplier.name, "suppliers");
        await loadAll();
        toast("Supplier deleted.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not delete this supplier. " + (error.message || ""), "error");
      }
    }
  });
}
