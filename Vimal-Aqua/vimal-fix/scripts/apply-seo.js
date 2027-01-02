#!/usr/bin/env node
/* Re-runnable SEO step: page <head> tags, breadcrumbs, lazy images and sitemap.xml.
   Run from the repo root after adding pages or products:  node scripts/apply-seo.js */
const fs = require('fs');
const SITE = 'https://www.vimal27.in';
const BRAND = 'Vimal Pets & Toys';
const OG = SITE + '/images/og-share.jpg';

/* file: [title, description, h1?]  (null keeps what the page has) */
const PAGES = {
  'index.html': ['Vimal Pets & Toys | Pet Shop, Aquarium & Pet Supplies', 'Explore pet supplies, aquarium products, pet food, accessories, toys and grooming essentials at Vimal Pets & Toys. Discover products made for happy pets.'],
  'pets.html': ['Pet Shop Online in Coimbatore | Vimal Pets & Toys', 'Shop by pet at our Coimbatore online pet shop: dogs, cats, birds, fish and small pets, with food and accessories to match.'],
  'foods.html': ['Dog Food, Cat Food & Fish Food Online | Vimal Pets & Toys', 'Pet food for dogs, cats, fish, birds, small pets and reptiles. See prices and order from Vimal Pets & Toys.', 'Dog Food, Cat Food &amp; Pet Food'],
  'accessories.html': ['Aquarium Accessories: Filters, Pumps & Lights | Vimal Pets', 'Aquarium filters, air pumps, LED lights, heaters, gravel, nets and water conditioner from Vimal Pets & Toys, Coimbatore.'],
  'aquariums.html': ['Aquariums & Fish Tanks in Coimbatore | Vimal Pets & Toys', 'Aquarium shop in Coimbatore: 2, 3 and 4 feet tanks, custom and wall-mounted aquariums, fish bowls and LED tanks.', 'Aquariums &amp; Fish Tanks'],
  'toys.html': ['Toys for Kids & Pets: Shop Toys Online | Vimal Pets & Toys', 'Explore toys at Vimal Pets & Toys: vehicles, learning toys, soft toys, building sets, games and pet toys.'],
  'plants.html': ['Aquarium Plants: Anubias, Java Fern & Java Moss | Vimal Pets', 'Live aquarium plants including Anubias, Java Fern, Amazon Sword, Hornwort, Cryptocoryne and Java Moss.', '🌿 Aquarium Plants'],
  'dogs.html': ['Dogs & Puppies in Coimbatore: Breeds & Prices | Vimal Pets', 'View dog breeds and prices, including Labrador, German Shepherd, Beagle, Rajapalayam and Kombai, at Vimal Pets & Toys.'],
  'cats.html': ['Cats & Kittens in Coimbatore: Breeds & Prices | Vimal Pets', 'View cat breeds and prices, including Persian, Siamese, Maine Coon and Bengal, at Vimal Pets & Toys.'],
  'fish.html': ['Aquarium Fish in Coimbatore: Live Fish & Prices | Vimal Pets', 'Browse live aquarium fish with prices, from tetras and guppies to cichlids, goldfish and arowana.'],
  'birds.html': ['Pet Birds: Parrots, Conures & Cockatiels | Vimal Pets & Toys', 'Browse pet birds including parrots, conures, caiques, cockatiels and finches at Vimal Pets & Toys.'],
  'small-pets.html': ['Small Pets: Rabbits, Hamsters & More | Vimal Pets & Toys', 'Browse small pets and their prices at Vimal Pets & Toys, Coimbatore.'],
  'adopt-pets.html': ['Adopt a Pet in Coimbatore | Vimal Pets & Toys', 'Pets available for adoption from Vimal Pets & Toys in Coimbatore. No adoption fee; you pay only the delivery charge.'],
  'used-items.html': ['Buy & Sell Used Pets, Accessories & Toys | Vimal', 'Buy used pets, accessories and toys, or sell yours, through Vimal Pets & Toys in Coimbatore. Enquire on WhatsApp.'],
  'marketplace.html': ['Pet Marketplace | Vimal Pets & Toys', 'Browse the Vimal Pets & Toys marketplace for listings from the store and its partners.'],
  'new-arrivals.html': ['New Arrivals: Latest Pets & Supplies | Vimal Pets & Toys', 'See the latest pets, aquarium products and accessories added at Vimal Pets & Toys.'],
  'new.html': ['New Pet Toys & Accessories | Vimal Pets & Toys', 'New pet toys and accessories at Vimal Pets & Toys.'],
  'offers.html': [null, 'Current festive offers and deals on pets, supplies and toys at Vimal Pets & Toys.'],
  'about.html': [null, null],
  'contact.html': ['Contact Our Coimbatore Pet Shop | Vimal Pets & Toys', 'Contact Vimal Pets & Toys in Coimbatore, Tamil Nadu, by phone, WhatsApp or email about pets, aquariums and supplies.'],
  'faq.html': [null, 'Answers to common questions about orders, delivery, pets and policies at Vimal Pets & Toys.'],
  'care-guide.html': ['Pet Care Guides: Dogs, Cats, Fish & Birds | Vimal Pets', 'Practical pet care guides covering puppies, kittens, fish tanks, birds, rabbits, hamsters, reptiles and feeding.'],
  'guide-aquarium-cycling.html': [null, 'How to cycle a new aquarium so it is safe before you add fish.'],
  'guide-fish-tank-maintenance.html': [null, 'How to maintain a fish tank: water changes, filter care and routine checks.'],
  'guide-bird-care.html': [null, 'Pet bird care basics: housing, feeding and daily attention.'],
  'guide-hamster-care.html': [null, 'Hamster care basics: cage setup, food, bedding and handling.'],
  'guide-kitten-care.html': [null, 'Kitten care basics for new owners: feeding, litter and settling in.'],
  'guide-puppy-care.html': [null, 'Puppy care basics for new owners: feeding, training and health.'],
  'guide-rabbit-care.html': [null, 'Rabbit care basics: diet, housing and handling.'],
  'guide-reptile-care.html': ['Reptile Care Guide: Heat, Light & Diet | Vimal Pets & Toys', 'Reptile care basics: temperature gradient, UVB lighting, diet and safe handling.'],
  'guide-pet-feeding.html': [null, 'General pet feeding guidance: portions, schedules and foods to avoid.'],
  'careers.html': [null, 'Career opportunities at Vimal Pets & Toys.'],
  'privacy-policy.html': [null, 'How Vimal Pets & Toys collects, uses and protects your information.'],
  'terms-conditions.html': [null, 'Terms and conditions for using and ordering from Vimal Pets & Toys.'],
  'shipping-policy.html': [null, 'Delivery areas, timelines and shipping terms at Vimal Pets & Toys.'],
  'cancellation-policy.html': [null, 'How and when orders can be cancelled at Vimal Pets & Toys.'],
  'return-refund-policy.html': [null, 'Return and refund rules for orders from Vimal Pets & Toys.'],
  'pet-purchase-policy.html': [null, 'Conditions for buying a live pet from Vimal Pets & Toys.'],
  'seller-terms.html': [null, 'Terms for suppliers and partner sellers of Vimal Pets & Toys.'],
  'seller-signup.html': [null, 'Apply to become a partner seller with Vimal Pets & Toys.'],
  'subscription.html': [null, 'Seller plans for partners of Vimal Pets & Toys.'],
  'cart.html': ['Your Cart | Vimal Pets & Toys', 'Review the items in your cart.'],
};
/* private or transactional: kept out of search results */
const NOINDEX = /^(admin-.*|bill|cart|checkout|order-checkout|success|my-orders|login|signup|seller-login|seller-dashboard|wishlist|search-results|treasure-gifts|art)\.html$/;

const url = f => SITE + (f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, ''));
const attr = s => s.replace(/&(?!amp;|lt;|gt;|quot;|#)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const plain = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ld = (id, o) => `<script type="application/ld+json" id="${id}">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

const sitemap = [];
const seen = {};
for (const file of fs.readdirSync('.').filter(f => f.endsWith('.html') && f !== '404.html' && !/^google[0-9a-f]+\.html$/.test(f)).sort()) {
  let s = fs.readFileSync(file, 'utf8');
  const before = s;
  const [t, d, h1] = PAGES[file] || [];
  const hidden = NOINDEX.test(file);
  const title = t || plain((s.match(/<title>([\s\S]*?)<\/title>/i) || [, BRAND])[1]);
  let desc = d || (s.match(/<meta\s+name=["']description["']\s+content="([^"]*)"/i) || [])[1];
  if (!d && (!desc || /explore quality pets, pet products/.test(desc))) {
    /* templated description: rebuild from the page's own heading and intro line */
    const m = s.match(/<h1[^>]*>([\s\S]*?)<\/h1>\s*(?:<p[^>]*>([\s\S]*?)<\/p>)?/i);
    desc = m ? `${plain(m[1])} at ${BRAND}. ${m[2] ? plain(m[2]) : ''}`.trim() : title;
  }
  desc = plain(desc || title);
  if (/toys-pages\.css/.test(s) && !PAGES[file] && desc.length < 90 && !/enquire online/.test(desc)) desc = `${desc.replace(/\.?$/, '.')} See options and prices, and enquire online.`;

  if (file === 'product.html') {          /* per-product tags are set by js/seo-product.js */
    s = s.replace(/\s*<link id="dynamicCanonical"[^>]*>/i, '');
  } else {
    s = s.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${attr(title)}</title>`);
    s = s.replace(/[ \t]*<meta\s+name=["'](?:description|keywords|robots)["'][\s\S]*?>\r?\n?/gi, '');
    s = s.replace(/[ \t]*<meta\s+(?:property=["']og:|name=["']twitter:)[\s\S]*?>\r?\n?/gi, '');
    s = s.replace(/[ \t]*<link\s+rel=["']canonical["'][^>]*>\r?\n?/gi, '');
    s = s.replace(/[ \t]*<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>\r?\n?/gi, '');
    const tags = [`<meta name="description" content="${attr(desc)}">`,
      `<meta name="robots" content="${hidden ? 'noindex, follow' : 'index, follow'}">`];
    if (!hidden) {
      tags.push(`<link rel="canonical" href="${url(file)}">`,
        `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="${attr(BRAND)}">`,
        `<meta property="og:title" content="${attr(title)}">`, `<meta property="og:description" content="${attr(desc)}">`,
        `<meta property="og:url" content="${url(file)}">`, `<meta property="og:image" content="${OG}">`,
        `<meta name="twitter:card" content="summary_large_image">`);
      if (file === 'index.html') {
        tags.push(ld('ld-org', { '@context': 'https://schema.org', '@type': 'Organization', name: BRAND, url: SITE + '/',
          logo: SITE + '/images/vimallogo.png', email: 'vimal@vimal27.in', telephone: '+917845452727',
          address: { '@type': 'PostalAddress', addressLocality: 'Coimbatore', addressRegion: 'Tamil Nadu', addressCountry: 'IN' },
          sameAs: ['https://www.instagram.com/vimalm27_official/', 'https://www.youtube.com/@VimalM27'] }));
      } else {
        const name = title.split(/ \||:| - /)[0].replace(/^Vimal Pets & Toys$/, plain((s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [, title])[1]));
        const crumbs = [['Home', SITE + '/']];
        if (file.startsWith('guide-')) crumbs.push(['Pet Care Guides', url('care-guide.html')]);
        crumbs.push([name, url(file)]);
        tags.push(ld('ld-breadcrumb', { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: u })) }));
      }
    }
    s = s.replace(/<\/title>/i, () => '</title>\n    ' + tags.join('\n    '));
    if (h1) s = s.replace(/(<h1[^>]*>)[\s\S]*?(<\/h1>)/i, (m, a, b) => a + h1 + b);
  }

  /* lazy-load images below the first screen (skip logos and the first four content images) */
  let n = 0;
  s = s.replace(/<img\b[^>]*>/gi, tag => {
    if (/logo|hero|popupImage|loading=/i.test(tag)) return tag;
    return ++n > 4 ? tag.replace(/^<img/i, '<img loading="lazy" decoding="async"') : tag;
  });

  if (s !== before) fs.writeFileSync(file, s);
  if (!hidden && file !== 'product.html') {
    (seen[desc] = seen[desc] || []).push(file);
    /* templated sample-toy pages stay crawlable but are not promoted until they hold real products */
    if (!/class="tp-title"|toys-pages\.css/.test(s) || PAGES[file]) sitemap.push(url(file));
  }
}

global.window = {};
require('../js/products-data.js');
for (const p of window.VPW_PRODUCTS) sitemap.push(`${SITE}/product?id=${encodeURIComponent(p.slug)}`);
fs.writeFileSync('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemap.map(u => `  <url><loc>${u}</loc></url>`).join('\n') + '\n</urlset>\n');
console.log('sitemap urls:', sitemap.length, '| duplicate descriptions:', Object.values(seen).filter(a => a.length > 1));
