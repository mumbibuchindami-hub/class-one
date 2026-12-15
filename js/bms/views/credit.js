/* ============================================================
   CREDIT MANAGEMENT
   Customers, credit records, payments and balances.
   This module has its own collections (creditCustomers,
   creditRecords, creditPayments) and does not change sales,
   stock or any other module.
   ============================================================ */

import {
  state, money, num, esc, icon, todayKey, fmtDay, sumBy, matchesSearch, debounce,
  openModal, closeModal, confirmDialog, toast, createRecord, updateRecord, removeRecord,
  loadAll, logActivity, printHTML, businessHeader, downloadCSV, PAYMENT_METHODS, initials
} from "../core.js";

const TYPE_LABELS = { individual: "Individual", company: "Company", school: "School" };
const TYPE_PLURAL = { individual: "Individuals", company: "Companies", school: "Schools" };
const TYPE_CLASS = { individual: "blue", company: "orange", school: "green" };
const TYPE_OPTIONS = ["individual", "company", "school"];
const PAY_METHODS = PAYMENT_METHODS.filter((m) => m !== "Credit");
const EPS = 0.005;

let currentRoot = null;

const ui = {
  view: "list",        // "list" or "customer"
  customerId: "",
  search: "",
  type: "all",
  status: "all"
};


/* ============================================================
   CALCULATIONS
   ============================================================ */

function customerById(id) {
  return state.creditCustomers.find((c) => c.id === id) || null;
}

function recordById(id) {
  return state.creditRecords.find((r) => r.id === id) || null;
}

function recordsForCustomer(customerId) {
  return state.creditRecords
    .filter((r) => r.customerId === customerId)
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) return String(b.dateKey).localeCompare(String(a.dateKey));
      return (b._ts || 0) - (a._ts || 0);
    });
}

function paymentsForRecord(recordId) {
  return state.creditPayments
    .filter((p) => p.recordId === recordId)
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) return String(b.dateKey).localeCompare(String(a.dateKey));
      return (b._ts || 0) - (a._ts || 0);
    });
}

function paidForRecord(recordId) {
  return sumBy(paymentsForRecord(recordId), (p) => p.amount);
}

function balanceForRecord(record) {
  return Math.max(0, num(record.total) - paidForRecord(record.id));
}

function statusOf(record) {
  const paid = paidForRecord(record.id);
  const total = num(record.total);
  if (total > 0 && paid >= total - EPS) return "paid";
  if (paid > EPS) return "partial";
  return "outstanding";
}

function statusBadge(status) {
  if (status === "paid") return `<span class="badge green">Paid</span>`;
  if (status === "partial") return `<span class="badge amber">Part paid</span>`;
  return `<span class="badge red">Unpaid</span>`;
}

function typeBadge(type) {
  return `<span class="badge ${TYPE_CLASS[type] || ""}">${esc(TYPE_LABELS[type] || type || "Customer")}</span>`;
}

/** All totals for one customer, worked out from their records and payments. */
function summarize(customerId) {
  const records = recordsForCustomer(customerId);
  const payments = state.creditPayments.filter((p) => p.customerId === customerId);
  let totalCredit = 0;
  let totalPaid = 0;
  records.forEach((record) => {
    totalCredit += num(record.total);
    totalPaid += paidForRecord(record.id);
  });
  return {
    records,
    payments,
    count: records.length,
    totalCredit,
    totalPaid,
    outstanding: Math.max(0, totalCredit - totalPaid)
  };
}

function overallTotals() {
  let totalCredit = 0;
  let totalPaid = 0;
  state.creditRecords.forEach((record) => {
    totalCredit += num(record.total);
    totalPaid += paidForRecord(record.id);
  });
  return { totalCredit, totalPaid, outstanding: Math.max(0, totalCredit - totalPaid) };
}

function itemSummary(record) {
  if (!record.items.length) return esc(record.itemsText || "—");
  return esc(record.items.map((i) => `${i.name} × ${i.qty}`).join(", "));
}


/* ============================================================
   CUSTOMER FORM
   ============================================================ */

function openCustomerModal(customer) {
  openModal({
    title: customer ? "Edit customer" : "New credit customer",
    subtitle: customer ? customer.name : "Register a person, company or school that buys on credit",
    body: `
      <div class="form-grid">
        <div class="field span-2">
          <label for="cu-name">Customer name</label>
          <input type="text" id="cu-name" required value="${esc(customer ? customer.name : "")}"
            placeholder="e.g. Mkushi Secondary School">
        </div>
        <div class="field">
          <label for="cu-type">Customer type</label>
          <select id="cu-type">
            ${TYPE_OPTIONS.map((t) => `<option value="${t}" ${customer && customer.type === t ? "selected" : ""}>${TYPE_LABELS[t]}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="cu-contact">Contact person (optional)</label>
          <input type="text" id="cu-contact" value="${esc(customer ? customer.contact : "")}">
        </div>
        <div class="field">
          <label for="cu-phone">Phone</label>
          <input type="tel" id="cu-phone" value="${esc(customer ? customer.phone : "")}" placeholder="097 000 0000">
        </div>
        <div class="field">
          <label for="cu-email">Email</label>
          <input type="email" id="cu-email" value="${esc(customer ? customer.email : "")}">
        </div>
        <div class="field span-2">
          <label for="cu-address">Address</label>
          <input type="text" id="cu-address" value="${esc(customer ? customer.address : "")}">
        </div>
        <div class="field span-2">
          <label for="cu-notes">Notes (optional)</label>
          <textarea id="cu-notes" placeholder="Payment terms, credit limit, anything useful…">${esc(customer ? customer.notes : "")}</textarea>
        </div>
      </div>
    `,
    submitLabel: customer ? "Save changes" : "Add customer",
    onSubmit: async (form) => {
      const name = form.querySelector("#cu-name").value.trim();
      if (!name) { toast("Enter the customer name.", "error"); return true; }

      const payload = {
        name,
        type: form.querySelector("#cu-type").value,
        contact: form.querySelector("#cu-contact").value.trim(),
        phone: form.querySelector("#cu-phone").value.trim(),
        email: form.querySelector("#cu-email").value.trim(),
        address: form.querySelector("#cu-address").value.trim(),
        notes: form.querySelector("#cu-notes").value.trim(),
        active: true
      };

      if (customer) {
        await updateRecord("creditCustomers", customer.id, payload);
        await logActivity("Credit customer edited", name, "credit");
        toast("Customer updated.", "success");
      } else {
        await createRecord("creditCustomers", { ...payload, createdAt: new Date() });
        await logActivity("Credit customer added", `${name} (${TYPE_LABELS[payload.type]})`, "credit");
        toast("Customer added.", "success");
      }

      await loadAll();
      if (currentRoot) render(currentRoot);
      return false;
    }
  });
}


/* ============================================================
   CREDIT RECORD FORM
   ============================================================ */

function itemRowHTML(item) {
  const data = item || { name: "", qty: 1, price: "" };
  return `
    <div class="credit-item-row" style="display:grid;grid-template-columns:minmax(0,1fr) 70px 110px 96px 34px;gap:8px;align-items:center">
      <input type="text" class="ci-name" placeholder="Item name" aria-label="Item name" value="${esc(data.name || "")}">
      <input type="number" class="ci-qty" min="1" step="1" placeholder="Qty" aria-label="Quantity" value="${esc(data.qty !== undefined ? data.qty : 1)}">
      <input type="number" class="ci-price" min="0" step="0.01" placeholder="Unit price" aria-label="Unit price" value="${esc(data.price !== undefined ? data.price : "")}">
      <span class="ci-amount small muted" style="text-align:right">${esc(money(0))}</span>
      <button type="button" class="btn-icon danger ci-remove" title="Remove item" aria-label="Remove item">${icon("trash", 14)}</button>
    </div>
  `;
}

function openRecordModal(customerId, record) {
  const fixedCustomer = customerId ? customerById(customerId) : null;
  if (!fixedCustomer && !state.creditCustomers.length) {
    toast("Add a customer first.", "warn");
    return;
  }

  const customers = [...state.creditCustomers].sort((a, b) => a.name.localeCompare(b.name));
  const items = record && record.items.length ? record.items : [];

  openModal({
    title: record ? "Edit credit record" : "New credit record",
    subtitle: fixedCustomer ? fixedCustomer.name : "Record items bought on credit",
    wide: true,
    body: `
      <div class="form-grid">
        ${fixedCustomer
          ? `<div class="field span-2"><label>Customer</label><div class="cell-strong">${esc(fixedCustomer.name)} ${typeBadge(fixedCustomer.type)}</div></div>`
          : `<div class="field span-2">
               <label for="cr-customer">Customer</label>
               <select id="cr-customer">
                 ${customers.map((c) => `<option value="${esc(c.id)}" ${c.id === customerId ? "selected" : ""}>${esc(c.name)} — ${esc(TYPE_LABELS[c.type] || c.type)}</option>`).join("")}
               </select>
             </div>`}
        <div class="field">
          <label for="cr-date">Date</label>
          <input type="date" id="cr-date" value="${esc(record ? record.dateKey : todayKey())}">
        </div>
        <div class="field">
          <label for="cr-due">Due date (optional)</label>
          <input type="date" id="cr-due" value="${esc(record ? record.dueDate : "")}">
        </div>
      </div>

      <div class="field" style="margin-top:14px">
        <label>Items purchased</label>
        <div id="cr-items" style="display:grid;gap:8px">
          ${items.length ? items.map(itemRowHTML).join("") : itemRowHTML(null)}
        </div>
        <div style="margin-top:8px">
          <button type="button" class="btn btn-ghost btn-sm" id="cr-add-item">${icon("plus", 14)} Add item</button>
        </div>
      </div>

      <div class="alert info" style="margin-top:14px">
        ${icon("credit", 18)}
        <div>Total amount owed <strong id="cr-total" style="float:right">${esc(money(record ? record.total : 0))}</strong></div>
      </div>

      <div class="field" style="margin-top:14px">
        <label for="cr-notes">Notes (optional)</label>
        <input type="text" id="cr-notes" value="${esc(record ? record.notes : "")}" placeholder="e.g. Promised to pay end of month">
      </div>
      ${record ? `<p class="small muted" style="margin-top:10px">Already paid: <strong>${esc(money(paidForRecord(record.id)))}</strong>. The new total cannot be less than this.</p>` : ""}
    `,
    submitLabel: record ? "Save changes" : "Save credit record",
    onMount: (host) => {
      const itemsBox = host.querySelector("#cr-items");
      const totalEl = host.querySelector("#cr-total");

      const recalc = () => {
        let total = 0;
        itemsBox.querySelectorAll(".credit-item-row").forEach((row) => {
          const qty = num(row.querySelector(".ci-qty").value);
          const price = num(row.querySelector(".ci-price").value);
          const amount = qty * price;
          row.querySelector(".ci-amount").textContent = money(amount);
          total += amount;
        });
        totalEl.textContent = money(total);
      };

      host.querySelector("#cr-add-item").addEventListener("click", () => {
        itemsBox.insertAdjacentHTML("beforeend", itemRowHTML(null));
        const rows = itemsBox.querySelectorAll(".credit-item-row");
        const last = rows[rows.length - 1];
        if (last) last.querySelector(".ci-name").focus();
        recalc();
      });

      itemsBox.addEventListener("input", recalc);
      itemsBox.addEventListener("click", (event) => {
        const button = event.target.closest(".ci-remove");
        if (!button) return;
        const rows = itemsBox.querySelectorAll(".credit-item-row");
        if (rows.length <= 1) {
          rows[0].querySelector(".ci-name").value = "";
          rows[0].querySelector(".ci-qty").value = "1";
          rows[0].querySelector(".ci-price").value = "";
        } else {
          button.closest(".credit-item-row").remove();
        }
        recalc();
      });

      recalc();
    },
    onSubmit: async (form) => {
      const customerIdValue = fixedCustomer ? fixedCustomer.id : form.querySelector("#cr-customer").value;
      const customer = customerById(customerIdValue);
      if (!customer) { toast("Choose a customer.", "error"); return true; }

      const date = form.querySelector("#cr-date").value || todayKey();
      const dueDate = form.querySelector("#cr-due").value || "";
      const notes = form.querySelector("#cr-notes").value.trim();

      const parsedItems = [];
      form.querySelectorAll(".credit-item-row").forEach((row) => {
        const name = row.querySelector(".ci-name").value.trim();
        const qty = num(row.querySelector(".ci-qty").value);
        const price = num(row.querySelector(".ci-price").value);
        if (!name && !price) return;
        if (name) parsedItems.push({ name, qty: qty > 0 ? qty : 1, price, amount: (qty > 0 ? qty : 1) * price });
      });

      if (!parsedItems.length) {
        toast("Add at least one item with a name.", "error");
        return true;
      }
      if (parsedItems.some((i) => i.price < 0)) {
        toast("Item prices cannot be negative.", "error");
        return true;
      }

      const total = parsedItems.reduce((sum, i) => sum + i.amount, 0);
      if (total <= 0) {
        toast("The total must be more than zero.", "error");
        return true;
      }

      if (record) {
        const alreadyPaid = paidForRecord(record.id);
        if (total < alreadyPaid - EPS) {
          toast(`The new total (${money(total)}) is less than the amount already paid (${money(alreadyPaid)}).`, "error");
          return true;
        }
        await updateRecord("creditRecords", record.id, {
          items: parsedItems, total, date, dueDate, notes, customerId: customer.id, customerName: customer.name
        });
        await logActivity("Credit record edited", `${customer.name} — ${money(total)}`, "credit");
        toast("Credit record updated.", "success");
      } else {
        await createRecord("creditRecords", {
          customerId: customer.id,
          customerName: customer.name,
          items: parsedItems,
          total,
          date,
          dueDate,
          notes,
          employee: state.name || state.email || "",
          createdAt: new Date()
        });
        await logActivity("Credit given", `${customer.name} — ${money(total)}`, "credit");
        toast("Credit record saved.", "success");
      }

      await loadAll();
      if (currentRoot) render(currentRoot);
      return false;
    }
  });
}


/* ============================================================
   PAYMENT FORM
   ============================================================ */

function nextReceiptNumber() {
  const prefix = `CP-${todayKey().replace(/-/g, "")}`;
  const existing = state.creditPayments
    .filter((p) => String(p.receipt || "").startsWith(prefix))
    .map((p) => Number(String(p.receipt).split("-").pop()) || 0);
  const next = (existing.length ? Math.max(...existing) : 0) + 1;
  return `${prefix}-${String(next).padStart(3, "0")}`;
}

function openPaymentModal(customerId, recordId) {
  const customer = customerById(customerId);
  if (!customer) return;

  const unpaid = recordsForCustomer(customer.id).filter((r) => balanceForRecord(r) > EPS);
  if (!unpaid.length) {
    toast(`${customer.name} has no outstanding balance.`, "warn");
    return;
  }

  const fixedRecord = recordId ? unpaid.find((r) => r.id === recordId) : null;
  const chosen = fixedRecord || unpaid[0];
  const receipt = nextReceiptNumber();

  openModal({
    title: "Record a payment",
    subtitle: customer.name,
    body: `
      ${fixedRecord
        ? `<div class="alert info" style="margin-bottom:14px">${icon("receipt", 18)}
             <div><strong>${esc(fmtDay(fixedRecord.dateKey, "short"))}</strong> — ${itemSummary(fixedRecord)}<br>
             Total ${esc(money(fixedRecord.total))} · Balance <strong>${esc(money(balanceForRecord(fixedRecord)))}</strong></div>
           </div>`
        : `<div class="field" style="margin-bottom:14px">
             <label for="pm-record">Credit record</label>
             <select id="pm-record">
               ${unpaid.map((r) => `<option value="${esc(r.id)}">${esc(fmtDay(r.dateKey, "short"))} — ${esc(r.itemsText || "Credit")} — owes ${esc(money(balanceForRecord(r)))}</option>`).join("")}
             </select>
           </div>`}

      <div class="form-grid">
        <div class="field">
          <label for="pm-amount">Amount paid</label>
          <input type="number" id="pm-amount" min="0.01" step="0.01" value="${esc(balanceForRecord(chosen).toFixed(2))}" required>
        </div>
        <div class="field">
          <label for="pm-date">Payment date</label>
          <input type="date" id="pm-date" value="${esc(todayKey())}">
        </div>
        <div class="field">
          <label for="pm-method">Payment method</label>
          <select id="pm-method">
            ${PAY_METHODS.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="pm-note">Note (optional)</label>
          <input type="text" id="pm-note" placeholder="e.g. First instalment">
        </div>
      </div>

      <div class="row" style="margin-top:14px;gap:8px">
        <button type="button" class="btn btn-ghost btn-sm" id="pm-full">Pay the full balance</button>
        <span class="small muted" id="pm-hint" style="align-self:center"></span>
      </div>
    `,
    submitLabel: "Save payment",
    onMount: (host) => {
      const amountEl = host.querySelector("#pm-amount");
      const recordEl = host.querySelector("#pm-record");
      const hint = host.querySelector("#pm-hint");

      const currentRecord = () => recordById(recordEl ? recordEl.value : chosen.id) || chosen;
      const balance = () => balanceForRecord(currentRecord());

      const updateHint = () => {
        hint.textContent = `Balance due: ${money(balance())}`;
      };

      if (recordEl) {
        recordEl.addEventListener("change", () => {
          amountEl.value = balance().toFixed(2);
          updateHint();
        });
      }

      host.querySelector("#pm-full").addEventListener("click", () => {
        amountEl.value = balance().toFixed(2);
        amountEl.focus();
      });

      updateHint();
    },
    onSubmit: async (form) => {
      const target = fixedRecord || recordById(form.querySelector("#pm-record").value) || chosen;
      const amount = num(form.querySelector("#pm-amount").value);
      const date = form.querySelector("#pm-date").value || todayKey();
      const method = form.querySelector("#pm-method").value;
      const note = form.querySelector("#pm-note").value.trim();
      const due = balanceForRecord(target);

      if (!(amount > 0)) { toast("Enter an amount more than zero.", "error"); return true; }
      if (amount > due + EPS) {
        toast(`The amount is more than the balance due (${money(due)}).`, "error");
        return true;
      }

      await createRecord("creditPayments", {
        customerId: customer.id,
        recordId: target.id,
        amount: Math.min(amount, due),
        method,
        date,
        note,
        receipt,
        employee: state.name || state.email || "",
        createdAt: new Date()
      });
      await logActivity("Credit payment", `${customer.name} paid ${money(amount)} by ${method}`, "credit");
      await loadAll();
      if (currentRoot) render(currentRoot);
      toast(`Payment of ${money(amount)} recorded.`, "success");
      return false;
    }
  });
}


/* ============================================================
   PRINT + EXPORT
   ============================================================ */

function printCustomerStatement(customer) {
  const s = summarize(customer.id);
  const rowsHTML = s.records.map((r) => `
    <tr>
      <td>${esc(fmtDay(r.dateKey, "short"))}</td>
      <td>${itemSummary(r)}</td>
      <td class="num">${esc(money(r.total))}</td>
      <td class="num">${esc(money(paidForRecord(r.id)))}</td>
      <td class="num">${esc(money(balanceForRecord(r)))}</td>
      <td>${esc({ paid: "Paid", partial: "Part paid", outstanding: "Unpaid" }[statusOf(r)])}</td>
    </tr>`).join("") || `<tr><td colspan="6">No credit records yet.</td></tr>`;

  const payRows = s.payments.map((p) => {
    const rec = recordById(p.recordId);
    return `
      <tr>
        <td>${esc(fmtDay(p.dateKey, "short"))}</td>
        <td>${esc(p.receipt || "—")}</td>
        <td>${rec ? itemSummary(rec) : "—"}</td>
        <td>${esc(p.method || "—")}</td>
        <td class="num">${esc(money(p.amount))}</td>
      </tr>`;
  }).join("") || `<tr><td colspan="5">No payments yet.</td></tr>`;

  const details = [
    customer.contact ? `Contact: ${esc(customer.contact)}` : "",
    customer.phone ? `Phone: ${esc(customer.phone)}` : "",
    customer.email ? `Email: ${esc(customer.email)}` : "",
    customer.address ? `Address: ${esc(customer.address)}` : "",
    `Type: ${esc(TYPE_LABELS[customer.type] || customer.type)}`
  ].filter(Boolean).join(" · ");

  printHTML(`
    <div class="sheet">
      ${businessHeader("Customer credit statement", customer.name)}
      <p style="font-size:11px;margin:0 0 12px">${details}</p>
      <table>
        <thead><tr><th>Date</th><th>Items</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th></tr></thead>
        <tbody>${rowsHTML}</tbody>
      </table>
      <p style="font-size:11px;margin:12px 0 6px">
        Total credit given: <strong>${esc(money(s.totalCredit))}</strong> ·
        Total paid: <strong>${esc(money(s.totalPaid))}</strong> ·
        Outstanding balance: <strong>${esc(money(s.outstanding))}</strong>
      </p>
      <h2 style="font-size:12px;margin:14px 0 6px">Payment history</h2>
      <table>
        <thead><tr><th>Date</th><th>Receipt</th><th>Credit record</th><th>Method</th><th class="num">Amount</th></tr></thead>
        <tbody>${payRows}</tbody>
      </table>
    </div>
  `);
}

function printCustomerList(customers) {
  const overall = overallTotals();
  const rowsHTML = customers.map((c) => {
    const s = summarize(c.id);
    return `
      <tr>
        <td>${esc(c.name)}</td>
        <td>${esc(TYPE_LABELS[c.type] || c.type)}</td>
        <td>${esc(c.phone || "—")}</td>
        <td class="num">${s.count}</td>
        <td class="num">${esc(money(s.totalCredit))}</td>
        <td class="num">${esc(money(s.totalPaid))}</td>
        <td class="num">${esc(money(s.outstanding))}</td>
      </tr>`;
  }).join("") || `<tr><td colspan="7">No customers.</td></tr>`;

  printHTML(`
    <div class="sheet">
      ${businessHeader("Credit management report", `${customers.length} customer(s)`)}
      <table>
        <thead><tr><th>Customer</th><th>Type</th><th>Phone</th><th class="num">Records</th>
          <th class="num">Credit given</th><th class="num">Paid</th><th class="num">Outstanding</th></tr></thead>
        <tbody>${rowsHTML}</tbody>
      </table>
      <p style="font-size:11px;margin:12px 0 0">
        Total credit given: <strong>${esc(money(overall.totalCredit))}</strong> ·
        Total paid: <strong>${esc(money(overall.totalPaid))}</strong> ·
        Overall outstanding: <strong>${esc(money(overall.outstanding))}</strong>
      </p>
    </div>
  `);
}


/* ============================================================
   CUSTOMER LIST VIEW
   ============================================================ */

function filteredCustomers() {
  return [...state.creditCustomers]
    .filter((c) => ui.type === "all" || c.type === ui.type)
    .filter((c) => matchesSearch(c, ui.search, ["name", "contact", "phone", "email", "address", "notes"]))
    .filter((c) => {
      if (ui.status === "all") return true;
      const owes = summarize(c.id).outstanding > EPS;
      return ui.status === "owing" ? owes : !owes;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderList(root) {
  const overall = overallTotals();
  const rows = filteredCustomers();
  const allWithBalance = state.creditCustomers.filter((c) => summarize(c.id).outstanding > EPS).length;

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-primary" id="credit-new-customer">
          ${icon("plus", 16)} New customer
        </button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="credit-export">
            ${icon("download", 15)} Export CSV
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="credit-print">
            ${icon("print", 15)} Print report
          </button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total credit given</span>
            <span class="kpi-icon">${icon("credit", 16)}</span></div>
          <div class="kpi-value">${money(overall.totalCredit)}</div>
          <div class="kpi-foot">All credit records</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total amount paid</span>
            <span class="kpi-icon green">${icon("check", 16)}</span></div>
          <div class="kpi-value">${money(overall.totalPaid)}</div>
          <div class="kpi-foot">Payments received</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Outstanding balance</span>
            <span class="kpi-icon red">${icon("alert", 16)}</span></div>
          <div class="kpi-value">${money(overall.outstanding)}</div>
          <div class="kpi-foot">Across all customers</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Customers</span>
            <span class="kpi-icon blue">${icon("user", 16)}</span></div>
          <div class="kpi-value">${state.creditCustomers.length}</div>
          <div class="kpi-foot">${allWithBalance} with a balance owing</div>
        </div>
      </div>

      <div class="card">
        <div class="tabs" id="credit-type-tabs">
          ${["all", ...TYPE_OPTIONS].map((t) => `
            <button type="button" class="tab ${ui.type === t ? "active" : ""}" data-type="${t}">
              ${t === "all" ? "All customers" : TYPE_PLURAL[t]}
            </button>`).join("")}
        </div>
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="credit-search" placeholder="Search customer, phone, email…" value="${esc(ui.search)}">
          </div>
          <span class="spacer"></span>
          <select id="credit-status" aria-label="Filter by balance">
            <option value="all" ${ui.status === "all" ? "selected" : ""}>All balances</option>
            <option value="owing" ${ui.status === "owing" ? "selected" : ""}>With balance owing</option>
            <option value="cleared" ${ui.status === "cleared" ? "selected" : ""}>Fully settled</option>
          </select>
          <span class="small muted">${rows.length} customer(s)</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Customer</th><th>Type</th><th>Contact</th>
                <th class="num">Records</th><th class="num">Credit given</th>
                <th class="num">Paid</th><th class="num">Outstanding</th><th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="credit-body">
              ${rows.length ? rows.map((c) => {
                const s = summarize(c.id);
                return `
                  <tr data-open="${esc(c.id)}" style="cursor:pointer">
                    <td>
                      <div class="row" style="gap:10px;align-items:center">
                        <span class="avatar">${esc(initials(c.name))}</span>
                        <div>
                          <div class="cell-strong">${esc(c.name)}</div>
                          <div class="cell-sub">${esc(c.address || "No address")}</div>
                        </div>
                      </div>
                    </td>
                    <td>${typeBadge(c.type)}</td>
                    <td>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : "—"}</td>
                    <td class="num">${s.count}</td>
                    <td class="num">${esc(money(s.totalCredit))}</td>
                    <td class="num">${esc(money(s.totalPaid))}</td>
                    <td class="num">
                      <strong class="${s.outstanding > EPS ? "negative" : "positive"}">${esc(money(s.outstanding))}</strong>
                    </td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-soft btn-sm" data-action="open" data-id="${esc(c.id)}">Open</button>
                        <button type="button" class="btn-icon" data-action="edit" data-id="${esc(c.id)}" title="Edit customer">${icon("edit", 15)}</button>
                        <button type="button" class="btn-icon" data-action="new-record" data-id="${esc(c.id)}" title="Add credit record">${icon("plus", 15)}</button>
                        <button type="button" class="btn-icon" data-action="payment" data-id="${esc(c.id)}" title="Record payment">${icon("receipt", 15)}</button>
                        <button type="button" class="btn-icon danger" data-action="delete" data-id="${esc(c.id)}" title="Delete customer">${icon("trash", 15)}</button>
                      </div>
                    </td>
                  </tr>`;
              }).join("") : `<tr><td colspan="8" class="empty">No customers yet. Click "New customer" to register an individual, company or school.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#credit-new-customer").addEventListener("click", () => openCustomerModal(null));

  const searchInput = root.querySelector("#credit-search");
  searchInput.addEventListener("input", debounce(() => {
    ui.search = searchInput.value;
    renderList(root);
    const again = root.querySelector("#credit-search");
    if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
  }, 200));

  root.querySelector("#credit-status").addEventListener("change", (event) => {
    ui.status = event.target.value;
    renderList(root);
  });

  root.querySelector("#credit-type-tabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-type]");
    if (!tab) return;
    ui.type = tab.dataset.type;
    renderList(root);
  });

  root.querySelector("#credit-export").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export.", "warn");
    downloadCSV(
      `class-one-credit-customers-${todayKey()}.csv`,
      ["Customer", "Type", "Contact person", "Phone", "Email", "Address", "Credit records", "Total credit given", "Total paid", "Outstanding balance"],
      rows.map((c) => {
        const s = summarize(c.id);
        return [c.name, TYPE_LABELS[c.type] || c.type, c.contact, c.phone, c.email, c.address,
          s.count, s.totalCredit.toFixed(2), s.totalPaid.toFixed(2), s.outstanding.toFixed(2)];
      })
    );
  });

  root.querySelector("#credit-print").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to print.", "warn");
    printCustomerList(rows);
  });

  const body = root.querySelector("#credit-body");

  body.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    const id = button ? button.dataset.id : (event.target.closest("[data-open]") || {}).dataset?.open;
    const customer = customerById(id);
    if (!customer) return;

    if (!button) { openCustomer(customer.id, root); return; }

    if (button.dataset.action === "open") { openCustomer(customer.id, root); return; }
    if (button.dataset.action === "edit") { openCustomerModal(customer); return; }
    if (button.dataset.action === "new-record") { openRecordModal(customer.id, null); return; }
    if (button.dataset.action === "payment") { openPaymentModal(customer.id, ""); return; }

    if (button.dataset.action === "delete") {
      const count = recordsForCustomer(customer.id).length;
      if (count) {
        toast(`"${customer.name}" has ${count} credit record(s). Delete those records first.`, "error");
        return;
      }
      const ok = await confirmDialog({
        title: "Delete this customer?",
        message: `"${customer.name}" will be removed from the credit list.`,
        confirmLabel: "Delete customer",
        danger: true
      });
      if (!ok) return;
      try {
        await removeRecord("creditCustomers", customer.id);
        await logActivity("Credit customer deleted", customer.name, "credit");
        await loadAll();
        toast("Customer deleted.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not delete this customer. " + (error.message || ""), "error");
      }
    }
  });
}


/* ============================================================
   CUSTOMER PROFILE VIEW
   ============================================================ */

function openCustomer(customerId, root) {
  ui.view = "customer";
  ui.customerId = customerId;
  render(root);
}

function renderProfile(root) {
  const customer = customerById(ui.customerId);
  if (!customer) {
    ui.view = "list";
    ui.customerId = "";
    renderList(root);
    return;
  }

  const s = summarize(customer.id);
  const records = s.records;
  const payments = s.payments
    .slice()
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) return String(b.dateKey).localeCompare(String(a.dateKey));
      return (b._ts || 0) - (a._ts || 0);
    });

  const details = [
    customer.contact ? `<span><strong>Contact:</strong> ${esc(customer.contact)}</span>` : "",
    customer.phone ? `<span><strong>Phone:</strong> <a href="tel:${esc(customer.phone)}">${esc(customer.phone)}</a></span>` : "",
    customer.email ? `<span><strong>Email:</strong> <a href="mailto:${esc(customer.email)}">${esc(customer.email)}</a></span>` : "",
    customer.address ? `<span><strong>Address:</strong> ${esc(customer.address)}</span>` : ""
  ].filter(Boolean).join("");

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-ghost btn-sm" id="credit-back">
          ← All customers
        </button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="credit-print-statement">
            ${icon("print", 15)} Print statement
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="credit-edit-customer">
            ${icon("edit", 15)} Edit
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="credit-delete-customer">
            ${icon("trash", 15)} Delete
          </button>
        </div>
      </div>

      <div class="card">
        <div class="card-body">
          <div class="row-between" style="align-items:flex-start;flex-wrap:wrap;gap:14px">
            <div class="row" style="gap:14px;align-items:center">
              <span class="avatar" style="width:54px;height:54px;font-size:18px">${esc(initials(customer.name))}</span>
              <div>
                <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
                  <h2 style="margin:0;font-size:20px">${esc(customer.name)}</h2>
                  ${typeBadge(customer.type)}
                  ${s.outstanding > EPS
                    ? `<span class="badge red">Owes ${esc(money(s.outstanding))}</span>`
                    : `<span class="badge green">Fully settled</span>`}
                </div>
                <div class="row small muted" style="gap:14px;flex-wrap:wrap;margin-top:8px">
                  ${details || "<span>No contact details yet.</span>"}
                </div>
                ${customer.notes ? `<p class="small muted" style="margin:8px 0 0">${esc(customer.notes)}</p>` : ""}
              </div>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-primary" id="credit-new-record">
                ${icon("plus", 15)} Credit record
              </button>
              <button type="button" class="btn btn-soft" id="credit-add-payment">
                ${icon("receipt", 15)} Record payment
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total credit given</span>
            <span class="kpi-icon">${icon("credit", 16)}</span></div>
          <div class="kpi-value">${money(s.totalCredit)}</div>
          <div class="kpi-foot">${s.count} credit record(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Total amount paid</span>
            <span class="kpi-icon green">${icon("check", 16)}</span></div>
          <div class="kpi-value">${money(s.totalPaid)}</div>
          <div class="kpi-foot">${payments.length} payment(s)</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Outstanding balance</span>
            <span class="kpi-icon red">${icon("alert", 16)}</span></div>
          <div class="kpi-value">${money(s.outstanding)}</div>
          <div class="kpi-foot">${s.outstanding > EPS ? "Still to be paid" : "Nothing owing"}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2>Credit records</h2>
            <p>Every purchase made on credit, with its items and payments.</p>
          </div>
        </div>
        <div class="card-body" style="display:grid;gap:14px" id="credit-records">
          ${records.length ? records.map((r) => {
            const paid = paidForRecord(r.id);
            const balance = balanceForRecord(r);
            const status = statusOf(r);
            const recPays = paymentsForRecord(r.id);
            const overdue = r.dueDate && balance > EPS && r.dueDate < todayKey();
            return `
              <div class="card" style="border:1px solid var(--line);box-shadow:none" data-record="${esc(r.id)}">
                <div class="card-body">
                  <div class="row-between" style="flex-wrap:wrap;gap:10px;align-items:flex-start">
                    <div>
                      <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
                        <strong>${esc(fmtDay(r.dateKey, "short"))}</strong>
                        ${statusBadge(status)}
                        ${overdue ? `<span class="badge amber">Overdue — due ${esc(fmtDay(r.dueDate, "short"))}</span>` : ""}
                      </div>
                      ${r.notes ? `<div class="small muted" style="margin-top:4px">${esc(r.notes)}</div>` : ""}
                    </div>
                    <div class="row" style="gap:8px;flex-wrap:wrap">
                      ${balance > EPS ? `<button type="button" class="btn btn-primary btn-sm" data-action="payment" data-id="${esc(r.id)}">${icon("receipt", 14)} Record payment</button>` : ""}
                      <button type="button" class="btn-icon" data-action="edit-record" data-id="${esc(r.id)}" title="Edit record">${icon("edit", 15)}</button>
                      <button type="button" class="btn-icon danger" data-action="delete-record" data-id="${esc(r.id)}" title="Delete record">${icon("trash", 15)}</button>
                    </div>
                  </div>

                  <div class="table-wrap" style="margin-top:10px">
                    <table class="data">
                      <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
                      <tbody>
                        ${r.items.map((i) => `
                          <tr>
                            <td>${esc(i.name)}</td>
                            <td class="num">${esc(i.qty)}</td>
                            <td class="num">${esc(money(i.price))}</td>
                            <td class="num">${esc(money(i.amount))}</td>
                          </tr>`).join("") || `<tr><td colspan="4" class="empty">No items listed.</td></tr>`}
                      </tbody>
                    </table>
                  </div>

                  <div class="row-between" style="margin-top:10px;flex-wrap:wrap;gap:10px">
                    <span class="small muted">${r.employee ? `Recorded by ${esc(r.employee)}` : ""}</span>
                    <div class="row" style="gap:18px;flex-wrap:wrap">
                      <span class="small">Total <strong>${esc(money(r.total))}</strong></span>
                      <span class="small">Paid <strong class="positive">${esc(money(paid))}</strong></span>
                      <span class="small">Balance <strong class="${balance > EPS ? "negative" : "positive"}">${esc(money(balance))}</strong></span>
                    </div>
                  </div>

                  ${recPays.length ? `
                    <div style="margin-top:12px">
                      <div class="small muted" style="margin-bottom:4px">Payments on this record</div>
                      <div class="table-wrap">
                        <table class="data">
                          <thead><tr><th>Date</th><th>Receipt</th><th>Method</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead>
                          <tbody>
                            ${recPays.map((p) => `
                              <tr>
                                <td>${esc(fmtDay(p.dateKey, "short"))}</td>
                                <td class="txn-code">${esc(p.receipt || "—")}</td>
                                <td>${esc(p.method || "—")}</td>
                                <td>${esc(p.note || "—")}</td>
                                <td class="num positive">${esc(money(p.amount))}</td>
                                <td>
                                  <button type="button" class="btn-icon danger" data-action="delete-payment" data-id="${esc(p.id)}" title="Remove payment">${icon("trash", 14)}</button>
                                </td>
                              </tr>`).join("")}
                          </tbody>
                        </table>
                      </div>
                    </div>` : ""}
                </div>
              </div>`;
          }).join("") : `<div class="empty-state"><p>No credit records yet. Click "Credit record" to add the first purchase on credit.</p></div>`}
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2>Payment history</h2>
            <p>All payments received from this customer.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr><th>Date</th><th>Receipt</th><th>Credit record</th><th>Method</th><th>Note</th><th>Recorded by</th><th class="num">Amount</th></tr>
            </thead>
            <tbody>
              ${payments.length ? payments.map((p) => {
                const rec = recordById(p.recordId);
                return `
                  <tr>
                    <td>${esc(fmtDay(p.dateKey, "short"))}</td>
                    <td class="txn-code">${esc(p.receipt || "—")}</td>
                    <td>${rec ? `${esc(fmtDay(rec.dateKey, "short"))} — ${itemSummary(rec)}` : "—"}</td>
                    <td>${esc(p.method || "—")}</td>
                    <td>${esc(p.note || "—")}</td>
                    <td>${esc(p.employee || "—")}</td>
                    <td class="num positive">${esc(money(p.amount))}</td>
                  </tr>`;
              }).join("") : `<tr><td colspan="7" class="empty">No payments recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;

  const rerender = () => render(root);

  root.querySelector("#credit-back").addEventListener("click", () => {
    ui.view = "list";
    ui.customerId = "";
    renderList(root);
  });

  root.querySelector("#credit-edit-customer").addEventListener("click", () => openCustomerModal(customer));
  root.querySelector("#credit-new-record").addEventListener("click", () => openRecordModal(customer.id, null));
  root.querySelector("#credit-add-payment").addEventListener("click", () => openPaymentModal(customer.id, ""));

  root.querySelector("#credit-print-statement").addEventListener("click", () => printCustomerStatement(customer));

  root.querySelector("#credit-delete-customer").addEventListener("click", async () => {
    if (records.length) {
      toast(`Delete the ${records.length} credit record(s) first, then delete the customer.`, "error");
      return;
    }
    const ok = await confirmDialog({
      title: "Delete this customer?",
      message: `"${customer.name}" will be removed from the credit list.`,
      confirmLabel: "Delete customer",
      danger: true
    });
    if (!ok) return;
    try {
      await removeRecord("creditCustomers", customer.id);
      await logActivity("Credit customer deleted", customer.name, "credit");
      await loadAll();
      ui.view = "list";
      ui.customerId = "";
      toast("Customer deleted.", "success");
      renderList(root);
    } catch (error) {
      console.error(error);
      toast("Could not delete this customer. " + (error.message || ""), "error");
    }
  });

  root.querySelector("#credit-records").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = button.dataset.id;

    if (button.dataset.action === "payment") {
      openPaymentModal(customer.id, id);
      return;
    }

    if (button.dataset.action === "edit-record") {
      const record = recordById(id);
      if (record) openRecordModal(customer.id, record);
      return;
    }

    if (button.dataset.action === "delete-record") {
      const record = recordById(id);
      if (!record) return;
      const pays = paymentsForRecord(record.id);
      const ok = await confirmDialog({
        title: "Delete this credit record?",
        message: pays.length
          ? `This record has ${pays.length} payment(s). The record and its payments will be removed, and the balance will update.`
          : "The record will be removed and the customer balance will update.",
        confirmLabel: "Delete record",
        danger: true
      });
      if (!ok) return;
      try {
        await Promise.all(pays.map((p) => removeRecord("creditPayments", p.id)));
        await removeRecord("creditRecords", record.id);
        await logActivity("Credit record deleted", `${customer.name} — ${money(record.total)}`, "credit");
        await loadAll();
        toast("Credit record deleted.", "success");
        rerender();
      } catch (error) {
        console.error(error);
        toast("Could not delete this record. " + (error.message || ""), "error");
      }
      return;
    }

    if (button.dataset.action === "delete-payment") {
      const payment = state.creditPayments.find((p) => p.id === id);
      if (!payment) return;
      const ok = await confirmDialog({
        title: "Remove this payment?",
        message: `The payment of ${money(payment.amount)} will be removed and the outstanding balance will go up by that amount.`,
        confirmLabel: "Remove payment",
        danger: true
      });
      if (!ok) return;
      try {
        await removeRecord("creditPayments", payment.id);
        await logActivity("Credit payment removed", `${customer.name} — ${money(payment.amount)}`, "credit");
        await loadAll();
        toast("Payment removed.", "success");
        rerender();
      } catch (error) {
        console.error(error);
        toast("Could not remove this payment. " + (error.message || ""), "error");
      }
    }
  });
}


/* ============================================================
   ENTRY POINT
   ============================================================ */

export async function render(root) {
  currentRoot = root;
  ui.customerId = ui.customerId || "";
  if (ui.view === "customer" && customerById(ui.customerId)) {
    renderProfile(root);
  } else {
    ui.view = "list";
    renderList(root);
  }
}
