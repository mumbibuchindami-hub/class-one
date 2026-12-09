/* ============================================================
   ACTIVITY LOGS — who did what, and when
   ============================================================ */

import {
  state, esc, icon, fmtDateTime, debounce, matchesSearch, downloadCSV, toast
} from "../core.js";

const MODULES = [
  { value: "sales", label: "Sales" },
  { value: "expenses", label: "Expenses" },
  { value: "products", label: "Products" },
  { value: "inventory", label: "Inventory" },
  { value: "suppliers", label: "Suppliers" },
  { value: "staff", label: "Staff" },
  { value: "settings", label: "Settings" }
];

const filters = { search: "", module: "" };
const LIMIT = 300;

function filteredLogs() {
  return state.logs
    .filter((log) => (filters.module ? log.module === filters.module : true))
    .filter((log) => matchesSearch(log, filters.search, ["action", "detail", "user", "email", "module"]))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}

function moduleLabel(value) {
  const found = MODULES.find((m) => m.value === value);
  return found ? found.label : (value || "—");
}

export async function render(root) {
  const all = filteredLogs();
  const rows = all.slice(0, LIMIT);

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <div class="small muted">
          ${state.logs.length} events recorded. The newest ${LIMIT} matches are shown.
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="export-logs">
          ${icon("download", 15)} Export CSV
        </button>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="log-search" placeholder="Search action, person or detail…"
              value="${esc(filters.search)}">
          </div>
          <select id="log-module">
            <option value="">All modules</option>
            ${MODULES.map((m) => `<option value="${m.value}" ${filters.module === m.value ? "selected" : ""}>
              ${m.label}
            </option>`).join("")}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="log-reset">Reset</button>
          <span class="spacer"></span>
          <span class="small muted">${rows.length} shown</span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr><th>When</th><th>Person</th><th>Action</th><th>Detail</th><th>Module</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((log) => `
                <tr>
                  <td class="cell-sub" style="white-space:nowrap">${esc(fmtDateTime(log.at))}</td>
                  <td>
                    <div class="cell-strong">${esc(log.user || "—")}</div>
                    <div class="cell-sub">${esc(log.email || "")}</div>
                  </td>
                  <td class="cell-strong">${esc(log.action)}</td>
                  <td class="cell-sub">${esc(log.detail || "—")}</td>
                  <td>${log.module ? `<span class="badge">${esc(moduleLabel(log.module))}</span>` : "—"}</td>
                </tr>
              `).join("") : `<tr><td colspan="5" class="empty">No activity matches these filters.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      ${all.length > LIMIT ? `<p class="small muted">
        Older events are hidden. Narrow the search or choose a module to see them.
      </p>` : ""}

    </div>
  `;

  const search = root.querySelector("#log-search");
  if (search) {
    search.addEventListener("input", debounce(() => {
      filters.search = search.value;
      render(root);
    }, 220));
  }

  root.querySelector("#log-module").addEventListener("change", (event) => {
    filters.module = event.target.value;
    render(root);
  });

  root.querySelector("#log-reset").addEventListener("click", () => {
    filters.search = "";
    filters.module = "";
    render(root);
  });

  root.querySelector("#export-logs").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export.", "warn");
    downloadCSV(
      "class-one-activity-logs.csv",
      ["When", "Person", "Email", "Action", "Detail", "Module"],
      rows.map((log) => [
        fmtDateTime(log.at), log.user, log.email, log.action, log.detail, moduleLabel(log.module)
      ])
    );
  });
}
