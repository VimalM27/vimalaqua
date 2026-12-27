/* Read-only helpers for the admin pages: one row per seller, linked by Auth user id,
   and visible load errors. Nothing here writes to the database. */
(function (root) {
  const low = v => String(v || "").toLowerCase();
  const appUserId = a => a.user_id || a.seller_id || a.id;

  function statusOf(p, a) {
    const ps = low(p && p.verification_status), as = low(a && a.status);
    if (ps === "suspended" || as === "suspended") return "suspended";
    if (ps === "approved" || ps === "verified") return "approved";
    if (ps === "rejected") return "rejected";
    if (as === "approved" || as === "verified") return "approved";   // profile still blank/pending
    if (as === "rejected" || as === "under_review") return as;
    return "pending";
  }

  function buildSellers(profiles, applications) {
    const apps = new Map();                       // applications arrive newest first
    (applications || []).forEach(a => { if (!apps.has(appUserId(a))) apps.set(appUserId(a), a); });
    const rows = [];
    (profiles || []).forEach(p => {
      const a = apps.get(p.id);
      apps.delete(p.id);
      const vs = low(p.verification_status);
      const info = {};                            // shop details live on the application
      if (a) ["shop_name", "owner_name", "phone", "email", "business_type", "shop_address", "city", "state", "pincode"]
        .forEach(k => { if (!p[k] && a[k]) info[k] = a[k]; });
      if (!a && !p.shop_name && !p.owner_name) return;          // not a seller
      const status = statusOf(p, a);
      const as = a ? statusOf(null, a) : "";
      rows.push(Object.assign({}, p, info, {
        seller_status: status,
        status_note: a && vs && vs !== "pending" && as !== "pending" && as !== status
          ? "Application says " + as : ""
      }));
    });
    apps.forEach(a => rows.push({                               // application without a profile
      id: appUserId(a), shop_name: a.shop_name, owner_name: a.owner_name || a.full_name,
      phone: a.phone, seller_status: statusOf(null, a), status_note: "No seller profile"
    }));
    return rows;
  }

  function showLoadErrors(results) {                            // {label: supabaseResult}
    let box = document.getElementById("adminLoadErrors");
    const failed = Object.entries(results).filter(([, r]) => r.error);
    if (!failed.length) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement("div");
      box.id = "adminLoadErrors";
      box.setAttribute("role", "alert");
      box.style.cssText = "position:sticky;top:0;z-index:999;background:#fdecec;color:#8a1f1f;border:1px solid #e5a3a3;border-radius:10px;padding:12px 16px;margin:10px;font-size:14px;white-space:pre-line";
      (document.querySelector("main") || document.body).prepend(box);
    }
    box.textContent = "Some data could not be loaded, so lists below may be incomplete:\n" +
      failed.map(([label, r]) => `${label}: ${r.error.message}${r.error.code ? " (" + r.error.code + ")" : ""}`).join("\n");
  }

  root.vpSellers = { buildSellers, statusOf, showLoadErrors };
  if (typeof module !== "undefined") module.exports = root.vpSellers;
})(typeof window !== "undefined" ? window : globalThis);
