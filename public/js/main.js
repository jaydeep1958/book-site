// ---------- Nav toggle ----------
document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector(".main-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => nav.classList.toggle("open"));
  }
});

// ---------- Helpers ----------
function bookCoverStyle(book) {
  if (book.coverImage) {
    return `background-image: url('${book.coverImage}'); background-size: cover; background-position: center;`;
  }
  const color = book.cover || "#4B4536";
  return `background: linear-gradient(155deg, ${color}, ${shade(color, -18)});`;
}

function shade(hex, percent) {
  const num = parseInt(hex.replace("#", ""), 16);
  let r = (num >> 16) + percent;
  let g = ((num >> 8) & 0x00ff) + percent;
  let b = (num & 0x0000ff) + percent;
  r = Math.max(Math.min(255, r), 0);
  g = Math.max(Math.min(255, g), 0);
  b = Math.max(Math.min(255, b), 0);
  return "#" + (g | (r << 8) | (b << 16)).toString(16).padStart(6, "0");
}

function bookCardHTML(book, from) {
  const href = from ? `/book/${book.id}?from=${from}` : `/book/${book.id}`;
  return `
    <a class="book-card" href="${href}">
      <div class="book-cover" style="${bookCoverStyle(book)}">
        <span class="genre-tag">${book.genre}</span>
      </div>
      <div class="book-card-body">
        <h3>${book.title}</h3>
        <p class="blurb">${book.blurb}</p>
        <p class="price">${book.priceLabel}</p>
        <span class="card-link">Read more &rarr;</span>
      </div>
    </a>
  `;
}

// ============ Auth state ============
let currentUser = null; // { id, username, name, mobile, email, languagePreference, isAdmin } | null

async function fetchAuthState() {
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    currentUser = data.user || null;
  } catch (e) {
    currentUser = null;
  }
  return currentUser;
}

// Books/E-Books lists default their language filter to the logged-in reader's profile language
// preference, but only until they explicitly pick a different one — after that, their own
// choice (remembered per list page) always wins over the profile default.
function getDefaultLanguageFilter() {
  return (currentUser && currentUser.languagePreference) || "";
}

function renderAuthNav() {
  const slot = document.querySelector("[data-auth-slot]");
  if (!slot) return;
  if (currentUser) {
    slot.innerHTML = `
      <a href="/orders" class="link-btn" style="text-decoration:none;">My orders</a>
      <a href="/profile" class="link-btn" style="text-decoration:none;">My profile</a>
      ${currentUser.isAdmin ? `<a href="/admin" class="link-btn" style="text-decoration:none;">Admin</a>` : ""}
      <span class="auth-pill"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:5px; vertical-align:-2px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>${currentUser.name}</span>
      <button type="button" class="link-btn" data-logout>Log out</button>
    `;
    const logoutBtn = slot.querySelector("[data-logout]");
    logoutBtn.addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST" });
      window.location.href = "/";
    });
  } else {
    const redirect = encodeURIComponent(window.location.pathname + window.location.search + window.location.hash);
    slot.innerHTML = `
      <a href="/signup" class="link-btn" style="text-decoration:none;">Sign up</a>
      <a href="/login?redirect=${redirect}" class="btn btn-outline" style="padding: 8px 16px; font-size: 0.82rem;">Log in</a>
    `;
  }
}

// ============ Home page: featured shelf + grid ============
// ============ Home page carousel ============
async function initHomeCarousel() {
  const section = document.querySelector("[data-carousel-section]");
  const root = document.querySelector("[data-carousel]");
  if (!section || !root) return;

  let slides = [];
  try {
    const res = await fetch("/api/carousel");
    slides = await res.json();
  } catch (e) {
    return; // fail quietly — the carousel is decorative, not critical
  }
  if (!slides.length) return;

  section.style.display = "";

  let index = 0;
  let timer = null;

  function slideInner(slide) {
    return `
      <img src="${slide.imagePath}" alt="${slide.caption || ""}" loading="${slides.indexOf(slide) === 0 ? "eager" : "lazy"}" />
      ${slide.caption ? `<div class="carousel-caption"><h3>${slide.caption}</h3></div>` : ""}
    `;
  }

  root.innerHTML = `
    <div class="carousel-track" data-carousel-track>
      ${slides
        .map(slide => `
          <div class="carousel-slide">
            ${slide.linkUrl ? `<a class="carousel-slide-link" href="${slide.linkUrl}">${slideInner(slide)}</a>` : slideInner(slide)}
          </div>
        `)
        .join("")}
    </div>
    ${slides.length > 1 ? `
      <button type="button" class="carousel-nav prev" aria-label="Previous slide">&larr;</button>
      <button type="button" class="carousel-nav next" aria-label="Next slide">&rarr;</button>
      <div class="carousel-dots">
        ${slides.map((_, i) => `<button type="button" class="carousel-dot ${i === 0 ? "active" : ""}" data-dot="${i}" aria-label="Go to slide ${i + 1}"></button>`).join("")}
      </div>
    ` : ""}
  `;

  const track = root.querySelector("[data-carousel-track]");
  const dots = root.querySelectorAll("[data-dot]");

  function goTo(i) {
    index = (i + slides.length) % slides.length;
    track.style.transform = `translateX(-${index * 100}%)`;
    dots.forEach((d, di) => d.classList.toggle("active", di === index));
  }

  function startAutoplay() {
    if (slides.length < 2) return;
    clearInterval(timer);
    timer = setInterval(() => goTo(index + 1), 5000);
  }

  if (slides.length > 1) {
    root.querySelector(".prev").addEventListener("click", () => {
      goTo(index - 1);
      startAutoplay();
    });
    root.querySelector(".next").addEventListener("click", () => {
      goTo(index + 1);
      startAutoplay();
    });
    dots.forEach(dot => {
      dot.addEventListener("click", () => {
        goTo(Number(dot.dataset.dot));
        startAutoplay();
      });
    });
    root.addEventListener("mouseenter", () => clearInterval(timer));
    root.addEventListener("mouseleave", startAutoplay);
    startAutoplay();
  }
}

// ============ Home page testimonials (responded "Testimonials" contact messages) ============
async function initHomeTestimonials() {
  const section = document.querySelector("[data-testimonials-section]");
  const grid = document.querySelector("[data-testimonials-grid]");
  if (!section || !grid) return;

  let entries = [];
  try {
    const res = await fetch("/api/testimonials");
    entries = await res.json();
  } catch (e) {
    return; // fail quietly — decorative, not critical
  }
  if (!entries.length) return;

  section.style.display = "";
  grid.innerHTML = entries
    .map(
      entry => `
        <div class="testi-card">
          <p class="quote">"${entry.message}"</p>
          <p class="attr">— ${entry.name}</p>
        </div>
      `
    )
    .join("");
}

// ============ Divine Blessings (public list + detail) ============
function blessingCardHTML(entry) {
  const imgStyle = entry.image
    ? `background-image: url('${entry.image}'); background-size: cover; background-position: center;`
    : "";
  return `
    <a class="blessing-card" href="/divine-blessings/${entry.id}">
      <div class="blessing-card-image" style="${imgStyle}"></div>
      <div class="blessing-card-body">
        <h3>${entry.title}</h3>
        <p>${entry.details}</p>
        <span class="card-link">Read more &rarr;</span>
      </div>
    </a>
  `;
}

async function initDivineBlessingsPage() {
  const grid = document.querySelector("[data-blessings-grid]");
  if (!grid) return;

  try {
    const res = await fetch("/api/divine-blessings");
    const entries = await res.json();
    grid.innerHTML = entries.length
      ? entries.map(blessingCardHTML).join("")
      : `<p class="center-note">Nothing posted yet.</p>`;
  } catch (e) {
    grid.innerHTML = `<p class="center-note">Couldn't load this page right now.</p>`;
  }
}

async function initDivineBlessingDetailPage() {
  const root = document.querySelector("[data-blessing-detail-root]");
  if (!root) return;

  const id = window.location.pathname.split("/divine-blessings/")[1];
  try {
    const res = await fetch(`/api/divine-blessings/${id}`);
    if (!res.ok) throw new Error("not found");
    const entry = await res.json();
    document.title = `${entry.title} — Veer Gautam`;

    root.innerHTML = `
      <div class="wrap" style="max-width: 760px;">
        <span class="eyebrow">Divine Blessings</span>
        <h1>${entry.title}</h1>
        ${entry.image ? `<img src="${entry.image}" alt="${entry.title}" style="width:100%; border-radius: var(--radius); box-shadow: var(--shadow-book); margin: 1.4em 0;" />` : ""}
        <p style="color: var(--text-muted); font-size: 1.05rem; white-space: pre-line;">${entry.description || entry.details}</p>
        <p style="margin-top: 2em;"><a href="/divine-blessings" style="color: var(--wine); font-weight:600;">&larr; Back to all</a></p>
      </div>
    `;
  } catch (e) {
    root.innerHTML = `<div class="wrap"><p class="center-note">That entry doesn't exist. <a href="/divine-blessings" style="color: var(--wine); font-weight:600;">Back to all &rarr;</a></p></div>`;
  }
}

// ============ Events (public list + detail) ============
function formatDateRange(start, end) {
  const s = formatDate(start);
  const e = formatDate(end);
  return s === e ? s : `${s} – ${e}`;
}

function eventCardHTML(event) {
  const imgStyle = event.image ? `background-image: url('${event.image}');` : "";
  return `
    <a class="event-card" href="/events/${event.id}">
      <div class="event-card-image" style="${imgStyle}">
        <span class="type-tag">${event.type}</span>
      </div>
      <div class="event-card-body">
        <h3>${event.title}</h3>
        <p class="event-dates">${formatDateRange(event.startDate, event.endDate)}</p>
        <p class="excerpt">${event.description}</p>
        <span class="card-link">View details &rarr;</span>
      </div>
    </a>
  `;
}

async function initEventsPage() {
  const grid = document.querySelector("[data-events-grid]");
  const filterRow = document.querySelector("[data-event-filter-row]");
  if (!grid) return;

  let events = [];
  try {
    const res = await fetch("/api/events");
    events = await res.json();
  } catch (e) {
    grid.innerHTML = `<p class="center-note">Couldn't load events right now.</p>`;
    return;
  }

  const types = ["All", ...new Set(events.map(ev => ev.type))];
  if (filterRow) {
    filterRow.innerHTML = types
      .map((t, i) => `<button class="filter-chip ${i === 0 ? "active" : ""}" data-type="${t}">${t}</button>`)
      .join("");
    filterRow.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      filterRow.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      const type = chip.dataset.type;
      renderGrid(type === "All" ? events : events.filter(ev => ev.type === type));
    });
  }

  function renderGrid(list) {
    grid.innerHTML = list.length ? list.map(eventCardHTML).join("") : `<p class="center-note">No events in this category yet.</p>`;
  }

  renderGrid(events);
}

async function initEventDetailPage() {
  const root = document.querySelector("[data-event-detail-root]");
  if (!root) return;

  const id = window.location.pathname.split("/events/")[1];
  try {
    const res = await fetch(`/api/events/${id}`);
    if (!res.ok) throw new Error("not found");
    const event = await res.json();
    document.title = `${event.title} — Veer Gautam`;

    const imgStyle = event.image ? `background-image: url('${event.image}'); background-size: contain; background-repeat: no-repeat; background-position: center;` : "";

    root.innerHTML = `
      <div class="wrap">
        <span class="eyebrow">${event.type}</span>
        <h1>${event.title}</h1>
        <p style="font-family: 'IBM Plex Mono', monospace; color: var(--sage); margin: 0.4em 0 1.2em;">${formatDateRange(event.startDate, event.endDate)}</p>
        <div class="event-detail-hero" style="${imgStyle}"></div>
        <p style="max-width: 70ch; color: var(--text-muted); font-size: 1.02rem; white-space: pre-line;">${event.description}</p>

        ${event.imageSections.length ? `
          <h2 style="margin-top: 2em;">Images</h2>
          <div class="detail-gallery">
            ${event.imageSections.map(img => `
              <div class="gallery-card">
                <img src="${img.image}" alt="${img.title}" />
                <div class="gallery-card-body">
                  <h4>${img.title}</h4>
                  <p>${img.description}</p>
                </div>
              </div>
            `).join("")}
          </div>
        ` : ""}

        ${event.videoSections.length ? `
          <h2 style="margin-top: 2.4em;">Videos</h2>
          <div class="video-grid">
            ${event.videoSections.map(vid => `
              <div class="video-card">
                <div class="video-embed">
                  <iframe src="https://www.youtube.com/embed/${vid.youtubeId}" title="${vid.title}" allowfullscreen loading="lazy"></iframe>
                </div>
                <div class="video-card-body">
                  <h4>${vid.title}</h4>
                  <p>${vid.shortDescription}</p>
                </div>
              </div>
            `).join("")}
          </div>
        ` : ""}

        <p style="margin-top: 2.4em;"><a href="/events" style="color: var(--wine); font-weight:600;">&larr; Back to all events</a></p>
      </div>
    `;
  } catch (e) {
    root.innerHTML = `<div class="wrap"><p class="center-note">That event doesn't exist. <a href="/events" style="color: var(--wine); font-weight:600;">Back to all &rarr;</a></p></div>`;
  }
}

async function initHomeBooks() {
  const grid = document.querySelector("[data-featured-grid]");
  if (!grid) return;
  try {
    const res = await fetch("/api/books");
    const books = await res.json();
    grid.innerHTML = books.slice(0, 6).map(bookCardHTML).join("");
  } catch (e) {
    grid.innerHTML = `<p class="center-note">Couldn't load the catalog right now.</p>`;
  }
}

// ============ Books page: filterable grid ============
async function initBooksPage() {
  const grid = document.querySelector("[data-books-grid]");
  const filterRow = document.querySelector("[data-filter-row]");
  const searchInput = document.querySelector("[data-search-input]");
  const authorFilter = document.querySelector("[data-author-filter]");
  const yearFilter = document.querySelector("[data-year-filter]");
  const languageFilter = document.querySelector("[data-language-filter]");
  if (!grid) return;

  let allBooks = [];
  try {
    const res = await fetch("/api/books");
    allBooks = await res.json();
  } catch (e) {
    grid.innerHTML = `<p class="center-note">Couldn't load the catalog right now.</p>`;
    return;
  }

  const catalogMode = grid.dataset.catalogMode; // "physical" | "digital" | undefined (show everything)
  if (catalogMode === "physical") allBooks = allBooks.filter(b => b.hardCopyAvailable);
  else if (catalogMode === "digital") allBooks = allBooks.filter(b => bookHasDigital(b));
  // Tags each card's link with where it was clicked from, so the detail page can send the
  // reader back to the right list and (for e-books) hide the print-ordering section.
  const cardFromContext = catalogMode === "digital" ? "ebooks" : catalogMode === "physical" ? "books" : undefined;

  // Filters and scroll position are remembered per list page (books vs e-books), so coming back
  // from a book's detail page via the browser's Back button lands you where you left off instead
  // of a reset list at the top of the page.
  const storageKey = `catalogState:${window.location.pathname}`;
  let savedState = null;
  try {
    savedState = JSON.parse(sessionStorage.getItem(storageKey) || "null");
  } catch (e) { savedState = null; }

  const state = {
    genre: savedState?.genre || "All",
    search: savedState?.search || "",
    author: savedState?.author || "",
    year: savedState?.year || "",
    language: savedState?.language ?? getDefaultLanguageFilter(),
  };

  function persistState() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ ...state, scrollY: window.scrollY }));
    } catch (e) { /* sessionStorage unavailable — filters just won't persist */ }
  }
  let scrollSaveTimer = null;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(persistState, 150);
  }, { passive: true });

  function bookYear(book) {
    if (!book.publishingDate) return null;
    const d = new Date(book.publishingDate);
    return Number.isNaN(d.getFullYear()) ? null : d.getFullYear();
  }

  // Genre chips (existing behavior)
  const genres = ["All", ...new Set(allBooks.map(b => b.genre))];
  if (filterRow) {
    filterRow.innerHTML = genres
      .map((g) => `<button class="filter-chip ${g === state.genre ? "active" : ""}" data-genre="${g}">${g}</button>`)
      .join("");
    filterRow.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      filterRow.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      state.genre = chip.dataset.genre;
      applyFilters();
      persistState();
    });
  }

  // Author dropdown
  if (authorFilter) {
    const authors = [...new Set(allBooks.map(b => b.author).filter(Boolean))].sort();
    authorFilter.innerHTML = `<option value="">All authors</option>` + authors.map(a => `<option value="${a}" ${a === state.author ? "selected" : ""}>${a}</option>`).join("");
    authorFilter.addEventListener("change", () => {
      state.author = authorFilter.value;
      applyFilters();
      persistState();
    });
  }

  // Publishing year dropdown
  if (yearFilter) {
    const years = [...new Set(allBooks.map(bookYear).filter(Boolean))].sort((a, b) => b - a);
    yearFilter.innerHTML = `<option value="">All years</option>` + years.map(y => `<option value="${y}" ${String(y) === state.year ? "selected" : ""}>${y}</option>`).join("");
    yearFilter.addEventListener("change", () => {
      state.year = yearFilter.value;
      applyFilters();
      persistState();
    });
  }

  // Language dropdown — defaults to the logged-in user's profile language on a fresh visit
  // (see getDefaultLanguageFilter), but any explicit choice here always wins after that.
  if (languageFilter) {
    const languages = [...new Set(allBooks.flatMap(getBookLanguages).filter(Boolean))].sort();
    languageFilter.innerHTML = `<option value="">All languages</option>` + languages.map(l => `<option value="${l}" ${l === state.language ? "selected" : ""}>${l}</option>`).join("");
    if (state.language && !languages.includes(state.language)) state.language = "";
    languageFilter.value = state.language;
    languageFilter.addEventListener("change", () => {
      state.language = languageFilter.value;
      applyFilters();
      persistState();
    });
  }

  // Free-text search (title, author, description)
  if (searchInput) {
    searchInput.value = state.search;
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value.trim().toLowerCase();
      applyFilters();
      persistState();
    });
  }

  function applyFilters() {
    const filtered = allBooks.filter(book => {
      if (state.genre !== "All" && book.genre !== state.genre) return false;
      if (state.author && book.author !== state.author) return false;
      if (state.year && String(bookYear(book)) !== state.year) return false;
      if (state.language && !getBookLanguages(book).includes(state.language)) return false;
      if (state.search) {
        const haystack = [book.title, book.author, book.blurb, book.description].filter(Boolean).join(" ").toLowerCase();
        if (!haystack.includes(state.search)) return false;
      }
      return true;
    });
    renderGrid(filtered);
  }

  function renderGrid(books) {
    grid.innerHTML = books.length
      ? books.map(book => bookCardHTML(book, cardFromContext)).join("")
      : `<p class="center-note">No books match those filters.</p>`;
  }

  applyFilters();

  // Restore scroll position after the filtered grid has painted, so the reader lands back where
  // they were instead of at the top of a freshly loaded page.
  if (savedState && typeof savedState.scrollY === "number") {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.scrollTo(0, savedState.scrollY));
    });
  }
}

// ============ Book detail page ============
function bookHasDigital(book) {
  return Boolean(book.ebookFile || book.audioFile);
}

function getBookLanguages(book) {
  return book.language ? [book.language] : (book.languages || []);
}

function getBookFormats(book) {
  const isNewStyle = book.ebookFile !== undefined || book.audioFile !== undefined;
  if (isNewStyle) {
    const formats = ["Paperback"];
    if (book.ebookFile) formats.push("E-Book");
    if (book.audioFile) formats.push("Audiobook");
    return formats;
  }
  return book.format || [];
}

async function initBookDetail() {
  const root = document.querySelector("[data-book-detail]");
  if (!root) return;

  const id = window.location.pathname.split("/book/")[1].split("?")[0];
  const from = new URLSearchParams(window.location.search).get("from"); // "ebooks" | "books" | null

  const backEl = document.querySelector("[data-book-back]");
  if (backEl) {
    backEl.innerHTML = from === "ebooks"
      ? `<a href="/ebooks" style="color: var(--wine); font-weight: 600;">&larr; Back to E-Books</a>`
      : `<a href="/books" style="color: var(--wine); font-weight: 600;">&larr; Back to Books</a>`;
  }

  try {
    const res = await fetch(`/api/books/${id}`);
    if (!res.ok) throw new Error("not found");
    const book = await res.json();

    document.title = `${book.title} — Veer Gautam`;

    const metaBits = [];
    if (book.author) metaBits.push(`by ${book.author}`);
    if (book.publishingDate) metaBits.push(formatDate(book.publishingDate));
    if (book.pageCount) metaBits.push(`${book.pageCount} pages`);

    root.innerHTML = `
      <div class="detail-cover" style="${bookCoverStyle(book)}">
        <span>${book.genre}</span>
      </div>
      <div>
        <span class="eyebrow">${book.genre}</span>
        <h1>${book.title}</h1>
        ${metaBits.length ? `<p style="color: var(--text-muted); font-size: 0.92rem; margin: -0.4em 0 1em;">${metaBits.join(" · ")}</p>` : ""}
        <div class="meta-row">
          ${getBookLanguages(book).map(l => `<span class="meta-pill">${l}</span>`).join("")}
          ${getBookFormats(book).map(f => `<span class="meta-pill">${f}</span>`).join("")}
        </div>
        <p style="max-width: 62ch; color: var(--text-muted); font-size: 1.02rem;">${book.description}</p>
        <p style="font-family: 'IBM Plex Mono', monospace; color: var(--sage); margin: 1.4em 0;">${book.priceLabel}</p>

        ${book.ebookFile ? `
          <div class="digital-block">
            <h4>E-Book</h4>
            <div class="hero-ctas">
              <a href="${book.ebookFile}" target="_blank" rel="noopener" class="btn btn-outline">Read online</a>
              <a href="/api/books/${book.id}/download" download class="btn btn-outline">Download PDF</a>
            </div>
          </div>
        ` : ""}

        ${book.audioFile ? `
          <div class="digital-block">
            <h4>Audiobook</h4>
            <audio controls style="width: 100%; margin-bottom: 12px;" src="${book.audioFile}"></audio>
            <a href="${book.audioFile}" download class="btn btn-outline">Download audio</a>
          </div>
        ` : ""}
      </div>
    `;

    const orderButton = document.querySelector("[data-order-book-button]");
    if (orderButton) orderButton.dataset.bookId = book.id;

    // Ordering a printed copy is gated by the admin-controlled "hard copy available" flag —
    // and, separately, never shown at all when the reader arrived here from the E-Books list,
    // since that's a purely digital browsing context.
    const orderSection = document.querySelector("[data-order-section]");
    if (orderSection) orderSection.style.display = book.hardCopyAvailable && from !== "ebooks" ? "" : "none";

    if (book.setSize > 0) {
      await initBookSet(book);
    }

    initBookFeedback(book.id);
  } catch (e) {
    root.innerHTML = `<p class="center-note">That title doesn't seem to exist. <a href="/books" style="color: var(--wine); font-weight:600;">Browse all books &rarr;</a></p>`;
  }
}

// ============ Multi-book sets: volume list (download) + order picker (checkboxes) ============
async function initBookSet(book) {
  let items = [];
  try {
    const res = await fetch(`/api/books/${book.id}/set-items`);
    items = await res.json();
  } catch (e) {
    return; // quietly skip — the rest of the page still works
  }
  if (!items.length) return;

  const section = document.querySelector("[data-set-items-section]");
  const listEl = document.querySelector("[data-set-items-list]");
  const zipBtn = document.querySelector("[data-download-set-zip]");
  if (section && listEl) {
    section.style.display = "";
    const hasAnyEbook = items.some(i => i.ebookFile);
    listEl.innerHTML = items
      .map(
        item => `
          <div class="donation-card">
            <div>
              <strong>#${item.bookNo} — ${item.title}</strong>
            </div>
            ${item.ebookFile ? `<a href="/api/books/${book.id}/set-items/${item.id}/download" download class="btn btn-outline">Download</a>` : `<span style="color: var(--text-muted); font-size: 0.85rem;">Not available digitally</span>`}
          </div>
        `
      )
      .join("");
    if (zipBtn) zipBtn.style.display = hasAnyEbook ? "" : "none";
  }
  if (zipBtn) {
    zipBtn.addEventListener("click", () => {
      window.location.href = `/api/books/${book.id}/set-items/zip`;
    });
  }

  // Ordering a set: swap the plain quantity input for a checklist of volumes, so the customer
  // picks exactly which book number(s) they want shipped.
  const quantityField = document.querySelector("[data-quantity-field]");
  const picker = document.querySelector("[data-set-order-picker]");
  const checklist = document.querySelector("[data-set-order-checklist]");
  if (quantityField && picker && checklist) {
    quantityField.style.display = "none";
    picker.style.display = "";
    checklist.innerHTML = items
      .map(
        item => `
          <label style="display:flex; align-items:center; gap:8px; margin-bottom: 8px; font-weight: 400;">
            <input type="checkbox" data-set-order-checkbox value="${item.bookNo}" style="width:auto;" />
            #${item.bookNo} — ${item.title}
          </label>
        `
      )
      .join("");
  }
}

// ============ Book feedback (rating + comment) ============
function starString(rating) {
  const full = Math.round(rating);
  return "★★★★★☆☆☆☆☆".slice(5 - full, 10 - full);
}

function feedbackEntryHTML(entry) {
  return `
    <div class="feedback-entry">
      <div class="feedback-entry-top">
        <span class="feedback-reviewer">${entry.reviewerName}</span>
        <span class="feedback-date">${formatDate(entry.updatedAt)}</span>
      </div>
      <span class="feedback-stars">${starString(entry.rating)}</span>
      ${entry.comment ? `<p class="feedback-comment">${entry.comment}</p>` : ""}
    </div>
  `;
}

function initBookFeedback(bookId) {
  const summaryEl = document.querySelector("[data-feedback-summary]");
  if (!summaryEl) return; // not the book detail page

  const viewToggle = document.querySelector("[data-feedback-view-toggle]");
  const viewPanel = document.querySelector("[data-feedback-view-panel]");
  const listEl = document.querySelector("[data-feedback-list]");
  const leaveToggle = document.querySelector("[data-feedback-leave-toggle]");
  const leavePanel = document.querySelector("[data-feedback-leave-panel]");
  const loginNote = document.querySelector("[data-feedback-login-note]");
  const form = document.querySelector("[data-feedback-form]");

  let feedbackData = null;
  let listLoaded = false;
  const summaryPromise = loadSummary(); // kicked off below; declared here so the toggle can await it

  // Summary is always visible — load it immediately, independent of either toggle.
  async function loadSummary() {
    try {
      const res = await fetch(`/api/books/${bookId}/feedback`);
      feedbackData = await res.json();

      summaryEl.innerHTML = feedbackData.count
        ? `
          <div class="feedback-average">
            <span class="feedback-average-number">${feedbackData.average.toFixed(1)}</span>
            <span class="feedback-stars">${starString(feedbackData.average)}</span>
            <span style="color: var(--text-muted); font-size: 0.86rem;">${feedbackData.count} rating${feedbackData.count === 1 ? "" : "s"}</span>
          </div>
        `
        : `<p style="color: var(--text-muted); margin:0;">No feedback yet — be the first to leave some.</p>`;

      if (currentUser) {
        leaveToggle.style.display = "";
        loginNote.style.display = "none";
        const mine = feedbackData.entries.find(e => e.userId === currentUser.id);
        if (mine) {
          form.querySelector("#feedback-rating").value = String(mine.rating);
          form.querySelector("#feedback-comment").value = mine.comment || "";
          leaveToggle.textContent = "Update your feedback";
        }
      } else {
        leaveToggle.style.display = "none";
        loginNote.style.display = "";
      }
    } catch (e) {
      summaryEl.innerHTML = `<p class="center-note">Couldn't load feedback right now.</p>`;
    }
  }

  function renderList() {
    if (!feedbackData) return;
    listEl.innerHTML = feedbackData.entries.length
      ? feedbackData.entries.map(feedbackEntryHTML).join("")
      : `<p class="center-note">No feedback yet — be the first to leave some.</p>`;
  }

  // Viewing block: toggled independently of the form
  viewToggle.addEventListener("click", async () => {
    const showing = viewPanel.style.display !== "none";
    viewPanel.style.display = showing ? "none" : "";
    viewToggle.textContent = showing ? "View feedback" : "Hide feedback";
    if (!showing && !listLoaded) {
      listEl.innerHTML = `<p class="center-note skeleton">Loading…</p>`;
      await summaryPromise; // summary fetch also carries the entries list
      listLoaded = true;
      renderList();
    }
  });

  // Specifying block: only reachable via its own button click, logged-in users only
  if (leaveToggle) {
    leaveToggle.addEventListener("click", () => {
      const showing = leavePanel.style.display !== "none";
      leavePanel.style.display = showing ? "none" : "";
    });
  }

  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = form.querySelector(".form-status");
      const submitBtn = form.querySelector("button[type='submit']");
      status.className = "form-status";
      submitBtn.disabled = true;
      try {
        const payload = Object.fromEntries(new FormData(form).entries());
        const res = await fetch(`/api/books/${bookId}/feedback`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not save your feedback.");
        status.textContent = "";
        status.className = "form-status";
        leavePanel.style.display = "none"; // close the form on successful submit
        listLoaded = false; // force the view list to refresh next time it's opened
        await loadSummary();
        if (viewPanel.style.display !== "none") {
          listLoaded = true;
          renderList();
        }
      } catch (err) {
        status.textContent = err.message;
        status.className = "form-status show err";
      } finally {
        submitBtn.disabled = false;
      }
    });
  }
}

// ============ Login gate (used by order forms and the My Orders page) ============
function gateOrderForm() {
  const gate = document.querySelector("[data-order-gate]");
  if (!gate) return;
  const prompt = gate.querySelector("[data-login-prompt]");
  const content = Array.from(gate.children).filter(el => el !== prompt);

  if (currentUser) {
    content.forEach(el => (el.style.display = ""));
    if (prompt) prompt.style.display = "none";
    const asUser = gate.querySelector("[data-order-as-user]");
    if (asUser) asUser.textContent = `${currentUser.name} (${currentUser.username})`;
  } else {
    content.forEach(el => (el.style.display = "none"));
    if (prompt) {
      prompt.style.display = "";
      const redirect = encodeURIComponent(window.location.pathname + window.location.search + "#order");
      const link = prompt.querySelector("[data-login-link]");
      if (link) link.href = `/login?redirect=${redirect}`;
    }
  }
}

// ============ Order list rendering (shared by My Orders + Admin) ============
function statusBadgeStyle(status) {
  const colors = {
    "In cart": "var(--text-muted)",
    New: "var(--wine)",
    Contacted: "var(--gold)",
    Fulfilled: "var(--sage)",
    Cancelled: "var(--text-muted)",
  };
  return `background: ${colors[status] || "var(--text-muted)"};`;
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  } catch (e) {
    return iso;
  }
}

// ============ Copy-to-clipboard (admin "Copy list" buttons) ============
// Copies every item currently matching the page's filters (not just the current page of
// pagination) as tab-separated text with a header row, so it pastes cleanly into a spreadsheet.
// itemsFn is called at click time so it always reflects whatever is filtered right now.
function wireCopyListButton(button, header, itemsFn, rowFn) {
  if (!button) return;
  button.addEventListener("click", async () => {
    const items = itemsFn();
    const lines = [header.join("\t")].concat(
      items.map(item => rowFn(item).map(v => String(v ?? "").replace(/\t/g, " ").replace(/\n/g, " ")).join("\t"))
    );
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      const original = button.textContent;
      button.textContent = `Copied ${items.length}!`;
      button.disabled = true;
      setTimeout(() => {
        button.textContent = original;
        button.disabled = false;
      }, 1200);
    } catch (err) {
      alert("Could not copy to clipboard in this browser.");
    }
  });
}

function setItemsNote(order) {
  return order.setItems && order.setItems.length ? `Book${order.setItems.length > 1 ? "s" : ""} #${order.setItems.join(", #")}` : "";
}

function cartItemHTML(order) {
  return `
    <div class="order-card">
      <div class="order-card-top">
        <h3>${order.bookTitle}</h3>
        <button type="button" class="link-btn" data-remove-order="${order.id}">Remove</button>
      </div>
      <p class="order-meta">Qty ${order.quantity} · Added ${formatDate(order.createdAt)}${setItemsNote(order) ? ` · ${setItemsNote(order)}` : ""}</p>
    </div>
  `;
}

function historyItemHTML(order) {
  return `
    <div class="order-card">
      <div class="order-card-top">
        <h3>${order.bookTitle}</h3>
        <span class="status-badge" style="${statusBadgeStyle(order.status)}">${order.status}</span>
      </div>
      <p class="order-meta">Qty ${order.quantity} · Ordered ${formatDate(order.checkedOutAt || order.createdAt)}${setItemsNote(order) ? ` · ${setItemsNote(order)}` : ""}</p>
      ${order.address ? `<p class="order-meta" style="margin-top: 4px;">Deliver to: ${escapeContactHtml(order.name)}, ${escapeContactHtml(order.address)}</p>` : ""}
      ${order.shippingDetails ? `
        <div class="shipping-info">
          <p><strong>Shipped via</strong> ${order.shippingDetails.company}</p>
          <p><strong>Shipping date:</strong> ${formatDate(order.shippingDetails.shippingDate)}</p>
          <p><strong>Bill No:</strong> ${order.shippingDetails.billNo}</p>
        </div>
      ` : ""}
    </div>
  `;
}

// ============ My Orders page (cart + checkout + history) ============
async function initMyOrdersPage() {
  const content = document.querySelector("[data-my-orders-content]");
  if (!content) return;
  if (!currentUser) return; // gateOrderForm() already hides this section

  const cartList = content.querySelector("[data-cart-list]");
  const historyList = content.querySelector("[data-history-list]");
  const checkoutRow = content.querySelector("[data-cart-checkout-row]");
  const checkoutBtn = content.querySelector("[data-checkout-btn]");
  const checkoutStatus = content.querySelector("[data-checkout-status]");

  async function loadOrders() {
    try {
      const res = await fetch("/api/orders/mine");
      const orders = await res.json();
      const cart = orders.filter(o => !o.confirmed);
      const history = orders.filter(o => o.confirmed);

      cartList.innerHTML = cart.length
        ? `<div class="order-list">${cart.map(cartItemHTML).join("")}</div>`
        : `<p class="center-note">Your cart is empty. <a href="/books" style="color: var(--wine); font-weight:600;">Browse the shelf &rarr;</a></p>`;
      checkoutRow.style.display = cart.length ? "" : "none";

      historyList.innerHTML = history.length
        ? `<div class="order-list">${history.map(historyItemHTML).join("")}</div>`
        : `<p class="center-note">No confirmed orders yet.</p>`;

      cartList.querySelectorAll("[data-remove-order]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            const res = await fetch(`/api/orders/${btn.dataset.removeOrder}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Could not remove that item.");
            loadOrders();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      cartList.innerHTML = `<p class="center-note">Couldn't load your cart right now.</p>`;
      historyList.innerHTML = "";
    }
  }

  // Check out opens a popup to confirm where this order is going. It's pre-filled from the
  // account (fresh from the server, so a profile edit is reflected), and the person can change it
  // for a different delivery address without touching their saved profile.
  const modal = document.querySelector("[data-checkout-modal]");
  const form = modal.querySelector("[data-checkout-form]");
  const formStatus = form.querySelector(".form-status");
  const submitBtn = form.querySelector("button[type='submit']");

  function closeModal() {
    modal.style.display = "none";
  }

  async function openModal() {
    checkoutStatus.className = "form-status";
    formStatus.className = "form-status";
    let account = currentUser || {};
    try {
      const res = await fetch("/api/profile");
      if (res.ok) account = (await res.json()).user;
    } catch (e) { /* fall back to the session copy */ }
    form.elements.name.value = account.name || "";
    form.elements.address.value = account.address || "";
    form.elements.city.value = account.city || "";
    form.elements.state.value = account.state || "";
    form.elements.pincode.value = account.pincode || "";
    modal.style.display = "flex";
    form.elements.name.focus();
  }

  checkoutBtn.addEventListener("click", openModal);
  modal.querySelector("[data-checkout-cancel]").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.style.display !== "none") closeModal(); });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formStatus.className = "form-status";
    const payload = Object.fromEntries(new FormData(form).entries());
    for (const k of ["name", "address", "city", "pincode"]) payload[k] = (payload[k] || "").trim();

    if (!payload.name || !payload.address || !payload.city || !payload.state) {
      formStatus.textContent = "Please fill in name, address, city and state.";
      formStatus.className = "form-status show err";
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(payload.pincode)) {
      formStatus.textContent = "Enter a valid 6-digit pincode.";
      formStatus.className = "form-status show err";
      return;
    }

    submitBtn.disabled = true;
    try {
      const res = await fetch("/api/orders/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not check out.");
      closeModal();
      checkoutStatus.textContent = "Order confirmed — the team can now see it.";
      checkoutStatus.className = "form-status show ok";
      loadOrders();
    } catch (err) {
      formStatus.textContent = err.message;
      formStatus.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
    }
  });

  loadOrders();
}

// ============ Admin page ============
// ============ Shipping-details modal (shown when an order is marked Fulfilled) ============
function openShippingModal(orderId, onSuccess, onCancel) {
  const modal = document.querySelector("[data-shipping-modal]");
  if (!modal) return;
  const form = modal.querySelector("[data-shipping-form]");
  const status = form.querySelector(".form-status");
  const submitBtn = form.querySelector("button[type='submit']");
  const cancelBtn = modal.querySelector("[data-shipping-cancel]");

  form.reset();
  status.className = "form-status";
  modal.style.display = "flex";

  function cleanup() {
    modal.style.display = "none";
    form.removeEventListener("submit", handleSubmit);
    cancelBtn.removeEventListener("click", handleCancel);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    status.className = "form-status";
    submitBtn.disabled = true;
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Fulfilled", ...payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update this order.");
      cleanup();
      onSuccess(data.order);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
    }
  }

  function handleCancel() {
    cleanup();
    onCancel();
  }

  form.addEventListener("submit", handleSubmit);
  cancelBtn.addEventListener("click", handleCancel);
}

function shippingCellHTML(order) {
  if (!order.shippingDetails) return "—";
  const { company, shippingDate, billNo } = order.shippingDetails;
  return `${company} · ${formatDate(shippingDate)} · Bill #${billNo}`;
}

function adminOrderRowHTML(order) {
  const statuses = ["New", "Contacted", "Fulfilled", "Cancelled"];
  return `
    <tr>
      <td><input type="checkbox" data-order-checkbox data-order-id="${order.id}" /></td>
      <td>${formatDate(order.checkedOutAt || order.createdAt)}</td>
      <td>${order.bookTitle}${setItemsNote(order) ? `<br><span style="color: var(--text-muted); font-size: 0.78rem;">${setItemsNote(order)}</span>` : ""}</td>
      <td>${order.quantity}</td>
      <td>${order.name}</td>
      <td>${order.username || "—"}</td>
      <td>${order.mobile || "—"}</td>
      <td>${order.email || "—"}</td>
      <td>${order.address || "—"}</td>
      <td class="order-message-cell">${shippingCellHTML(order)}</td>
      <td>
        <select class="status-select" data-status-select data-order-id="${order.id}" data-previous-status="${order.status}" style="${statusBadgeStyle(order.status)}">
          ${statuses.map(s => `<option value="${s}" ${s === order.status ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </td>
    </tr>
  `;
}

// Opens a new tab with a printable shipping label for each of the given orders and triggers print.
function printShippingLabels(orders) {
  const labelsHTML = orders
    .map(
      o => `
        <div class="print-label">
          <h3>${o.bookTitle} ${o.quantity > 1 ? `(x${o.quantity})` : ""}</h3>
          ${setItemsNote(o) ? `<p>${setItemsNote(o)}</p>` : ""}
          <p><strong>${o.name}</strong></p>
          <p>${o.address}</p>
          <p>Mobile: ${o.mobile || "—"}</p>
          <p>Order #${o.id} · ${formatDate(o.checkedOutAt || o.createdAt)}</p>
        </div>
      `
    )
    .join("");

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("Please allow pop-ups to print shipping labels.");
    return;
  }
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Shipping labels</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 24px; color: #1b2430; }
        .print-label { page-break-inside: avoid; border: 1px dashed #999; padding: 18px 20px; margin-bottom: 16px; }
        .print-label h3 { margin: 0 0 8px; }
        .print-label p { margin: 3px 0; }
      </style>
    </head>
    <body>${labelsHTML}</body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  printWindow.onload = () => printWindow.print();
  // Fallback in case onload doesn't fire (some browsers with document.write)
  setTimeout(() => printWindow.print(), 300);
}

async function initAdminPage() {
  const listEl = document.querySelector("[data-admin-orders-list]");
  if (!listEl) return; // not the admin orders page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  let allOrders = [];
  let currentFilterStatus = "All";
  let searchQuery = "";
  let page = 1;
  const PAGE_SIZE = 20;
  const filterRow = document.querySelector("[data-admin-filter-row]");
  const selectAllBox = document.querySelector("[data-select-all-orders]");
  const printBtn = document.querySelector("[data-print-shipping-btn]");

  function currentFilteredOrders() {
    const byStatus = currentFilterStatus === "All" ? allOrders : allOrders.filter(o => o.status === currentFilterStatus);
    return byStatus.filter(o => matchesFreeText(o, searchQuery));
  }

  async function loadOrders() {
    const res = await fetch("/api/admin/orders");
    if (res.status === 403) {
      showState("forbidden");
      return;
    }
    allOrders = await res.json();
    showState("ready");
    renderFilters();
    renderTable(currentFilteredOrders());
  }

  function renderFilters() {
    const statuses = ["All", "New", "Contacted", "Fulfilled", "Cancelled"];
    filterRow.innerHTML = statuses
      .map(s => `<button class="filter-chip ${s === currentFilterStatus ? "active" : ""}" data-status="${s}">${s}</button>`)
      .join("");
    filterRow.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      filterRow.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      currentFilterStatus = chip.dataset.status;
      page = 1;
      if (selectAllBox) selectAllBox.checked = false;
      renderTable(currentFilteredOrders());
    });
  }

  function renderTable(orders) {
    if (!orders.length) {
      listEl.innerHTML = `<p class="center-note">No orders in this view yet.</p>`;
      return;
    }
    const { pageItems, page: clampedPage, totalPages } = paginateItems(orders, page, PAGE_SIZE);
    page = clampedPage;

    listEl.innerHTML = `
      <div class="table-scroll">
        <table class="orders-table">
          <thead>
            <tr>
              <th></th><th>Date</th><th>Book</th><th>Qty</th><th>Name</th><th>Username</th><th>Mobile</th><th>Email</th><th>Address</th><th>Shipping</th><th>Status</th>
            </tr>
          </thead>
          <tbody>${pageItems.map(adminOrderRowHTML).join("")}</tbody>
        </table>
      </div>
      ${paginationControlsHTML(page, totalPages)}
    `;
    listEl.querySelectorAll("[data-status-select]").forEach(select => {
      select.addEventListener("change", async () => {
        const id = select.dataset.orderId;
        const newStatus = select.value;

        if (newStatus === "Fulfilled") {
          openShippingModal(
            id,
            () => loadOrders(), // success: refresh so the Shipping column and status both update
            () => (select.value = select.dataset.previousStatus) // cancelled: revert the dropdown
          );
          return;
        }

        select.disabled = true;
        try {
          const res = await fetch(`/api/admin/orders/${id}/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: newStatus }),
          });
          if (!res.ok) throw new Error("failed");
          const order = allOrders.find(o => String(o.id) === String(id));
          if (order) order.status = newStatus;
          select.dataset.previousStatus = newStatus;
          select.style.cssText = statusBadgeStyle(newStatus);
        } catch (e) {
          select.value = select.dataset.previousStatus;
          alert("Couldn't update status — please try again.");
        } finally {
          select.disabled = false;
        }
      });
    });

    attachPaginationHandlers(listEl, (delta) => {
      page += delta;
      renderTable(orders);
    });
  }

  if (selectAllBox) {
    selectAllBox.addEventListener("change", () => {
      listEl.querySelectorAll("[data-order-checkbox]").forEach(cb => (cb.checked = selectAllBox.checked));
    });
  }

  if (printBtn) {
    printBtn.addEventListener("click", () => {
      const checkedIds = Array.from(listEl.querySelectorAll("[data-order-checkbox]:checked")).map(cb => cb.dataset.orderId);
      if (!checkedIds.length) {
        alert("Select at least one order to print.");
        return;
      }
      const selected = allOrders.filter(o => checkedIds.includes(String(o.id)));
      printShippingLabels(selected);
    });
  }

  attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
    searchQuery = query;
    page = 1;
    if (selectAllBox) selectAllBox.checked = false;
    renderTable(currentFilteredOrders());
  });

  wireCopyListButton(
    document.querySelector("[data-copy-list-btn]"),
    ["Date", "Book", "Qty", "Name", "Username", "Mobile", "Email", "Address", "Status"],
    currentFilteredOrders,
    (order) => [formatDate(order.checkedOutAt || order.createdAt), order.bookTitle, order.quantity, order.name, order.username, order.mobile, order.email, order.address, order.status]
  );

  showState("loading");
  loadOrders();
}

// ============ Admin hub page (/admin) — just an auth-gated list of links ============
function initAdminHubPage() {
  const readyEl = document.querySelector("[data-admin-hub-state='ready']");
  if (!readyEl) return; // not the admin hub page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-hub-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");
}


// ============ Admin: Add Book page ============
function initAdminAddBookPage() {
  const form = document.querySelector("[data-add-book-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");

  // "Hard copy available" defaults to checked when no e-book/audio file is attached, and flips
  // automatically as those file inputs change — unless the admin has manually toggled it, in
  // which case their choice always wins.
  const hardCopyCheckbox = form.querySelector("#hardCopyAvailable");
  const ebookInput = form.querySelector("#ebookFile");
  const audioInput = form.querySelector("#audioFile");
  let hardCopyTouched = false;
  if (hardCopyCheckbox) {
    hardCopyCheckbox.addEventListener("change", () => {
      hardCopyTouched = true;
    });
    function autoDefaultHardCopy() {
      if (hardCopyTouched) return;
      const hasDigital = (ebookInput && ebookInput.files.length) || (audioInput && audioInput.files.length);
      hardCopyCheckbox.checked = !hasDigital;
    }
    if (ebookInput) ebookInput.addEventListener("change", autoDefaultHardCopy);
    if (audioInput) audioInput.addEventListener("change", autoDefaultHardCopy);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Publishing…";

    try {
      const res = await fetch("/api/admin/books", {
        method: "POST",
        body: new FormData(form), // browser sets the multipart boundary automatically
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not publish the book.");

      status.textContent = `Published "${data.book.title}". Redirecting to its page…`;
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = `/book/${data.book.id}`), 1000);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      submitBtn.disabled = false;
      submitBtn.textContent = "Publish book";
    }
  });
}

// ============ Admin: Books list page ============
async function initAdminBooksListPage() {
  const listEl = document.querySelector("[data-admin-books-list]");
  if (!listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  try {
    const res = await fetch("/api/admin/books");
    if (res.status === 403) {
      showState("forbidden");
      return;
    }
    const books = await res.json();
    showState("ready");

    function renderList(filtered) {
      listEl.innerHTML = filtered.length
        ? `
          <div class="table-scroll">
            <table class="orders-table">
              <thead>
                <tr><th>Cover</th><th>Title</th><th>Category</th><th>Author</th><th>Language</th><th>Published</th><th>Hard copy</th><th>Stock</th><th>Downloads</th><th>Tag</th><th>Active</th><th>Set size</th><th></th></tr>
              </thead>
              <tbody>${filtered.map(adminBookRowHTML).join("")}</tbody>
            </table>
          </div>
        `
        : `<p class="center-note">No books match that search.</p>`;
    }

    renderList(books);

    let searchQuery = "";
    let activeFilter = "";
    let genreFilter = "";
    let authorFilter = "";
    let languageFilter = "";
    function applyFilters() {
      let filtered = books.filter(b => matchesFreeText(b, searchQuery));
      if (activeFilter === "active") filtered = filtered.filter(b => b.isActive);
      else if (activeFilter === "inactive") filtered = filtered.filter(b => !b.isActive);
      if (genreFilter) filtered = filtered.filter(b => b.genre === genreFilter);
      if (authorFilter) filtered = filtered.filter(b => b.author === authorFilter);
      if (languageFilter) filtered = filtered.filter(b => getBookLanguages(b).includes(languageFilter));
      renderList(filtered);
    }

    attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
      searchQuery = query;
      applyFilters();
    });
    const activeSelect = document.querySelector("[data-active-filter]");
    if (activeSelect) {
      activeSelect.addEventListener("change", () => {
        activeFilter = activeSelect.value;
        applyFilters();
      });
    }

    const genreSelect = document.querySelector("[data-admin-genre-filter]");
    if (genreSelect) {
      const genres = [...new Set(books.map(b => b.genre).filter(Boolean))].sort();
      genreSelect.innerHTML = `<option value="">All categories</option>` + genres.map(g => `<option value="${g}">${g}</option>`).join("");
      genreSelect.addEventListener("change", () => {
        genreFilter = genreSelect.value;
        applyFilters();
      });
    }

    const authorSelect = document.querySelector("[data-admin-author-filter]");
    if (authorSelect) {
      const authors = [...new Set(books.map(b => b.author).filter(Boolean))].sort();
      authorSelect.innerHTML = `<option value="">All authors</option>` + authors.map(a => `<option value="${a}">${a}</option>`).join("");
      authorSelect.addEventListener("change", () => {
        authorFilter = authorSelect.value;
        applyFilters();
      });
    }

    const languageSelect = document.querySelector("[data-admin-language-filter]");
    if (languageSelect) {
      const languages = [...new Set(books.flatMap(getBookLanguages).filter(Boolean))].sort();
      languageSelect.innerHTML = `<option value="">All languages</option>` + languages.map(l => `<option value="${l}">${l}</option>`).join("");
      languageSelect.addEventListener("change", () => {
        languageFilter = languageSelect.value;
        applyFilters();
      });
    }
  } catch (e) {
    listEl.innerHTML = `<p class="center-note">Couldn't load the book list right now.</p>`;
  }
}

function adminBookRowHTML(book) {
  return `
    <tr>
      <td><div class="admin-book-thumb" style="${bookCoverStyle(book)}"></div></td>
      <td>${book.title}</td>
      <td>${book.genre}</td>
      <td>${book.author || "—"}</td>
      <td>${book.language || (book.languages ? book.languages.join(", ") : "—")}</td>
      <td>${book.publishingDate ? formatDate(book.publishingDate) : "—"}</td>
      <td>${book.hardCopyAvailable ? "Yes" : "No"}</td>
      <td>${book.currentStock}</td>
      <td>${book.downloads}</td>
      <td>${book.tag || "—"}</td>
      <td>${book.isActive ? "Yes" : "No"}</td>
      <td>${book.setSize > 0 ? book.setSize : "—"}</td>
      <td>
        <a href="/admin/books/${book.id}/edit" class="link-btn" style="text-decoration:none;">Edit</a>
        ${book.setSize > 0 ? ` · <a href="/admin/books/${book.id}/set-items" class="link-btn" style="text-decoration:none;">Set items</a>` : ""}
      </td>
    </tr>
  `;
}

// ============ Admin: Divine Blessings list page ============
function blessingAdminRowHTML(entry) {
  const imgStyle = entry.image
    ? `background-image: url('${entry.image}'); background-size: cover; background-position: center;`
    : "background: linear-gradient(155deg, var(--ink-soft), var(--ink));";
  return `
    <div class="carousel-manage-item">
      <div class="carousel-manage-thumb" style="${imgStyle} width:64px; height:64px; border-radius:3px; flex-shrink:0;"></div>
      <div class="carousel-manage-meta">
        <p><strong>${entry.title}</strong></p>
        <p>${entry.details}</p>
      </div>
      <div class="carousel-manage-actions">
        <a href="/admin/divine-blessings/${entry.id}/edit" class="link-btn" style="text-decoration:none; display:flex; align-items:center;">Edit</a>
        <button type="button" data-remove-blessing="${entry.id}" aria-label="Remove">&times;</button>
      </div>
    </div>
  `;
}

async function initAdminDivineBlessingsPage() {
  const listEl = document.querySelector("[data-blessings-admin-list]");
  if (!listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  async function loadEntries() {
    try {
      const res = await fetch("/api/divine-blessings");
      const entries = await res.json();
      showState("ready");
      listEl.innerHTML = entries.length
        ? `<div class="carousel-manage-list">${entries.map(blessingAdminRowHTML).join("")}</div>`
        : `<p class="center-note">Nothing yet — add one above.</p>`;

      listEl.querySelectorAll("[data-remove-blessing]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/divine-blessings/${btn.dataset.removeBlessing}`, { method: "DELETE" });
            loadEntries();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      listEl.innerHTML = `<p class="center-note">Couldn't load entries right now.</p>`;
    }
  }

  loadEntries();
}

// ============ Admin: Add Divine Blessing page ============
function initAdminAddDivineBlessingPage() {
  const form = document.querySelector("[data-add-blessing-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Publishing…";

    try {
      const res = await fetch("/api/admin/divine-blessings", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not publish this entry.");

      status.textContent = "Published. Redirecting…";
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = "/admin/divine-blessings"), 900);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      submitBtn.disabled = false;
      submitBtn.textContent = "Publish";
    }
  });
}

// ============ Admin: Edit Divine Blessing page ============
function initAdminEditDivineBlessingPage() {
  const form = document.querySelector("[data-edit-blessing-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "not-found", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const pathParts = window.location.pathname.split("/"); // "", "admin", "divine-blessings", ":id", "edit"
  const entryId = pathParts[3];

  (async () => {
    try {
      const res = await fetch(`/api/divine-blessings/${entryId}`);
      if (!res.ok) {
        showState("not-found");
        return;
      }
      const entry = await res.json();
      showState("ready");

      form.querySelector("#title").value = entry.title || "";
      form.querySelector("#details").value = entry.details || "";
      form.querySelector("#description").value = entry.description || "";
      form.querySelector("[data-current-image]").textContent = entry.image ? "An image is currently set." : "No image set yet.";
      const viewLink = form.querySelector("[data-view-blessing]");
      if (viewLink) viewLink.href = `/divine-blessings/${entry.id}`;
    } catch (e) {
      showState("not-found");
    }
  })();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving…";

    try {
      const res = await fetch(`/api/admin/divine-blessings/${entryId}`, {
        method: "PUT",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save changes.");

      status.textContent = "Saved. Redirecting…";
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = "/admin/divine-blessings"), 900);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      submitBtn.disabled = false;
      submitBtn.textContent = "Save changes";
    }
  });
}

// ============ Admin: Events list page ============
function eventAdminRowHTML(event) {
  const imgStyle = event.image
    ? `background-image: url('${event.image}'); background-size: cover; background-position: center;`
    : "background: linear-gradient(155deg, var(--ink-soft), var(--ink));";
  return `
    <div class="carousel-manage-item">
      <div class="carousel-manage-thumb" style="${imgStyle} width:64px; height:64px; border-radius:3px; flex-shrink:0;"></div>
      <div class="carousel-manage-meta">
        <p><strong>${event.title}</strong></p>
        <p>${event.type} · ${formatDateRange(event.startDate, event.endDate)}</p>
      </div>
      <div class="carousel-manage-actions">
        <a href="/admin/events/${event.id}/edit" class="link-btn" style="text-decoration:none; display:flex; align-items:center;">Edit</a>
        <a href="/admin/events/${event.id}/details" class="link-btn" style="text-decoration:none; display:flex; align-items:center;">Details</a>
        <button type="button" data-remove-event="${event.id}" aria-label="Remove">&times;</button>
      </div>
    </div>
  `;
}

async function initAdminEventsPage() {
  const listEl = document.querySelector("[data-events-admin-list]");
  if (!listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  let allEvents = [];
  let typeFilter = "";
  let yearFilter = "";
  let searchQuery = "";
  const typeSelect = document.querySelector("[data-type-filter]");
  const yearSelect = document.querySelector("[data-year-filter]");

  function currentFilteredEvents() {
    return allEvents
      .filter(e => !typeFilter || e.type === typeFilter)
      .filter(e => !yearFilter || String(new Date(e.startDate).getFullYear()) === yearFilter)
      .filter(e => matchesFreeText(e, searchQuery));
  }

  function populateYearOptions() {
    if (!yearSelect) return;
    const years = Array.from(new Set(allEvents.map(e => new Date(e.startDate).getFullYear()))).sort((a, b) => b - a);
    yearSelect.innerHTML = `<option value="">All years</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
  }

  function renderList() {
    const filtered = currentFilteredEvents();
    listEl.innerHTML = filtered.length
      ? `<div class="carousel-manage-list">${filtered.map(eventAdminRowHTML).join("")}</div>`
      : `<p class="center-note">No events match this view.</p>`;

    listEl.querySelectorAll("[data-remove-event]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await fetch(`/api/admin/events/${btn.dataset.removeEvent}`, { method: "DELETE" });
          loadEvents();
        } catch (e) {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadEvents() {
    try {
      const res = await fetch("/api/events");
      allEvents = await res.json();
      showState("ready");
      populateYearOptions();
      renderList();
    } catch (e) {
      listEl.innerHTML = `<p class="center-note">Couldn't load events right now.</p>`;
    }
  }

  if (typeSelect) {
    typeSelect.addEventListener("change", () => {
      typeFilter = typeSelect.value;
      renderList();
    });
  }
  if (yearSelect) {
    yearSelect.addEventListener("change", () => {
      yearFilter = yearSelect.value;
      renderList();
    });
  }
  attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
    searchQuery = query;
    renderList();
  });

  loadEvents();
}

// ============ Admin: Add Event page ============
function initAdminAddEventPage() {
  const form = document.querySelector("[data-add-event-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Publishing…";

    try {
      const res = await fetch("/api/admin/events", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not publish this event.");

      status.textContent = "Published. Redirecting…";
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = `/admin/events/${data.event.id}/details`), 900);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      submitBtn.disabled = false;
      submitBtn.textContent = "Publish event";
    }
  });
}

// ============ Admin: Edit Event page ============
function initAdminEditEventPage() {
  const form = document.querySelector("[data-edit-event-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "not-found", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const pathParts = window.location.pathname.split("/"); // "", "admin", "events", ":id", "edit"
  const eventId = pathParts[3];

  (async () => {
    try {
      const res = await fetch(`/api/events/${eventId}`);
      if (!res.ok) {
        showState("not-found");
        return;
      }
      const event = await res.json();
      showState("ready");

      form.querySelector("#title").value = event.title || "";
      form.querySelector("#type").value = event.type || "";
      form.querySelector("#startDate").value = event.startDate || "";
      form.querySelector("#endDate").value = event.endDate || "";
      form.querySelector("#description").value = event.description || "";
      form.querySelector("[data-current-image]").textContent = event.image ? "An image is currently set." : "No image set yet.";

      const manageLink = form.querySelector("[data-manage-details]");
      if (manageLink) manageLink.href = `/admin/events/${event.id}/details`;
      const viewLink = form.querySelector("[data-view-event]");
      if (viewLink) viewLink.href = `/events/${event.id}`;
    } catch (e) {
      showState("not-found");
    }
  })();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving…";

    try {
      const res = await fetch(`/api/admin/events/${eventId}`, {
        method: "PUT",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save changes.");

      status.textContent = "Saved.";
      status.className = "form-status show ok";
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Save changes";
    }
  });
}

// ============ Admin: Event Details page (manage images & videos) ============
function adminImageItemHTML(img, eventId) {
  return `
    <div class="admin-detail-item">
      <img class="admin-detail-thumb" src="${img.image}" alt="" />
      <div class="admin-detail-meta">
        <p><strong>${img.title}</strong></p>
        <p>${img.description}</p>
      </div>
      <button type="button" class="link-btn" data-remove-image="${img.id}" data-event-id="${eventId}">Remove</button>
    </div>
  `;
}

function adminVideoItemHTML(vid, eventId) {
  return `
    <div class="admin-detail-item">
      <img class="admin-detail-thumb" src="https://img.youtube.com/vi/${vid.youtubeId}/mqdefault.jpg" alt="" />
      <div class="admin-detail-meta">
        <p><strong>${vid.title}</strong></p>
        <p>${vid.shortDescription}</p>
      </div>
      <button type="button" class="link-btn" data-remove-video="${vid.id}" data-event-id="${eventId}">Remove</button>
    </div>
  `;
}

function initAdminEventDetailsPage() {
  const imageForm = document.querySelector("[data-add-image-form]");
  const videoForm = document.querySelector("[data-add-video-form]");
  if (!imageForm || !videoForm) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "not-found", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const pathParts = window.location.pathname.split("/"); // "", "admin", "events", ":id", "details"
  const eventId = pathParts[3];
  const imagesList = document.querySelector("[data-images-list]");
  const videosList = document.querySelector("[data-videos-list]");

  async function loadEvent() {
    try {
      const res = await fetch(`/api/events/${eventId}`);
      if (!res.ok) {
        showState("not-found");
        return;
      }
      const event = await res.json();
      showState("ready");

      const label = document.querySelector("[data-event-title-label]");
      if (label) label.textContent = event.title;

      imagesList.innerHTML = event.imageSections.length
        ? event.imageSections.map(img => adminImageItemHTML(img, eventId)).join("")
        : `<p class="center-note">No images yet.</p>`;
      videosList.innerHTML = event.videoSections.length
        ? event.videoSections.map(vid => adminVideoItemHTML(vid, eventId)).join("")
        : `<p class="center-note">No videos yet.</p>`;

      imagesList.querySelectorAll("[data-remove-image]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/events/${btn.dataset.eventId}/images/${btn.dataset.removeImage}`, { method: "DELETE" });
            loadEvent();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
      videosList.querySelectorAll("[data-remove-video]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/events/${btn.dataset.eventId}/videos/${btn.dataset.removeVideo}`, { method: "DELETE" });
            loadEvent();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      showState("not-found");
    }
  }

  imageForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = imageForm.querySelector(".form-status");
    const submitBtn = imageForm.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Adding…";

    try {
      const res = await fetch(`/api/admin/events/${eventId}/images`, {
        method: "POST",
        body: new FormData(imageForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add that image.");
      status.textContent = "Added.";
      status.className = "form-status show ok";
      imageForm.reset();
      loadEvent();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Add image";
    }
  });

  videoForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = videoForm.querySelector(".form-status");
    const submitBtn = videoForm.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Adding…";

    try {
      const payload = Object.fromEntries(new FormData(videoForm).entries());
      const res = await fetch(`/api/admin/events/${eventId}/videos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add that video.");
      status.textContent = "Added.";
      status.className = "form-status show ok";
      videoForm.reset();
      loadEvent();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Add video";
    }
  });

  loadEvent();
}

// ============ Admin: Registered Users page ============
function summaryTableHTML(title, rows, formatKey) {
  if (!rows.length) return `<div class="summary-card"><h4>${title}</h4><p class="center-note">No data yet.</p></div>`;
  return `
    <div class="summary-card">
      <h4>${title}</h4>
      <table class="mini-table">
        ${rows.map(r => `<tr><td>${formatKey ? formatKey(r.key) : r.key}</td><td>${r.count}</td></tr>`).join("")}
      </table>
    </div>
  `;
}

// ============ Generic free-text filter (used across admin dashboards) ============
// Matches if `query` is a substring of ANY top-level field on the item (case-insensitive).
// Nested objects/arrays (e.g. an order's shippingDetails) are skipped rather than stringified,
// so the match stays predictable — it's meant to search the visible/tabular fields.
function matchesFreeText(item, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return Object.values(item).some(v => {
    if (v === null || v === undefined) return false;
    if (typeof v === "object") return false;
    return String(v).toLowerCase().includes(q);
  });
}
// Wires a search input to re-run `onFilter` (debounced slightly) as the admin types.
function attachFreeTextSearch(input, onFilter) {
  if (!input) return;
  let timer = null;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => onFilter(input.value), 120);
  });
}

// ============ Generic pagination helper (used by admin Users and Orders dashboards) ============
function paginateItems(items, page, pageSize) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(Math.max(1, page), totalPages);
  const start = (clampedPage - 1) * pageSize;
  return { pageItems: items.slice(start, start + pageSize), page: clampedPage, totalPages };
}
function paginationControlsHTML(page, totalPages) {
  if (totalPages <= 1) return "";
  return `
    <div class="pagination-controls">
      <button type="button" class="btn btn-outline" data-page-prev ${page <= 1 ? "disabled" : ""}>&larr; Prev</button>
      <span class="pagination-status">Page ${page} of ${totalPages}</span>
      <button type="button" class="btn btn-outline" data-page-next ${page >= totalPages ? "disabled" : ""}>Next &rarr;</button>
    </div>
  `;
}
// Wires the Prev/Next buttons inside `container` to call `onChange(newPage)`. Call this again
// after every re-render, since the buttons are replaced along with the rest of the innerHTML.
function attachPaginationHandlers(container, onChange) {
  const prevBtn = container.querySelector("[data-page-prev]");
  const nextBtn = container.querySelector("[data-page-next]");
  if (prevBtn) prevBtn.addEventListener("click", () => onChange(-1));
  if (nextBtn) nextBtn.addEventListener("click", () => onChange(1));
}

function userRowHTML(user) {
  const verified = [];
  if (user.mobileVerified) verified.push("Mobile");
  if (user.emailVerified) verified.push("Email");
  return `
    <tr>
      <td>${user.id}</td>
      <td>${formatDate(user.createdAt)}</td>
      <td>${user.name}</td>
      <td>${user.username}</td>
      <td>${user.mobile}</td>
      <td>${user.email}</td>
      <td>${user.city || "—"}</td>
      <td>${user.state || "—"}</td>
      <td>${user.pincode || "—"}</td>
      <td>${user.age ?? "—"}</td>
      <td>${user.profession || "—"}</td>
      <td>${verified.length ? verified.join(", ") : "—"}</td>
    </tr>
  `;
}

async function initAdminUsersPage() {
  const listEl = document.querySelector("[data-users-list]");
  if (!listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const PAGE_SIZE = 20;
  let page = 1;

  function renderPage(users) {
    const { pageItems, page: clampedPage, totalPages } = paginateItems(users, page, PAGE_SIZE);
    page = clampedPage;

    listEl.innerHTML = users.length
      ? `
        <div class="table-scroll">
          <table class="orders-table">
            <thead>
              <tr><th>ID</th><th>Registered</th><th>Name</th><th>Username</th><th>Mobile</th><th>Email</th><th>City</th><th>State</th><th>Pincode</th><th>Age</th><th>Profession</th><th>Verified</th></tr>
            </thead>
            <tbody>${pageItems.map(userRowHTML).join("")}</tbody>
          </table>
        </div>
        ${paginationControlsHTML(page, totalPages)}
      `
      : `<p class="center-note">No users match that search.</p>`;

    attachPaginationHandlers(listEl, (delta) => {
      page += delta;
      renderPage(users);
    });
  }

  try {
    const usersRes = await fetch("/api/admin/users");
    if (usersRes.status === 403) {
      showState("forbidden");
      return;
    }
    const allUsers = await usersRes.json();
    showState("ready");
    renderPage(allUsers);

    let searchQuery = "";
    function currentFilteredUsers() {
      return searchQuery ? allUsers.filter(u => matchesFreeText(u, searchQuery)) : allUsers;
    }

    attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
      searchQuery = query;
      page = 1;
      renderPage(currentFilteredUsers());
    });

    wireCopyListButton(
      document.querySelector("[data-copy-list-btn]"),
      ["ID", "Registered", "Name", "Username", "Mobile", "Email", "City", "State", "Pincode", "Age", "Profession", "Verified"],
      currentFilteredUsers,
      (user) => {
        const verified = [];
        if (user.mobileVerified) verified.push("Mobile");
        if (user.emailVerified) verified.push("Email");
        return [user.id, formatDate(user.createdAt), user.name, user.username, user.mobile, user.email, user.city, user.state, user.pincode, user.age, user.profession, verified.join(", ")];
      }
    );
  } catch (e) {
    listEl.innerHTML = `<p class="center-note">Couldn't load user data right now.</p>`;
  }
}

// ============ Admin: generalized summary page (users/orders × total/state/city/year/month) ============
function summaryResultHTML(entity, breakdown, data) {
  const entityLabel = entity === "orders" ? "orders" : "users";
  if (breakdown === "total") {
    return `
      <div class="summary-card summary-total">
        <h4>Total ${entityLabel}</h4>
        <p class="summary-number">${data.total}</p>
      </div>
    `;
  }
  const titles = {
    byState: "By state",
    byCity: "By city",
    byYear: "By year",
    byMonth: "By year-month",
    byBook: "By book",
    byLanguage: "By language",
  };
  const monthLabel = (ym) => {
    const [y, m] = ym.split("-");
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, { year: "numeric", month: "long" });
  };
  return summaryTableHTML(titles[breakdown] || breakdown, data[breakdown] || [], breakdown === "byMonth" ? monthLabel : undefined);
}

// Hand-rolled horizontal bar chart (no external charting library) — one <svg> for the whole set.
function summaryChartHTML(entity, breakdown, data) {
  if (breakdown === "total") {
    // A single number doesn't make a meaningful bar chart — fall back to the same card as grid view.
    return summaryResultHTML(entity, breakdown, data);
  }
  const titles = {
    byState: "By state",
    byCity: "By city",
    byYear: "By year",
    byMonth: "By year-month",
    byBook: "By book",
    byLanguage: "By language",
  };
  const monthLabel = (ym) => {
    const [y, m] = ym.split("-");
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, { year: "numeric", month: "short" });
  };
  const rows = data[breakdown] || [];
  if (!rows.length) return `<p class="center-note">No data for this breakdown yet.</p>`;

  const labelFn = breakdown === "byMonth" ? monthLabel : (k => String(k));
  const maxCount = Math.max(...rows.map(r => r.count), 1);
  const rowHeight = 34;
  const chartWidth = 640;
  const labelWidth = 170;
  const barMaxWidth = chartWidth - labelWidth - 50;
  const height = rows.length * rowHeight + 12;

  const bars = rows
    .map((r, i) => {
      const y = i * rowHeight;
      const barWidth = Math.max(4, (r.count / maxCount) * barMaxWidth);
      const label = labelFn(r.key);
      return `
        <text x="${labelWidth - 10}" y="${y + 20}" text-anchor="end" font-size="12" font-family="Inter, sans-serif" fill="var(--text)">${label}</text>
        <rect x="${labelWidth}" y="${y + 6}" width="${barWidth}" height="20" rx="3" fill="var(--wine)"/>
        <text x="${labelWidth + barWidth + 8}" y="${y + 20}" font-size="12" font-family="'IBM Plex Mono', monospace" fill="var(--text-muted)">${r.count}</text>
      `;
    })
    .join("");

  return `
    <div class="form-card" style="overflow-x: auto;">
      <h4 style="margin: 0 0 16px; font-size: 0.95rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted);">${titles[breakdown] || breakdown}</h4>
      <svg viewBox="0 0 ${chartWidth} ${height}" width="100%" style="max-width: ${chartWidth}px; display:block;">${bars}</svg>
    </div>
  `;
}

// Plain-text (tab-separated) rendering of a summary result, for the copy-to-clipboard button.
function summaryToPlainText(entity, breakdown, data) {
  const entityLabel = entity === "orders" ? "Orders" : "Users";
  if (breakdown === "total") {
    return `${entityLabel} summary — Total\n${data.total}`;
  }
  const titles = {
    byState: "State",
    byCity: "City",
    byYear: "Year",
    byMonth: "Year-Month",
    byBook: "Book",
    byLanguage: "Language",
  };
  const monthLabel = (ym) => {
    const [y, m] = ym.split("-");
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, { year: "numeric", month: "long" });
  };
  const rows = data[breakdown] || [];
  const labelFn = breakdown === "byMonth" ? monthLabel : (k => String(k));
  const header = `${titles[breakdown] || breakdown}\tCount`;
  const lines = rows.map(r => `${labelFn(r.key)}\t${r.count}`);
  return [`${entityLabel} summary — ${titles[breakdown] || breakdown}`, header, ...lines].join("\n");
}

async function initAdminSummaryPage() {
  const viewBtn = document.querySelector("[data-summary-view-btn]");
  const chartBtn = document.querySelector("[data-summary-chart-btn]");
  const copyBtn = document.querySelector("[data-summary-copy-btn]");
  const resultEl = document.querySelector("[data-summary-result]");
  if (!viewBtn || !resultEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");

  const entitySelect = document.querySelector("#summary-entity");
  const breakdownSelect = document.querySelector("#summary-breakdown");
  const ordersOnlyOptions = Array.from(breakdownSelect.querySelectorAll("[data-orders-only]"));
  let mode = "grid"; // "grid" | "chart"

  function syncBreakdownOptions() {
    const isOrders = entitySelect.value === "orders";
    ordersOnlyOptions.forEach(opt => {
      opt.hidden = !isOrders;
      opt.disabled = !isOrders;
    });
    // If Book/Language wise was selected and the user switched back to Users, fall back to Total.
    if (!isOrders && ordersOnlyOptions.some(opt => opt.value === breakdownSelect.value)) {
      breakdownSelect.value = "total";
    }
  }
  entitySelect.addEventListener("change", syncBreakdownOptions);
  syncBreakdownOptions();

  let lastData = null;

  async function runSummary() {
    const entity = entitySelect.value;
    const breakdown = breakdownSelect.value;
    resultEl.innerHTML = `<p class="center-note skeleton">Loading…</p>`;
    try {
      const res = await fetch(`/api/admin/summary?entity=${entity}`);
      if (res.status === 403) {
        showState("forbidden");
        return;
      }
      const data = await res.json();
      lastData = data;
      resultEl.innerHTML = mode === "chart" ? summaryChartHTML(entity, breakdown, data) : summaryResultHTML(entity, breakdown, data);
    } catch (e) {
      resultEl.innerHTML = `<p class="center-note">Couldn't load that summary right now.</p>`;
    }
  }

  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      if (!lastData) return;
      const text = summaryToPlainText(entitySelect.value, breakdownSelect.value, lastData);
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.classList.remove("btn-outline");
        copyBtn.classList.add("btn-primary");
        setTimeout(() => {
          copyBtn.classList.remove("btn-primary");
          copyBtn.classList.add("btn-outline");
        }, 900);
      } catch (e) {
        alert("Could not copy to clipboard in this browser.");
      }
    });
  }

  function setActiveModeButton() {
    viewBtn.classList.toggle("btn-primary", mode === "grid");
    viewBtn.classList.toggle("btn-outline", mode !== "grid");
    chartBtn.classList.toggle("btn-primary", mode === "chart");
    chartBtn.classList.toggle("btn-outline", mode !== "chart");
  }

  viewBtn.addEventListener("click", () => {
    mode = "grid";
    setActiveModeButton();
    runSummary();
  });
  chartBtn.addEventListener("click", () => {
    mode = "chart";
    setActiveModeButton();
    runSummary();
  });

  setActiveModeButton();
  breakdownSelect.addEventListener("change", runSummary); // keep the displayed data (and what Copy grabs) in sync with the dropdown
  runSummary(); // show something on first load
}

// ============ Admin: Carousel management page ============
function carouselManageItemHTML(slide, index, total) {
  return `
    <div class="carousel-manage-item">
      <img class="carousel-manage-thumb" src="${slide.imagePath}" alt="" />
      <div class="carousel-manage-meta">
        <p><strong>${slide.caption || "(no caption)"}</strong></p>
        <p>${slide.linkUrl || "No link"}</p>
      </div>
      <div class="carousel-manage-actions">
        <button type="button" data-move="up" data-id="${slide.id}" ${index === 0 ? "disabled" : ""} aria-label="Move up">&uarr;</button>
        <button type="button" data-move="down" data-id="${slide.id}" ${index === total - 1 ? "disabled" : ""} aria-label="Move down">&darr;</button>
        <button type="button" data-remove-slide="${slide.id}" aria-label="Remove">&times;</button>
      </div>
    </div>
  `;
}

async function initAdminCarouselPage() {
  const form = document.querySelector("[data-carousel-form]");
  const listEl = document.querySelector("[data-carousel-list]");
  if (!form || !listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }
  showState("ready");

  async function loadSlides() {
    try {
      const res = await fetch("/api/carousel");
      const slides = await res.json();
      listEl.innerHTML = slides.length
        ? slides.map((s, i) => carouselManageItemHTML(s, i, slides.length)).join("")
        : `<p class="center-note">No slides yet — add one above.</p>`;

      listEl.querySelectorAll("[data-move]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/carousel/${btn.dataset.id}/move`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ direction: btn.dataset.move }),
            });
            loadSlides();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });

      listEl.querySelectorAll("[data-remove-slide]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/carousel/${btn.dataset.removeSlide}`, { method: "DELETE" });
            loadSlides();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      listEl.innerHTML = `<p class="center-note">Couldn't load slides right now.</p>`;
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Uploading…";

    try {
      const res = await fetch("/api/admin/carousel", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add that image.");
      status.textContent = "Added.";
      status.className = "form-status show ok";
      form.reset();
      loadSlides();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Add to carousel";
    }
  });

  loadSlides();
}


// ============ Admin: Edit Book page ============
function initAdminEditBookPage() {
  const form = document.querySelector("[data-edit-book-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "not-found", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const pathParts = window.location.pathname.split("/"); // "", "admin", "books", ":id", "edit"
  const bookId = pathParts[3];

  (async () => {
    try {
      const res = await fetch(`/api/books/${bookId}`);
      if (!res.ok) {
        showState("not-found");
        return;
      }
      const book = await res.json();
      showState("ready");

      form.querySelector("#title").value = book.title || "";
      form.querySelector("#category").value = book.genre || "";
      form.querySelector("#shortDescription").value = book.blurb || "";
      // The long description falls back to the blurb when not explicitly set (see server.js) —
      // so only prefill this field when it actually holds something distinct from the blurb.
      form.querySelector("#description").value = (book.description && book.description !== book.blurb) ? book.description : "";
      form.querySelector("#price").value = book.price || 0;
      form.querySelector("#priceLabel").value = book.priceLabel || "";
      form.querySelector("#author").value = book.author || "";
      form.querySelector("#publishingDate").value = book.publishingDate ? book.publishingDate.slice(0, 10) : "";
      form.querySelector("#pageCount").value = book.pageCount || "";
      form.querySelector("#language").value = book.language || (book.languages ? book.languages[0] : "") || "";

      form.querySelector("[data-current-cover]").textContent = book.coverImage
        ? "A cover image is currently uploaded."
        : "No cover image uploaded — showing a placeholder gradient.";
      form.querySelector("[data-current-ebook]").textContent = book.ebookFile ? "An e-book PDF is currently uploaded." : "No e-book uploaded.";
      form.querySelector("[data-current-audio]").textContent = book.audioFile ? "An audiobook file is currently uploaded." : "No audiobook uploaded.";
      form.querySelector("#hardCopyAvailable").checked = !!book.hardCopyAvailable;
      form.querySelector("#currentStock").value = book.currentStock || 0;
      form.querySelector("#tag").value = book.tag || "";
      form.querySelector("#isActive").checked = !!book.isActive;
      const setSizeLabel = form.querySelector("[data-current-set-size]");
      if (setSizeLabel) setSizeLabel.textContent = book.setSize > 0 ? `${book.setSize} (multi-book set)` : "0 (regular single book)";
      const downloadsEl = form.querySelector("[data-current-downloads]");
      if (downloadsEl) downloadsEl.textContent = book.downloads || 0;

      const setItemsLink = form.querySelector("[data-set-items-link]");
      const setItemsWrap = form.querySelector("[data-set-items-link-wrap]");
      if (setItemsLink && setItemsWrap) {
        setItemsLink.href = `/admin/books/${book.id}/set-items`;
        setItemsWrap.style.display = "";
      }

      const viewLink = form.querySelector("[data-view-book]");
      if (viewLink) viewLink.href = `/book/${book.id}`;
    } catch (e) {
      showState("not-found");
    }
  })();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving…";

    try {
      const res = await fetch(`/api/admin/books/${bookId}`, {
        method: "PUT",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save changes.");

      status.textContent = "Saved. Redirecting to the book list…";
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = "/admin/books"), 900);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      submitBtn.disabled = false;
      submitBtn.textContent = "Save changes";
    }
  });
}


// ============ Admin: manage volumes within a book set ============
function adminSetItemRowHTML(item, bookId) {
  return `
    <div class="carousel-manage-item">
      <div class="carousel-manage-meta">
        <strong>#${item.bookNo} — ${item.title}</strong>
        <p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0 0;">
          ${item.ebookFile ? `<a href="${item.ebookFile}" target="_blank" style="color: var(--wine);">View e-book</a>` : "No e-book file attached."}
        </p>
      </div>
      <button type="button" class="link-btn" data-remove-set-item="${item.id}" data-book-id="${bookId}">Remove</button>
    </div>
  `;
}

function initAdminBookSetItemsPage() {
  const form = document.querySelector("[data-add-set-item-form]");
  if (!form) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "not-found", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  const pathParts = window.location.pathname.split("/"); // "", "admin", "books", ":id", "set-items"
  const bookId = pathParts[3];
  const listEl = document.querySelector("[data-set-items-list]");
  const backLink = document.querySelector("[data-back-to-book-link]");
  if (backLink) backLink.href = `/admin/books/${bookId}/edit`;

  async function loadBookAndItems() {
    try {
      const bookRes = await fetch(`/api/books/${bookId}`);
      if (!bookRes.ok) {
        showState("not-found");
        return;
      }
      const book = await bookRes.json();
      showState("ready");

      const label = document.querySelector("[data-set-book-title-label]");
      if (label) label.textContent = book.title;

      const sizeNote = document.querySelector("[data-set-size-note]");
      if (sizeNote) {
        sizeNote.textContent = book.setSize > 0
          ? `This book's set size is ${book.setSize}.`
          : `This book's set size is currently 0 — set it above 0 on the book's edit page for it to display as a set on the site.`;
      }

      const items = await (await fetch(`/api/books/${bookId}/set-items`)).json();
      listEl.innerHTML = items.length
        ? `<div class="carousel-manage-list">${items.map(i => adminSetItemRowHTML(i, bookId)).join("")}</div>`
        : `<p class="center-note">No volumes added yet.</p>`;

      listEl.querySelectorAll("[data-remove-set-item]").forEach(btn => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await fetch(`/api/admin/books/${btn.dataset.bookId}/set-items/${btn.dataset.removeSetItem}`, { method: "DELETE" });
            loadBookAndItems();
          } catch (e) {
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      showState("not-found");
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;

    try {
      const res = await fetch(`/api/admin/books/${bookId}/set-items`, {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add that volume.");
      status.textContent = "Added.";
      status.className = "form-status show ok";
      form.reset();
      loadBookAndItems();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
    }
  });

  showState("loading");
  loadBookAndItems();
}


// ============ One-click "Add to my orders" button (book detail page) ============
function initOrderAction() {
  const button = document.querySelector("[data-order-book-button]");
  if (!button) return;

  button.addEventListener("click", async () => {
    const wrap = button.closest("[data-order-action]");
    const status = wrap.querySelector(".form-status");
    const picker = wrap.querySelector("[data-set-order-picker]");
    let quantity = 1;
    let setItems;

    if (picker && picker.style.display !== "none") {
      setItems = Array.from(wrap.querySelectorAll("[data-set-order-checkbox]:checked")).map(cb => Number(cb.value));
      if (!setItems.length) {
        status.textContent = "Select at least one book from the set.";
        status.className = "form-status show err";
        return;
      }
    } else {
      const quantityInput = wrap.querySelector("[data-order-quantity]");
      quantity = Math.max(1, parseInt(quantityInput ? quantityInput.value : "1", 10) || 1);
    }
    status.className = "form-status";
    button.disabled = true;

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookId: button.dataset.bookId, quantity, setItems }),
      });
      const data = await res.json();
      if (res.status === 401) {
        status.textContent = "Please log in first — redirecting…";
        status.className = "form-status show err";
        const redirect = encodeURIComponent(window.location.pathname + window.location.search + "#order");
        setTimeout(() => (window.location.href = `/login?redirect=${redirect}`), 900);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Could not add that to your orders.");
      button.textContent = "Added to my orders ✓";
      status.textContent = "Confirm it any time from My Orders — nothing ships until you check out.";
      status.className = "form-status show ok";
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      button.disabled = false;
    }
  });
}

// ============ Contact page: previous messages + admin responses ============
function escapeContactHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function myContactMessageHTML(m) {
  const replied = m.status === "Responded" && m.response;
  const badge = replied
    ? `<span class="status-badge" style="background: var(--sage);">Replied</span>`
    : `<span class="status-badge" style="background: var(--gold);">Awaiting reply</span>`;
  return `
    <div class="order-card">
      <div class="order-card-top">
        <h3>${escapeContactHtml(m.reason)}</h3>
        ${badge}
      </div>
      <p class="order-meta">Sent ${formatDate(m.createdAt)}</p>
      <p class="contact-msg-text">${escapeContactHtml(m.message)}</p>
      ${replied ? `
        <div class="contact-reply">
          <div class="contact-reply-label">Reply from Veer Gautam${m.respondedAt ? ` · ${formatDate(m.respondedAt)}` : ""}</div>
          <p class="contact-msg-text" style="margin: 6px 0 0;">${escapeContactHtml(m.response)}</p>
        </div>` : ""}
    </div>
  `;
}

// Returns a refresh function so the form can reload the list right after a new message is sent.
function initMyContactMessages() {
  const section = document.querySelector("[data-my-messages]");
  const list = document.querySelector("[data-my-messages-list]");
  if (!section || !list || !currentUser) return async () => {};

  async function load() {
    try {
      const res = await fetch("/api/contact/mine");
      if (!res.ok) throw new Error();
      const messages = await res.json();
      list.innerHTML = messages.length
        ? messages.map(myContactMessageHTML).join("")
        : `<p class="center-note">You haven't sent us any messages yet.</p>`;
    } catch (err) {
      list.innerHTML = `<p class="center-note">Couldn't load your messages right now. Please refresh to try again.</p>`;
    }
  }
  load();
  return load;
}

// ============ Contact message form ============
function initContactForm() {
  const form = document.querySelector("[data-contact-form]");
  if (!form) return;
  const refreshMyMessages = initMyContactMessages();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    status.className = "form-status";
    const payload = Object.fromEntries(new FormData(form).entries());

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 401) {
        status.textContent = "Please log in first — redirecting…";
        status.className = "form-status show err";
        const redirect = encodeURIComponent(window.location.pathname + window.location.search);
        setTimeout(() => (window.location.href = `/login?redirect=${redirect}`), 900);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Something went wrong sending that.");
      status.textContent = "Thanks — we've got your message and will follow up.";
      status.className = "form-status show ok";
      form.reset();
      refreshMyMessages();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });
}

// ============ Donate page ============
function donationCardHTML(donation) {
  return `
    <div class="donation-card">
      <div>
        <div class="donation-card-amount">₹${donation.amount}</div>
        <div class="donation-card-meta">${donation.purpose}${donation.eventName ? ` · ${donation.eventName}` : ""}</div>
        <div class="donation-card-meta">UPI: ${donation.upiTransactionId} · ${formatDate(donation.createdAt)}</div>
        ${donation.comments ? `<div class="donation-card-meta" style="margin-top: 4px;">${donation.comments}</div>` : ""}
      </div>
      ${donation.screenshotImage ? `<a href="${donation.screenshotImage}" target="_blank" class="link-btn">View screenshot</a>` : ""}
    </div>
  `;
}

function initDonatePage() {
  const form = document.querySelector("[data-donation-form]");
  if (!form) return; // not this page

  // Populate the "related event" dropdown with events that haven't ended yet.
  (async () => {
    const eventSelect = document.querySelector("#eventName");
    if (!eventSelect) return;
    try {
      const res = await fetch("/api/events");
      const events = await res.json();
      const now = new Date();
      const upcoming = events.filter(e => new Date(e.endDate) >= now);
      upcoming.forEach(e => {
        const opt = document.createElement("option");
        opt.value = e.title;
        opt.textContent = `${e.title} (${formatDate(e.startDate)})`;
        eventSelect.appendChild(opt);
      });
    } catch (e) {
      // fine to leave the dropdown at just "Not applicable"
    }
  })();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    const submitBtn = form.querySelector("button[type='submit']");
    status.className = "form-status";
    submitBtn.disabled = true;

    try {
      const res = await fetch("/api/donations", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not record that donation.");
      status.textContent = "Thank you — your donation has been recorded.";
      status.className = "form-status show ok";
      form.reset();
      loadMyDonations();
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    } finally {
      submitBtn.disabled = false;
    }
  });

  async function loadMyDonations() {
    const section = document.querySelector("[data-my-donations-section]");
    const listEl = document.querySelector("[data-my-donations-list]");
    if (!section || !listEl || !currentUser) return;
    try {
      const res = await fetch("/api/donations/mine");
      if (!res.ok) return;
      const donations = await res.json();
      section.style.display = "";
      listEl.innerHTML = donations.length
        ? donations.map(donationCardHTML).join("")
        : `<p class="center-note">No donations recorded yet.</p>`;
    } catch (e) {
      // quietly skip — this section is supplementary
    }
  }

  loadMyDonations();
}

// ============ Admin: contact messages ============
function contactCardHTML(msg) {
  const responded = msg.status === "Responded";
  const isTestimonial = msg.reason === "Testimonials";
  return `
    <div class="contact-card" data-contact-card="${msg.id}">
      <div class="contact-card-top">
        <div>
          <span class="status-badge" style="${responded ? "background: var(--sage);" : "background: var(--wine);"}">${msg.status}</span>
          <span style="margin-left: 8px; font-weight: 600;">${msg.reason}</span>
        </div>
        <span class="contact-date" style="font-family:'IBM Plex Mono', monospace; font-size:0.76rem; color: var(--text-muted);">${formatDate(msg.createdAt)}</span>
      </div>
      <p class="contact-meta">${msg.name} · ${msg.username} · ${msg.mobile} · ${msg.email}</p>
      <p style="margin: 0 0 4px;">${msg.message}</p>
      ${responded ? `
        <div class="contact-response">
          <strong>Response:</strong> ${msg.response}
          <p style="color: var(--text-muted); font-size: 0.78rem; margin: 4px 0 0;">Sent ${formatDate(msg.respondedAt)}</p>
          ${isTestimonial ? `
            <div style="margin-top: 12px; display:flex; align-items:center; gap: 10px;">
              <span style="font-size: 0.8rem; color: var(--text-muted);">${msg.showOnHome ? "Visible on home page" : "Hidden from home page"}</span>
              <button type="button" class="btn btn-outline" data-toggle-home-btn data-contact-id="${msg.id}" data-show-on-home="${msg.showOnHome ? "1" : "0"}" style="padding: 6px 14px; font-size: 0.78rem;">
                ${msg.showOnHome ? "Remove from home page" : "Show on home page"}
              </button>
            </div>
          ` : ""}
        </div>
      ` : `
        <div class="contact-response">
          <form data-respond-form data-contact-id="${msg.id}">
            <div class="field" style="margin-bottom: 10px;">
              <label>Response</label>
              <textarea name="response" required placeholder="Write a reply…"></textarea>
            </div>
            <button type="submit" class="btn btn-primary" style="padding: 8px 16px; font-size: 0.82rem;">Send & mark responded</button>
            <p class="form-status"></p>
          </form>
        </div>
      `}
    </div>
  `;
}

async function initAdminContactPage() {
  const listEl = document.querySelector("[data-contact-list]");
  if (!listEl) return; // not the admin contact page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  let allMessages = [];
  let currentStatusFilter = "All";
  let currentReasonFilter = "";
  let searchQuery = "";
  const filterRow = document.querySelector("[data-contact-filter-row]");
  const reasonFilter = document.querySelector("[data-reason-filter]");

  function currentFilteredMessages() {
    let filtered = currentStatusFilter === "All" ? allMessages : allMessages.filter(m => m.status === currentStatusFilter);
    if (currentReasonFilter) filtered = filtered.filter(m => m.reason === currentReasonFilter);
    return filtered.filter(m => matchesFreeText(m, searchQuery));
  }

  function renderFilters() {
    const statuses = ["All", "New", "Responded"];
    filterRow.innerHTML = statuses
      .map(s => `<button class="filter-chip ${s === currentStatusFilter ? "active" : ""}" data-status="${s}">${s}</button>`)
      .join("");
    filterRow.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      filterRow.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      currentStatusFilter = chip.dataset.status;
      renderList(currentFilteredMessages());
    });
  }

  function renderList(messages) {
    if (!messages.length) {
      listEl.innerHTML = `<p class="center-note">No messages match this view.</p>`;
      return;
    }
    listEl.innerHTML = messages.map(contactCardHTML).join("");

    listEl.querySelectorAll("[data-respond-form]").forEach(form => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const status = form.querySelector(".form-status");
        const submitBtn = form.querySelector("button[type='submit']");
        status.className = "form-status";
        submitBtn.disabled = true;
        try {
          const response = form.querySelector("textarea[name='response']").value;
          const res = await fetch(`/api/admin/contact/${form.dataset.contactId}/respond`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ response }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Could not send that response.");
          const msg = allMessages.find(m => String(m.id) === String(form.dataset.contactId));
          if (msg) {
            msg.status = "Responded";
            msg.response = data.message.response;
            msg.respondedAt = data.message.respondedAt;
          }
          renderList(currentFilteredMessages());
        } catch (err) {
          status.textContent = err.message;
          status.className = "form-status show err";
          submitBtn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll("[data-toggle-home-btn]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          const nextValue = btn.dataset.showOnHome !== "1";
          const res = await fetch(`/api/admin/contact/${btn.dataset.contactId}/home-visibility`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ showOnHome: nextValue }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Could not update that.");
          const msg = allMessages.find(m => String(m.id) === String(btn.dataset.contactId));
          if (msg) msg.showOnHome = data.message.showOnHome;
          renderList(currentFilteredMessages());
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      });
    });
  }

  async function loadMessages() {
    const res = await fetch("/api/admin/contact");
    if (res.status === 403) {
      showState("forbidden");
      return;
    }
    allMessages = await res.json();
    showState("ready");
    renderFilters();
    renderList(currentFilteredMessages());
  }

  if (reasonFilter) {
    reasonFilter.addEventListener("change", () => {
      currentReasonFilter = reasonFilter.value;
      renderList(currentFilteredMessages());
    });
  }
  attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
    searchQuery = query;
    renderList(currentFilteredMessages());
  });

  wireCopyListButton(
    document.querySelector("[data-copy-list-btn]"),
    ["Date", "Reason", "Name", "Username", "Mobile", "Email", "Message", "Status"],
    currentFilteredMessages,
    (msg) => [formatDate(msg.createdAt), msg.reason, msg.name, msg.username, msg.mobile, msg.email, msg.message, msg.status]
  );

  showState("loading");
  loadMessages();
}

// ============ Admin: donations ============
function adminDonationCardHTML(donation) {
  return `
    <div class="donation-card">
      <div>
        <div class="donation-card-amount">₹${donation.amount}</div>
        <div class="donation-card-meta">${donation.name} · ${donation.username} · ${donation.mobile}</div>
        <div class="donation-card-meta">${donation.purpose}${donation.eventName ? ` · ${donation.eventName}` : ""}</div>
        <div class="donation-card-meta">UPI: ${donation.upiTransactionId} · ${formatDate(donation.createdAt)}</div>
        ${donation.comments ? `<div class="donation-card-meta" style="margin-top: 4px;">${donation.comments}</div>` : ""}
      </div>
      ${donation.screenshotImage ? `<a href="${donation.screenshotImage}" target="_blank" class="link-btn">View screenshot</a>` : ""}
    </div>
  `;
}

async function initAdminDonationsPage() {
  const listEl = document.querySelector("[data-donations-list]");
  if (!listEl) return; // not this page

  const states = ["loading", "logged-out", "forbidden", "ready"];
  function showState(state) {
    states.forEach(s => {
      const el = document.querySelector(`[data-admin-state='${s}']`);
      if (el) el.style.display = s === state ? "" : "none";
    });
  }

  if (!currentUser) {
    showState("logged-out");
    return;
  }
  if (!currentUser.isAdmin) {
    showState("forbidden");
    return;
  }

  try {
    const res = await fetch("/api/admin/donations");
    if (res.status === 403) {
      showState("forbidden");
      return;
    }
    const allDonations = await res.json();
    showState("ready");

    let purposeFilter = "";
    let searchQuery = "";

    function currentFilteredDonations() {
      return allDonations
        .filter(d => !purposeFilter || d.purpose === purposeFilter)
        .filter(d => matchesFreeText(d, searchQuery));
    }

    function renderList() {
      const filtered = currentFilteredDonations();
      listEl.innerHTML = filtered.length
        ? filtered.map(adminDonationCardHTML).join("")
        : `<p class="center-note">No donations match this view.</p>`;
    }

    renderList();

    const purposeSelect = document.querySelector("[data-purpose-filter]");
    if (purposeSelect) {
      purposeSelect.addEventListener("change", () => {
        purposeFilter = purposeSelect.value;
        renderList();
      });
    }
    attachFreeTextSearch(document.querySelector("[data-admin-search]"), (query) => {
      searchQuery = query;
      renderList();
    });

    wireCopyListButton(
      document.querySelector("[data-copy-list-btn]"),
      ["Date", "Name", "Username", "Mobile", "Amount", "Purpose", "Event", "UPI Transaction ID", "Comments"],
      currentFilteredDonations,
      (donation) => [formatDate(donation.createdAt), donation.name, donation.username, donation.mobile, donation.amount, donation.purpose, donation.eventName, donation.upiTransactionId, donation.comments]
    );
  } catch (e) {
    listEl.innerHTML = `<p class="center-note">Couldn't load donations right now.</p>`;
  }
}

// ============ Login page (tabs: password / mobile OTP / email OTP) ============
function initLoginPage() {
  const tabs = document.querySelectorAll("[data-login-tab]");
  if (!tabs.length) return;

  const panels = document.querySelectorAll("[data-login-panel]");
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.loginTab;
      panels.forEach(p => (p.style.display = p.dataset.loginPanel === target ? "" : "none"));
    });
  });

  function redirectAfterLogin() {
    const params = new URLSearchParams(window.location.search);
    window.location.href = params.get("redirect") || "/";
  }

  function setupOtpFlow({ formStep, codeStep, identifierField, requestUrl, verifyUrl, bodyKey }) {
    let identifier = "";
    let cooldownTimer = null;

    function startCooldown(seconds) {
      const resendBtn = codeStep.querySelector("[data-resend]");
      resendBtn.disabled = true;
      let remaining = seconds;
      resendBtn.textContent = `Resend code (${remaining}s)`;
      clearInterval(cooldownTimer);
      cooldownTimer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearInterval(cooldownTimer);
          resendBtn.disabled = false;
          resendBtn.textContent = "Resend code";
        } else {
          resendBtn.textContent = `Resend code (${remaining}s)`;
        }
      }, 1000);
    }

    async function requestCode() {
      const status = formStep.querySelector(".form-status");
      status.className = "form-status";
      try {
        const res = await fetch(requestUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [bodyKey]: identifier }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not send code.");

        formStep.style.display = "none";
        codeStep.style.display = "";
        codeStep.querySelector("[data-identifier-display]").textContent = identifier;
        codeStep.querySelector("input[name='otp']").value = "";
        codeStep.querySelector(".form-status").className = "form-status";
        startCooldown(30);

        const devNote = codeStep.querySelector("[data-dev-note]");
        if (data.devOtp) {
          devNote.style.display = "block";
          devNote.textContent = `Dev mode (no provider configured): your code is ${data.devOtp}`;
        } else {
          devNote.style.display = "none";
        }
      } catch (err) {
        status.textContent = err.message;
        status.className = "form-status show err";
      }
    }

    formStep.addEventListener("submit", (e) => {
      e.preventDefault();
      identifier = formStep.querySelector(identifierField).value.trim();
      requestCode();
    });

    codeStep.querySelector("[data-resend]").addEventListener("click", () => requestCode());

    codeStep.querySelector("[data-change]").addEventListener("click", () => {
      clearInterval(cooldownTimer);
      codeStep.style.display = "none";
      formStep.style.display = "";
      formStep.querySelector(".form-status").className = "form-status";
    });

    codeStep.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = codeStep.querySelector(".form-status");
      const otp = codeStep.querySelector("input[name='otp']").value.trim();
      status.className = "form-status";
      try {
        const res = await fetch(verifyUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [bodyKey]: identifier, otp }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Verification failed.");
        redirectAfterLogin();
      } catch (err) {
        status.textContent = err.message;
        status.className = "form-status show err";
      }
    });
  }

  // Username + password
  const passwordForm = document.querySelector("[data-password-login-form]");
  if (passwordForm) {
    passwordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = passwordForm.querySelector(".form-status");
      status.className = "form-status";
      const payload = Object.fromEntries(new FormData(passwordForm).entries());
      try {
        const res = await fetch("/api/auth/login/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.needsVerification) {
            status.textContent = `${data.error} `;
            const link = document.createElement("a");
            link.href = `/signup?resume=${encodeURIComponent(data.username)}`;
            link.textContent = "Finish verification";
            link.style.color = "var(--wine)";
            link.style.fontWeight = "600";
            status.appendChild(link);
            status.className = "form-status show err";
            return;
          }
          throw new Error(data.error || "Login failed.");
        }
        redirectAfterLogin();
      } catch (err) {
        status.textContent = err.message;
        status.className = "form-status show err";
      }
    });
  }

  // Mobile or email + OTP (channel auto-detected server-side)
  const otpFormStep = document.querySelector('[data-otp-step="login-identifier"]');
  const otpCodeStep = document.querySelector('[data-otp-step="login-code"]');
  if (otpFormStep && otpCodeStep) {
    setupOtpFlow({
      formStep: otpFormStep,
      codeStep: otpCodeStep,
      identifierField: "input[name='identifier']",
      requestUrl: "/api/auth/login/otp/request-otp",
      verifyUrl: "/api/auth/login/otp/verify-otp",
      bodyKey: "identifier",
    });
  }
}

// ============ Captcha (built-in arithmetic, or Google reCAPTCHA if configured server-side) ============
async function renderCaptcha(container) {
  const configRes = await fetch("/api/captcha-config");
  const config = await configRes.json();

  if (config.provider === "recaptcha") {
    container.innerHTML = `<div class="g-recaptcha" data-sitekey="${config.siteKey}"></div>`;
    if (!window.__recaptchaScriptLoaded) {
      const script = document.createElement("script");
      script.src = "https://www.google.com/recaptcha/api.js";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
      window.__recaptchaScriptLoaded = true;
    }
    return "recaptcha";
  }

  const res = await fetch("/api/captcha");
  const data = await res.json();
  container.innerHTML = `
    <div class="captcha-box">
      <span class="captcha-question">${data.question}</span>
      <input type="text" inputmode="numeric" data-captcha-answer placeholder="Answer" required />
      <button type="button" class="link-btn" data-captcha-refresh>New question</button>
    </div>
  `;
  container.dataset.captchaId = data.captchaId;
  container.querySelector("[data-captcha-refresh]").addEventListener("click", async () => {
    const r = await fetch("/api/captcha");
    const d = await r.json();
    container.dataset.captchaId = d.captchaId;
    container.querySelector(".captcha-question").textContent = d.question;
    container.querySelector("[data-captcha-answer]").value = "";
  });
  return "builtin";
}

function getCaptchaPayload(container, provider) {
  if (provider === "recaptcha") {
    const token = window.grecaptcha ? window.grecaptcha.getResponse() : "";
    return { captchaToken: token };
  }
  return {
    captchaId: container.dataset.captchaId,
    captchaAnswer: container.querySelector("[data-captcha-answer]") ? container.querySelector("[data-captcha-answer]").value : "",
  };
}

// ============ Forgot password page ============
// ============ My Profile page ============
function initProfilePage() {
  const form = document.querySelector("[data-profile-form]");
  if (!form) return;
  if (!currentUser) return; // gateOrderForm() already hides this section for logged-out visitors

  const usernameEl = document.querySelector("[data-profile-username]");
  const currentMobileEl = document.querySelector("[data-current-mobile]");
  const currentEmailEl = document.querySelector("[data-current-email]");
  const mobileBadge = document.querySelector("[data-mobile-verified-badge]");
  const emailBadge = document.querySelector("[data-email-verified-badge]");

  function verifiedBadgeHTML(verified) {
    return verified
      ? `<span style="color: var(--sage); font-size: 0.85rem;">✓ Verified</span>`
      : `<span style="color: var(--wine); font-size: 0.85rem;">Not verified</span>`;
  }

  function paintContact(profile) {
    if (currentMobileEl) currentMobileEl.textContent = profile.mobile;
    if (currentEmailEl) currentEmailEl.textContent = profile.email;
    if (mobileBadge) mobileBadge.innerHTML = verifiedBadgeHTML(profile.mobileVerified);
    if (emailBadge) emailBadge.innerHTML = verifiedBadgeHTML(profile.emailVerified);
  }

  async function loadProfile() {
    const res = await fetch("/api/profile");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load your profile.");
    const p = data.user;
    form.querySelector("#profile-name").value = p.name || "";
    form.querySelector("#profile-address").value = p.address || "";
    form.querySelector("#profile-city").value = p.city || "";
    form.querySelector("#profile-state").value = p.state || "";
    form.querySelector("#profile-pincode").value = p.pincode || "";
    form.querySelector("#profile-age").value = p.age || "";
    form.querySelector("#profile-profession").value = p.profession || "";
    form.querySelector("#profile-language").value = p.languagePreference || "";
    if (usernameEl) usernameEl.textContent = p.username;
    paintContact(p);
    return p;
  }

  loadProfile().catch((err) => {
    const status = form.querySelector(".form-status");
    status.textContent = err.message;
    status.className = "form-status show err";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    status.className = "form-status";
    const payload = {
      name: form.querySelector("#profile-name").value.trim(),
      address: form.querySelector("#profile-address").value.trim(),
      city: form.querySelector("#profile-city").value.trim(),
      state: form.querySelector("#profile-state").value,
      pincode: form.querySelector("#profile-pincode").value.trim(),
      age: Number(form.querySelector("#profile-age").value),
      profession: form.querySelector("#profile-profession").value.trim(),
      languagePreference: form.querySelector("#profile-language").value,
    };
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save your profile.");
      currentUser = data.user;
      renderAuthNav();
      status.textContent = "Saved.";
      status.className = "form-status show ok";
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });

  // ---- Mobile change (request OTP for new number, then confirm) ----
  initProfileContactChange({
    kind: "mobile",
    inputSelector: "#new-mobile",
    startBtnSelector: "[data-start-mobile-change]",
    editStepSelector: "[data-mobile-edit-step]",
    formSelector: "[data-mobile-form]",
    cancelBtnSelector: "[data-cancel-mobile-change]",
    otpFormSelector: "[data-mobile-otp-form]",
    otpInputSelector: "#mobile-otp",
    requestUrl: "/api/profile/change-mobile/request-otp",
    confirmUrl: "/api/profile/change-mobile/confirm",
    onConfirmed: (user) => paintContact(user),
  });

  // ---- Email change (request OTP for new address, then confirm) ----
  initProfileContactChange({
    kind: "email",
    inputSelector: "#new-email",
    startBtnSelector: "[data-start-email-change]",
    editStepSelector: "[data-email-edit-step]",
    formSelector: "[data-email-form]",
    cancelBtnSelector: "[data-cancel-email-change]",
    otpFormSelector: "[data-email-otp-form]",
    otpInputSelector: "#email-otp",
    requestUrl: "/api/profile/change-email/request-otp",
    confirmUrl: "/api/profile/change-email/confirm",
    onConfirmed: (user) => paintContact(user),
  });
}

// Shared wiring for the mobile/email "change" mini-flows on the profile page: a start button
// reveals a form asking for the new value, submitting that requests an OTP to the NEW mobile/
// email (proving the user actually owns it, same as signup), and a second form confirms it.
function initProfileContactChange(cfg) {
  const startBtn = document.querySelector(cfg.startBtnSelector);
  const editStep = document.querySelector(cfg.editStepSelector);
  const form = document.querySelector(cfg.formSelector);
  const cancelBtn = document.querySelector(cfg.cancelBtnSelector);
  const otpForm = document.querySelector(cfg.otpFormSelector);
  if (!startBtn || !form || !otpForm) return;

  let pendingValue = "";

  startBtn.addEventListener("click", () => {
    editStep.style.display = "none";
    form.style.display = "";
    form.querySelector(cfg.inputSelector).value = "";
    form.querySelector(".form-status").className = "form-status";
  });

  cancelBtn.addEventListener("click", () => {
    form.style.display = "none";
    editStep.style.display = "";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector(".form-status");
    status.className = "form-status";
    pendingValue = form.querySelector(cfg.inputSelector).value.trim();
    try {
      const res = await fetch(cfg.requestUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [cfg.kind]: pendingValue }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send a verification code.");

      form.style.display = "none";
      otpForm.style.display = "";
      otpForm.querySelector(cfg.otpInputSelector).value = "";
      otpForm.querySelector(".form-status").className = "form-status";
      const devNote = otpForm.querySelector("[data-dev-note]");
      if (devNote) {
        if (data.devOtp) {
          devNote.textContent = `Dev mode — code: ${data.devOtp}`;
          devNote.style.display = "";
        } else {
          devNote.style.display = "none";
        }
      }
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });

  otpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = otpForm.querySelector(".form-status");
    status.className = "form-status";
    const otp = otpForm.querySelector(cfg.otpInputSelector).value.trim();
    try {
      const res = await fetch(cfg.confirmUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [cfg.kind]: pendingValue, otp }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed.");

      currentUser = data.user;
      renderAuthNav();
      cfg.onConfirmed(data.user);
      otpForm.style.display = "none";
      editStep.style.display = "";
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });
}

function initForgotPasswordPage() {
  const lookupForm = document.querySelector("[data-forgot-lookup-form]");
  if (!lookupForm) return;

  const captchaContainer = lookupForm.querySelector("[data-captcha-container]");
  let captchaProvider = "builtin";
  renderCaptcha(captchaContainer).then(p => (captchaProvider = p));

  const channelStep = document.querySelector("[data-forgot-channel-step]");
  const resetForm = document.querySelector("[data-forgot-reset-form]");
  let username = "";
  let channel = "";
  let cooldownTimer = null;

  lookupForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = lookupForm.querySelector(".form-status");
    status.className = "form-status";
    const identifier = lookupForm.querySelector("#fp-identifier").value.trim();
    const captchaPayload = getCaptchaPayload(captchaContainer, captchaProvider);

    try {
      const res = await fetch("/api/auth/forgot-password/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, ...captchaPayload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not find that account.");

      username = data.username;
      lookupForm.style.display = "none";
      channelStep.style.display = "";

      const intro = channelStep.querySelector("[data-forgot-channel-intro]");
      const buttonsWrap = channelStep.querySelector("[data-forgot-channel-buttons]");
      buttonsWrap.innerHTML = "";

      const available = [];
      if (data.channels.mobile.available) available.push({ channel: "mobile", label: `Text ${data.channels.mobile.masked}` });
      if (data.channels.email.available) available.push({ channel: "email", label: `Email ${data.channels.email.masked}` });

      if (!available.length) {
        intro.textContent = "This account has no verified mobile or email on file, so we can't send a reset code.";
        return;
      }
      intro.textContent = "Choose where to send your reset code.";
      available.forEach((opt, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = i === 0 ? "btn btn-primary" : "btn btn-outline";
        btn.textContent = opt.label;
        btn.addEventListener("click", () => requestResetOtp(opt.channel));
        buttonsWrap.appendChild(btn);
      });
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
      renderCaptcha(captchaContainer).then(p => (captchaProvider = p)); // captcha is single-use; refresh it
    }
  });

  function startCooldown(seconds) {
    const resendBtn = resetForm.querySelector("[data-resend]");
    resendBtn.disabled = true;
    let remaining = seconds;
    resendBtn.textContent = `Resend code (${remaining}s)`;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(cooldownTimer);
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend code";
      } else {
        resendBtn.textContent = `Resend code (${remaining}s)`;
      }
    }, 1000);
  }

  async function requestResetOtp(chosenChannel) {
    channel = chosenChannel;
    const status = channelStep.querySelector(".form-status");
    status.className = "form-status";
    try {
      const res = await fetch("/api/auth/forgot-password/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, channel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send code.");

      channelStep.style.display = "none";
      resetForm.style.display = "";
      resetForm.querySelector("[data-forgot-channel-label]").textContent = channel === "mobile" ? "your mobile" : "your email";
      resetForm.querySelector("#fp-otp").value = "";
      resetForm.querySelector(".form-status").className = "form-status";
      startCooldown(30);

      const devNote = resetForm.querySelector("[data-dev-note]");
      if (data.devOtp) {
        devNote.style.display = "block";
        devNote.textContent = `Dev mode (no provider configured): your code is ${data.devOtp}`;
      } else {
        devNote.style.display = "none";
      }
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  }

  resetForm.querySelector("[data-resend]").addEventListener("click", () => requestResetOtp(channel));

  resetForm.querySelector("[data-change]").addEventListener("click", () => {
    clearInterval(cooldownTimer);
    resetForm.style.display = "none";
    channelStep.style.display = "";
  });

  resetForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = resetForm.querySelector(".form-status");
    status.className = "form-status";
    const otp = resetForm.querySelector("#fp-otp").value.trim();
    const newPassword = resetForm.querySelector("#fp-new-password").value;
    const confirmPassword = resetForm.querySelector("#fp-confirm-password").value;

    if (newPassword !== confirmPassword) {
      status.textContent = "Passwords don't match.";
      status.className = "form-status show err";
      return;
    }

    try {
      const res = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, channel, otp, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not reset password.");

      status.textContent = "Password updated. Redirecting to log in…";
      status.className = "form-status show ok";
      setTimeout(() => (window.location.href = "/login"), 1200);
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });
}


function initSignupPage() {
  const accountForm = document.querySelector("[data-signup-form]");
  if (!accountForm) return;

  const verifyChoice = document.querySelector("[data-verify-choice]");
  const verifyOtpStep = document.querySelector("[data-verify-otp-step]");
  let signupUsername = "";
  let signupChannel = "";
  let cooldownTimer = null;

  // Resuming verification for an account that signed up but never finished (e.g. from a login error link)
  const params = new URLSearchParams(window.location.search);
  const resumeUsername = params.get("resume");
  if (resumeUsername) {
    accountForm.style.display = "none";
    signupUsername = resumeUsername;
    verifyChoice.style.display = "";
    verifyChoice.querySelector("[data-verify-username]").textContent = resumeUsername;
  }

  accountForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = accountForm.querySelector(".form-status");
    status.className = "form-status";
    const payload = Object.fromEntries(new FormData(accountForm).entries());

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create account.");

      signupUsername = data.username;
      accountForm.style.display = "none";
      verifyChoice.style.display = "";
      verifyChoice.querySelector("[data-verify-username]").textContent = signupUsername;
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });

  function startCooldown(seconds) {
    const resendBtn = verifyOtpStep.querySelector("[data-resend]");
    resendBtn.disabled = true;
    let remaining = seconds;
    resendBtn.textContent = `Resend code (${remaining}s)`;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(cooldownTimer);
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend code";
      } else {
        resendBtn.textContent = `Resend code (${remaining}s)`;
      }
    }, 1000);
  }

  async function requestVerifyOtp() {
    const status = verifyChoice.querySelector(".form-status");
    status.className = "form-status";
    try {
      const res = await fetch("/api/auth/signup/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: signupUsername, channel: signupChannel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send code.");

      verifyChoice.style.display = "none";
      verifyOtpStep.style.display = "";
      verifyOtpStep.querySelector("[data-verify-channel-label]").textContent = signupChannel === "mobile" ? "your mobile number" : "your email";
      verifyOtpStep.querySelector("input[name='otp']").value = "";
      verifyOtpStep.querySelector(".form-status").className = "form-status";
      startCooldown(30);

      const devNote = verifyOtpStep.querySelector("[data-dev-note]");
      if (data.devOtp) {
        devNote.style.display = "block";
        devNote.textContent = `Dev mode (no provider configured): your code is ${data.devOtp}`;
      } else {
        devNote.style.display = "none";
      }
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  }

  verifyChoice.querySelectorAll("[data-verify-channel-btn]").forEach(btn => {
    btn.addEventListener("click", () => {
      signupChannel = btn.dataset.verifyChannelBtn;
      requestVerifyOtp();
    });
  });

  verifyOtpStep.querySelector("[data-resend]").addEventListener("click", () => requestVerifyOtp());

  verifyOtpStep.querySelector("[data-change]").addEventListener("click", () => {
    clearInterval(cooldownTimer);
    verifyOtpStep.style.display = "none";
    verifyChoice.style.display = "";
  });

  verifyOtpStep.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = verifyOtpStep.querySelector(".form-status");
    const otp = verifyOtpStep.querySelector("input[name='otp']").value.trim();
    status.className = "form-status";
    try {
      const res = await fetch("/api/auth/signup/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: signupUsername, channel: signupChannel, otp }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed.");
      window.location.href = "/";
    } catch (err) {
      status.textContent = err.message;
      status.className = "form-status show err";
    }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await fetchAuthState();
  renderAuthNav();
  initHomeCarousel();
  initHomeTestimonials();
  initHomeBooks();
  initBooksPage();
  await initBookDetail();
  gateOrderForm();
  initOrderAction();
  initContactForm();
  initDonatePage();
  initLoginPage();
  initSignupPage();
  initForgotPasswordPage();
  initMyOrdersPage();
  initProfilePage();
  initAdminPage();
  initAdminHubPage();
  initAdminContactPage();
  initAdminDonationsPage();
  initAdminAddBookPage();
  initAdminBooksListPage();
  initAdminEditBookPage();
  initAdminBookSetItemsPage();
  initAdminUsersPage();
  initAdminSummaryPage();
  initAdminCarouselPage();
  initDivineBlessingsPage();
  initDivineBlessingDetailPage();
  initAdminDivineBlessingsPage();
  initAdminAddDivineBlessingPage();
  initAdminEditDivineBlessingPage();
  initEventsPage();
  initEventDetailPage();
  initAdminEventsPage();
  initAdminAddEventPage();
  initAdminEditEventPage();
  initAdminEventDetailsPage();
});
