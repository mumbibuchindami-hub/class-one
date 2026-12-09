/* ============================================================
   SETTINGS — business details and your profile
   ============================================================ */

import {
  state, can, esc, icon, initials, toast, saveSettings, saveDoc,
  loadAll, logActivity, DEFAULT_SETTINGS, ROLE_LABELS
} from "../core.js";

function isOwner() {
  return state.role === "owner";
}

function businessSection() {
  const s = state.settings;
  return `
    <div class="card">
      <div class="card-head">
        <div><h2>Business details</h2><p>Shown on receipts and printed reports</p></div>
      </div>
      <div class="card-body">
        <form id="business-form">
          <div class="form-grid">
            <div class="field">
              <label for="set-name">Business name</label>
              <input type="text" id="set-name" value="${esc(s.businessName || "")}" required>
            </div>
            <div class="field">
              <label for="set-tagline">Tagline</label>
              <input type="text" id="set-tagline" value="${esc(s.tagline || "")}">
            </div>
            <div class="field">
              <label for="set-phone">Phone</label>
              <input type="tel" id="set-phone" value="${esc(s.phone || "")}">
            </div>
            <div class="field">
              <label for="set-email">Email</label>
              <input type="email" id="set-email" value="${esc(s.email || "")}">
            </div>
            <div class="field span-2">
              <label for="set-address">Address</label>
              <input type="text" id="set-address" value="${esc(s.address || "")}">
            </div>
            <div class="field">
              <label for="set-currency">Currency symbol</label>
              <input type="text" id="set-currency" maxlength="4" value="${esc(s.currency || "K")}">
            </div>
            <div class="field">
              <label for="set-low">Default minimum stock</label>
              <input type="number" id="set-low" min="0" step="1" value="${Number(s.lowStockDefault) || 0}">
            </div>
            <div class="field span-2">
              <label for="set-note">Receipt footer note</label>
              <textarea id="set-note" rows="2">${esc(s.receiptNote || "")}</textarea>
            </div>
          </div>

          <div class="row-between" style="margin-top:16px">
            <span class="small muted">These details appear on every receipt and report.</span>
            <button type="submit" class="btn btn-primary" id="save-business">
              ${icon("check", 16)} Save settings
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function profileSection() {
  const name = state.name || state.email;
  return `
    <div class="card">
      <div class="card-head">
        <div><h2>My profile</h2><p>Your account in this system</p></div>
      </div>
      <div class="card-body">
        <div class="row" style="gap:14px;margin-bottom:18px">
          <span class="avatar" style="width:46px;height:46px;font-size:16px">${esc(initials(name))}</span>
          <div>
            <strong style="display:block;font-size:14px">${esc(name)}</strong>
            <span class="small muted">${esc(state.email)}</span>
          </div>
          <span class="badge">${esc(ROLE_LABELS[state.role] || "Staff")}</span>
        </div>

        <form id="profile-form">
          <div class="form-grid">
            <div class="field">
              <label for="p-name">Display name</label>
              <input type="text" id="p-name" value="${esc(state.profile && state.profile.name ? state.profile.name : state.name)}">
            </div>
            <div class="field">
              <label for="p-phone">Phone</label>
              <input type="tel" id="p-phone" value="${esc(state.profile && state.profile.phone ? state.profile.phone : "")}">
            </div>
          </div>
          <div class="row-between" style="margin-top:16px">
            <span class="small muted">Your role is set by the owner under Staff.</span>
            <button type="submit" class="btn btn-primary" id="save-profile">
              ${icon("check", 16)} Save profile
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export async function render(root) {
  const owner = isOwner();

  root.innerHTML = `
    <div class="stack" style="max-width:900px">
      ${owner ? businessSection() : `
        <div class="alert">
          ${icon("alert", 18)}
          <div>Business details can only be changed by the owner.</div>
        </div>
      `}
      ${profileSection()}
    </div>
  `;

  if (owner) {
    const form = root.querySelector("#business-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = root.querySelector("#save-business");

      const patch = {
        businessName: form.querySelector("#set-name").value.trim() || "Class One",
        tagline: form.querySelector("#set-tagline").value.trim(),
        phone: form.querySelector("#set-phone").value.trim(),
        email: form.querySelector("#set-email").value.trim(),
        address: form.querySelector("#set-address").value.trim(),
        currency: form.querySelector("#set-currency").value.trim() || DEFAULT_SETTINGS.currency,
        lowStockDefault: Math.max(0, Number(form.querySelector("#set-low").value) || 0),
        receiptNote: form.querySelector("#set-note").value.trim()
      };

      button.disabled = true;
      try {
        await saveSettings(patch);
        await logActivity("Settings updated", patch.businessName, "settings");
        toast("Business settings saved.", "success");
      } catch (error) {
        console.error(error);
        toast("Could not save settings. " + (error.message || ""), "error");
      } finally {
        button.disabled = false;
      }
    });
  }

  const profileForm = root.querySelector("#profile-form");
  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = root.querySelector("#save-profile");
    const name = profileForm.querySelector("#p-name").value.trim();
    const phone = profileForm.querySelector("#p-phone").value.trim();

    if (!name) {
      toast("Enter your name.", "error");
      return;
    }

    button.disabled = true;
    try {
      const uid = state.user ? state.user.uid : "";
      if (uid) {
        await saveDoc("staff", uid, { name, phone });
        state.name = name;
        state.profile = { ...(state.profile || {}), name, phone };
        await loadAll();
        await logActivity("Profile updated", name, "settings");
        toast("Profile saved. Refresh the page to update the sidebar name.", "success");
      }
    } catch (error) {
      console.error(error);
      toast("Could not save your profile. " + (error.message || ""), "error");
    } finally {
      button.disabled = false;
    }
  });
}
