/* ============================================================
   STAFF — team members, roles and access
   ============================================================ */

import {
  state, can, money, num, esc, icon, initials, fmtDay, sumBy,
  ROLE_LABELS, ROLE_HINTS, permissionsFor, openModal, confirmDialog, toast,
  createRecord, updateRecord, removeRecord, loadAll, logActivity,
  downloadCSV, debounce, matchesSearch
} from "../core.js";

const ROLES = ["owner", "manager", "cashier", "stock"];
const filters = { search: "", role: "" };

const PERMISSION_LABELS = {
  dashboard: "Dashboard",
  sales: "Sales",
  "sales.edit": "Edit sales",
  "sales.delete": "Delete sales",
  expenses: "Expenses",
  "expenses.edit": "Edit expenses",
  products: "Products",
  inventory: "Inventory",
  suppliers: "Suppliers",
  staff: "Staff",
  reports: "Reports",
  logs: "Activity logs",
  settings: "Settings",
  profit: "Financial figures"
};

function isOwner() {
  return state.role === "owner";
}

/**
 * One row per person. An invited record (created before the person
 * signed in) and the real account share an email, so the real
 * account wins and the invite is dropped from the list.
 */
function teamList() {
  const map = new Map();

  state.staff.forEach((member) => {
    const email = member.email || `id:${member.id}`;
    const invited = member.invited === true || !member.role;
    const current = map.get(email);

    if (!current) {
      map.set(email, { ...member, invited });
      return;
    }

    if (current.invited && !invited) {
      map.set(email, { ...member, invited: false });
    }
  });

  return [...map.values()];
}

function salesFor(member) {
  return state.sales.filter((sale) => {
    if (member.uid && sale.employeeUid && sale.employeeUid === member.uid) return true;
    if (!sale.employeeUid) {
      return String(sale.employee || "").toLowerCase() === String(member.name || "").toLowerCase() &&
        Boolean(member.name);
    }
    return false;
  });
}

function memberStatus(member) {
  if (member.active === false) return { label: "Deactivated", cls: "badge danger" };
  if (member.invited) return { label: "Invited", cls: "badge warn" };
  return { label: "Active", cls: "badge success" };
}

function staffFormBody(member) {
  return `
    <div class="form-grid">
      <div class="field">
        <label for="s-name">Full name</label>
        <input type="text" id="s-name" required placeholder="e.g. Mary Banda"
          value="${esc(member ? member.name : "")}">
      </div>
      <div class="field">
        <label for="s-email">Email address</label>
        <input type="email" id="s-email" required placeholder="name@example.com"
          value="${esc(member ? member.email : "")}">
      </div>
      <div class="field">
        <label for="s-phone">Phone</label>
        <input type="tel" id="s-phone" placeholder="097 000 0000"
          value="${esc(member ? member.phone : "")}">
      </div>
      <div class="field">
        <label for="s-role">Role</label>
        <select id="s-role">
          ${ROLES.map((role) => `
            <option value="${role}" ${((member && member.role) || "cashier") === role ? "selected" : ""}>
              ${ROLE_LABELS[role]}
            </option>
          `).join("")}
        </select>
        <span class="small muted" id="s-role-hint">${esc(ROLE_HINTS[(member && member.role) || "cashier"] || "")}</span>
      </div>
      <div class="field span-2">
        <label for="s-active">Access status</label>
        <select id="s-active">
          <option value="1" ${!member || member.active !== false ? "selected" : ""}>Active — can sign in</option>
          <option value="0" ${member && member.active === false ? "selected" : ""}>Deactivated — cannot use the system</option>
        </select>
      </div>
    </div>
    <p class="small muted" style="margin-top:12px;line-height:1.6">
      ${member && !member.invited
        ? "Changes apply the next time this person signs in."
        : "Save this person's email and role now. When they sign in with that email for the first time, this role is applied automatically."}
    </p>
  `;
}

function openStaffModal(member) {
  if (!isOwner()) {
    toast("Only the owner can add or change staff.", "error");
    return;
  }

  const editingSelf = member && member.uid && state.user && member.uid === state.user.uid;

  openModal({
    title: member ? "Edit team member" : "Add team member",
    subtitle: member ? member.email : "Invite an employee by email and give them a role",
    body: staffFormBody(member),
    submitLabel: member ? "Save changes" : "Add to team",
    note: editingSelf ? "You are editing your own account." : "",
    onSubmit: async (form) => {
      const name = form.querySelector("#s-name").value.trim();
      const email = form.querySelector("#s-email").value.trim().toLowerCase();
      const phone = form.querySelector("#s-phone").value.trim();
      const role = form.querySelector("#s-role").value;
      const active = form.querySelector("#s-active").value === "1";

      if (!name) {
        toast("Enter the person's full name.", "error");
        return true;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast("Enter a valid email address.", "error");
        return true;
      }

      const clash = state.staff.find((s) => s.email === email && (!member || s.id !== member.id));
      if (clash) {
        toast("Another team member already uses this email.", "error");
        return true;
      }

      if (editingSelf && (role !== "owner" || !active)) {
        toast("You cannot remove your own owner access.", "error");
        return true;
      }

      const payload = { name, email, phone, role, active };

      try {
        if (member) {
          await updateRecord("staff", member.id, payload);
          await logActivity("Staff updated", `${name} · ${ROLE_LABELS[role]}`, "staff");
          toast("Team member updated.", "success");
        } else {
          await createRecord("staff", {
            ...payload,
            uid: "",
            invited: true,
            invitedBy: state.name,
            createdAt: new Date()
          });
          await logActivity("Staff invited", `${name} · ${ROLE_LABELS[role]}`, "staff");
          toast("Team member added. They can now sign in.", "success");
        }
      } catch (error) {
        console.error(error);
        toast("Could not save this team member. " + (error.message || ""), "error");
        return true;
      }

      await loadAll();
      return false;
    },
    onMount: (host) => {
      const select = host.querySelector("#s-role");
      const hint = host.querySelector("#s-role-hint");
      if (select && hint) {
        const update = () => {
          hint.textContent = ROLE_HINTS[select.value] || "";
        };
        select.addEventListener("change", update);
        update();
      }
    }
  });
}

function roleCards() {
  return ROLES.map((role) => `
    <div class="card">
      <div class="card-body">
        <div class="row-between" style="margin-bottom:6px">
          <strong style="font-size:13.5px">${esc(ROLE_LABELS[role])}</strong>
          <span class="badge">${permissionsFor(role).length} permissions</span>
        </div>
        <p class="small muted" style="margin-bottom:10px">${esc(ROLE_HINTS[role])}</p>
        <div class="small" style="line-height:1.7;color:var(--text-2)">
          ${permissionsFor(role)
            .filter((permission) => PERMISSION_LABELS[permission])
            .map((permission) => esc(PERMISSION_LABELS[permission]))
            .join(" · ")}
        </div>
      </div>
    </div>
  `).join("");
}

export async function render(root) {
  const canManage = isOwner();
  const everyone = teamList();

  const rows = everyone
    .filter((member) => (filters.role ? member.role === filters.role : true))
    .filter((member) => matchesSearch(member, filters.search, ["name", "email", "phone", "role"]))
    .sort((a, b) => {
      if (a.active === false && b.active !== false) return 1;
      if (b.active === false && a.active !== false) return -1;
      return String(a.name || a.email).localeCompare(String(b.name || b.email));
    });

  const activeCount = everyone.filter((m) => m.active !== false).length;
  const managerCount = everyone.filter((m) => m.role === "manager").length;
  const cashierCount = everyone.filter((m) => m.role === "cashier").length;
  const stockCount = everyone.filter((m) => m.role === "stock").length;

  root.innerHTML = `
    <div class="stack">

      <div class="row-between">
        <div class="small muted">
          ${canManage
            ? "You are the owner: you can add people and change roles."
            : "Only the owner can add people or change roles."}
        </div>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="export-staff">${icon("download", 15)} Export CSV</button>
          ${canManage ? `<button type="button" class="btn btn-primary" id="new-staff">
            ${icon("plus", 16)} Add team member
          </button>` : ""}
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Team size</span>
            <span class="kpi-icon">${icon("staff", 16)}</span></div>
          <div class="kpi-value">${everyone.length}</div>
          <div class="kpi-foot">${activeCount} active</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Managers</span>
            <span class="kpi-icon blue">${icon("user", 16)}</span></div>
          <div class="kpi-value">${managerCount}</div>
          <div class="kpi-foot">Can run daily operations</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Cashiers</span>
            <span class="kpi-icon green">${icon("sales", 16)}</span></div>
          <div class="kpi-value">${cashierCount}</div>
          <div class="kpi-foot">Sales and receipts only</div>
        </div>
        <div class="kpi"><span class="kpi-accent"></span>
          <div class="kpi-top"><span class="kpi-label">Stock managers</span>
            <span class="kpi-icon">${icon("inventory", 16)}</span></div>
          <div class="kpi-value">${stockCount}</div>
          <div class="kpi-foot">Products, stock and suppliers</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h2>Team members</h2><p>${rows.length} shown of ${everyone.length}</p></div>
        </div>

        <div class="toolbar">
          <div class="search-wrap">
            ${icon("search", 16)}
            <input type="search" id="staff-search" placeholder="Search name or email…" value="${esc(filters.search)}">
          </div>
          <select id="staff-role-filter">
            <option value="">All roles</option>
            ${ROLES.map((role) => `<option value="${role}" ${filters.role === role ? "selected" : ""}>
              ${ROLE_LABELS[role]}
            </option>`).join("")}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="staff-reset">Reset</button>
          <span class="spacer"></span>
        </div>

        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Name</th><th>Email</th><th>Role</th><th>Status</th>
                <th class="num">Sales recorded</th><th class="num">Sales value</th>
                ${canManage ? `<th class="num">Actions</th>` : ""}
              </tr>
            </thead>
            <tbody id="staff-body">
              ${rows.length ? rows.map((member) => {
                const status = memberStatus(member);
                const sales = salesFor(member);
                const value = sumBy(sales, (s) => s.total);
                return `
                  <tr>
                    <td>
                      <div class="row" style="gap:8px">
                        <span class="avatar" style="width:28px;height:28px;font-size:11px">${esc(initials(member.name || member.email))}</span>
                        <span class="cell-strong">${esc(member.name || "—")}</span>
                      </div>
                    </td>
                    <td class="cell-sub">${esc(member.email || "—")}</td>
                    <td><span class="badge">${esc(ROLE_LABELS[member.role] || member.role)}</span></td>
                    <td><span class="${status.cls}">${status.label}</span></td>
                    <td class="num">${sales.length}</td>
                    <td class="num money">${money(value)}</td>
                    ${canManage ? `<td>
                      <div class="table-actions">
                        <button type="button" class="btn-icon" data-action="edit"
                          data-id="${esc(member.id)}" title="Edit">${icon("edit", 15)}</button>
                        <button type="button" class="btn-icon danger" data-action="remove"
                          data-id="${esc(member.id)}" title="Remove">${icon("trash", 15)}</button>
                      </div>
                    </td>` : ""}
                  </tr>
                `;
              }).join("") : `<tr><td colspan="${canManage ? 7 : 6}" class="empty">No team members match these filters.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 style="font-size:13px;font-weight:600;margin-bottom:10px;color:var(--text-2)">
          What each role can open
        </h2>
        <div class="grid-2">${roleCards()}</div>
      </div>

    </div>
  `;

  const search = root.querySelector("#staff-search");
  if (search) {
    search.addEventListener("input", debounce(() => {
      filters.search = search.value;
      render(root);
    }, 220));
  }

  const roleFilter = root.querySelector("#staff-role-filter");
  if (roleFilter) {
    roleFilter.addEventListener("change", () => {
      filters.role = roleFilter.value;
      render(root);
    });
  }

  const reset = root.querySelector("#staff-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      filters.search = "";
      filters.role = "";
      render(root);
    });
  }

  const newButton = root.querySelector("#new-staff");
  if (newButton) newButton.addEventListener("click", () => openStaffModal(null));

  root.querySelector("#export-staff").addEventListener("click", () => {
    if (!rows.length) return toast("Nothing to export.", "warn");
    downloadCSV(
      "class-one-staff.csv",
      ["Name", "Email", "Phone", "Role", "Status", "Sales recorded", "Sales value"],
      rows.map((member) => {
        const sales = salesFor(member);
        return [
          member.name, member.email, member.phone,
          ROLE_LABELS[member.role] || member.role,
          memberStatus(member).label,
          sales.length,
          sumBy(sales, (s) => s.total).toFixed(2)
        ];
      })
    );
  });

  const body = root.querySelector("#staff-body");
  if (!body) return;

  body.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const member = state.staff.find((s) => s.id === button.dataset.id);
    if (!member) return;

    if (button.dataset.action === "edit") {
      openStaffModal(member);
      return;
    }

    if (button.dataset.action === "remove") {
      if (member.uid && state.user && member.uid === state.user.uid) {
        toast("You cannot remove your own account.", "error");
        return;
      }

      const ok = await confirmDialog({
        title: "Remove this team member?",
        message: `${member.name || member.email} will lose access to ${"Class One"}. Their sales records stay in the business history.`,
        confirmLabel: "Remove member",
        danger: true
      });
      if (!ok) return;

      try {
        await removeRecord("staff", member.id);
        await logActivity("Staff removed", member.name || member.email, "staff");
        await loadAll();
        toast("Team member removed.", "success");
        render(root);
      } catch (error) {
        console.error(error);
        toast("Could not remove this team member. " + (error.message || ""), "error");
      }
    }
  });
}
