/* ============================================================
   CLASS ONE — BMS CORE
   Firebase, shared state, formatting, data access and UI helpers.
   ============================================================ */

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.2.1/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  signOut,
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js";

import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js";


/* ============================================================
   FIREBASE
   ============================================================ */

const firebaseConfig = {
  apiKey: "AIzaSyAQBRnfmZIP_Ahk0WiyoKqf87NTaggt4vI",
  authDomain: "class-one-263aa.firebaseapp.com",
  projectId: "class-one-263aa",
  storageBucket: "class-one-263aa.firebasestorage.app",
  messagingSenderId: "534348284001",
  appId: "1:534348284001:web:1730328fec2eb21bc3ea20"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export { onAuthStateChanged, signOut, signInWithEmailAndPassword, setPersistence, browserLocalPersistence };


/* ============================================================
   CONSTANTS
   ============================================================ */

export const ROLE_LABELS = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  stock: "Stock Manager"
};

export const ROLE_HINTS = {
  owner: "Full access to every module and setting",
  manager: "Runs the shop: sales, expenses, stock, staff and reports",
  cashier: "Records sales and prints receipts",
  stock: "Manages products, stock levels and suppliers"
};

/* Every permission the app checks. Keep this list as the single
   source of truth so a role can never see a page it may not open. */
const ROLE_PERMISSIONS = {
  owner: [
    "dashboard", "sales", "sales.edit", "sales.delete", "expenses",
    "products", "inventory", "suppliers", "staff", "reports", "logs",
    "settings", "profit", "expenses.edit", "credit"
  ],
  manager: [
    "dashboard", "sales", "sales.edit", "sales.delete", "expenses",
    "expenses.edit", "products", "inventory", "suppliers", "staff",
    "reports", "logs", "profit", "credit"
  ],
  cashier: [
    "dashboard", "sales", "products", "credit"
  ],
  stock: [
    "dashboard", "products", "inventory", "suppliers"
  ]
};

export const PAYMENT_METHODS = ["Cash", "Mobile Money", "Bank Transfer", "Card", "Credit"];
export const EXPENSE_CATEGORIES = [
  "Rent", "Utilities", "Transport", "Salaries", "Stock Purchase",
  "Marketing", "Maintenance", "Airtime & Internet", "Licences", "Other"
];
export const PRODUCT_CATEGORIES = [
  "Books", "Stationery", "Art Supplies", "Printing", "Bags",
  "Office Supplies", "School Uniforms", "Other"
];

export const DEFAULT_SETTINGS = {
  businessName: "Class One",
  tagline: "Stationery & Books",
  currency: "K",
  phone: "",
  address: "",
  email: "",
  receiptNote: "Thank you for shopping with Class One.",
  lowStockDefault: 5
};


/* ============================================================
   STATE
   ============================================================ */

export const state = {
  user: null,
  profile: null,
  role: null,
  name: "",
  email: "",
  sales: [],
  expenses: [],
  products: [],
  suppliers: [],
  staff: [],
  purchases: [],
  stockMoves: [],
  logs: [],
  creditCustomers: [],
  creditRecords: [],
  creditPayments: [],
  settings: { ...DEFAULT_SETTINGS },
  loaded: false
};

export function can(permission) {
  const list = ROLE_PERMISSIONS[state.role];
  return Array.isArray(list) && list.includes(permission);
}

export function permissionsFor(role) {
  return ROLE_PERMISSIONS[role] || [];
}


/* ============================================================
   SMALL HELPERS
   ============================================================ */

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function isoDate(date) {
  const d = date || new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayKey() {
  return isoDate();
}

export function dayKey(value) {
  const raw = String(value || "");
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : "";
}

export function parseDay(key) {
  if (!key) return null;
  const d = new Date(`${key}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function addDays(key, days) {
  const d = parseDay(key);
  if (!d) return key;
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export function monthKey(key) {
  return String(key || "").slice(0, 7);
}

export function fmtDay(key, style) {
  const d = parseDay(dayKey(key));
  if (!d) return "—";
  if (style === "long") {
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  if (style === "short") {
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export function fmtDateTime(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ` +
    d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function fmtTime(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function nowMs() {
  return Date.now();
}

export function money(value, opts) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const currency = (state.settings && state.settings.currency) || "K";
  const decimals = opts && typeof opts.decimals === "number" ? opts.decimals : 2;
  const formatted = Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  return `${safe < 0 ? "-" : ""}${currency}${formatted}`;
}

export function shortMoney(value) {
  const n = Number(value) || 0;
  const currency = (state.settings && state.settings.currency) || "K";
  const abs = Math.abs(n);
  if (abs >= 1000000) return `${currency}${(n / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `${currency}${(n / 1000).toFixed(1)}k`;
  return `${currency}${Math.round(n).toLocaleString("en-US")}`;
}

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function esc(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function sum(list, pick) {
  return list.reduce((total, item) => total + num(pick ? pick(item) : item), 0);
}

export function byNewest(a, b) {
  return (b._ts || 0) - (a._ts || 0);
}

export function byDateThenNewest(a, b) {
  const da = a.dateKey || "";
  const db_ = b.dateKey || "";
  if (da !== db_) return String(db_).localeCompare(String(da));
  return (b._ts || 0) - (a._ts || 0);
}

export function debounce(fn, wait) {
  let timer = 0;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait || 250);
  };
}

export function currentDayLabel() {
  return new Date().toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
}


/* ============================================================
   ICONS
   ============================================================ */

export const ICONS = {
  dashboard: '<path d="M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z"/>',
  sales: '<path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/><path d="M9 13h6M9 17h6"/>',
  expenses: '<path d="M3 7h18v12H3z"/><path d="M3 7l3-4h12l3 4"/><path d="M16 13h2"/>',
  inventory: '<path d="M3 8l9-5 9 5v9l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v9"/>',
  products: '<path d="M4 4h9l7 7-9 9-7-7z"/><circle cx="8.5" cy="8.5" r="1.4"/>',
  staff: '<circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M17 5.5a3 3 0 0 1 0 5.8"/><path d="M18 14.2c2 .7 3.5 2.4 3.5 4.8"/>',
  suppliers: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 3.5V16h-8"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  reports: '<path d="M3 3v18h18"/><path d="M7 15v-4M12 15V7M17 15v-6"/>',
  logs: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3.5-7.1"/><path d="M21 3v6h-6"/>',
  print: '<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-4h20v4a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/>',
  download: '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 21h16"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14 6l4 4"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 3l9 16H3z"/><path d="M12 9v5M12 17h.01"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  arrowUp: '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>',
  box: '<path d="M3 8l9-5 9 5v9l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  warning: '<path d="M12 3l9 16H3z"/><path d="M12 9v5M12 17h.01"/>',
  credit: '<path d="M2.5 7h19v12h-19z"/><path d="M2.5 7l2.5-3h14l2.5 3"/><path d="M15 13h3"/><path d="M6 13h4"/>'
};

export function icon(name, size) {
  const path = ICONS[name] || "";
  const s = size || 18;
  return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" ` +
    `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}


/* ============================================================
   NORMALISING RECORDS
   ============================================================ */

function tsOf(data) {
  const created = data && data.createdAt;
  if (created && typeof created.toDate === "function") return created.toDate().getTime();
  if (created instanceof Date) return created.getTime();
  if (typeof created === "number") return created;
  const at = data && (data.at || data.timestamp);
  if (at && typeof at.toDate === "function") return at.toDate().getTime();
  if (typeof at === "number") return at;
  return 0;
}

function base(docSnap) {
  const data = docSnap.data() || {};
  return { id: docSnap.id, ...data, _ts: tsOf(data) };
}

/* One line of a sale: product, quantity, unit price and line total. */
function normalizeSaleItem(item) {
  const raw = item || {};
  const quantity = num(raw.quantity !== undefined ? raw.quantity : raw.qty) || 1;
  const price = num(raw.price !== undefined ? raw.price : raw.unitPrice);
  const rawTotal = Number(raw.total);
  const total = Number.isFinite(rawTotal) ? rawTotal : quantity * price;
  return {
    productId: raw.productId ? String(raw.productId) : "",
    product: String(raw.product || raw.name || raw.item || "Item"),
    quantity,
    price,
    total
  };
}

function normalizeSale(docSnap) {
  const s = base(docSnap);
  let items = Array.isArray(s.items) ? s.items.map(normalizeSaleItem) : [];
  /* Older sales hold one product only. Build the item list from them. */
  if (!items.length) {
    items = [normalizeSaleItem({
      productId: s.productId, product: s.product, quantity: s.quantity, price: s.price, total: s.total
    })];
  }
  const quantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemsTotal = items.reduce((sum, item) => sum + item.total, 0);
  const storedTotal = Number(s.total);
  const storedPrice = Number(s.price);
  return {
    ...s,
    items,
    itemCount: items.length,
    product: String(s.product || items.map((item) => item.product).join(", ") || "Sale"),
    productId: s.productId ? String(s.productId) : (items[0].productId || ""),
    customer: String(s.customer || ""),
    payment: String(s.payment || "Cash"),
    quantity,
    price: Number.isFinite(storedPrice) ? storedPrice : items[0].price,
    total: Number.isFinite(storedTotal) ? storedTotal : itemsTotal,
    date: String(s.date || ""),
    dateKey: dayKey(s.date),
    employee: String(s.employee || ""),
    employeeUid: String(s.employeeUid || ""),
    txn: String(s.txn || "")
  };
}

function normalizeExpense(docSnap) {
  const e = base(docSnap);
  return {
    ...e,
    description: String(e.description || "Expense"),
    category: String(e.category || "Other"),
    payment: String(e.payment || "Cash"),
    amount: num(e.amount),
    date: String(e.date || ""),
    dateKey: dayKey(e.date),
    employee: String(e.employee || "")
  };
}

function normalizeProduct(docSnap) {
  const p = base(docSnap);
  const qty = num(p.qty !== undefined ? p.qty : p.quantity);
  return {
    ...p,
    name: String(p.name || p.product || "Product"),
    code: String(p.code || ""),
    category: String(p.category || "Other"),
    buyPrice: num(p.buyPrice !== undefined ? p.buyPrice : p.costPrice),
    sellPrice: num(p.sellPrice !== undefined ? p.sellPrice : p.price),
    qty,
    minQty: num(p.minQty !== undefined ? p.minQty : p.minQuantity),
    supplier: String(p.supplier || ""),
    supplierId: String(p.supplierId || ""),
    damaged: num(p.damaged),
    dateAdded: dayKey(p.dateAdded) || isoDate(new Date(tsOf(p) || Date.now())),
    active: p.active !== false
  };
}

function normalizeSupplier(docSnap) {
  const s = base(docSnap);
  return {
    ...s,
    name: String(s.name || "Supplier"),
    contact: String(s.contact || ""),
    phone: String(s.phone || ""),
    email: String(s.email || ""),
    address: String(s.address || ""),
    notes: String(s.notes || ""),
    active: s.active !== false
  };
}

function normalizeStaff(docSnap) {
  const s = base(docSnap);
  return {
    ...s,
    uid: String(s.uid || docSnap.id),
    name: String(s.name || s.displayName || ""),
    email: String(s.email || "").toLowerCase(),
    phone: String(s.phone || ""),
    role: String(s.role || "cashier"),
    active: s.active !== false
  };
}

function normalizePurchase(docSnap) {
  const p = base(docSnap);
  return {
    ...p,
    productId: String(p.productId || ""),
    product: String(p.product || ""),
    qty: num(p.qty),
    unitCost: num(p.unitCost),
    total: num(p.total !== undefined ? p.total : num(p.qty) * num(p.unitCost)),
    supplier: String(p.supplier || ""),
    date: String(p.date || ""),
    dateKey: dayKey(p.date),
    employee: String(p.employee || "")
  };
}

function normalizeStockMove(docSnap) {
  const m = base(docSnap);
  return {
    ...m,
    productId: String(m.productId || ""),
    product: String(m.product || ""),
    type: String(m.type || "adjust"),
    qty: num(m.qty),
    note: String(m.note || ""),
    date: String(m.date || ""),
    dateKey: dayKey(m.date),
    employee: String(m.employee || "")
  };
}

function normalizeLog(docSnap) {
  const l = base(docSnap);
  const at = l._ts || tsOf(l);
  return {
    ...l,
    action: String(l.action || "Action"),
    detail: String(l.detail || ""),
    module: String(l.module || ""),
    user: String(l.user || l.by || "Unknown"),
    email: String(l.email || ""),
    at
  };
}


/* Credit management: customers, credit records and their payments. */
function normalizeCreditCustomer(docSnap) {
  const c = base(docSnap);
  return {
    ...c,
    name: String(c.name || "Customer"),
    type: String(c.type || "individual").toLowerCase(),
    contact: String(c.contact || ""),
    phone: String(c.phone || ""),
    email: String(c.email || ""),
    address: String(c.address || ""),
    notes: String(c.notes || ""),
    active: c.active !== false
  };
}

function normalizeCreditItem(item) {
  const raw = item || {};
  const qty = num(raw.qty !== undefined ? raw.qty : raw.quantity) || 1;
  const price = num(raw.price !== undefined ? raw.price : raw.unitPrice);
  const amount = raw.amount !== undefined ? num(raw.amount) : qty * price;
  return {
    name: String(raw.name || raw.item || "Item"),
    qty,
    price,
    amount: qty * price || amount
  };
}

function normalizeCreditRecord(docSnap) {
  const r = base(docSnap);
  let items = Array.isArray(r.items) ? r.items.map(normalizeCreditItem) : [];
  if (!items.length && r.itemsText) {
    items = String(r.itemsText).split(/\n|,/).map((s) => s.trim()).filter(Boolean)
      .map((name) => ({ name, qty: 1, price: 0, amount: 0 }));
  }
  const fallbackTotal = items.reduce((total, item) => total + item.amount, 0);
  const total = r.total !== undefined && Number.isFinite(Number(r.total)) ? Number(r.total) : fallbackTotal;
  const fallbackDate = isoDate(new Date(tsOf(r) || Date.now()));
  return {
    ...r,
    customerId: String(r.customerId || ""),
    customerName: String(r.customerName || ""),
    items,
    itemsText: items.map((i) => `${i.name} x${i.qty}`).join(", "),
    total,
    date: String(r.date || fallbackDate),
    dateKey: dayKey(r.date) || fallbackDate,
    dueDate: dayKey(r.dueDate),
    notes: String(r.notes || ""),
    employee: String(r.employee || "")
  };
}

function normalizeCreditPayment(docSnap) {
  const p = base(docSnap);
  const fallbackDate = isoDate(new Date(tsOf(p) || Date.now()));
  return {
    ...p,
    customerId: String(p.customerId || ""),
    recordId: String(p.recordId || ""),
    amount: num(p.amount),
    method: String(p.method || "Cash"),
    date: String(p.date || fallbackDate),
    dateKey: dayKey(p.date) || fallbackDate,
    note: String(p.note || ""),
    receipt: String(p.receipt || ""),
    employee: String(p.employee || "")
  };
}


/* ============================================================
   LOADING
   ============================================================ */

async function readCollection(name, normalizer) {
  try {
    const snapshot = await getDocs(collection(db, name));
    return snapshot.docs.map(normalizer);
  } catch (error) {
    console.warn(`Could not load "${name}"`, error && error.code ? error.code : error);
    return [];
  }
}

export async function loadAll() {
  const [sales, expenses, products, suppliers, staff, purchases, stockMoves, logs,
    creditCustomers, creditRecords, creditPayments] = await Promise.all([
    readCollection("sales", normalizeSale),
    readCollection("expenses", normalizeExpense),
    readCollection("products", normalizeProduct),
    readCollection("suppliers", normalizeSupplier),
    readCollection("staff", normalizeStaff),
    readCollection("purchases", normalizePurchase),
    readCollection("stockMoves", normalizeStockMove),
    readCollection("activityLogs", normalizeLog),
    readCollection("creditCustomers", normalizeCreditCustomer),
    readCollection("creditRecords", normalizeCreditRecord),
    readCollection("creditPayments", normalizeCreditPayment)
  ]);

  state.sales = sales;
  state.expenses = expenses;
  state.products = products;
  state.suppliers = suppliers;
  state.staff = staff;
  state.purchases = purchases;
  state.stockMoves = stockMoves;
  state.logs = logs;
  state.creditCustomers = creditCustomers;
  state.creditRecords = creditRecords;
  state.creditPayments = creditPayments;

  try {
    const snap = await getDoc(doc(db, "settings", "app"));
    state.settings = snap.exists() ? { ...DEFAULT_SETTINGS, ...snap.data() } : { ...DEFAULT_SETTINGS };
  } catch (error) {
    console.warn("Could not load settings", error);
    state.settings = { ...DEFAULT_SETTINGS };
  }

  state.loaded = true;
  return state;
}


/* ============================================================
   WRITES
   ============================================================ */

export async function createRecord(name, data) {
  const ref = await addDoc(collection(db, name), data);
  return ref.id;
}

export async function saveDoc(name, id, data) {
  await setDoc(doc(db, name, id), data, { merge: true });
  return id;
}

export async function updateRecord(name, id, data) {
  await updateDoc(doc(db, name, id), data);
  return id;
}

export async function removeRecord(name, id) {
  await deleteDoc(doc(db, name, id));
}

export async function logActivity(action, detail, moduleName) {
  const entry = {
    action,
    detail: detail || "",
    module: moduleName || "",
    user: state.name || (state.user && state.user.email) || "Unknown",
    email: state.email || "",
    at: Date.now()
  };
  try {
    await addDoc(collection(db, "activityLogs"), entry);
  } catch (error) {
    console.warn("Activity log skipped", error);
  }
  state.logs.unshift({ id: `local-${Date.now()}`, ...entry, _ts: entry.at });
}

export async function saveSettings(patch) {
  await saveDoc("settings", "app", patch);
  state.settings = { ...state.settings, ...patch };
}


/* ============================================================
   STOCK HELPERS
   ============================================================ */

export function productById(id) {
  return state.products.find((p) => p.id === id) || null;
}

export async function adjustStock(productId, delta, options) {
  const product = productById(productId);
  if (!product) return;

  const nextQty = Math.max(0, num(product.qty) + num(delta));
  const patch = { qty: nextQty };
  if (options && options.damagedDelta) {
    patch.damaged = Math.max(0, num(product.damaged) + num(options.damagedDelta));
  }
  await updateRecord("products", productId, patch);
  product.qty = nextQty;
  if (patch.damaged !== undefined) product.damaged = patch.damaged;

  if (options && options.move !== false) {
    await createRecord("stockMoves", {
      productId,
      product: product.name,
      type: options.type || (delta >= 0 ? "in" : "out"),
      qty: Math.abs(num(delta)),
      note: (options && options.note) || "",
      date: (options && options.date) || todayKey(),
      employee: state.name,
      createdAt: new Date()
    });
  }
}

export function lowStockProducts() {
  return state.products
    .filter((p) => p.active !== false)
    .filter((p) => num(p.qty) <= (num(p.minQty) || num(state.settings.lowStockDefault) || 0))
    .sort((a, b) => num(a.qty) - num(b.qty));
}

export function stockValue() {
  return state.products.reduce((total, p) => total + num(p.qty) * num(p.buyPrice), 0);
}

export function nextTxnNumber(dateKey) {
  const day = dayKey(dateKey) || todayKey();
  const prefix = `S-${day.replace(/-/g, "")}`;
  const existing = state.sales
    .filter((s) => String(s.txn || "").startsWith(prefix))
    .map((s) => Number(String(s.txn).split("-").pop()) || 0);
  const next = (existing.length ? Math.max(...existing) : 0) + 1;
  return `${prefix}-${String(next).padStart(3, "0")}`;
}


/* ============================================================
   TOASTS
   ============================================================ */

export function toast(message, type) {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const el = document.createElement("div");
  el.className = `toast ${type || ""}`.trim();
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity .2s";
    setTimeout(() => el.remove(), 220);
  }, type === "error" ? 6000 : 3500);
}


/* ============================================================
   MODALS
   ============================================================ */

let openModalCount = 0;

export function closeModal() {
  const host = document.getElementById("modal-host");
  if (!host) return;
  host.innerHTML = "";
  openModalCount = 0;
}

/**
 * openModal({ title, subtitle, body, submitLabel, onSubmit, wide, note })
 * `body` is HTML. Fields inside it are read with FormData(form).
 */
export function openModal(options) {
  const host = document.getElementById("modal-host");
  if (!host) return null;

  openModalCount += 1;

  const wide = options.wide ? " wide" : "";
  const submit = options.onSubmit
    ? `<button type="submit" class="btn btn-primary" id="modal-submit">${esc(options.submitLabel || "Save")}</button>`
    : "";

  host.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal${wide}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div>
            <h2>${esc(options.title || "")}</h2>
            ${options.subtitle ? `<p>${esc(options.subtitle)}</p>` : ""}
          </div>
          <button type="button" class="modal-close" data-modal-close aria-label="Close">
            ${icon("close", 18)}
          </button>
        </div>
        <form id="modal-form" novalidate>
          <div class="modal-body">${options.body || ""}</div>
          <div class="modal-foot">
            ${options.note ? `<span class="modal-note">${options.note}</span>` : ""}
            <button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>
            ${submit}
          </div>
        </form>
      </div>
    </div>
  `;

  const backdrop = document.getElementById("modal-backdrop");
  const form = document.getElementById("modal-form");

  backdrop.addEventListener("mousedown", (event) => {
    if (event.target === backdrop) closeModal();
  });

  host.querySelectorAll("[data-modal-close]").forEach((btn) => {
    btn.addEventListener("click", closeModal);
  });

  document.addEventListener("keydown", escapeHandler);

  function escapeHandler(event) {
    if (event.key === "Escape") {
      closeModal();
      document.removeEventListener("keydown", escapeHandler);
    }
  }

  if (form && options.onSubmit) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = document.getElementById("modal-submit");
      if (button) {
        button.disabled = true;
        const original = button.textContent;
        button.textContent = "Saving…";
        try {
          const keepOpen = await options.onSubmit(form, button);
          if (!keepOpen) {
            document.removeEventListener("keydown", escapeHandler);
            closeModal();
          }
        } catch (error) {
          console.error(error);
          toast(error && error.message ? error.message : "Could not save. Try again.", "error");
        } finally {
          if (button && button.isConnected) {
            button.disabled = false;
            button.textContent = original;
          }
        }
      } else {
        try {
          await options.onSubmit(form);
        } catch (error) {
          console.error(error);
          toast(error && error.message ? error.message : "Could not save.", "error");
        }
      }
    });
  }

  const firstField = host.querySelector("input, select, textarea");
  if (firstField) setTimeout(() => firstField.focus(), 40);

  if (options.onMount) options.onMount(host, form);

  return { close: closeModal, form };
}

export function confirmDialog(options) {
  const opts = typeof options === "string" ? { message: options } : options || {};
  return new Promise((resolve) => {
    const host = document.getElementById("modal-host");
    if (!host) return resolve(false);

    host.innerHTML = `
      <div class="modal-backdrop" id="confirm-backdrop">
        <div class="modal" style="max-width:420px" role="alertdialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h2>${esc(opts.title || "Please confirm")}</h2>
            </div>
          </div>
          <div class="modal-body">
            <p style="font-size:13.5px;color:var(--text-2)">${esc(opts.message || "Are you sure?")}</p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" id="confirm-no">Cancel</button>
            <button type="button" class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" id="confirm-yes">
              ${esc(opts.confirmLabel || "Confirm")}
            </button>
          </div>
        </div>
      </div>
    `;

    const finish = (value) => {
      host.innerHTML = "";
      resolve(value);
    };

    document.getElementById("confirm-no").addEventListener("click", () => finish(false));
    document.getElementById("confirm-yes").addEventListener("click", () => finish(true));
    document.getElementById("confirm-backdrop").addEventListener("mousedown", (event) => {
      if (event.target.id === "confirm-backdrop") finish(false);
    });
    document.addEventListener("keydown", function onKey(event) {
      if (event.key === "Escape") {
        document.removeEventListener("keydown", onKey);
        finish(false);
      }
    });
  });
}


/* ============================================================
   CHARTS (hand-drawn SVG)
   ============================================================ */

/**
 * areaChart([{label, value}], { height, color, compare })
 * `compare` is an optional second series of values drawn as a line.
 */
export function areaChart(points, opts) {
  const options = opts || {};
  const width = 760;
  const height = options.height || 240;
  const padL = 52;
  const padR = 14;
  const padT = 16;
  const padB = 30;

  const labels = points.map((p) => p.label);
  const values = points.map((p) => num(p.value));
  const compareValues = (options.compare || []).map((v) => num(v));

  const maxRaw = Math.max(1, ...values, ...compareValues);
  const max = niceMax(maxRaw);

  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;

  const x = (i) => padL + (points.length > 1 ? i * stepX : plotW / 2);
  const y = (v) => padT + plotH - (num(v) / max) * plotH;

  const line = values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(values.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
    `L${x(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const gridCount = 4;
  let grid = "";
  for (let i = 0; i <= gridCount; i += 1) {
    const gy = padT + (plotH / gridCount) * i;
    const val = max - (max / gridCount) * i;
    grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" ` +
      `stroke="#eef1f5" stroke-width="1"/>`;
    grid += `<text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="10" ` +
      `fill="#8b95a5">${shortMoney(val)}</text>`;
  }

  const labelEvery = Math.ceil(points.length / 8);
  let ticks = "";
  points.forEach((p, i) => {
    if (i % labelEvery !== 0 && i !== points.length - 1) return;
    ticks += `<text x="${x(i).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10" ` +
      `fill="#8b95a5">${esc(labels[i])}</text>`;
  });

  let dots = "";
  values.forEach((v, i) => {
    if (points.length > 20 && i % 2 !== 0) return;
    dots += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.6" fill="#fff" ` +
      `stroke="${options.color || "#d90000"}" stroke-width="2"/>`;
  });

  let comparePath = "";
  if (compareValues.length) {
    comparePath = `<path d="${compareValues
      .map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .join(" ")}" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5 4"/>`;
  }

  if (!points.length) {
    return `<div class="empty-state"><p>No data to chart yet.</p></div>`;
  }

  return `
    <div class="chart">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Sales performance chart">
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${options.color || "#d90000"}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${options.color || "#d90000"}" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${area}" fill="url(#areaFill)"/>
        ${comparePath}
        <path d="${line}" fill="none" stroke="${options.color || "#d90000"}" stroke-width="2.4"
          stroke-linejoin="round" stroke-linecap="round"/>
        ${dots}
        ${ticks}
      </svg>
    </div>
  `;
}

function niceMax(value) {
  if (value <= 10) return 10;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const scaled = value / power;
  let factor = 1;
  if (scaled > 5) factor = 10;
  else if (scaled > 2) factor = 5;
  else if (scaled > 1) factor = 2;
  return factor * power;
}

export function barList(items, opts) {
  const options = opts || {};
  const max = Math.max(1, ...items.map((i) => num(i.value)));
  if (!items.length) {
    return `<div class="empty-state"><p>${esc(options.empty || "Nothing to show yet.")}</p></div>`;
  }
  return `<div class="bars">${items.map((item) => `
    <div class="bar-row">
      <span class="bar-label" title="${esc(item.label)}">${esc(item.label)}</span>
      <span class="bar-track"><span class="bar-fill ${item.color || options.color || ""}" 
        style="width:${Math.max(2, (num(item.value) / max) * 100).toFixed(1)}%"></span></span>
      <span class="bar-value">${esc(item.display !== undefined ? item.display : shortMoney(item.value))}</span>
    </div>`).join("")}</div>`;
}


/* ============================================================
   EXPORT + PRINT
   ============================================================ */

export function downloadCSV(filename, headers, rows) {
  const line = (cells) => cells.map((cell) => {
    const value = cell === undefined || cell === null ? "" : String(cell);
    return `"${value.replace(/"/g, '""')}"`;
  }).join(",");

  const csv = [line(headers), ...rows.map(line)].join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[^\w.-]+/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Export ready — check your downloads.", "success");
}

export function printHTML(html) {
  const root = document.getElementById("print-root");
  if (!root) return;
  root.innerHTML = html;
  document.body.classList.add("printing");

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    document.body.classList.remove("printing");
    root.innerHTML = "";
    window.removeEventListener("afterprint", cleanup);
  };

  window.addEventListener("afterprint", cleanup);
  setTimeout(() => window.print(), 60);
  setTimeout(cleanup, 120000);
}

export function businessHeader(title, subtitle) {
  const s = state.settings;
  const contact = [s.phone, s.email, s.address].filter(Boolean).join(" · ");
  return `
    <div class="sheet-head">
      <div>
        <h1>${esc(title || s.businessName || "Class One")}</h1>
        <div style="font-size:11px;color:#444;margin-top:3px">
          ${esc(s.businessName || "Class One")}${s.tagline ? ` — ${esc(s.tagline)}` : ""}
        </div>
        ${contact ? `<div style="font-size:10.5px;color:#666;margin-top:2px">${esc(contact)}</div>` : ""}
      </div>
      <div class="sheet-meta">
        ${subtitle ? `<div>${esc(subtitle)}</div>` : ""}
        <div>Printed: ${esc(new Date().toLocaleString("en-GB"))}</div>
        <div>By: ${esc(state.name || state.email || "—")}</div>
      </div>
    </div>
  `;
}

export function receiptHTML(sale) {
  const s = state.settings;
  const contact = [s.phone, s.email].filter(Boolean).join(" · ");
  return `
    <div class="receipt">
      <div class="receipt-head">
        <h1>${esc(s.businessName || "Class One")}</h1>
        ${s.tagline ? `<p>${esc(s.tagline)}</p>` : ""}
        ${s.address ? `<p>${esc(s.address)}</p>` : ""}
        ${contact ? `<p>${esc(contact)}</p>` : ""}
      </div>

      <div class="receipt-meta">
        <span>Receipt: <strong>${esc(sale.txn || sale.id.slice(0, 8).toUpperCase())}</strong></span>
        <span>${esc(fmtDay(sale.dateKey, "short"))}</span>
      </div>

      <div class="receipt-meta">
        <span>Customer: ${esc(sale.customer || "Walk-in")}</span>
        <span>Served by: ${esc(sale.employee || "—")}</span>
      </div>

      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th class="num">Qty</th>
            <th class="num">Price</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${(Array.isArray(sale.items) && sale.items.length
            ? sale.items
            : [normalizeSaleItem({ product: sale.product, quantity: sale.quantity, price: sale.price, total: sale.total })]
          ).map((item) => `
          <tr>
            <td>${esc(item.product)}</td>
            <td class="num">${item.quantity}</td>
            <td class="num">${esc(money(item.price))}</td>
            <td class="num">${esc(money(item.total))}</td>
          </tr>`).join("")}
        </tbody>
      </table>

      <div class="receipt-totals">
        <div><span>Subtotal</span><span>${esc(money(sale.total))}</span></div>
        <div class="grand"><span>Total Paid</span><span>${esc(money(sale.total))}</span></div>
        <div><span>Payment method</span><span>${esc(sale.payment)}</span></div>
      </div>

      <div class="receipt-foot">
        ${esc(s.receiptNote || "Thank you for shopping with Class One.")}
        <br>Goods sold are not returnable after 7 days.
      </div>
    </div>
  `;
}


/* ============================================================
   FILTERING
   ============================================================ */

export function matchesSearch(record, term, fields) {
  const needle = String(term || "").trim().toLowerCase();
  if (!needle) return true;
  return fields.some((field) => String(record[field] || "").toLowerCase().includes(needle));
}

export function inRange(dateKey, from, to) {
  if (!dateKey) return false;
  if (from && dateKey < from) return false;
  if (to && dateKey > to) return false;
  return true;
}

export function sumBy(list, picker) {
  return list.reduce((total, item) => total + num(picker ? picker(item) : item), 0);
}

/* Firestore primitives the shell needs for role lookups. */
export { getDoc, getDocs, collection, doc, query, where, limit };

export function groupBy(list, keyFn) {
  const map = new Map();
  list.forEach((item) => {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  });
  return map;
}
