/* ============================================================
   SALES
   ============================================================ */

import {
  state, can, money, num, esc, icon, todayKey, fmtDay, fmtTime,
  areaChart, groupBy, sumBy, matchesSearch, inRange, debounce,
  openModal, closeModal, confirmDialog, toast, createRecord, updateRecord,
  removeRecord, loadAll, logActivity, nextTxnNumber, adjustStock,
  productById, receiptHTML, printHTML, downloadCSV, businessHeader,
  PAYMENT_METHODS, byDateThenNewest
} from "../core.js";

const filters = {
  search: "",
  from: "",
  to: "",
  employee: "",
  payment: ""
};

function employeeNames() {
  const names = new Set();
  state.sales.forEach((s) => { if (s.employee) names.add(s.employee); });
  state.staff.forEach((s) => { if (s.name) names.add(s.name); });
  if (state.name) names.add(state.name);
  return [...names].sort();
}

function filteredSales() {
  return state.sales
    .filter((sale) => {
      if (filters.from || filters.to) {
        if (!inRange(sale.dateKey, filters.from, filters.to)) return false;
      }
      if (filters.employee && sale.employee !== filters.employee) return false;
      if (filters.payment && sale.payment !== filters.payment) return false;
      return matchesSearch(sale, filters.search, ["product", "customer", "txn", "employee", "payment"]);
    })
    .sort(byDateThenNewest);
}


/* ============================================================
   SALE FORM
   ============================================================ */

function productOptions(selectedId) {
  const active = state.products.filter((p) => p.active !== false);
  return [
    `<option value="">Custom item (not in stock list)</option>`,
    ...active.map((p) => `
      <option value="${esc(p.id)}" ${p.id === selectedId ? "selected" : ""}>
        ${esc(p.name)} — ${esc(money(p.sellPrice))} (${num(p.qty)} in stock)
      </option>
    `)
  ].join("");
}

function saleFormBody(sale) {
  const isEdit = !!sale;
  const active = state.products.filter((p) => p.active !== false);
  const customOnly = !active.length;

  const employeeField = can("staff") || state.role === "owner" || state.role === "manager"
    ? `<div class="field">
         <label for="s-employee">Employee</label>
         <select id="s-employee">
           ${employeeNames().map((name) => `
             <option ${((sale && sale.employee) || state.name) === name ? "selected" : ""}>${esc(name)}</option>
           `).join("")}
         </select>
       </div>`
    : `<input type="hidden" id="s-employee" value="${esc((sale && sale.employee) || state.name)}">`;

  return `
    <div class="form-grid">
      <div class="field span-2">
        <label for="s-product">Product</label>
        <select id="s-product" ${!isEdit ? "" : ""}>
          ${productOptions(sale ? sale.productId : "")}
        </select>
        <input type="text" id="s-product-name" placeholder="Type the item name"
          value="${esc(sale && !sale.productId ? sale.product : "")}"
          style="margin-top:8px" ${customOnly ? "" : "hidden"}>
      </div>

      <div class="field">
        <label for="s-qty">Quantity</label>
        <input type="number" id="s-qty" min="1" step="1" value="${sale ? num(sale.quantity) : 1}" required>
      </div>

      <div class="field">
        <label for="s-price">Unit price</label>
        <input type="number" id="s-price" min="0" step="0.01" value="${sale ? num(sale.price) : ""}" required>
      </div>

      <div class="field span-2">
        <label for="s-total">Total</label>
        <input type="text" id="s-total" readonly value="${sale ? money(sale.total) : money(0)}"
          style="font-weight:700;background:var(--orange-soft);border-color:var(--orange-line);color:var(--orange-dark)">
      </div>

      <div class="field">
        <label for="s-customer">Customer</label>
        <input type="text" id="s-customer" placeholder="Walk-in customer" value="${esc(sale ? sale.customer : "")}">
      </div>

      <div class="field">
        <label for="s-payment">Payment method</label>
        <select id="s-payment">
          ${PAYMENT_METHODS.map((method) => `
            <option ${((sale && sale.payment) || "Cash") === method ? "selected" : ""}>${method}</option>
          `).join("")}
        </select>
      </div>

      <div class="field">
        <label for="s-date">Sale date</label>
        <input type="date" id="s-date" max="${todayKey()}"
          value="${esc((sale && sale.dateKey) || todayKey())}" required>
      </div>

      ${employeeField}
    </div>
    ${isEdit ? `<p class="small muted" style="margin-top:12px">
      Editing a sale adjusts stock for the products involved.</p>` : ""}
  `;
}

async function saveSale(form, existing) {
  const productSelect = form.querySelector("#s-product");
  const productId = productSelect ? productSelect.value : "";
  const customInput = form.querySelector("#s-product-name");
  const productName = productId
    ? (productById(productId) || {}).name || ""
    : (customInput ? customInput.value.trim() : "");

  const quantity = Number(form.querySelector("#s-qty").value);
  const price = Number(form.querySelector("#s-price").value);
  const customer = form.querySelector("#s-customer").value.trim();
  const payment = form.querySelector("#s-payment").value;
  const date = form.querySelector("#s-date").value;
  const employee = form.querySelector("#s-employee").value || state.name;

  if (!productName) {
    toast("Choose a product or type the item name.", "error");
    return true;
  }
  if (!Number.isFinite(quantity) || quantity < 1) {
    toast("Quantity must be at least 1.", "error");
    return true;
  }
  if (!Number.isFinite(price) || price <= 0) {
    toast("Enter a valid unit price.", "error");
    return true;
  }
  if (!date) {
    toast("Choose the sale date.", "error");
    return true;
  }
  if (date > todayKey()) {
    toast("A sale cannot be dated in the future.", "error");
    return true;
  }

  const total = Number((quantity * price).toFixed(2));

  if (existing) {
    await updateRecord("sales", existing.id, {
      product: productName,
      productId: productId || "",
      quantity,
      price,
      total,
      customer,
      payment,
      date,
      employee,
      updatedAt: new Date()
    });

    const sameProduct = (existing.productId || "") === (productId || "");
    if (sameProduct && existing.productId) {
      const delta = num(existing.quantity) - quantity;
      if (delta !== 0) {
        await adjustStock(productId, delta, { type: "adjust", note: `Sale edited (${existing.txn || existing.id})` });
      }
    } else {
      if (existing.productId) {
        await adjustStock(existing.productId, num(existing.quantity), {
          type: "adjust", note: `Sale edited — stock returned (${existing.txn || existing.id})`
        });
      }
      if (productId) {
        await adjustStock(productId, -quantity, {
          type: "out", note: `Sale edited (${existing.txn || existing.id})`
        });
      }
    }

    await logActivity("Sale edited", `${existing.txn || existing.id} · ${productName} · ${money(total)}`, "sales");
    toast("Sale updated.", "success");
  } else {
    const txn = nextTxnNumber(date);
    await createRecord("sales", {
      txn,
      product: productName,
      productId: productId || "",
      customer,
      quantity,
      price,
      total,
      payment,
      date,
      employee,
      employeeUid: state.user ? state.user.uid : "",
      createdAt: new Date()
    });

    if (productId) {
      await adjustStock(productId, -quantity, { type: "out", note: `Sale ${txn}`, date });
    }

    await logActivity("New sale", `${txn} · ${productName} × ${quantity} · ${money(total)}`, "sales");
    toast(`Sale ${txn} recorded.`, "success");
  }

  await loadAll();
  return false;
}

function openSaleModal(existing) {
  openModal({
    title: existing ? "Edit sale" : "Record a sale",
    subtitle: existing ? `${existing.txn || "Receipt"} — ${existing.product}` : "Transaction number is generated automatically",
    body: saleFormBody(existing),
    submitLabel: existing ? "Save changes" : "Save sale",
    note: !existing ? `Next receipt: <strong>${esc(nextTxnNumber(todayKey()))}</strong>` : "",
    onSubmit: (form) => saveSale(form, existing),
    onMount(host, form) {
      const select = form.querySelector("#s-product");
      const nameInput = form.querySelector("#s-product-name");
      const priceInput = form.querySelector("#s-price");
      const qtyInput = form.querySelector("#s-qty");
      const totalInput = form.querySelector("#s-total");

      const refreshTotal = () => {
        const q = Number(qtyInput.value) || 0;
        const p = Number(priceInput.value) || 0;
        totalInput.value = money(q * p);
      };

      const refreshProduct = () => {
        const chosen = productById(select.value);
        if (chosen) {
          nameInput.hidden = true;
          nameInput.value = "";
          if (!priceInput.value) priceInput.value = chosen.sellPrice;
          refreshTotal();
        } else {
          nameInput.hidden = false;
          refreshTotal();
        }
      };

      select.addEventListener("change", refreshProduct);
      priceInput.addEventListener("input", refreshTotal);
      qtyInput.addEventListener("input", refreshTotal);
      refreshProduct();
    }
  });
}


/* ============================================================
   RECEIPT
   ============================================================ */

function showReceipt(sale) {
  openModal({
    title: "Sales receipt",
    subtitle: sale.txn || sale.id,
    body: `
      <div class="no-print" style="display:flex;justify-content:flex-end;margin-bottom:12px;gap:8px">
        <button type="button" class="btn btn-primary btn-sm" id="print-receipt">
          ${icon("print", 15)} Print / Save as PDF
        </button>
      </div>
      <div style="border:1px solid var(--line);border-radius:10px;padding:18px;background:#fff">
        ${receiptHTML(sale)}
      </div>
    `,
    onMount(host) {
      const button = host.querySelector("#print-receipt");
      if (button) {
        button.addEventListener("click", () => printHTML(receiptHTML(sale)));
      }
    }
  });
}


/* ============================================================
   RENDER
   ============================================================ */

export async function render(root) {
  const rows = filteredSales();
  const total = sumBy(rows, (s) => s.total);
  const today = todayKey();
  const todayRows = state.sales.filter((s) => s.dateKey === today);
  const monthRows = state.sales.filter((s) => s.dateKey && s.dateKey.slice(0, 7) === today.slice(0, 7));

  const last14 = [];
  for (let i = 13; i >= 0; i -= 1) {
    const key = new Date(`${today}T00:00:00`);
    key.setDate(key.getDate() - i);
    const k = `${key.getFullYear()}-${String(key.getMonth() + 1).padStart(2, "0")}-${String(key.getDate()).padStart(2, "0")}`;
    last14.push({
      label: key.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      value: sumBy(state.sales.filter((s) => s.dateKey === k), (s) => s.total)
    });
  }

  const filterLabel = [
    filters.from || filters.to ? `${filters.from ? fmtDay(filters.from, "short") : "Start"} – ${filters.to ? fmtDay(filters.to, "short") : "Today"}` : "",
    filters.employee ? `Employee: ${filters.employee}` : "",
    filters.payment ? `Payment: ${filters.payment}` : ""
  ].filter(Boolean).join(" · ") || `All dates · ${rows.length} record(s)`;

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <div class="row">
          <button type="button" class="btn btn-primary" id="new-sale">${icon("plus", 16)} Record sale</button>
          <a class="btn btn-ghost" href="#/reports">${icon("reports", 16)} Reports</a>
        </div>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-sales">${icon("download", 15)} Export CSV</button>
          <button type="button" class="btn btn-ghost btn-sm" id="print-sales">${icon("print", 15)} Print</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Today's sales</span>
            <span class="kpi-icon">${icon("sales", 16)}</span></div>
          <div class="kpi-value">${money(sumBy(todayRows, (s) => s.total))}</div>
          <div class="kpi-foot">${todayRows.length} transaction(s) today</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">This month</span>
            <span class="kpi-icon blue">${icon("reports", 16)}</span></div>
          <div class="kpi-value">${money(sumBy(monthRows, (s) => s.total))}</div>
          <div class="kpi-foot">${monthRows.length} transaction(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Average sale</span>
            <span class="kpi-icon green">${icon("arrowUp", 16)}</span></div>
          <div class="kpi-value">${money(todayRows.length ? sumBy(todayRows, (s) => s.total) / todayRows.length : 0)}</div>
          <div class="kpi-foot">Based on today's sales</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Items sold today</span>
            <span class="kpi-icon">${icon("box", 16)}</span></div>
          <div class="kpi-value">${sumBy(todayRows, (s) => s.quantity)}</div>
          <div class="kpi-foot">Units across all products</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h2>Sales trend</h2><p>Last 14 days</p></div>
        </div>
        <div class="card-body">${areaChart(last14, { height: 200 })}</div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="f-search" placeholder="Search item, customer, receipt…" value="${esc(filters.search)}">
          </div>
          <input type="date" id="f-from" value="${esc(filters.from)}" title="From date">
          <input type="date" id="f-to" value="${esc(filters.to)}" title="To date">
          <select id="f-employee">
            <option value="">All employees</option>
            ${employeeNames().map((name) => `
              <option ${filters.employee === name ? "selected" : ""}>${esc(name)}</option>
            `).join("")}
          </select>
          <select id="f-payment">
            <option value="">All payments</option>
            ${PAYMENT_METHODS.map((method) => `
              <option ${filters.payment === method ? "selected" : ""}>${method}</option>
            `).join("")}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="f-reset">Reset</button>
          <span class="spacer"></span>
          <span class="small muted" id="rows-summary">${esc(filterLabel)}</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Date</th>
                <th>Item</th>
                <th>Customer</th>
                <th class="num">Qty</th>
                <th class="num">Price</th>
                <th class="num">Total</th>
                <th>Payment</th>
                <th>Employee</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="sales-body">
              ${rows.length ? rows.map((sale) => `
                <tr>
                  <td><span class="txn-code">${esc(sale.txn || sale.id.slice(0, 6).toUpperCase())}</span></td>
                  <td>
                    <div>${esc(fmtDay(sale.dateKey, "short"))}</div>
                    ${sale._ts ? `<div class="cell-sub">${esc(fmtTime(sale._ts))}</div>` : ""}
                  </td>
                  <td class="cell-strong">${esc(sale.product)}</td>
                  <td>${esc(sale.customer || "Walk-in")}</td>
                  <td class="num">${num(sale.quantity)}</td>
                  <td class="num">${money(sale.price)}</td>
                  <td class="num money">${money(sale.total)}</td>
                  <td><span class="badge">${esc(sale.payment)}</span></td>
                  <td class="cell-sub">${esc(sale.employee || "—")}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn-icon" data-action="receipt" data-id="${esc(sale.id)}"
                        title="Print receipt">${icon("receipt", 15)}</button>
                      ${can("sales.edit") ? `<button type="button" class="btn-icon" data-action="edit"
                        data-id="${esc(sale.id)}" title="Edit">${icon("edit", 15)}</button>` : ""}
                      ${can("sales.delete") ? `<button type="button" class="btn-icon danger" data-action="delete"
                        data-id="${esc(sale.id)}" title="Delete">${icon("trash", 15)}</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("") : `<tr><td colspan="10" class="empty">No sales match these filters.</td></tr>`}
            </tbody>
            ${rows.length ? `<tfoot><tr>
              <td colspan="6">${rows.length} sale(s)</td>
              <td class="num money">${money(total)}</td>
              <td colspan="3"></td>
            </tr></tfoot>` : ""}
          </table>
        </div>
      </div>

    </div>
  `;


  /* ---------- wiring ---------- */

  const newButton = root.querySelector("#new-sale");
  if (newButton) newButton.addEventListener("click", () => openSaleModal(null));

  const search = root.querySelector("#f-search");
  if (search) {
    search.addEventListener("input", debounce(() => {
      filters.search = search.value;
      render(root);
    }, 220));
  }

  const from = root.querySelector("#f-from");
  if (from) from.addEventListener("change", () => { filters.from = from.value; render(root); });

  const to = root.querySelector("#f-to");
  if (to) to.addEventListener("change", () => { filters.to = to.value; render(root); });

  const employee = root.querySelector("#f-employee");
  if (employee) employee.addEventListener("change", () => { filters.employee = employee.value; render(root); });

  const payment = root.querySelector("#f-payment");
  if (payment) payment.addEventListener("change", () => { filters.payment = payment.value; render(root); });

  const reset = root.querySelector("#f-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      filters.search = "";
      filters.from = "";
      filters.to = "";
      filters.employee = "";
      filters.payment = "";
      render(root);
    });
  }

  const exportButton = root.querySelector("#export-sales");
  if (exportButton) {
    exportButton.addEventListener("click", () => {
      if (!rows.length) return toast("Nothing to export with these filters.", "warn");
      downloadCSV(
        `class-one-sales-${todayKey()}.csv`,
        ["Receipt", "Date", "Item", "Customer", "Qty", "Unit price", "Total", "Payment", "Employee"],
        rows.map((s) => [
          s.txn || s.id, s.dateKey, s.product, s.customer || "Walk-in",
          num(s.quantity), num(s.price).toFixed(2), num(s.total).toFixed(2), s.payment, s.employee || ""
        ])
      );
    });
  }

  const printButton = root.querySelector("#print-sales");
  if (printButton) {
    printButton.addEventListener("click", () => {
      if (!rows.length) return toast("Nothing to print with these filters.", "warn");
      const table = `
        <table>
          <thead><tr>
            <th>Receipt</th><th>Date</th><th>Item</th><th>Customer</th>
            <th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th>
            <th>Payment</th><th>Employee</th>
          </tr></thead>
          <tbody>
            ${rows.map((s) => `<tr>
              <td>${esc(s.txn || s.id)}</td>
              <td>${esc(fmtDay(s.dateKey, "short"))}</td>
              <td>${esc(s.product)}</td>
              <td>${esc(s.customer || "Walk-in")}</td>
              <td class="num">${num(s.quantity)}</td>
              <td class="num">${money(s.price)}</td>
              <td class="num">${money(s.total)}</td>
              <td>${esc(s.payment)}</td>
              <td>${esc(s.employee || "—")}</td>
            </tr>`).join("")}
          </tbody>
          <tfoot><tr><td colspan="6">${rows.length} sale(s)</td>
            <td class="num">${money(total)}</td><td colspan="2"></td></tr></tfoot>
        </table>`;
      printHTML(`<div class="sheet">${businessHeader("Sales report", filterLabel)}${table}</div>`);
    });
  }

  root.querySelector("#sales-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const sale = state.sales.find((s) => s.id === button.dataset.id);
    if (!sale) return;

    if (button.dataset.action === "receipt") {
      showReceipt(sale);
      return;
    }

    if (button.dataset.action === "edit") {
      openSaleModal(sale);
      return;
    }

    if (button.dataset.action === "delete") {
      const ok = await confirmDialog({
        title: "Delete this sale?",
        message: `Receipt ${sale.txn || sale.id} for ${money(sale.total)} will be removed permanently. ` +
          (sale.productId ? "The quantity will be returned to stock." : ""),
        confirmLabel: "Delete sale",
        danger: true
      });
      if (!ok) return;

      try {
        await removeRecord("sales", sale.id);
        if (sale.productId) {
          await adjustStock(sale.productId, num(sale.quantity), {
            type: "adjust", note: `Sale deleted (${sale.txn || sale.id})`
          });
        }
        await logActivity("Sale deleted", `${sale.txn || sale.id} · ${sale.product} · ${money(sale.total)}`, "sales");
        await loadAll();
        toast("Sale deleted.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not delete this sale. " + (error.message || ""), "error");
      }
    }
  });
}
