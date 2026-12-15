/* ============================================================
   REPORTS — printable, downloadable business reports
   ============================================================ */

import {
  state, can, money, num, esc, icon, todayKey, fmtDay, addDays, sumBy,
  inRange, groupBy, downloadCSV, printHTML, businessHeader, toast,
  productById, ROLE_LABELS
} from "../core.js";

const REPORTS = [
  { value: "daily", label: "Daily sales", needs: "day" },
  { value: "weekly", label: "Weekly sales", needs: "day" },
  { value: "monthly", label: "Monthly financial", needs: "month" },
  { value: "expenses", label: "Expense report", needs: "range" },
  { value: "stock", label: "Stock report", needs: "none" },
  { value: "employee", label: "Employee sales", needs: "range" },
  { value: "pnl", label: "Profit & loss", needs: "range" }
];

const today = todayKey();

const options = {
  type: "daily",
  day: today,
  month: today.slice(0, 7),
  from: `${today.slice(0, 7)}-01`,
  to: today
};

function currentReport() {
  return REPORTS.find((r) => r.value === options.type) || REPORTS[0];
}

function weekRange(key) {
  const d = new Date(`${key}T00:00:00`);
  const shift = (d.getDay() + 6) % 7; /* Monday = 0 */
  d.setDate(d.getDate() - shift);
  const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start, end: addDays(start, 6) };
}

function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

function rangeFor(report) {
  if (report.value === "daily") return { start: options.day, end: options.day };
  if (report.value === "weekly") return weekRange(options.day);
  if (report.value === "monthly") return monthRange(options.month);
  return { start: options.from, end: options.to };
}

function rangeLabel(report, range) {
  if (report.value === "daily") return fmtDay(range.start, "long");
  if (report.value === "monthly") {
    const d = new Date(`${range.start}T00:00:00`);
    return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }
  if (range.start === range.end) return fmtDay(range.start, "short");
  return `${fmtDay(range.start, "short")} – ${fmtDay(range.end, "short")}`;
}

function salesIn(range) {
  return state.sales.filter((s) => inRange(s.dateKey, range.start, range.end));
}

function expensesIn(range) {
  return state.expenses.filter((e) => inRange(e.dateKey, range.start, range.end));
}

function cogsFor(sales) {
  return sales.reduce((total, sale) => {
    return total + (sale.items || []).reduce((lineSum, item) => {
      const product = item.productId
        ? productById(item.productId)
        : state.products.find((p) => p.name === item.product);
      return lineSum + (product ? num(product.buyPrice) * num(item.quantity) : 0);
    }, 0);
  }, 0);
}

function kpi(label, value, foot) {
  return `<div class="kpi"><span class="kpi-accent"></span>
    <div class="kpi-top"><span class="kpi-label">${esc(label)}</span></div>
    <div class="kpi-value">${value}</div>
    ${foot ? `<div class="kpi-foot">${esc(foot)}</div>` : ""}
  </div>`;
}

function dayBreakdown(sales, expenses, range) {
  const days = [];
  let cursor = range.start;
  let guard = 0;
  while (cursor <= range.end && guard < 400) {
    const daySales = sales.filter((s) => s.dateKey === cursor);
    const dayExpenses = expenses.filter((e) => e.dateKey === cursor);
    days.push({
      day: cursor,
      count: daySales.length,
      revenue: sumBy(daySales, (s) => s.total),
      spent: sumBy(dayExpenses, (e) => e.amount)
    });
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return days;
}

function buildReport() {
  const report = currentReport();
  const range = rangeFor(report);
  const showProfit = can("profit");
  const label = rangeLabel(report, range);

  if (report.value === "stock") {
    const products = state.products
      .filter((p) => p.active !== false)
      .sort((a, b) => a.name.localeCompare(b.name));
    const units = sumBy(products, (p) => p.qty);
    const value = sumBy(products, (p) => num(p.qty) * num(p.buyPrice));
    const low = products.filter((p) => num(p.qty) <= (num(p.minQty) || num(state.settings.lowStockDefault)));

    const rows = products.map((p) => [
      p.name, p.code, p.category, p.qty, p.minQty || state.settings.lowStockDefault,
      num(p.buyPrice).toFixed(2), num(p.sellPrice).toFixed(2),
      (num(p.qty) * num(p.buyPrice)).toFixed(2), p.supplier || "", p.damaged || 0
    ]);

    return {
      report, label: "As at " + fmtDay(today, "long"),
      kpis: `
        ${kpi("Products", String(products.length), "Active catalogue")}
        ${kpi("Units in stock", String(units), "All products")}
        ${showProfit ? kpi("Stock value", money(value), "At buying price") : ""}
        ${kpi("Low or out", String(low.length), "Need restocking")}
      `,
      table: `
        <table>
          <thead><tr><th>Product</th><th>Code</th><th>Category</th><th class="num">Qty</th>
            <th class="num">Min</th><th class="num">Buy</th><th class="num">Sell</th>
            <th class="num">Stock value</th><th>Supplier</th><th class="num">Damaged</th></tr></thead>
          <tbody>${products.map((p) => `<tr>
            <td>${esc(p.name)}</td><td>${esc(p.code || "—")}</td><td>${esc(p.category)}</td>
            <td class="num">${p.qty}</td><td class="num">${p.minQty || state.settings.lowStockDefault}</td>
            <td class="num">${money(p.buyPrice)}</td><td class="num">${money(p.sellPrice)}</td>
            <td class="num">${money(num(p.qty) * num(p.buyPrice))}</td>
            <td>${esc(p.supplier || "—")}</td><td class="num">${p.damaged || 0}</td>
          </tr>`).join("")}</tbody>
          <tfoot><tr><td colspan="3">${products.length} product(s)</td>
            <td class="num">${units}</td><td colspan="3"></td>
            <td class="num">${money(value)}</td><td colspan="2"></td></tr></tfoot>
        </table>`,
      csv: {
        headers: ["Product", "Code", "Category", "Qty", "Minimum", "Buy price", "Sell price", "Stock value", "Supplier", "Damaged"],
        rows
      }
    };
  }

  if (report.value === "expenses") {
    const expenses = expensesIn(range).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const total = sumBy(expenses, (e) => e.amount);
    const byCategory = [...groupBy(expenses, (e) => e.category).entries()]
      .map(([name, list]) => ({ name, total: sumBy(list, (e) => e.amount), count: list.length }))
      .sort((a, b) => b.total - a.total);

    return {
      report, label,
      kpis: `
        ${kpi("Total spent", money(total), `${expenses.length} record(s)`)}
        ${kpi("Categories", String(byCategory.length), "With spending")}
        ${kpi("Largest", byCategory.length ? esc(byCategory[0].name) : "—",
          byCategory.length ? money(byCategory[0].total) : "No expenses")}
      `,
      table: `
        <table>
          <thead><tr><th>Category</th><th class="num">Records</th><th class="num">Total</th>
            <th class="num">Share</th></tr></thead>
          <tbody>${byCategory.map((c) => `<tr>
            <td>${esc(c.name)}</td><td class="num">${c.count}</td>
            <td class="num">${money(c.total)}</td>
            <td class="num">${total ? ((c.total / total) * 100).toFixed(1) : "0.0"}%</td>
          </tr>`).join("") || `<tr><td colspan="4">No expenses in this period.</td></tr>`}</tbody>
          <tfoot><tr><td>Total</td><td class="num">${expenses.length}</td>
            <td class="num">${money(total)}</td><td class="num">100%</td></tr></tfoot>
        </table>
        <table style="margin-top:18px">
          <thead><tr><th>Date</th><th>Description</th><th>Category</th>
            <th class="num">Amount</th><th>Paid by</th></tr></thead>
          <tbody>${expenses.map((e) => `<tr>
            <td>${esc(fmtDay(e.dateKey, "short"))}</td><td>${esc(e.description)}</td>
            <td>${esc(e.category)}</td><td class="num">${money(e.amount)}</td>
            <td>${esc(e.payment)}</td></tr>`).join("") || `<tr><td colspan="5">No expenses.</td></tr>`}</tbody>
        </table>`,
      csv: {
        headers: ["Date", "Description", "Category", "Amount", "Paid by", "Recorded by"],
        rows: expenses.map((e) => [e.dateKey, e.description, e.category, num(e.amount).toFixed(2), e.payment, e.employee || ""])
      }
    };
  }

  if (report.value === "employee") {
    const sales = salesIn(range);
    const groups = [...groupBy(sales, (s) => s.employee || "Unassigned").entries()]
      .map(([name, list]) => ({
        name,
        count: list.length,
        revenue: sumBy(list, (s) => s.total),
        units: sumBy(list, (s) => s.quantity)
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const total = sumBy(sales, (s) => s.total);

    return {
      report, label,
      kpis: `
        ${kpi("Total sales", money(total), `${sales.length} transaction(s)`)}
        ${kpi("People selling", String(groups.length), "In this period")}
        ${kpi("Top seller", groups.length ? esc(groups[0].name) : "—",
          groups.length ? money(groups[0].revenue) : "No sales")}
      `,
      table: `
        <table>
          <thead><tr><th>Employee</th><th class="num">Transactions</th>
            <th class="num">Items sold</th><th class="num">Sales value</th><th class="num">Share</th></tr></thead>
          <tbody>${groups.map((g) => `<tr>
            <td>${esc(g.name)}</td><td class="num">${g.count}</td><td class="num">${g.units}</td>
            <td class="num">${money(g.revenue)}</td>
            <td class="num">${total ? ((g.revenue / total) * 100).toFixed(1) : "0.0"}%</td>
          </tr>`).join("") || `<tr><td colspan="5">No sales in this period.</td></tr>`}</tbody>
          <tfoot><tr><td>Total</td><td class="num">${sales.length}</td>
            <td class="num">${sumBy(sales, (s) => s.quantity)}</td>
            <td class="num">${money(total)}</td><td class="num">100%</td></tr></tfoot>
        </table>`,
      csv: {
        headers: ["Employee", "Transactions", "Items sold", "Sales value"],
        rows: groups.map((g) => [g.name, g.count, g.units, g.revenue.toFixed(2)])
      }
    };
  }

  if (report.value === "pnl") {
    const sales = salesIn(range);
    const expenses = expensesIn(range);
    const revenue = sumBy(sales, (s) => s.total);
    const cogs = cogsFor(sales);
    const gross = revenue - cogs;
    const spend = sumBy(expenses, (e) => e.amount);
    const net = gross - spend;
    const margin = revenue ? (net / revenue) * 100 : 0;
    const byCategory = [...groupBy(expenses, (e) => e.category).entries()]
      .map(([name, list]) => ({ name, total: sumBy(list, (e) => e.amount) }))
      .sort((a, b) => b.total - a.total);

    return {
      report, label,
      kpis: showProfit ? `
        ${kpi("Revenue", money(revenue), `${sales.length} sale(s)`)}
        ${kpi("Gross profit", money(gross), "Revenue minus stock cost")}
        ${kpi("Expenses", money(spend), `${expenses.length} record(s)`)}
        ${kpi("Net profit", money(net), `${margin.toFixed(1)}% margin`)}
      ` : `<div class="alert">${icon("alert", 18)}<div>Your role does not include financial figures.</div></div>`,
      table: showProfit ? `
        <table>
          <tbody>
            <tr><td>Sales revenue</td><td class="num">${money(revenue)}</td></tr>
            <tr><td>Cost of goods sold</td><td class="num">${money(-cogs)}</td></tr>
            <tr><td><strong>Gross profit</strong></td><td class="num"><strong>${money(gross)}</strong></td></tr>
            ${byCategory.map((c) => `<tr><td style="padding-left:22px">${esc(c.name)}</td>
              <td class="num">${money(-c.total)}</td></tr>`).join("")}
            <tr><td>Total operating expenses</td><td class="num">${money(-spend)}</td></tr>
            <tr><td><strong>Net profit</strong></td><td class="num"><strong>${money(net)}</strong></td></tr>
            <tr><td>Net margin</td><td class="num">${margin.toFixed(1)}%</td></tr>
          </tbody>
        </table>
        <p class="small muted" style="margin-top:10px">
          Cost of goods sold uses the buying price saved on each product. Sales of items with no
          product record count as zero cost.
        </p>` : "",
      csv: {
        headers: ["Line", "Amount"],
        rows: [
          ["Sales revenue", revenue.toFixed(2)],
          ["Cost of goods sold", (-cogs).toFixed(2)],
          ["Gross profit", gross.toFixed(2)],
          ...byCategory.map((c) => [c.name, (-c.total).toFixed(2)]),
          ["Total operating expenses", (-spend).toFixed(2)],
          ["Net profit", net.toFixed(2)],
          ["Net margin (%)", margin.toFixed(1)]
        ]
      }
    };
  }

  /* daily, weekly and monthly share the same shape */
  const sales = salesIn(range);
  const expenses = expensesIn(range);
  const revenue = sumBy(sales, (s) => s.total);
  const spend = sumBy(expenses, (e) => e.amount);
  const cogs = cogsFor(sales);
  const profit = revenue - cogs - spend;
  const days = report.value === "daily" ? [] : dayBreakdown(sales, expenses, range);

  return {
    report, label,
    kpis: `
      ${kpi("Sales", money(revenue), `${sales.length} transaction(s)`)}
      ${can("expenses") ? kpi("Expenses", money(spend), `${expenses.length} record(s)`) : ""}
      ${showProfit ? kpi("Gross profit", money(revenue - cogs), "Revenue minus stock cost") : ""}
      ${showProfit ? kpi("Net profit", money(profit), "After expenses") : ""}
    `,
    table: `
      ${days.length ? `<table style="margin-bottom:18px">
        <thead><tr><th>Day</th><th class="num">Sales</th><th class="num">Revenue</th>
          <th class="num">Expenses</th>${showProfit ? `<th class="num">Net</th>` : ""}</tr></thead>
        <tbody>${days.map((d) => `<tr>
          <td>${esc(fmtDay(d.day, "short"))}</td><td class="num">${d.count}</td>
          <td class="num">${money(d.revenue)}</td><td class="num">${money(d.spent)}</td>
          ${showProfit ? `<td class="num">${money(d.revenue - d.spent)}</td>` : ""}
        </tr>`).join("")}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${sales.length}</td>
          <td class="num">${money(revenue)}</td><td class="num">${money(spend)}</td>
          ${showProfit ? `<td class="num">${money(revenue - spend)}</td>` : ""}</tr></tfoot>
      </table>` : ""}
      <table>
        <thead><tr><th>Date</th><th>Receipt</th><th>Item</th><th class="num">Qty</th>
          <th class="num">Price</th><th class="num">Total</th><th>Payment</th><th>Served by</th></tr></thead>
        <tbody>${sales
          .slice()
          .sort((a, b) => (a.dateKey + (a.txn || "")).localeCompare(b.dateKey + (b.txn || "")))
          .map((s) => `<tr>
            <td>${esc(fmtDay(s.dateKey, "short"))}</td><td>${esc(s.txn || "—")}</td>
            <td>${esc(s.product)}</td><td class="num">${s.quantity}</td>
            <td class="num">${money(s.price)}</td><td class="num">${money(s.total)}</td>
            <td>${esc(s.payment)}</td><td>${esc(s.employee || "—")}</td>
          </tr>`).join("") || `<tr><td colspan="8">No sales in this period.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="5">${sales.length} sale(s)</td>
          <td class="num">${money(revenue)}</td><td colspan="2"></td></tr></tfoot>
      </table>`,
    csv: {
      headers: ["Date", "Receipt", "Item", "Qty", "Price", "Total", "Payment", "Served by", "Customer"],
      rows: sales.map((s) => [
        s.dateKey, s.txn, s.product, s.quantity, num(s.price).toFixed(2),
        num(s.total).toFixed(2), s.payment, s.employee || "", s.customer || ""
      ])
    }
  };
}

function controlsHTML() {
  const report = currentReport();
  return `
    <select id="report-type">
      ${REPORTS.map((r) => `<option value="${r.value}" ${options.type === r.value ? "selected" : ""}>
        ${r.label}
      </option>`).join("")}
    </select>
    ${report.needs === "day" ? `<input type="date" id="report-day" value="${esc(options.day)}"
      max="${today}" title="${report.value === "weekly" ? "Any day in the week" : "Report date"}">` : ""}
    ${report.needs === "month" ? `<input type="month" id="report-month" value="${esc(options.month)}"
      max="${today.slice(0, 7)}" title="Report month">` : ""}
    ${report.needs === "range" ? `
      <input type="date" id="report-from" value="${esc(options.from)}" max="${today}" title="From date">
      <input type="date" id="report-to" value="${esc(options.to)}" max="${today}" title="To date">
    ` : ""}
    <span class="spacer"></span>
    <button type="button" class="btn btn-ghost btn-sm" id="report-export">${icon("download", 15)} Export CSV</button>
    <button type="button" class="btn btn-primary btn-sm" id="report-print">${icon("print", 15)} Print / PDF</button>
  `;
}

function resultsHTML(data) {
  return `
    <div class="kpi-grid">${data.kpis}</div>
    <div class="card">
      <div class="card-head"><div><h2>${esc(data.report.label)}</h2><p>${esc(data.label)}</p></div></div>
      <div class="table-wrap">${data.table}</div>
    </div>
  `;
}

export async function render(root) {
  root.innerHTML = `
    <div class="stack">
      <div class="card">
        <div class="toolbar">${controlsHTML()}</div>
      </div>
      <div id="report-out"></div>
    </div>
  `;

  const out = root.querySelector("#report-out");

  const draw = () => {
    const data = buildReport();
    out.innerHTML = resultsHTML(data);
    return data;
  };

  const typeSelect = root.querySelector("#report-type");
  typeSelect.addEventListener("change", () => {
    options.type = typeSelect.value;
    root.querySelector(".toolbar").innerHTML = controlsHTML();
    wireControls();
    draw();
  });

  function wireControls() {
    const day = root.querySelector("#report-day");
    if (day) day.addEventListener("change", () => {
      options.day = day.value || today;
      draw();
    });

    const month = root.querySelector("#report-month");
    if (month) month.addEventListener("change", () => {
      options.month = month.value || today.slice(0, 7);
      draw();
    });

    const from = root.querySelector("#report-from");
    const to = root.querySelector("#report-to");
    if (from) from.addEventListener("change", () => {
      options.from = from.value || `${today.slice(0, 7)}-01`;
      draw();
    });
    if (to) to.addEventListener("change", () => {
      options.to = to.value || today;
      draw();
    });

    root.querySelector("#report-export").addEventListener("click", () => {
      const data = buildReport();
      if (!data.csv.rows.length) return toast("Nothing to export for this report.", "warn");
      downloadCSV(
        `class-one-${data.report.value}-${(options.day || today).replace(/-/g, "")}.csv`,
        data.csv.headers,
        data.csv.rows
      );
    });

    root.querySelector("#report-print").addEventListener("click", () => {
      const data = buildReport();
      printHTML(`
        <div class="sheet">
          ${businessHeader(data.report.label, data.label)}
          ${data.table}
        </div>
      `);
    });
  }

  wireControls();
  draw();
}
