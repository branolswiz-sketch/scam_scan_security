// NOTE: Do NOT commit your SUPABASE_KEY to the repo. Load it from an environment-safe source.
// Example approaches: (1) server endpoint that returns a short-lived token, (2) build-time injected anon key, (3) proxy server for writes.
// TODO: Rotate the key immediately if this key was committed.

const SUPABASE_URL = 'https://jpemmyjjujdgelmfztri.supabase.co';
// Place a placeholder here. Do NOT commit an actual key.
const SUPABASE_KEY = window.__SUPABASE_ANON_KEY__ || ''; // set this at runtime via safe method

if (!SUPABASE_KEY) {
  console.warn('Supabase anon key not provided. Client will not function until the key is loaded securely.');
}

// Initialize Supabase client once
const supabase = window.supabaseClient || (window.supabaseClient = window.supabase?.createClient?.(SUPABASE_URL, SUPABASE_KEY));

let currentOpportunityId = null;

// Utility: sanitize basic input length and characters
function sanitizeQuery(q, maxLen = 200) {
  if (!q) return '';
  q = q.trim().slice(0, maxLen);
  // optionally strip control characters
  return q.replace(/[\u0000-\u001F\u007F]/g, '');
}

// Safe text insertion (prevents XSS)
function setText(el, text) {
  if (!el) return;
  el.textContent = text ?? '';
}

// Show simple loading state
function setLoading(isLoading) {
  const btn = document.querySelector('button[onclick="searchOpportunity()"]');
  if (!btn) return;
  btn.disabled = isLoading;
  btn.textContent = isLoading ? 'Searching...' : 'Search';
}

// Search function (single, safe implementation)
async function searchOpportunity() {
  const rawQuery = document.getElementById('searchInput')?.value ?? '';
  const query = sanitizeQuery(rawQuery, 150);
  if (!query) return;

  if (!supabase) {
    alert('Supabase client not initialized. Check configuration.');
    return;
  }

  setLoading(true);

  // Use parameterized filters rather than injecting user input into raw .or strings
  // Search title first, then fallback to URL if not found
  try {
    // First try title
    let { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .ilike('title', `%${query}%`)
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    // If not found by title, try URL
    if (!data) {
      const r = await supabase
        .from('opportunities')
        .select('*')
        .ilike('url', `%${query}%`)
        .limit(1)
        .maybeSingle();
      data = r.data;
      if (r.error) throw r.error;
    }

    if (!data) {
      alert('No matching opportunity found in database.');
      document.getElementById('resultsSection')?.classList.add('hidden');
      setLoading(false);
      return;
    }

    currentOpportunityId = data.id;

    setText(document.getElementById('oppTitle'), data.title || '—');
    const oppUrlEl = document.getElementById('oppUrl');
    setText(oppUrlEl, data.url || '—');
    if (data.url) oppUrlEl.href = data.url;
    setText(document.getElementById('oppDescription'), data.description || 'No description.');
    setText(document.getElementById('oppScore'), String(data.risk_score ?? 0));

    const badge = document.getElementById('riskBadge');
    if (badge) {
      // Reset classes (tailwind utility classes)
      badge.className = "text-center px-4 py-2 rounded-lg font-bold text-lg";
      if ((data.risk_score ?? 0) >= 60) {
        badge.classList.add('bg-red-600', 'text-white');
      } else if ((data.risk_score ?? 0) >= 30) {
        badge.classList.add('bg-yellow-600', 'text-white');
      } else {
        badge.classList.add('bg-emerald-600', 'text-white');
      }
    }

    document.getElementById('resultsSection')?.classList.remove('hidden');
    await loadReviews(currentOpportunityId);
  } catch (err) {
    console.error('Search error', err);
    alert('Error searching opportunities: ' + (err.message || err));
  } finally {
    setLoading(false);
  }
}

// Load reviews (safe text insertion)
async function loadReviews(oppId) {
  if (!supabase) return;
  try {
    const { data: reviews, error } = await supabase
      .from('reviews')
      .select('rating, payment_received, comment, created_at')
      .eq('opportunity_id', oppId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;

    const list = document.getElementById('reviewsList');
    if (!list) return;
    list.innerHTML = '';

    if (!reviews || reviews.length === 0) {
      list.innerHTML = '<p class="text-gray-500 italic">No reviews yet.</p>';
      return;
    }

    reviews.forEach(r => {
      const item = document.createElement('div');
      item.className = "bg-gray-900 p-3 rounded border border-gray-700 text-sm";

      // Use textContent for user text
      const top = document.createElement('div');
      top.className = 'flex justify-between font-bold';
      const ratingSpan = document.createElement('span');
      ratingSpan.textContent = `⭐ ${r.rating} / 5`;
      const paidSpan = document.createElement('span');
      paidSpan.textContent = r.payment_received ? '✔ Paid' : '✖ Unpaid / Scam';
      paidSpan.className = r.payment_received ? 'text-emerald-400' : 'text-red-400';
      top.appendChild(ratingSpan);
      top.appendChild(paidSpan);

      const commentP = document.createElement('p');
      commentP.className = 'text-gray-300 mt-1';
      commentP.textContent = r.comment || '';

      item.appendChild(top);
      item.appendChild(commentP);

      list.appendChild(item);
    });
  } catch (err) {
    console.error('Failed to load reviews', err);
  }
}

// Submit review (client-safety checks)
// IMPORTANT: Ideally route this through a server endpoint that validates and enforces RLS/policies.
async function submitReview() {
  if (!currentOpportunityId) {
    alert('Please search and select an opportunity first.');
    return;
  }
  if (!supabase) {
    alert('Supabase not initialized.');
    return;
  }

  const rating = parseInt(document.getElementById('reviewRating')?.value || '5', 10);
  const paymentReceived = (document.getElementById('reviewPayment')?.value === 'true');
  const rawComment = document.getElementById('reviewComment')?.value ?? '';
  const comment = sanitizeQuery(rawComment, 1000);

  // Basic client-side validation to reduce spam
  if (rating < 1 || rating > 5) {
    alert('Invalid rating.');
    return;
  }
  if (comment.length > 1000) {
    alert('Comment too long.');
    return;
  }

  try {
    // Insert review
    const { error } = await supabase.from('reviews').insert([
      {
        opportunity_id: currentOpportunityId,
        rating,
        payment_received: paymentReceived,
        comment
      }
    ]);

    if (error) throw error;

    // Notify user
    alert('Review submitted! Risk score should be recalculated on the server.');
    document.getElementById('reviewComment').value = '';
    // Reload reviews and opportunity (the risk_score should be updated server-side)
    await loadReviews(currentOpportunityId);
    // Optionally re-fetch opportunity to show new risk_score (if server updates it)
    await searchOpportunity();
  } catch (err) {
    console.error('Error submitting review', err);
    alert('Error submitting review: ' + (err.message || err));
  }
}

// Expose functions to HTML inline onclick handlers if still used
window.searchOpportunity = searchOpportunity;
window.submitReview = submitReview;
