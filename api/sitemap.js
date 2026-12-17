// /api/sitemap.js
// Served at /sitemap.xml (see vercel.json). Builds the list of public pages for Google.
// Product pages come straight from the database, so a new product shows up here by itself.
// Only products that the shop actually shows (same rule as api/product.js) are listed.
// Private pages (admin, partner portal, account, checkout) are never listed.

const SB_URL = process.env.SUPABASE_URL || 'https://cdczxunygdmswgdzkbed.supabase.co';
const SB_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNkY3p4dW55Z2Rtc3dnZHprYmVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxOTg5NjksImV4cCI6MjEwMjc3NDk2OX0.IrC05NPev5Zp6uV0DMe0gZI3boQsqXuTYSTVdyn8oWg';
const SITE = (process.env.SITE_URL || 'https://www.mikecharlieco.com').replace(/\/$/, '');

const STATIC_PAGES = [
  { path: '/', priority: '1.0' },
  { path: '/partner-program', priority: '0.8' },
  { path: '/hello', priority: '0.5' },
  { path: '/preloved', priority: '0.5' },
  { path: '/privacy', priority: '0.2' }
];

async function sb(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } });
  if (!r.ok) throw new Error('Supabase ' + r.status);
  return r.json();
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default async function handler(req, res) {
  let products = [];
  try {
    const skus = await sb('skus?is_sellable=eq.true&is_active=eq.true&web_status=neq.hidden&select=product_name&limit=5000');
    const shown = new Set(skus.map(s => s.product_name));
    const listings = await sb('product_listings?slug=not.is.null&select=slug,title,updated_at&limit=1000');
    products = listings.filter(l => l.slug && shown.has(l.title));
  } catch (e) { /* still send the main pages if the database is unreachable */ }

  const urls = STATIC_PAGES.map(p => `  <url><loc>${esc(SITE + p.path)}</loc><priority>${p.priority}</priority></url>`);
  products.forEach(l => {
    const d = l.updated_at ? new Date(l.updated_at) : null;
    const last = d && !isNaN(d) ? `<lastmod>${d.toISOString().slice(0, 10)}</lastmod>` : '';
    urls.push(`  <url><loc>${esc(SITE + '/' + l.slug)}</loc>${last}<priority>0.7</priority></url>`);
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
}
