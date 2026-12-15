/* ============================================================
   CLASS ONE — BMS SHELL
   Routing, authentication gate, role resolution and chrome.
   ============================================================ */

import {
  auth,
  db,
  state,
  can,
  loadAll,
  money,
  currentDayLabel,
  initials,
  icon,
  toast,
  ROLE_LABELS,
  todayKey,
  lowStockProducts,
  signOut,
  onAuthStateChanged,
  getDoc,
  getDocs,
  collection,
  doc,
  query,
  where,
  limit,
  saveDoc,
  removeRecord
} from "./core.js";


/* ============================================================
   ROUTES
   ============================================================ */

const ROUTES = {
  dashboard: {
    label: "Dashboard", sub: "Today at a glance", perm: "dashboard", icon: "dashboard", group: "Overview",
    load: () => import("./views/dashboard.js")
  },
  sales: {
    label: "Sales", sub: "Record and review every sale", perm: "sales", icon: "sales", group: "Operations",
    load: () => import("./views/sales.js")
  },
  expenses: {
    label: "Expenses", sub: "Money going out of the business", perm: "expenses", icon: "expenses", group: "Operations",
    load: () => import("./views/expenses.js")
  },
  inventory: {
    label: "Inventory", sub: "Stock levels, restocking and damages", perm: "inventory", icon: "inventory", group: "Operations",
    load: () => import("./views/inventory.js")
  },
  products: {
    label: "Products", sub: "Your product catalogue", perm: "products", icon: "products", group: "Operations",
    load: () => import("./views/products.js")
  },
  suppliers: {
    label: "Suppliers", sub: "Who you buy stock from", perm: "suppliers", icon: "suppliers", group: "Operations",
    load: () => import("./views/suppliers.js")
  },
  credit: {
    label: "Credit", sub: "Customer credit, payments and balances", perm: "credit", icon: "credit", group: "Operations",
    load: () => import("./views/credit.js")
  },
  staff: {
    label: "Staff", sub: "Team members and their roles", perm: "staff", icon: "staff", group: "People",
    load: () => import("./views/staff.js")
  },
  reports: {
    label: "Reports", sub: "Downloadable business reports", perm: "reports", icon: "reports", group: "Insight",
    load: () => import("./views/reports.js")
  },
  logs: {
    label: "Activity Logs", sub: "Who did what, and when", perm: "logs", icon: "logs", group: "Insight",
    load: () => import("./views/logs.js")
  },
  settings: {
    label: "Settings", sub: "Business details and your profile", perm: "dashboard", icon: "settings", group: "System",
    load: () => import("./views/settings.js")
  }
};

const GROUP_ORDER = ["Overview", "Operations", "People", "Insight", "System"];

let currentRoute = "";
let loadingRoute = false;


/* ============================================================
   AUTHENTICATION + ROLE
   ============================================================ */

function showGate(kind, message) {
  const gate = document.getElementById("gate");
  const body = document.getElementById("gate-body");
  const app = document.getElementById("app");
  if (app) app.hidden = true;
  if (gate) gate.hidden = false;
  if (!body) return;

  if (kind === "loading") {
    body.innerHTML = `<div class="spinner"></div><p class="muted">Checking your access…</p>`;
    return;
  }

  body.innerHTML = `
    <p style="font-size:13px;color:var(--text-2);line-height:1.6">${message}</p>
    <button type="button" class="btn btn-primary" id="gate-logout">Sign out</button>
  `;
  const button = document.getElementById("gate-logout");
  if (button) {
    button.addEventListener("click", async () => {
      await signOut(auth);
      window.location.href = "login.html";
    });
  }
}

function hideGate() {
  const gate = document.getElementById("gate");
  if (gate) gate.hidden = true;
}

async function resolveProfile(user) {
  const email = String(user.email || "").toLowerCase();

  try {
    const own = await getDoc(doc(db, "staff", user.uid));
    if (own.exists() && own.data().role) {
      return { id: user.uid, ...own.data() };
    }

    /* An invited employee signs in for the first time: adopt the
       role the owner already saved against their email address. */
    const invited = await getDocs(
      query(collection(db, "staff"), where("email", "==", email), limit(1))
    );

    if (!invited.empty) {
      const record = invited.docs[0].data();
      const profile = {
        name: record.name || user.displayName || email.split("@")[0],
        email,
        phone: record.phone || "",
        role: record.role || "cashier",
        active: record.active !== false,
        createdAt: new Date()
      };
      await saveDoc("staff", user.uid, profile);

      /* The invite has done its job. Remove it so the team list
         does not show the same person twice. */
      try {
        await removeRecord("staff", invited.docs[0].id);
      } catch (error) {
        console.warn("Could not remove the invite record", error);
      }

      return { id: user.uid, ...profile };
    }

    /* Very first sign-in on a brand new database becomes the owner,
       otherwise the account waits for a role. */
    const everyone = await getDocs(collection(db, "staff"));
    if (everyone.empty) {
      const owner = {
        name: user.displayName || email.split("@")[0] || "Owner",
        email,
        phone: "",
        role: "owner",
        active: true,
        createdAt: new Date()
      };
      await saveDoc("staff", user.uid, owner);
      return { id: user.uid, ...owner };
    }

    return null;
  } catch (error) {
    console.error("Role lookup failed", error);
    if (error && error.code === "permission-denied") {
      return { __error: "denied" };
    }
    return null;
  }
}


/* ============================================================
   CHROME
   ============================================================ */

function allowedRoutes() {
  return Object.keys(ROUTES).filter((name) => can(ROUTES[name].perm) || name === "settings");
}

function renderNav() {
  const nav = document.getElementById("nav");
  if (!nav) return;

  const low = lowStockProducts().length;
  const names = allowedRoutes();
  let html = "";

  GROUP_ORDER.forEach((group) => {
    const items = names.filter((name) => ROUTES[name].group === group);
    if (!items.length) return;
    html += `<div class="nav-label">${group}</div>`;
    items.forEach((name) => {
      const route = ROUTES[name];
      const badge = name === "inventory" && low ? `<span class="nav-badge">${low}</span>` : "";
      html += `
        <button type="button" class="nav-item" data-route="${name}">
          ${icon(route.icon, 17)}
          <span>${route.label}</span>
          ${badge}
        </button>
      `;
    });
  });

  nav.innerHTML = html;

  nav.querySelectorAll("[data-route]").forEach((button) => {
    button.addEventListener("click", () => {
      window.location.hash = `#/${button.dataset.route}`;
      closeSidebar();
    });
  });
}

function markActive(route) {
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.route === route);
  });
}

function updateChrome() {
  const roleLabel = ROLE_LABELS[state.role] || "Staff";
  const displayName = state.name || state.email || "Staff";

  document.getElementById("side-name").textContent = displayName;
  document.getElementById("side-role").textContent = roleLabel;
  document.getElementById("side-avatar").textContent = initials(displayName);

  document.getElementById("top-name").textContent = displayName;
  document.getElementById("top-role").textContent = roleLabel;
  document.getElementById("top-avatar").textContent = initials(displayName);

  document.getElementById("menu-name").textContent = displayName;
  document.getElementById("menu-email").textContent = state.email;

  document.getElementById("business-day").textContent = currentDayLabel();
  document.getElementById("footer-year").textContent = new Date().getFullYear();
  document.getElementById("footer-currency").textContent = `Currency: ${state.settings.currency || "K"}`;

  renderNav();
  markActive(currentRoute);
}


/* ============================================================
   ROUTING
   ============================================================ */

function routeFromHash() {
  const raw = String(window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
  return ROUTES[raw] ? raw : "";
}

function firstAllowed() {
  return allowedRoutes()[0] || "settings";
}

async function renderRoute(name) {
  const app = document.getElementById("app");
  const root = document.getElementById("view-root");
  if (!app || !root) return;

  let route = ROUTES[name] ? name : firstAllowed();

  if (route !== "settings" && !can(ROUTES[route].perm)) {
    route = firstAllowed();
  }
  if (route !== "settings" && !can(ROUTES[route].perm)) {
    route = "settings";
  }

  if (loadingRoute) return;
  loadingRoute = true;
  currentRoute = route;

  document.getElementById("page-title").textContent = ROUTES[route].label;
  document.getElementById("page-sub").textContent = ROUTES[route].sub;
  markActive(route);

  if (!window.location.hash || routeFromHash() !== route) {
    history.replaceState(null, "", `#/${route}`);
  }

  root.innerHTML = `<div class="empty-state"><div class="spinner" style="margin:0 auto"></div></div>`;

  try {
    const module = await ROUTES[route].load();
    root.innerHTML = "";
    await module.render(root);
  } catch (error) {
    console.error(`Could not open ${route}`, error);
    root.innerHTML = `
      <div class="card"><div class="card-body">
        <div class="alert danger">${icon("alert", 18)}
          <div><strong>This page could not load.</strong><br>
          ${error && error.message ? error.message : "Unknown error."}</div>
        </div>
      </div></div>
    `;
  } finally {
    loadingRoute = false;
    markActive(currentRoute);
  }
}

export async function refreshData(showToast) {
  await loadAll();
  updateChrome();
  renderNav();
  markActive(currentRoute);
  await renderRoute(currentRoute || firstAllowed());
  if (showToast !== false) toast("Data refreshed.", "success");
}


/* ============================================================
   MOBILE SIDEBAR
   ============================================================ */

function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("scrim").classList.add("show");
}

function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("scrim").classList.remove("show");
}


/* ============================================================
   BOOT
   ============================================================ */

function wireChrome() {
  const menuButton = document.getElementById("menu-btn");
  const scrim = document.getElementById("scrim");
  if (menuButton) menuButton.addEventListener("click", openSidebar);
  if (scrim) scrim.addEventListener("click", closeSidebar);

  const chip = document.getElementById("user-chip");
  const menu = document.getElementById("user-menu");

  if (chip && menu) {
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      const isHidden = menu.hidden;
      menu.hidden = !isHidden;
      chip.setAttribute("aria-expanded", String(isHidden));
    });

    document.addEventListener("click", (event) => {
      if (!menu.hidden && !menu.contains(event.target) && event.target !== chip) {
        menu.hidden = true;
        chip.setAttribute("aria-expanded", "false");
      }
    });

    menu.querySelectorAll("[data-go]").forEach((item) => {
      item.addEventListener("click", () => {
        menu.hidden = true;
        window.location.hash = `#/${item.dataset.go}`;
      });
    });
  }

  const logout = async () => {
    await signOut(auth);
    window.location.href = "login.html";
  };

  const menuLogout = document.getElementById("menu-logout");
  if (menuLogout) menuLogout.addEventListener("click", logout);

  const sideLogout = document.getElementById("side-logout");
  if (sideLogout) sideLogout.addEventListener("click", logout);

  const refresh = document.getElementById("refresh-btn");
  if (refresh) {
    refresh.addEventListener("click", async () => {
      refresh.disabled = true;
      await refreshData(true);
      refresh.disabled = false;
    });
  }

  window.addEventListener("hashchange", () => {
    const route = routeFromHash();
    if (route && route !== currentRoute) {
      closeSidebar();
      renderRoute(route);
    }
  });

  /* A page left open overnight should roll over to the new business day. */
  let bootDay = todayKey();
  setInterval(() => {
    if (todayKey() === bootDay) return;
    bootDay = todayKey();
    document.getElementById("business-day").textContent = currentDayLabel();
    refreshData(false);
  }, 60000);
}

async function boot() {
  wireChrome();

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = "login.html";
      return;
    }

    showGate("loading");

    state.user = user;
    state.email = String(user.email || "").toLowerCase();

    const profile = await resolveProfile(user);

    if (profile && profile.__error === "denied") {
      showGate("denied",
        "The database is blocking this account. The owner must publish the updated " +
        "Firestore rules (the firestore.rules file) in the Firebase console.");
      return;
    }

    if (!profile) {
      showGate("pending",
        "Your account is signed in but has no role yet. Ask the business owner to add you " +
        "under Staff, then sign in again.");
      return;
    }

    if (profile.active === false) {
      showGate("inactive",
        "This account has been deactivated. Speak to the business owner if you think this is a mistake.");
      return;
    }

    state.profile = profile;
    state.role = profile.role;
    state.name = profile.name || user.displayName || state.email || "Staff";

    updateChrome();
    hideGate();
    document.getElementById("app").hidden = false;

    await loadAll();
    updateChrome();
    await renderRoute(routeFromHash() || firstAllowed());
  });
}

boot();
