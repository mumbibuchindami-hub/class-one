/* ============================================================
   SALES
   Multi-product sales, daily records and sales history.
   ============================================================ */

import {
  state, can, money, num, esc, icon, todayKey, fmtDay, fmtTime, addDays,
  sumBy, inRange, debounce,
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

/* Which sales screen is open: "daily", "day" or "all". */
const ui = {
  view: "daily",
  day: todayKey()
};

let currentRoot = null;


/* ============================================================
   CALCULATIONS
   ============================================================ */

function itemList(sale) {
  return Array.isArray(sale.items) && sale.items.length
    ? sale.items
    : [{ product: sale.product, productId: sale.productId, quantity: sale.quantity, price: sale.price, total: sale.total }];
}

function itemsText(sale) {
  return itemList(sale).map((i) => `${i.product} × ${i.quantity}`).join(", ");
}

function salesOn(dayKey) {
  return state.sales
    .filter((s) => s.dateKey === dayKey)
    .sort((a, b) => (a._ts || 0) - (b._ts || 0) || String(a.txn || "").localeCompare(String(b.txn || "")));
}

function expensesOn(dayKey) {
  return state.expenses.filter((e) => e.dateKey === dayKey).sort(byDateThenNewest);
}

function daySummary(dayKey) {
  const sales = salesOn(dayKey);
  const expenses = expensesOn(dayKey);
  const totalSales = sumBy(sales, (s) => s.total);
  const totalExpenses = sumBy(expenses, (e) => e.amount);
  return {
    day: dayKey,
    sales,
    expenses,
    transactions: sales.length,
    units: sales.reduce((t, s) => t + itemList(s).reduce((u, i) => u + num(i.quantity), 0), 0),
    totalSales,
    totalExpenses,
    balance: totalSales - totalExpenses
  };
}

function allDays() {
  const keys = new Set();
  state.sales.forEach((s) => { if (s.dateKey) keys.add(s.dateKey); });
  state.expenses.forEach((e) => { if (e.dateKey) keys.add(e.dateKey); });
  return [...keys].sort((a, b) => b.localeCompare(a));
}

function dayTitle(dayKey) {
  if (dayKey === todayKey()) return "Today";
  if (dayKey === addDays(todayKey(), -1)) return "Yesterday";
  return "";
}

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
      const term = filters.search.trim().toLowerCase();
      if (term) {
        const hay = [sale.product, sale.customer, sale.txn, sale.employee, sale.payment, itemsText(sale)]
          .join(" ").toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    })
    .sort(byDateThenNewest);
}


/* ============================================================
   SALE FORM (MULTIPLE PRODUCTS)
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

function saleItemRowHTML(item) {
  const data = item || { productId: "", product: "", quantity: 1, price: "" };
  const isStock = Boolean(data.productId);
  return `
    <div class="sale-item" style="border:1px solid var(--line);border-radius:10px;padding:10px;display:grid;gap:8px">
      <div class="row" style="gap:8px;align-items:center">
        <select class="si-product" aria-label="Product" style="flex:1">
          ${productOptions(data.productId || "")}
        </select>
        <button type="button" class="btn-icon danger si-remove" title="Remove product" aria-label="Remove product">${icon("trash", 15)}</button>
      </div>
      <input type="text" class="si-name" placeholder="Type the item name" aria-label="Item name"
        value="${esc(isStock ? "" : (data.product || ""))}" ${isStock ? "hidden" : ""}>
      <div class="row" style="gap:8px;align-items:flex-end">
        <div class="field" style="flex:1;margin:0">
          <label>Qty</label>
          <input type="number" class="si-qty" min="1" step="1" value="${esc(num(data.quantity) || 1)}">
        </div>
        <div class="field" style="flex:1;margin:0">
          <label>Unit price</label>
          <input type="number" class="si-price" min="0" step="0.01" value="${data.price === undefined || data.price === "" ? "" : esc(num(data.price))}">
        </div>
        <div class="field" style="flex:1;margin:0">
          <label>Subtotal</label>
          <input type="text" class="si-amount" readonly value="${esc(money(0))}"
            style="font-weight:700;background:#f8fafc">
        </div>
      </div>
    </div>
  `;
}

function saleFormBody(sale) {
  const isEdit = !!sale;
  const active = state.products.filter((p) => p.active !== false);
  const items = isEdit ? itemList(sale) : [null];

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
    <div class="field">
      <label>Products in this sale</label>
      <div id="sale-items" style="display:grid;gap:10px">
        ${items.map(saleItemRowHTML).join("")}
      </div>
      <div style="margin-top:10px">
        <button type="button" class="btn btn-ghost btn-sm" id="s-add-product">${icon("plus", 14)} Add product</button>
        <span class="small muted" id="s-item-count" style="margin-left:8px"></span>
      </div>
    </div>

    <div class="alert info" style="margin-top:14px">
      ${icon("sales", 18)}
      <div class="row-between" style="flex:1">
        <span>Grand total</span>
        <strong id="s-grand-total" style="font-size:17px">${esc(money(0))}</strong>
      </div>
    </div>

    <div class="form-grid" style="margin-top:14px">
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
      Editing a sale adjusts stock for every product involved.</p>` : ""}
    ${!active.length ? `<p class="small muted" style="margin-top:10px">
      No stock products yet. Choose "Custom item" and type the item name.</p>` : ""}
  `;
}

/* Read the item rows from the form. Returns { items, error }. */
function collectItems(form) {
  const rows = [...form.querySelectorAll(".sale-item")];
  const items = [];

  for (const row of rows) {
    const productId = row.querySelector(".si-product").value;
    const nameInput = row.querySelector(".si-name");
    const customName = nameInput.value.trim();
    const product = productId ? (productById(productId) || {}).name || "" : customName;
    const quantity = Number(row.querySelector(".si-qty").value);
    const priceRaw = row.querySelector(".si-price").value;
    const price = Number(priceRaw);
    const touched = Boolean(productId) || customName || priceRaw !== "" || Number(row.querySelector(".si-qty").value) > 1;

    if (!touched) continue;

    if (!product) return { items: [], error: "Choose a product or type the item name for every row." };
    if (!Number.isFinite(quantity) || quantity < 1) return { items: [], error: `Quantity for "${product}" must be at least 1.` };
    if (!Number.isFinite(price) || price <= 0) return { items: [], error: `Enter a unit price for "${product}".` };

    items.push({
      productId: productId || "",
      product,
      quantity,
      price,
      total: Number((quantity * price).toFixed(2))
    });
  }

  if (!items.length) return { items: [], error: "Add at least one product to the sale." };
  return { items, error: "" };
}

function saveSaleItems(items, existing) {
  const grandTotal = Number(items.reduce((sum, i) => sum + i.total, 0).toFixed(2));
  const quantity = items.reduce((sum, i) => sum + i.quantity, 0);
  const productName = items.map((i) => i.product).join(", ");
  return { grandTotal, quantity, productName, productId: items.length === 1 ? items[0].productId : "", price: items[0].price };
}

async function saveSale(form, existing) {
  const collected = collectItems(form);
  if (collected.error) {
    toast(collected.error, "error");
    return true;
  }
  const items = collected.items;

  const customer = form.querySelector("#s-customer").value.trim();
  const payment = form.querySelector("#s-payment").value;
  const date = form.querySelector("#s-date").value;
  const employee = form.querySelector("#s-employee").value || state.name;

  if (!date) { toast("Choose the sale date.", "error"); return true; }
  if (date > todayKey()) { toast("A sale cannot be dated in the future.", "error"); return true; }

  /* Check stock for every stock product before saving. */
  const oldQty = new Map();
  if (existing) {
    itemList(existing).forEach((item) => {
      if (item.productId) oldQty.set(item.productId, (oldQty.get(item.productId) || 0) + num(item.quantity));
    });
  }
  const newQty = new Map();
  items.forEach((item) => {
    if (item.productId) newQty.set(item.productId, (newQty.get(item.productId) || 0) + item.quantity);
  });
  for (const [productId, wanted] of newQty.entries()) {
    const product = productById(productId);
    if (!product) { toast("A chosen product no longer exists.", "error"); return true; }
    const available = num(product.qty) + (oldQty.get(productId) || 0);
    if (wanted > available) {
      toast(`Only ${available} of "${product.name}" in stock. You tried to sell ${wanted}.`, "error");
      return true;
    }
  }

  const { grandTotal, quantity, productName, productId, price } = saveSaleItems(items, existing);

  if (existing) {
    await updateRecord("sales", existing.id, {
      items,
      product: productName,
      productId,
      quantity,
      price,
      total: grandTotal,
      customer,
      payment,
      date,
      employee,
      updatedAt: new Date()
    });

    const moved = new Set([...oldQty.keys(), ...newQty.keys()]);
    for (const id of moved) {
      const delta = (oldQty.get(id) || 0) - (newQty.get(id) || 0);
      if (!delta) continue;
      await adjustStock(id, delta, {
        type: "adjust",
        note: delta > 0
          ? `Sale edited — stock returned (${existing.txn || existing.id})`
          : `Sale edited (${existing.txn || existing.id})`
      });
    }

    await logActivity("Sale edited", `${existing.txn || existing.id} · ${items.length} item(s) · ${money(grandTotal)}`, "sales");
    toast("Sale updated.", "success");
  } else {
    const txn = nextTxnNumber(date);
    await createRecord("sales", {
      txn,
      items,
      product: productName,
      productId,
      customer,
      quantity,
      price,
      total: grandTotal,
      payment,
      date,
      employee,
      employeeUid: state.user ? state.user.uid : "",
      createdAt: new Date()
    });

    for (const item of items) {
      if (item.productId) {
        await adjustStock(item.productId, -item.quantity, { type: "out", note: `Sale ${txn}`, date });
      }
    }

    await logActivity("New sale", `${txn} · ${items.length} item(s) · ${money(grandTotal)}`, "sales");
    toast(`Sale ${txn} recorded.`, "success");
  }

  await loadAll();
  if (currentRoot) await render(currentRoot);
  return false;
}

function openSaleModal(existing, presetDate) {
  openModal({
    title: existing ? "Edit sale" : "Record a sale",
    subtitle: existing ? `${existing.txn || "Receipt"} — ${existing.itemCount || 1} product(s)` : "Add all products in this sale, then save once",
    wide: true,
    body: saleFormBody(existing),
    submitLabel: existing ? "Save changes" : "Save sale",
    note: !existing ? `Next receipt: <strong>${esc(nextTxnNumber(presetDate || todayKey()))}</strong>` : "",
    onSubmit: (form) => saveSale(form, existing),
    onMount(host, form) {
      const box = form.querySelector("#sale-items");
      const totalEl = form.querySelector("#s-grand-total");
      const countEl = form.querySelector("#s-item-count");
      const dateInput = form.querySelector("#s-date");

      if (!existing && presetDate && dateInput) dateInput.value = presetDate;

      const recalc = () => {
        const rows = [...box.querySelectorAll(".sale-item")];
        let grand = 0;
        rows.forEach((row) => {
          const q = Number(row.querySelector(".si-qty").value) || 0;
          const p = Number(row.querySelector(".si-price").value) || 0;
          const amount = q * p;
          row.querySelector(".si-amount").value = money(amount);
          grand += amount;
        });
        totalEl.textContent = money(grand);
        countEl.textContent = `${rows.length} product${rows.length === 1 ? "" : "s"} in this sale`;
      };

      const wireRow = (row) => {
        const select = row.querySelector(".si-product");
        const nameInput = row.querySelector(".si-name");
        const priceInput = row.querySelector(".si-price");

        const syncProduct = (setPrice) => {
          const chosen = productById(select.value);
          if (chosen) {
            nameInput.hidden = true;
            nameInput.value = "";
            if (setPrice) priceInput.value = chosen.sellPrice;
          } else {
            nameInput.hidden = false;
          }
          recalc();
        };

        select.addEventListener("change", () => syncProduct(true));
        nameInput.addEventListener("input", recalc);
        priceInput.addEventListener("input", recalc);
        row.querySelector(".si-qty").addEventListener("input", recalc);
      };

      box.querySelectorAll(".sale-item").forEach(wireRow);

      form.querySelector("#s-add-product").addEventListener("click", () => {
        box.insertAdjacentHTML("beforeend", saleItemRowHTML(null));
        const rows = box.querySelectorAll(".sale-item");
        const last = rows[rows.length - 1];
        wireRow(last);
        if (last) last.querySelector(".si-product").focus();
        recalc();
      });

      box.addEventListener("click", (event) => {
        const button = event.target.closest(".si-remove");
        if (!button) return;
        const rows = box.querySelectorAll(".sale-item");
        if (rows.length <= 1) {
          const row = rows[0];
          row.querySelector(".si-product").value = "";
          row.querySelector(".si-name").hidden = false;
          row.querySelector(".si-name").value = "";
          row.querySelector(".si-qty").value = "1";
          row.querySelector(".si-price").value = "";
        } else {
          button.closest(".sale-item").remove();
        }
        recalc();
      });

      recalc();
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
   SHARED ACTIONS
   ============================================================ */

async function deleteSale(sale, root) {
  const stockNote = itemList(sale).some((i) => i.productId)
    ? " The quantities will be returned to stock."
    : "";
  const ok = await confirmDialog({
    title: "Delete this sale?",
    message: `Receipt ${sale.txn || sale.id} for ${money(sale.total)} will be removed permanently.${stockNote}`,
    confirmLabel: "Delete sale",
    danger: true
  });
  if (!ok) return;

  try {
    await removeRecord("sales", sale.id);
    for (const item of itemList(sale)) {
      if (item.productId) {
        await adjustStock(item.productId, num(item.quantity), {
          type: "adjust", note: `Sale deleted (${sale.txn || sale.id})`
        });
      }
    }
    await logActivity("Sale deleted", `${sale.txn || sale.id} · ${itemsText(sale)} · ${money(sale.total)}`, "sales");
    await loadAll();
    toast("Sale deleted.", "success");
    await render(root);
  } catch (error) {
    console.error(error);
    toast("Could not delete this sale. " + (error.message || ""), "error");
  }
}

function itemsCellHTML(sale) {
  return itemList(sale).map((item) => `
    <div class="small" style="display:flex;gap:8px;justify-content:space-between;align-items:baseline">
      <span><strong>${esc(item.product)}</strong> <span class="muted">× ${num(item.quantity)} @ ${esc(money(item.price))}</span></span>
      <span class="muted">${esc(money(item.total))}</span>
    </div>
  `).join("");
}


/* ============================================================
   VIEW: DAILY RECORDS
   ============================================================ */

function renderDaily(root) {
  const today = todayKey();
  const todaySummary = daySummary(today);
  const month = today.slice(0, 7);
  const monthSales = state.sales.filter((s) => s.dateKey && s.dateKey.slice(0, 7) === month);
  const monthExpenses = state.expenses.filter((e) => e.dateKey && e.dateKey.slice(0, 7) === month);
  const monthTotal = sumBy(monthSales, (s) => s.total);
  const monthSpent = sumBy(monthExpenses, (e) => e.amount);
  const days = allDays().map(daySummary);
  const daysShown = days.length ? days : [];

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <div class="row">
          <button type="button" class="btn btn-primary" id="new-sale">${icon("plus", 16)} Record sale</button>
          <a class="btn btn-ghost" href="#/reports">${icon("reports", 16)} Reports</a>
        </div>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-days">${icon("download", 15)} Export daily summary</button>
          <button type="button" class="btn btn-ghost btn-sm" id="print-days">${icon("print", 15)} Print</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Today's sales</span>
            <span class="kpi-icon">${icon("sales", 16)}</span></div>
          <div class="kpi-value">${money(todaySummary.totalSales)}</div>
          <div class="kpi-foot">${todaySummary.transactions} transaction(s) · ${todaySummary.units} item(s) sold</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Today's expenses</span>
            <span class="kpi-icon red">${icon("expenses", 16)}</span></div>
          <div class="kpi-value">${money(todaySummary.totalExpenses)}</div>
          <div class="kpi-foot">${todaySummary.expenses.length} expense(s) today</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Today's balance</span>
            <span class="kpi-icon ${todaySummary.balance >= 0 ? "green" : "red"}">${icon("check", 16)}</span></div>
          <div class="kpi-value">${money(todaySummary.balance)}</div>
          <div class="kpi-foot">Sales minus expenses</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">This month</span>
            <span class="kpi-icon blue">${icon("reports", 16)}</span></div>
          <div class="kpi-value">${money(monthTotal)}</div>
          <div class="kpi-foot">${monthSales.length} sale(s) · expenses ${money(monthSpent)}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2>Daily sales records</h2>
            <p>Every day is kept on its own. Click a date to see that day's sales, expenses and balance.</p>
          </div>
          <div class="tabs" style="border:0;padding:0;background:transparent">
            <button type="button" class="tab active" id="tab-daily">Daily records</button>
            <button type="button" class="tab" id="tab-all">All sales</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Date</th>
                <th class="num">Transactions</th>
                <th class="num">Items sold</th>
                <th class="num">Total sales</th>
                <th class="num">Total expenses</th>
                <th class="num">Daily balance</th>
                <th class="num"></th>
              </tr>
            </thead>
            <tbody id="days-body">
              ${daysShown.length ? daysShown.map((d) => {
                const tag = dayTitle(d.day);
                const isToday = d.day === today;
                return `
                  <tr data-open="${esc(d.day)}" style="cursor:pointer${isToday ? ";background:var(--orange-soft)" : ""}">
                    <td>
                      <div class="cell-strong">${esc(fmtDay(d.day, "short"))} ${isToday ? `<span class="badge orange">Today</span>` : (tag ? `<span class="badge">${esc(tag)}</span>` : "")}</div>
                      <div class="cell-sub">${esc(fmtDay(d.day, "long"))}</div>
                    </td>
                    <td class="num">${d.transactions}</td>
                    <td class="num">${d.units}</td>
                    <td class="num money">${money(d.totalSales)}</td>
                    <td class="num">${money(d.totalExpenses)}</td>
                    <td class="num"><strong class="${d.balance >= 0 ? "positive" : "negative"}">${money(d.balance)}</strong></td>
                    <td class="num"><span class="btn btn-soft btn-sm">View day</span></td>
                  </tr>`;
              }).join("") : `<tr><td colspan="7" class="empty">No sales or expenses yet. Click "Record sale" to add the first sale.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#new-sale").addEventListener("click", () => openSaleModal(null));
  root.querySelector("#tab-all").addEventListener("click", () => { ui.view = "all"; renderAll(root); });

  root.querySelector("#days-body").addEventListener("click", (event) => {
    const row = event.target.closest("[data-open]");
    if (!row) return;
    ui.view = "day";
    ui.day = row.dataset.open;
    renderDay(root);
  });

  root.querySelector("#export-days").addEventListener("click", () => {
    if (!daysShown.length) return toast("Nothing to export yet.", "warn");
    downloadCSV(
      `class-one-daily-sales-${todayKey()}.csv`,
      ["Date", "Transactions", "Items sold", "Total sales", "Total expenses", "Daily balance"],
      daysShown.map((d) => [d.day, d.transactions, d.units, d.totalSales.toFixed(2), d.totalExpenses.toFixed(2), d.balance.toFixed(2)])
    );
  });

  root.querySelector("#print-days").addEventListener("click", () => {
    if (!daysShown.length) return toast("Nothing to print yet.", "warn");
    const table = `
      <table>
        <thead><tr><th>Date</th><th class="num">Transactions</th><th class="num">Items</th>
          <th class="num">Sales</th><th class="num">Expenses</th><th class="num">Balance</th></tr></thead>
        <tbody>${daysShown.map((d) => `<tr>
          <td>${esc(fmtDay(d.day, "short"))}</td><td class="num">${d.transactions}</td>
          <td class="num">${d.units}</td><td class="num">${money(d.totalSales)}</td>
          <td class="num">${money(d.totalExpenses)}</td><td class="num">${money(d.balance)}</td>
        </tr>`).join("")}</tbody>
      </table>`;
    printHTML(`<div class="sheet">${businessHeader("Daily sales report", `${daysShown.length} day(s)`)}${table}</div>`);
  });
}


/* ============================================================
   VIEW: ONE DAY
   ============================================================ */

function renderDay(root) {
  const day = ui.day || todayKey();
  const s = daySummary(day);
  const title = fmtDay(day, "long");

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-ghost btn-sm" id="back-days">← All days</button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-day">${icon("download", 15)} Export CSV</button>
          <button type="button" class="btn btn-ghost btn-sm" id="print-day">${icon("print", 15)} Print day</button>
        </div>
      </div>

      <div class="card">
        <div class="card-body">
          <div class="row-between" style="flex-wrap:wrap;gap:12px">
            <div>
              <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
                <h2 style="margin:0;font-size:20px">${esc(title)}</h2>
                ${dayTitle(day) ? `<span class="badge orange">${esc(dayTitle(day))}</span>` : ""}
              </div>
              <p class="small muted" style="margin:6px 0 0">Sales, expenses and balance for this day.</p>
            </div>
            <button type="button" class="btn btn-primary" id="new-sale-day">${icon("plus", 15)} Record sale on this day</button>
          </div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total sales</span>
            <span class="kpi-icon">${icon("sales", 16)}</span></div>
          <div class="kpi-value">${money(s.totalSales)}</div>
          <div class="kpi-foot">${s.transactions} transaction(s) · ${s.units} item(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total expenses</span>
            <span class="kpi-icon red">${icon("expenses", 16)}</span></div>
          <div class="kpi-value">${money(s.totalExpenses)}</div>
          <div class="kpi-foot">${s.expenses.length} expense(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Daily balance</span>
            <span class="kpi-icon ${s.balance >= 0 ? "green" : "red"}">${icon("check", 16)}</span></div>
          <div class="kpi-value">${money(s.balance)}</div>
          <div class="kpi-foot">Sales minus expenses</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h2>Transactions</h2><p>Each sale with its products, quantities, prices and payment details.</p></div>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Time</th>
                <th>Products sold</th>
                <th>Customer</th>
                <th>Payment</th>
                <th>Employee</th>
                <th class="num">Total</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="day-body">
              ${s.sales.length ? s.sales.map((sale) => `
                <tr>
                  <td><span class="txn-code">${esc(sale.txn || sale.id.slice(0, 6).toUpperCase())}</span></td>
                  <td>${sale._ts ? esc(fmtTime(sale._ts)) : "—"}</td>
                  <td style="min-width:240px">${itemsCellHTML(sale)}</td>
                  <td>${esc(sale.customer || "Walk-in")}</td>
                  <td><span class="badge">${esc(sale.payment)}</span></td>
                  <td class="cell-sub">${esc(sale.employee || "—")}</td>
                  <td class="num money">${money(sale.total)}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn-icon" data-action="receipt" data-id="${esc(sale.id)}" title="Receipt">${icon("receipt", 15)}</button>
                      ${can("sales.edit") ? `<button type="button" class="btn-icon" data-action="edit" data-id="${esc(sale.id)}" title="Edit">${icon("edit", 15)}</button>` : ""}
                      ${can("sales.delete") ? `<button type="button" class="btn-icon danger" data-action="delete" data-id="${esc(sale.id)}" title="Delete">${icon("trash", 15)}</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("") : `<tr><td colspan="8" class="empty">No sales recorded on this day.</td></tr>`}
            </tbody>
            ${s.sales.length ? `<tfoot><tr>
              <td colspan="6">${s.sales.length} sale(s)</td>
              <td class="num money">${money(s.totalSales)}</td><td></td>
            </tr></tfoot>` : ""}
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h2>Expenses on this day</h2><p>Money spent on ${esc(fmtDay(day, "short"))}.</p></div>
          ${can("expenses") ? `<a class="btn btn-ghost btn-sm" href="#/expenses">Open expenses</a>` : ""}
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr><th>Description</th><th>Category</th><th>Paid by</th><th>Recorded by</th><th class="num">Amount</th></tr>
            </thead>
            <tbody>
              ${s.expenses.length ? s.expenses.map((e) => `
                <tr>
                  <td class="cell-strong">${esc(e.description)}</td>
                  <td><span class="badge">${esc(e.category)}</span></td>
                  <td>${esc(e.payment)}</td>
                  <td class="cell-sub">${esc(e.employee || "—")}</td>
                  <td class="num money">${money(e.amount)}</td>
                </tr>`).join("") : `<tr><td colspan="5" class="empty">No expenses on this day.</td></tr>`}
            </tbody>
            ${s.expenses.length ? `<tfoot><tr>
              <td colspan="4">${s.expenses.length} expense(s)</td>
              <td class="num money">${money(s.totalExpenses)}</td>
            </tr></tfoot>` : ""}
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#back-days").addEventListener("click", () => {
    ui.view = "daily";
    renderDaily(root);
  });
  root.querySelector("#new-sale-day").addEventListener("click", () => openSaleModal(null, day));

  root.querySelector("#export-day").addEventListener("click", () => {
    if (!s.sales.length) return toast("No sales to export on this day.", "warn");
    const rows = [];
    s.sales.forEach((sale) => {
      itemList(sale).forEach((item) => {
        rows.push([
          day, sale.txn || sale.id, sale._ts ? fmtTime(sale._ts) : "",
          item.product, num(item.quantity), num(item.price).toFixed(2), num(item.total).toFixed(2),
          sale.customer || "Walk-in", sale.payment, sale.employee || ""
        ]);
      });
    });
    downloadCSV(
      `class-one-sales-${day}.csv`,
      ["Date", "Receipt", "Time", "Product", "Qty", "Unit price", "Amount", "Customer", "Payment", "Employee"],
      rows
    );
  });

  root.querySelector("#print-day").addEventListener("click", () => {
    const salesTable = `
      <table>
        <thead><tr><th>Receipt</th><th>Time</th><th>Product</th><th class="num">Qty</th>
          <th class="num">Price</th><th class="num">Amount</th><th>Customer</th><th>Payment</th><th>Employee</th></tr></thead>
        <tbody>${s.sales.map((sale) => itemList(sale).map((item, index) => `
          <tr>
            <td>${index === 0 ? esc(sale.txn || sale.id) : ""}</td>
            <td>${index === 0 && sale._ts ? esc(fmtTime(sale._ts)) : ""}</td>
            <td>${esc(item.product)}</td>
            <td class="num">${num(item.quantity)}</td>
            <td class="num">${money(item.price)}</td>
            <td class="num">${money(item.total)}</td>
            <td>${index === 0 ? esc(sale.customer || "Walk-in") : ""}</td>
            <td>${index === 0 ? esc(sale.payment) : ""}</td>
            <td>${index === 0 ? esc(sale.employee || "—") : ""}</td>
          </tr>`).join("")).join("") || `<tr><td colspan="9">No sales on this day.</td></tr>`}</tbody>
      </table>`;
    const expenseTable = s.expenses.length ? `
      <h2 style="font-size:12px;margin:16px 0 6px">Expenses</h2>
      <table>
        <thead><tr><th>Description</th><th>Category</th><th>Paid by</th><th class="num">Amount</th></tr></thead>
        <tbody>${s.expenses.map((e) => `<tr><td>${esc(e.description)}</td><td>${esc(e.category)}</td>
          <td>${esc(e.payment)}</td><td class="num">${money(e.amount)}</td></tr>`).join("")}</tbody>
      </table>` : "";
    printHTML(`
      <div class="sheet">
        ${businessHeader("Daily sales record", title)}
        ${salesTable}
        ${expenseTable}
        <p style="font-size:11px;margin:14px 0 0">
          Total sales: <strong>${esc(money(s.totalSales))}</strong> ·
          Total expenses: <strong>${esc(money(s.totalExpenses))}</strong> ·
          Daily balance: <strong>${esc(money(s.balance))}</strong>
        </p>
      </div>
    `);
  });

  root.querySelector("#day-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const sale = state.sales.find((x) => x.id === button.dataset.id);
    if (!sale) return;

    if (button.dataset.action === "receipt") { showReceipt(sale); return; }
    if (button.dataset.action === "edit") { openSaleModal(sale); return; }
    if (button.dataset.action === "delete") { await deleteSale(sale, root); }
  });
}


/* ============================================================
   VIEW: ALL SALES (with filters)
   ============================================================ */

function renderAll(root) {
  const rows = filteredSales();
  const total = sumBy(rows, (s) => s.total);
  const today = todayKey();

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

      <div class="card">
        <div class="card-head">
          <div><h2>All sales</h2><p>Search and filter every sale ever recorded.</p></div>
          <div class="tabs" style="border:0;padding:0;background:transparent">
            <button type="button" class="tab" id="tab-daily">Daily records</button>
            <button type="button" class="tab active" id="tab-all">All sales</button>
          </div>
        </div>
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="f-search" placeholder="Search product, customer, receipt…" value="${esc(filters.search)}">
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
                <th>Products</th>
                <th>Customer</th>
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
                  <td style="min-width:240px">${itemsCellHTML(sale)}</td>
                  <td>${esc(sale.customer || "Walk-in")}</td>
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
              `).join("") : `<tr><td colspan="8" class="empty">No sales match these filters.</td></tr>`}
            </tbody>
            ${rows.length ? `<tfoot><tr>
              <td colspan="4">${rows.length} sale(s)</td>
              <td class="num money">${money(total)}</td>
              <td colspan="3"></td>
            </tr></tfoot>` : ""}
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#new-sale").addEventListener("click", () => openSaleModal(null));
  root.querySelector("#tab-daily").addEventListener("click", () => { ui.view = "daily"; renderDaily(root); });

  const rerender = () => render(root);

  const search = root.querySelector("#f-search");
  search.addEventListener("input", debounce(() => {
    filters.search = search.value;
    render(root);
    const again = root.querySelector("#f-search");
    if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
  }, 220));

  root.querySelector("#f-from").addEventListener("change", (e) => { filters.from = e.target.value; rerender(); });
  root.querySelector("#f-to").addEventListener("change", (e) => { filters.to = e.target.value; rerender(); });
  root.querySelector("#f-employee").addEventListener("change", (e) => { filters.employee = e.target.value; rerender(); });
  root.querySelector("#f-payment").addEventListener("change", (e) => { filters.payment = e.target.value; rerender(); });
  root.querySelector("#f-reset").addEventListener("click", () => {
    filters.search = ""; filters.from = ""; filters.to = ""; filters.employee = ""; filters.payment = "";
    rerender();
  });

  root.querySelector("#export-sales").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export with these filters.", "warn");
    const csvRows = [];
    rows.forEach((sale) => {
      itemList(sale).forEach((item) => {
        csvRows.push([
          sale.txn || sale.id, sale.dateKey, item.product, sale.customer || "Walk-in",
          num(item.quantity), num(item.price).toFixed(2), num(item.total).toFixed(2),
          num(sale.total).toFixed(2), sale.payment, sale.employee || ""
        ]);
      });
    });
    downloadCSV(
      `class-one-sales-${today}.csv`,
      ["Receipt", "Date", "Product", "Customer", "Qty", "Unit price", "Line total", "Sale total", "Payment", "Employee"],
      csvRows
    );
  });

  root.querySelector("#print-sales").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to print with these filters.", "warn");
    const table = `
      <table>
        <thead><tr>
          <th>Receipt</th><th>Date</th><th>Product</th><th>Customer</th>
          <th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th>
          <th>Payment</th><th>Employee</th>
        </tr></thead>
        <tbody>
          ${rows.map((s) => itemList(s).map((item, index) => `<tr>
            <td>${index === 0 ? esc(s.txn || s.id) : ""}</td>
            <td>${index === 0 ? esc(fmtDay(s.dateKey, "short")) : ""}</td>
            <td>${esc(item.product)}</td>
            <td>${index === 0 ? esc(s.customer || "Walk-in") : ""}</td>
            <td class="num">${num(item.quantity)}</td>
            <td class="num">${money(item.price)}</td>
            <td class="num">${money(item.total)}</td>
            <td>${index === 0 ? esc(s.payment) : ""}</td>
            <td>${index === 0 ? esc(s.employee || "—") : ""}</td>
          </tr>`).join("")).join("")}
        </tbody>
        <tfoot><tr><td colspan="6">${rows.length} sale(s)</td>
          <td class="num">${money(total)}</td><td colspan="2"></td></tr></tfoot>
      </table>`;
    printHTML(`<div class="sheet">${businessHeader("Sales report", filterLabel)}${table}</div>`);
  });

  root.querySelector("#sales-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const sale = state.sales.find((s) => s.id === button.dataset.id);
    if (!sale) return;

    if (button.dataset.action === "receipt") { showReceipt(sale); return; }
    if (button.dataset.action === "edit") { openSaleModal(sale); return; }
    if (button.dataset.action === "delete") { await deleteSale(sale, root); }
  });
}


/* ============================================================
   ENTRY POINT
   ============================================================ */

export async function render(root) {
  currentRoot = root;

  if (ui.view === "day") {
    if (ui.day) {
      renderDay(root);
      return;
    }
    ui.view = "daily";
  }
  if (ui.view === "all") {
    renderAll(root);
    return;
  }
  renderDaily(root);
}
