/* Fills in each product's <head> before the page is sent, for search engines and link previews.
   js/seo-product.js still runs in the browser and uses the same wording. */
const SITE = 'https://www.vimal27.in';
let catalogue;

async function load(env, origin) {
  if (catalogue) return catalogue;
  const res = await env.ASSETS.fetch(new URL('/js/products-data.js', origin));
  if (!res.ok) throw new Error('catalogue ' + res.status);
  const text = await res.text();
  const start = text.indexOf('[');
  const end = text.indexOf('\n// Quick lookup helpers');
  catalogue = JSON.parse(text.slice(start, text.lastIndexOf(']', end) + 1));
  return catalogue;
}

export async function onRequest(context) {
  const page = await context.next();
  try {
    const id = new URL(context.request.url).searchParams.get('id');
    const type = page.headers.get('content-type') || '';
    if (context.request.method !== 'GET' || !id || page.status !== 200 || !type.includes('text/html')) return page;

    const product = (await load(context.env, context.request.url)).find((p) => p.slug === id);
    const headers = new Headers(page.headers);
    headers.delete('etag');

    if (!product) {
      return new HTMLRewriter()
        .on('meta[name="robots"]', { element(e) { e.setAttribute('content', 'noindex, follow'); } })
        .transform(new Response(page.body, { status: 404, headers }));
    }

    const title = product.name + ' | Vimal Pets & Toys';
    const about = product.description || 'Check product details and availability.';
    const description = (product.name + ' (' + product.category + ') at Vimal Pets & Toys, Coimbatore. ' + about).slice(0, 160);
    const url = SITE + '/product?id=' + encodeURIComponent(product.slug);
    const file = product.images && product.images[0];
    const image = file ? new URL(file, SITE + '/').href : SITE + '/images/og-share.jpg';
    const esc = (v) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const og = (name, value) => '<meta property="og:' + name + '" content="' + esc(value) + '">';

    return new HTMLRewriter()
      .on('title', { element(e) { e.setInnerContent(title); } })
      .on('meta[name="description"]', { element(e) { e.setAttribute('content', description); } })
      .on('head', { element(e) {
        e.append('<link rel="canonical" href="' + esc(url) + '">' + og('type', 'website') + og('site_name', 'Vimal Pets & Toys') +
          og('title', title) + og('description', description) + og('url', url) + og('image', image) +
          '<meta name="twitter:card" content="summary_large_image">', { html: true });
      } })
      .transform(new Response(page.body, { status: 200, headers }));
  } catch (err) {
    console.error('product head:', err.message);
    return page; /* never block the product page over SEO tags */
  }
}
