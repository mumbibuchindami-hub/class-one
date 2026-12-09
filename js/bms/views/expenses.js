/* ============================================================
   EXPENSES
   ============================================================ */

import {
  state, can, money, num, esc, icon, todayKey, fmtDay, sumBy,
  matchesSearch, inRange, openModal, confirmDialog, toast, createRecord,
  updateRecord, removeRecord, loadAll, logActivity, downloadCSV,
  printHTML, businessHeader, groupBy, barList, debounce, EXPENSE_CATEGORIES,
  PAYMENT_METHODS, byDateThenNewest
} from "../core.js";

const filters = { search: "", from: "", to: "", category: "" };

function filteredExpenses() {
  return state.expenses
    .filter((expense) => {
      if ((filters.from || filters.to) && !inRange(expense.dateKey, filters.from, filters.to)) return false;
      if (filters.category && expense.category !== filters.category) return false;
      return matchesSearch(expense, filters.search, ["description", "category", "payment", "employee"]);
    })
    .sort(byDateThenNewest);
}

function expenseFormBody(expense) {
  return `
    <div class="form-grid">
      <div class="field span-2">
        <label for="e-description">Description</label>
        <input type="text" id="e-description" required placeholder="e.g. Electricity bill for November"
          value="${esc(expense ? expense.description : "")}">
      </div>
      <div class="field">
        <label for="e-amount">Amount</label>
        <input type="number" id="e-amount" min="0" step="0.01" required
          value="${expense ? num(expense.amount) : ""}">
      </div>
      <div class="field">
        <label for="e-category">Category</label>
        <select id="e-category">
          ${EXPENSE_CATEGORIES.map((category) => `
            <option ${((expense && expense.category) || "Other") === category ? "selected" : ""}>${category}</option>
          `).join("")}
        </select>
      </div>
      <div class="field">
        <label for="e-date">Date</label>
        <input type="date" id="e-date" max="${todayKey()}" required
          value="${esc((expense && expense.dateKey) || todayKey())}">
      </div>
      <div class="field">
        <label for="e-payment">Paid by</label>
        <select id="e-payment">
          ${PAYMENT_METHODS.map((method) => `
            <option ${((expense && expense.payment) || "Cash") === method ? "selected" : ""}>${method}</option>
          `).join("")}
        </select>
      </div>
    </div>
  `;
}

function openExpenseModal(expense) {
  openModal({
    title: expense ? "Edit expense" : "Record an expense",
    subtitle: expense ? expense.description : "Log money spent by the business",
    body: expenseFormBody(expense),
    submitLabel: expense ? "Save changes" : "Save expense",
    onSubmit: async (form) => {
      const description = form.querySelector("#e-description").value.trim();
      const amount = Number(form.querySelector("#e-amount").value);
      const category = form.querySelector("#e-category").value;
      const date = form.querySelector("#e-date").value;
      const payment = form.querySelector("#e-payment").value;

      if (!description) {
        toast("Enter a short description.", "error");
        return true;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        toast("Enter a valid amount.", "error");
        return true;
      }
      if (!date) {
        toast("Choose the expense date.", "error");
        return true;
      }
      if (date > todayKey()) {
        toast("An expense cannot be dated in the future.", "error");
        return true;
      }

      const payload = { description, amount, category, date, payment, employee: state.name };

      if (expense) {
        await updateRecord("expenses", expense.id, payload);
        await logActivity("Expense edited", `${description} · ${money(amount)}`, "expenses");
        toast("Expense updated.", "success");
      } else {
        await createRecord("expenses", { ...payload, createdAt: new Date() });
        await logActivity("New expense", `${description} · ${money(amount)}`, "expenses");
        toast("Expense saved.", "success");
      }

      await loadAll();
      return false;
    }
  });
}

export async function render(root) {
  const rows = filteredExpenses();
  const total = sumBy(rows, (e) => e.amount);
  const today = todayKey();
  const month = today.slice(0, 7);

  const todayTotal = sumBy(state.expenses.filter((e) => e.dateKey === today), (e) => e.amount);
  const monthList = state.expenses.filter((e) => e.dateKey && e.dateKey.slice(0, 7) === month);
  const monthTotal = sumBy(monthList, (e) => e.amount);

  const byCategory = [...groupBy(monthList, (e) => e.category).entries()]
    .map(([label, list]) => ({ label, value: sumBy(list, (e) => e.amount) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const rangeLabel = filters.from || filters.to
    ? `${filters.from ? fmtDay(filters.from, "short") : "Start"} – ${filters.to ? fmtDay(filters.to, "short") : "Today"}`
    : "All dates";

  const canEdit = can("expenses.edit") || state.role === "owner";

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <button type="button" class="btn btn-primary" id="new-expense">
          ${icon("plus", 16)} Record expense
        </button>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-expenses">${icon("download", 15)} Export CSV</button>
          <button type="button" class="btn btn-ghost btn-sm" id="print-expenses">${icon("print", 15)} Print</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Today's expenses</span>
            <span class="kpi-icon red">${icon("expenses", 16)}</span></div>
          <div class="kpi-value">${money(todayTotal)}</div>
          <div class="kpi-foot">${state.expenses.filter((e) => e.dateKey === today).length} record(s) today</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">This month</span>
            <span class="kpi-icon blue">${icon("reports", 16)}</span></div>
          <div class="kpi-value">${money(monthTotal)}</div>
          <div class="kpi-foot">${monthList.length} record(s) this month</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Filtered total</span>
            <span class="kpi-icon">${icon("sales", 16)}</span></div>
          <div class="kpi-value">${money(total)}</div>
          <div class="kpi-foot">${rows.length} record(s) shown</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Largest category</span>
            <span class="kpi-icon">${icon("products", 16)}</span></div>
          <div class="kpi-value" style="font-size:19px">${esc(byCategory.length ? byCategory[0].label : "—")}</div>
          <div class="kpi-foot">${byCategory.length ? money(byCategory[0].value) + " this month" : "No expenses this month"}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><div><h2>Spending by category</h2><p>This month</p></div></div>
        <div class="card-body">${barList(byCategory, { color: "blue", empty: "No expenses recorded this month." })}</div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="e-search" placeholder="Search description, category…" value="${esc(filters.search)}">
          </div>
          <input type="date" id="e-from" value="${esc(filters.from)}" title="From date">
          <input type="date" id="e-to" value="${esc(filters.to)}" title="To date">
          <select id="e-filter-category">
            <option value="">All categories</option>
            ${EXPENSE_CATEGORIES.map((category) => `
              <option ${filters.category === category ? "selected" : ""}>${category}</option>
            `).join("")}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="e-reset">Reset</button>
          <span class="spacer"></span>
          <span class="small muted">${esc(rangeLabel)} · ${rows.length} record(s)</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Date</th><th>Description</th><th>Category</th>
                <th class="num">Amount</th><th>Paid by</th><th>Recorded by</th><th class="num">Actions</th>
              </tr>
            </thead>
            <tbody id="expense-body">
              ${rows.length ? rows.map((expense) => `
                <tr>
                  <td>${esc(fmtDay(expense.dateKey, "short"))}</td>
                  <td class="cell-strong">${esc(expense.description)}</td>
                  <td><span class="badge">${esc(expense.category)}</span></td>
                  <td class="num money">${money(expense.amount)}</td>
                  <td>${esc(expense.payment)}</td>
                  <td class="cell-sub">${esc(expense.employee || "—")}</td>
                  <td>
                    <div class="table-actions">
                      ${canEdit ? `<button type="button" class="btn-icon" data-action="edit"
                        data-id="${esc(expense.id)}" title="Edit">${icon("edit", 15)}</button>` : ""}
                      ${canEdit ? `<button type="button" class="btn-icon danger" data-action="delete"
                        data-id="${esc(expense.id)}" title="Delete">${icon("trash", 15)}</button>` : ""}
                      ${!canEdit ? `<span class="cell-sub">—</span>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("") : `<tr><td colspan="7" class="empty">No expenses match these filters.</td></tr>`}
            </tbody>
            ${rows.length ? `<tfoot><tr>
              <td colspan="3">${rows.length} record(s)</td>
              <td class="num money">${money(total)}</td>
              <td colspan="3"></td>
            </tr></tfoot>` : ""}
          </table>
        </div>
      </div>

    </div>
  `;

  root.querySelector("#new-expense").addEventListener("click", () => openExpenseModal(null));

  const search = root.querySelector("#e-search");
  search.addEventListener("input", debounce(() => { filters.search = search.value; render(root); }, 220));

  const from = root.querySelector("#e-from");
  from.addEventListener("change", () => { filters.from = from.value; render(root); });

  const to = root.querySelector("#e-to");
  to.addEventListener("change", () => { filters.to = to.value; render(root); });

  const category = root.querySelector("#e-filter-category");
  category.addEventListener("change", () => { filters.category = category.value; render(root); });

  root.querySelector("#e-reset").addEventListener("click", () => {
    filters.search = "";
    filters.from = "";
    filters.to = "";
    filters.category = "";
    render(root);
  });

  root.querySelector("#export-expenses").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export with these filters.", "warn");
    downloadCSV(
      `class-one-expenses-${todayKey()}.csv`,
      ["Date", "Description", "Category", "Amount", "Paid by", "Recorded by"],
      rows.map((e) => [e.dateKey, e.description, e.category, num(e.amount).toFixed(2), e.payment, e.employee || ""])
    );
  });

  root.querySelector("#print-expenses").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to print with these filters.", "warn");
    const table = `
      <table>
        <thead><tr><th>Date</th><th>Description</th><th>Category</th>
          <th class="num">Amount</th><th>Paid by</th><th>Recorded by</th></tr></thead>
        <tbody>${rows.map((e) => `<tr>
          <td>${esc(fmtDay(e.dateKey, "short"))}</td>
          <td>${esc(e.description)}</td>
          <td>${esc(e.category)}</td>
          <td class="num">${money(e.amount)}</td>
          <td>${esc(e.payment)}</td>
          <td>${esc(e.employee || "—")}</td>
        </tr>`).join("")}</tbody>
        <tfoot><tr><td colspan="3">${rows.length} record(s)</td>
          <td class="num">${money(total)}</td><td colspan="2"></td></tr></tfoot>
      </table>`;
    printHTML(`<div class="sheet">${businessHeader("Expense report", rangeLabel)}${table}</div>`);
  });

  root.querySelector("#expense-body").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const expense = state.expenses.find((e) => e.id === button.dataset.id);
    if (!expense) return;

    if (button.dataset.action === "edit") {
      openExpenseModal(expense);
      return;
    }

    if (button.dataset.action === "delete") {
      const ok = await confirmDialog({
        title: "Delete this expense?",
        message: `"${expense.description}" (${money(expense.amount)}) will be removed permanently.`,
        confirmLabel: "Delete expense",
        danger: true
      });
      if (!ok) return;

      try {
        await removeRecord("expenses", expense.id);
        await logActivity("Expense deleted", `${expense.description} · ${money(expense.amount)}`, "expenses");
        await loadAll();
        toast("Expense deleted.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not delete this expense. " + (error.message || ""), "error");
      }
    }
  });
}
