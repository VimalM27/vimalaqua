/* Vimal27 SEO Phase 2 - Dynamic product SEO
   Updates title, description, canonical URL and Product structured data
   using the product information already loaded by products-data.js. */
(function () {
  "use strict";

  function getSlug() {
    var params = new URLSearchParams(window.location.search);
    return params.get("id") || null;
  }

  function esc(value) {
    return String(value || "").replace(/[<>&"']/g, function (c) {
      return {"<":"&lt;", ">":"&gt;", "&":"&amp;", '"':"&quot;", "'":"&#39;"}[c];
    });
  }

  function findProduct() {
    var slug = getSlug();
    var list = window.VPW_PRODUCTS;
    if (!slug || !list) return null;

    if (Array.isArray(list)) {
      return list.find(function (p) {
        return p.id === slug || p.slug === slug;
      }) || null;
    }

    return list[slug] || null;
  }

  var SITE = "https://www.vimal27.in";

  function setTag(tag, key, value, attr, content) {
    var el = document.head.querySelector(tag + "[" + key + '="' + value + '"]');
    if (!el) {
      el = document.createElement(tag);
      el.setAttribute(key, value);
      document.head.appendChild(el);
    }
    el.setAttribute(attr, content);
  }

  function addSchema(id, data) {
    var old = document.getElementById(id);
    if (old) old.remove();

    var script = document.createElement("script");
    script.type = "application/ld+json";
    script.id = id;
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
  }

  function updateSEO() {
    var slug = getSlug();
    var product = findProduct();
    if (!slug || !product) {
      setTag("meta", "name", "robots", "content", "noindex, follow");
      return;
    }

    var name = product.name || product.title || slug.replace(/-/g, " ");
    var about = product.description || "Check product details and availability.";
    var description = (name + " (" + product.category + ") at Vimal Pets & Toys, Coimbatore. " + about).slice(0, 160);
    var image = (product.images && product.images[0]) || product.image || "";
    var url = SITE + "/product?id=" + encodeURIComponent(slug);
    var abs = image ? (image.indexOf("http") === 0 ? image : SITE + "/" + image.replace(/^\/+/, "")) : SITE + "/images/og-share.jpg";

    document.title = name + " | Vimal Pets & Toys";
    setTag("meta", "name", "description", "content", description);
    setTag("link", "rel", "canonical", "href", url);
    setTag("meta", "property", "og:title", "content", document.title);
    setTag("meta", "property", "og:description", "content", description);
    setTag("meta", "property", "og:url", "content", url);
    setTag("meta", "property", "og:image", "content", abs);

    var crumbs = [["Home", SITE + "/"]];
    if (product.categoryPage) crumbs.push([product.category, SITE + "/" + product.categoryPage.replace(/\.html$/, "")]);
    crumbs.push([name, url]);
    addSchema("vimalBreadcrumbSchema", {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": crumbs.map(function (c, i) { return {"@type": "ListItem", "position": i + 1, "name": c[0], "item": c[1]}; })
    });

    // Live animals are not eligible for Google's product listings, so no Product markup for pets.
    if (product.type === "pet") return;

    var schema = {"@context": "https://schema.org", "@type": "Product", "name": name, "description": about, "url": url};
    if (image) schema.image = abs;
    if (product.sku) schema.sku = product.sku;
    if (product.brand) schema.brand = {"@type": "Brand", "name": product.brand};

    var price = Number(product.price);
    if (!product.priceOnRequest && price > 0) {
      schema.offers = {"@type": "Offer", "priceCurrency": "INR", "price": price, "url": url};
      // Only state availability the catalogue actually records.
      if (product.availability === "Available") schema.offers.availability = "https://schema.org/InStock";
      if (product.availability === "Out of Stock") schema.offers.availability = "https://schema.org/OutOfStock";
    }
    addSchema("vimalProductSchema", schema);
  }

  // products-data.js loads before this script in product.html.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", updateSEO);
  } else {
    updateSEO();
  }
})();
