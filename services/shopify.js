/**
 * Shopify integration service:
 * - Storefront GraphQL API for live product catalog (cached 10 minutes)
 * - Keyword filter returning top 30 relevant products for the LLM
 * - Admin REST/GraphQL API for verified order status lookup
 */

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let catalogCache = {
  fetchedAt: 0,
  products: []
};

const STOREFRONT_QUERY = `
  query GetCatalog($first: Int!) {
    products(first: $first) {
      edges {
        node {
          title
          handle
          availableForSale
          productType
          tags
          description
          priceRange {
            minVariantPrice {
              amount
              currencyCode
            }
          }
          images(first: 1) {
            edges {
              node {
                url
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * Fetch products from Shopify Storefront API with 10-minute in-memory cache.
 * Never throws: returns cached or empty list if Shopify is unreachable.
 */
export async function fetchStorefrontCatalog() {
  const now = Date.now();
  if (catalogCache.products.length > 0 && now - catalogCache.fetchedAt < CACHE_TTL_MS) {
    return catalogCache.products;
  }

  const domain = (process.env.SHOPIFY_STORE_DOMAIN || '').trim();
  const token = (process.env.SHOPIFY_STOREFRONT_TOKEN || '').trim();
  if (!domain || !token) {
    return catalogCache.products;
  }

  try {
    const res = await fetch(`https://${domain}/api/2025-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Storefront-Access-Token': token
      },
      body: JSON.stringify({
        query: STOREFRONT_QUERY,
        variables: { first: 100 }
      })
    });

    if (!res.ok) {
      return catalogCache.products;
    }

    const json = await res.json();
    const edges = json?.data?.products?.edges || [];
    const products = edges.map(({ node }) => {
      const priceObj = node.priceRange?.minVariantPrice;
      const priceText = priceObj ? `${priceObj.currencyCode} ${Math.round(Number(priceObj.amount || 0))}` : 'Price on page';
      const desc = String(node.description || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      const imageUrl = node.images?.edges?.[0]?.node?.url || '';

      return {
        title: node.title || '',
        handle: node.handle || '',
        url: `https://${domain}/products/${node.handle}`,
        price: priceText,
        available: Boolean(node.availableForSale),
        productType: node.productType || '',
        tags: Array.isArray(node.tags) ? node.tags : [],
        description: desc,
        imageUrl
      };
    });

    catalogCache = { fetchedAt: now, products };
    return products;
  } catch {
    return catalogCache.products;
  }
}

/**
 * Filter catalog down to the 30 most relevant products using simple keyword matching.
 */
export async function buildCatalogPromptText(latestUserQuery = '') {
  const allProducts = await fetchStorefrontCatalog();
  if (!allProducts.length) {
    return 'Catalog is currently unavailable. Do not invent products; offer human handoff if needed.';
  }

  const tokens = String(latestUserQuery || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  let selected = allProducts;
  if (allProducts.length > 30 && tokens.length > 0) {
    const scored = allProducts.map((p) => {
      const haystack = `${p.title} ${p.productType} ${p.tags.join(' ')} ${p.description}`.toLowerCase();
      let score = p.available ? 1 : 0;
      for (const word of tokens) {
        if (haystack.includes(word)) score += 3;
      }
      return { product: p, score };
    });
    scored.sort((a, b) => b.score - a.score);
    selected = scored.slice(0, 30).map((item) => item.product);
  } else if (allProducts.length > 30) {
    selected = allProducts.slice(0, 30);
  }

  return selected
    .map((p) => {
      const tagStr = p.tags.length ? p.tags.join(', ') : 'none';
      const stockStr = p.available ? 'In stock' : 'Out of stock';
      return `- ${p.title} | ${p.price} | ${stockStr} | Type: ${p.productType || 'General'} | Tags: ${tagStr} | Info: ${p.description} | URL: ${p.url}`;
    })
    .join('\n');
}

/**
 * Verified order status lookup using Shopify Admin API (read_orders scope).
 * Only returns status/tracking if email matches the order email.
 * Never returns address, phone, or whether an unmatched order exists.
 */
export async function lookupVerifiedOrderStatus(orderNumber, email) {
  const domain = (process.env.SHOPIFY_STORE_DOMAIN || '').trim();
  const adminToken = (process.env.SHOPIFY_ADMIN_TOKEN || '').trim();

  if (!domain || !adminToken) {
    return { ok: false, matched: false, message: 'Order lookup is not configured right now. Please use Talk to a human.' };
  }

  const cleanOrder = String(orderNumber || '').trim().replace(/^#/, '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanOrder || !cleanEmail) {
    return { ok: true, matched: false, message: 'Order details did not match.' };
  }

  try {
    const url = `https://${domain}/admin/api/2025-01/orders.json?name=${encodeURIComponent('#' + cleanOrder)}&status=any&fields=name,email,financial_status,fulfillment_status,fulfillments`;
    const res = await fetch(url, {
      headers: {
        'X-Shopify-Access-Token': adminToken,
        'Content-Type': 'application/json'
      }
    });

    if (!res.ok) {
      return { ok: false, matched: false, message: 'Unable to check your order right now. Please try again in a moment.' };
    }

    const data = await res.json();
    const order = Array.isArray(data?.orders) ? data.orders[0] : null;
    if (!order || String(order.email || '').trim().toLowerCase() !== cleanEmail) {
      return { ok: true, matched: false, message: 'Order details did not match.' };
    }

    const firstFulfillment = Array.isArray(order.fulfillments) ? order.fulfillments[0] : null;
    const trackingUrl = firstFulfillment?.tracking_url || (Array.isArray(firstFulfillment?.tracking_urls) ? firstFulfillment.tracking_urls[0] : '') || '';

    return {
      ok: true,
      matched: true,
      orderName: order.name,
      paymentStatus: order.financial_status || 'pending',
      fulfillmentStatus: order.fulfillment_status || 'unfulfilled',
      trackingUrl: trackingUrl || null,
      expectedDelivery: order.fulfillment_status === 'fulfilled'
        ? '2-5 business days (metro) / 4-7 business days (other areas)'
        : 'Dispatched within 24-48 hours'
    };
  } catch {
    return { ok: false, matched: false, message: 'Order check karva ma problem aavyo. Thodi var pachhi try karo.' };
  }
}
