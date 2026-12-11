// Google reviews for the home page, through the Places API (New), Place Details.
// Settings: GOOGLE_PLACES_API_KEY (secret) and GOOGLE_PLACE_ID. Without both, the home page shows only the
// "Leave a review" button. The key never reaches the browser.
//
// Google's terms: show the reviews as returned, with Google attribution and each reviewer's name (and
// link). Review content is never saved in the database; it is only kept in Cloudflare's edge cache for
// GOOGLE_REVIEWS_CACHE_MINUTES (default 60) so every page view doesn't cost an API call.
const FIELDS = 'rating,userRatingCount,reviews,googleMapsUri';
const MAX_TEXT = 600;
const httpsOnly = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

export const reviewsConfigured = (cfg) => Boolean(cfg.apiKey && cfg.placeId);

// Google's answer, reduced to what the page shows.
export function shapeReviews(place, cfg) {
  const reviews = (place.reviews || []).slice(0, 5).map((r) => {
    const text = String(r.text?.text || r.originalText?.text || '').trim();
    return {
      author: r.authorAttribution?.displayName || 'A Google user',
      author_url: httpsOnly(r.authorAttribution?.uri),
      photo: httpsOnly(r.authorAttribution?.photoUri),
      rating: Number(r.rating) || 0,
      text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).trimEnd()}…` : text,
      when: r.relativePublishTimeDescription || '',
      review_url: httpsOnly(r.googleMapsUri),
    };
  });
  return {
    enabled: true,
    rating: typeof place.rating === 'number' ? place.rating : null,
    count: Number(place.userRatingCount) || 0,
    maps_url: httpsOnly(place.googleMapsUri),
    review_url: cfg.reviewUrl,
    reviews,
  };
}

async function fromGoogle(cfg) {
  const res = await globalThis.fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(cfg.placeId)}?languageCode=en`, {
    headers: { 'X-Goog-Api-Key': cfg.apiKey, 'X-Goog-FieldMask': FIELDS },
  });
  if (!res.ok) throw new Error(`Places API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return shapeReviews(await res.json(), cfg);
}

export async function googleReviews(ctx) {
  const cfg = ctx.config.googleReviews;
  if (!reviewsConfigured(cfg)) return { enabled: false, review_url: cfg.reviewUrl };
  const cache = globalThis.caches?.default;
  const key = new Request(`https://reviews.cache/${encodeURIComponent(cfg.placeId)}`);
  if (cache && cfg.cacheMinutes > 0) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit.json();
  }
  let data;
  try {
    data = await fromGoogle(cfg);
  } catch (err) {
    console.error('google reviews', err.message);
    return { enabled: false, review_url: cfg.reviewUrl };
  }
  if (cache && cfg.cacheMinutes > 0) {
    const stored = new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${cfg.cacheMinutes * 60}` } });
    ctx.waitUntil(cache.put(key, stored).catch(() => {}));
  }
  return data;
}
