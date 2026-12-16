/* ============================================================
   DASHBOARD
   ============================================================ */

import {
  state, can, money, shortMoney, num, esc, icon, todayKey, addDays, fmtDay,
  fmtTime, areaChart, barList, groupBy, sumBy, lowStockProducts, stockValue
} from "../core.js";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function kpiCard(options) {
  return `
    <div class="kpi ${options.accent || ""}">
      <span class="kpi-accent"></span>
      <div class="kpi-top">
        <span class="kpi-label">${esc(options.label)}</span>
        <span class="kpi-icon ${options.tone || ""}">${icon(options.icon || "box", 16)}</span>
      </div>
      <div class="kpi-value">${esc(options.value)}</div>
      <div class="kpi-foot">${options.foot || ""}</div>
    </div>
  `;
}

export async function render(root) {
  const today = todayKey();
  const month = today.slice(0, 7);

  const todaySales = state.sales.filter((s) => s.dateKey === today);
  const todayExpenses = state.expenses.filter((e) => e.dateKey === today);

  const salesToday = sumBy(todaySales, (s) => s.total);
  const expensesToday = sumBy(todayExpenses, (e) => e.amount);
  const profitToday = salesToday - expensesToday;

  const monthSales = sumBy(state.sales.filter((s) => s.dateKey && s.dateKey.slice(0, 7) === month), (s) => s.total);
  const monthExpenses = sumBy(state.expenses.filter((e) => e.dateKey && e.dateKey.slice(0, 7) === month), (e) => e.amount);

  const activeProducts = state.products.filter((p) => p.active !== false);
  const unitsInStock = sumBy(activeProducts, (p) => p.qty);
  const low = lowStockProducts();
  const outOfStock = activeProducts.filter((p) => num(p.qty) <= 0);

  /* ---- 14 day performance ---- */
  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const key = addDays(today, -i);
    const d = new Date(`${key}T00:00:00`);
    days.push({
      key,
      label: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      sales: 0,
      expenses: 0
    });
  }
  const dayMap = new Map(days.map((d) => [d.key, d]));
  state.sales.forEach((s) => {
    const entry = dayMap.get(s.dateKey);
    if (entry) entry.sales += num(s.total);
  });
  state.expenses.forEach((e) => {
    const entry = dayMap.get(e.dateKey);
    if (entry) entry.expenses += num(e.amount);
  });

  const chart = areaChart(days.map((d) => ({ label: d.label, value: d.sales })), {
    compare: days.map((d) => d.expenses),
    height: 250
  });

  /* ---- top products this month ---- */
  const monthSalesList = state.sales.filter((s) => s.dateKey && s.dateKey.slice(0, 7) === month);
  const productTotals = new Map();
  monthSalesList.forEach((sale) => {
    (sale.items || []).forEach((item) => {
      const label = item.product || "Other";
      productTotals.set(label, (productTotals.get(label) || 0) + num(item.total));
    });
  });
  const topProducts = [...productTotals.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);

  /* ---- recent transactions ---- */
  const recent = [...state.sales]
    .sort((a, b) => (b._ts || 0) - (a._ts || 0) || String(b.dateKey).localeCompare(String(a.dateKey)))
    .slice(0, 8);

  const showMoney = can("profit");

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <div>
          <h2 style="font-size:20px">${greeting()}, ${esc((state.name || "there").split(" ")[0])}</h2>
          <p class="muted small">Here is how ${esc(state.settings.businessName || "Class One")} is doing today.</p>
        </div>
        <div class="row">
          ${can("sales") ? `<a class="btn btn-primary" href="#/sales">${icon("plus", 16)} New sale</a>` : ""}
          ${can("expenses") ? `<a class="btn btn-ghost" href="#/expenses">${icon("expenses", 16)} Expenses</a>` : ""}
        </div>
      </div>

      <div class="kpi-grid">
        ${kpiCard({
          label: "Today's sales",
          value: money(salesToday),
          icon: "sales",
          foot: `${todaySales.length} transaction${todaySales.length === 1 ? "" : "s"} today`
        })}
        ${showMoney ? kpiCard({
          label: "Today's expenses",
          value: money(expensesToday),
          icon: "expenses",
          tone: "red",
          foot: `${todayExpenses.length} expense${todayExpenses.length === 1 ? "" : "s"} recorded`
        }) : kpiCard({
          label: "This month",
          value: money(monthSales),
          icon: "reports",
          tone: "blue",
          foot: "Total sales this month"
        })}
        ${showMoney ? kpiCard({
          label: "Today's profit",
          value: money(profitToday),
          icon: profitToday >= 0 ? "arrowUp" : "arrowDown",
          tone: profitToday >= 0 ? "green" : "red",
          accent: profitToday >= 0 ? "accent-green" : "accent-red",
          foot: `Month to date: ${money(monthSales - monthExpenses)}`
        }) : ""}
        ${kpiCard({
          label: "Products in stock",
          value: `${unitsInStock.toLocaleString()}`,
          icon: "inventory",
          tone: "blue",
          foot: `${activeProducts.length} product${activeProducts.length === 1 ? "" : "s"} · worth ${money(stockValue())}`
        })}
        ${kpiCard({
          label: "Running low",
          value: `${low.length}`,
          icon: "warning",
          tone: low.length ? "red" : "green",
          accent: low.length ? "accent-red" : "accent-green",
          foot: outOfStock.length ? `${outOfStock.length} already out of stock` : "Stock levels are healthy"
        })}
      </div>

      ${low.length ? `
        <div class="alert warn">
          ${icon("warning", 18)}
          <div>
            <strong>${low.length} product${low.length === 1 ? " is" : "s are"} below the minimum stock level.</strong>
            <div class="small" style="margin-top:3px">
              ${low.slice(0, 4).map((p) => `${esc(p.name)} (${p.qty} left)`).join(" · ")}
              ${low.length > 4 ? ` · +${low.length - 4} more` : ""}
            </div>
          </div>
          <span class="spacer"></span>
          <a class="btn btn-sm btn-ghost" href="#/inventory">Open inventory</a>
        </div>
      ` : ""}

      <div class="grid grid-main-side">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Sales performance</h2>
              <p>Last 14 days</p>
            </div>
            <div class="chart-legend">
              <span><i style="background:#d90000"></i> Sales</span>
              ${showMoney ? `<span><i style="background:#94a3b8"></i> Expenses</span>` : ""}
            </div>
          </div>
          <div class="card-body">${chart}</div>
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Low stock</h2>
            <a class="btn-link" href="#/inventory">View all</a>
          </div>
          ${low.length ? `
            <div class="list">
              ${low.slice(0, 6).map((p) => `
                <div class="list-item">
                  <span class="list-icon ${num(p.qty) <= 0 ? "red" : "orange"}">${icon("box", 16)}</span>
                  <div class="list-item-main">
                    <strong>${esc(p.name)}</strong>
                    <span>${esc(p.category)}${p.code ? ` · ${esc(p.code)}` : ""}</span>
                  </div>
                  <div class="list-item-value ${num(p.qty) <= 0 ? "negative" : ""}">
                    ${num(p.qty)}<span class="small muted"> / min ${num(p.minQty)}</span>
                  </div>
                </div>
              `).join("")}
            </div>
          ` : `<div class="empty-state"><h3>All good</h3><p>No products are below their minimum level.</p></div>`}
        </div>
      </div>

      <div class="grid grid-main-side">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Recent transactions</h2>
              <p>Latest sales recorded</p>
            </div>
            <a class="btn-link" href="#/sales">All sales</a>
          </div>
          ${recent.length ? `
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Item</th>
                    <th>Customer</th>
                    <th class="num">Total</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${recent.map((s) => `
                    <tr>
                      <td><span class="txn-code">${esc(s.txn || s.id.slice(0, 6).toUpperCase())}</span></td>
                      <td>
                        <div class="cell-strong">${esc(s.product)}</div>
                        <div class="cell-sub">${esc(s.employee || "—")}</div>
                      </td>
                      <td>${esc(s.customer || "Walk-in")}</td>
                      <td class="num money">${money(s.total)}</td>
                      <td class="cell-sub">${s._ts ? esc(fmtTime(s._ts)) : esc(fmtDay(s.dateKey, "short"))}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          ` : `<div class="empty-state"><h3>No sales yet</h3><p>Sales you record will appear here.</p></div>`}
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2>Top products</h2>
              <p>By sales this month</p>
            </div>
          </div>
          <div class="card-body">
            ${barList(topProducts, { empty: "No sales recorded this month yet." })}
          </div>
        </div>
      </div>

    </div>
  `;
}
