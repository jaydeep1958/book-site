// ============ SQLite persistence layer ============
// Replaces the old data/*.json + fs.readFileSync/writeFileSync approach.
// better-sqlite3 is synchronous (matches the sync style the rest of the app already used)
// and gives us real transactions, atomic writes, and race-free autoincrement IDs —
// none of which plain JSON files could offer.
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, "veergautam.db");

const db = new Database(DB_PATH);

// WAL mode: readers don't block writers and vice versa — this is what actually fixes the
// "two requests write the same file at once and corrupt it" problem the JSON version had.
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS counters (
    name   TEXT PRIMARY KEY,
    value  INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS users (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    address             TEXT NOT NULL,
    city                TEXT NOT NULL,
    state               TEXT NOT NULL,
    pincode             TEXT NOT NULL,									  
    username            TEXT NOT NULL,
    passwordHash        TEXT NOT NULL,
    mobile              TEXT NOT NULL,
    email               TEXT NOT NULL,
    languagePreference  TEXT NOT NULL,
    age                 INTEGER NOT NULL,
    profession          TEXT NOT NULL,
    mobileVerified      INTEGER NOT NULL DEFAULT 0,
    emailVerified       INTEGER NOT NULL DEFAULT 0,
    createdAt           TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_ci ON users (username COLLATE NOCASE);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_mobile ON users (mobile);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_ci ON users (email COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS books (
    id                  TEXT PRIMARY KEY,
    title               TEXT NOT NULL,
    genre               TEXT NOT NULL,
    blurb               TEXT NOT NULL,
    description         TEXT NOT NULL,
    author              TEXT NOT NULL,
    publishingDate      TEXT NOT NULL,
    pageCount           INTEGER NOT NULL,
    language            TEXT NOT NULL,
    currentStock        INTEGER NOT NULL DEFAULT 0,												   
    coverImage          TEXT,
    ebookFile           TEXT,
    audioFile           TEXT,
    price               REAL NOT NULL DEFAULT 0,
    priceLabel          TEXT,
    cover               TEXT,
    hardCopyAvailable   INTEGER NOT NULL DEFAULT 1,
    downloads           INTEGER NOT NULL DEFAULT 0,
    tag                 TEXT,
    isActive            INTEGER NOT NULL DEFAULT 1,
    createdAt           TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A "set" is just a regular book with setSize > 0; each row here is one volume within that
  -- set (its own number, title, and optional individual e-book file).
  CREATE TABLE IF NOT EXISTS book_set_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    bookId      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    bookNo      INTEGER NOT NULL,
    title       TEXT NOT NULL,
    ebookFile   TEXT,
    createdAt   TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_set_items_bookId ON book_set_items (bookId);

  -- Name/address/username/mobile/email are intentionally NOT stored here — they're looked up
  -- live from the users table via userId, so an order always reflects the account's current
  -- details instead of a stale snapshot, and isn't duplicating data that already lives in users.
  CREATE TABLE IF NOT EXISTS orders (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    bookId           TEXT NOT NULL,
    bookTitle        TEXT NOT NULL,
    userId           TEXT NOT NULL REFERENCES users(id),
    quantity         INTEGER NOT NULL DEFAULT 1,
    status           TEXT NOT NULL,
    confirmed        INTEGER NOT NULL DEFAULT 0,
    createdAt        TEXT NOT NULL,
    checkedOutAt     TEXT,
    shippingCompany  TEXT,
    shippingDate     TEXT,
    billNo           TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_orders_userId ON orders (userId);
  CREATE INDEX IF NOT EXISTS idx_orders_confirmed ON orders (confirmed);

  CREATE TABLE IF NOT EXISTS book_feedback (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    bookId     TEXT NOT NULL REFERENCES books(id),
    userId     TEXT NOT NULL REFERENCES users(id),
    rating     INTEGER NOT NULL,
    comment    TEXT,
    createdAt  TEXT NOT NULL,
    updatedAt  TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_book_user ON book_feedback (bookId, userId);
  CREATE INDEX IF NOT EXISTS idx_feedback_bookId ON book_feedback (bookId);

  CREATE TABLE IF NOT EXISTS contact_messages (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    userId        TEXT NOT NULL REFERENCES users(id),
    reason        TEXT NOT NULL,
    message       TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'New',
    response      TEXT,
    showOnHome    INTEGER NOT NULL DEFAULT 1,
    createdAt     TEXT NOT NULL,
    respondedAt   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_contact_status ON contact_messages (status);

  CREATE TABLE IF NOT EXISTS donations (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    userId            TEXT NOT NULL REFERENCES users(id),
    purpose           TEXT NOT NULL,
    amount            REAL NOT NULL,
    upiTransactionId  TEXT NOT NULL,
    screenshotImage   TEXT,
    comments          TEXT,
    eventName         TEXT,
    createdAt         TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_donations_userId ON donations (userId);

  CREATE TABLE IF NOT EXISTS carousel (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    imagePath  TEXT NOT NULL,
    caption    TEXT,
    linkUrl    TEXT,
    sortOrder  INTEGER NOT NULL,
    createdAt  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS divine_blessings (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    details      TEXT NOT NULL,
    description  TEXT,
    image        TEXT,
    createdAt    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    image        TEXT,
    startDate    TEXT NOT NULL,
    endDate      TEXT NOT NULL,
    type         TEXT NOT NULL,
    description  TEXT NOT NULL,
    createdAt    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS event_images (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    eventId      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    description  TEXT NOT NULL,
    image        TEXT NOT NULL,
    createdAt    TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_event_images_eventId ON event_images (eventId);

  CREATE TABLE IF NOT EXISTS event_videos (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    eventId           TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title             TEXT NOT NULL,
    shortDescription  TEXT NOT NULL,
    youtubeLink       TEXT NOT NULL,
    youtubeId         TEXT NOT NULL,
    createdAt         TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_event_videos_eventId ON event_videos (eventId);

  CREATE TABLE IF NOT EXISTS sessions (
    sid      TEXT PRIMARY KEY,
    sess     TEXT NOT NULL,
    expires  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires);
`);

// ---------- lightweight auto-migration ----------
// `CREATE TABLE IF NOT EXISTS` above only creates a table the *first* time this file ever runs
// against a given database — it does NOT add new columns to a table that already exists from an
// earlier version of this schema. Since this app persists data across deployments (not a fresh
// DB each time), every column added after a table's original creation needs an explicit
// ALTER TABLE here, or it silently stays missing on any database created before that column was
// added — which looks like "the feature doesn't work" even though the code is otherwise correct.
function ensureColumns(table, columns) {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}
// Applied defensively so a database created before these columns existed still gets them —
// CREATE TABLE IF NOT EXISTS above is a no-op on a table that already exists, so a column added
// after a table's first deployment must be patched in here or it silently stays missing.
ensureColumns("books", {
  setSize: "INTEGER NOT NULL DEFAULT 0",
});
ensureColumns("orders", {
  setItems: "TEXT",
  // Delivery address chosen at checkout (defaults to the account's address, but can be different).
  // NULL on orders placed before this existed — those fall back to the account's current address.
  shipName: "TEXT",
  shipAddress: "TEXT",
  shipCity: "TEXT",
  shipState: "TEXT",
  shipPincode: "TEXT",
});

// ---------- helpers ----------
function boolIn(v) {
  return v ? 1 : 0;
}
function boolOut(row) {
  return !!row;
}

// ============ Sequential, zero-padded user IDs (00001, 00002, ...) ============
// A dedicated counter (rather than users.rowid) keeps id generation decoupled from insert
// order/retries, and the increment+read happens in one transaction so concurrent signups
// can't be handed the same number.
const counterStmt = {
  ensure: db.prepare(`INSERT INTO counters (name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING`),
  increment: db.prepare(`UPDATE counters SET value = value + 1 WHERE name = ?`),
  read: db.prepare(`SELECT value FROM counters WHERE name = ?`),
};
const nextCounterTxn = db.transaction((name) => {
  counterStmt.ensure.run(name);
  counterStmt.increment.run(name);
  return counterStmt.read.get(name).value;
});
function nextUserId() {
  const seq = nextCounterTxn("users");
  return String(seq).padStart(5, "0");
}

// ============ Users ============
const stmt = {
  insertUser: db.prepare(`
    INSERT INTO users (id, name, address, city, state, pincode, username, passwordHash, mobile, email,
                        languagePreference, age, profession, mobileVerified, emailVerified, createdAt)
    VALUES (@id, @name, @address, @city, @state, @pincode, @username, @passwordHash, @mobile, @email,
            @languagePreference, @age, @profession, @mobileVerified, @emailVerified, @createdAt)
  `),
  allUsers: db.prepare(`SELECT * FROM users`),
  userByUsernameCI: db.prepare(`SELECT * FROM users WHERE username = ? COLLATE NOCASE`),
  userByMobile: db.prepare(`SELECT * FROM users WHERE mobile = ?`),
  userByEmailCI: db.prepare(`SELECT * FROM users WHERE email = ? COLLATE NOCASE`),
  userById: db.prepare(`SELECT * FROM users WHERE id = ?`),
  updateUserVerification: db.prepare(`UPDATE users SET mobileVerified = @mobileVerified, emailVerified = @emailVerified WHERE id = @id`),
  updateUserPassword: db.prepare(`UPDATE users SET passwordHash = ? WHERE id = ?`),
  usersOrderedByCreatedDesc: db.prepare(`SELECT * FROM users ORDER BY datetime(createdAt) DESC`),
  updateUserProfile: db.prepare(`
    UPDATE users SET name=@name, address=@address, city=@city, state=@state, pincode=@pincode,
      languagePreference=@languagePreference, age=@age, profession=@profession
    WHERE id=@id
  `),
  updateUserMobile: db.prepare(`UPDATE users SET mobile=@mobile, mobileVerified=@mobileVerified WHERE id=@id`),
  updateUserEmail: db.prepare(`UPDATE users SET email=@email, emailVerified=@emailVerified WHERE id=@id`),
};

function rowToUser(row) {
  if (!row) return null;
  return { ...row, mobileVerified: boolOut(row.mobileVerified), emailVerified: boolOut(row.emailVerified) };
}

function loadUsers() {
  return stmt.allUsers.all().map(rowToUser);
}
function insertUser(user) {
  stmt.insertUser.run({
    ...user,
    mobileVerified: boolIn(user.mobileVerified),
    emailVerified: boolIn(user.emailVerified),
  });
}
function findUserByUsername(username) {
  return rowToUser(stmt.userByUsernameCI.get(String(username || "")));
}
function findUserByMobile(mobile) {
  return rowToUser(stmt.userByMobile.get(mobile));
}
function findUserByEmail(email) {
  return rowToUser(stmt.userByEmailCI.get(String(email || "")));
}
function findUserById(id) {
  return rowToUser(stmt.userById.get(id));
}
function setUserVerification(id, { mobileVerified, emailVerified }) {
  const user = findUserById(id);
  stmt.updateUserVerification.run({
    id,
    mobileVerified: boolIn(mobileVerified !== undefined ? mobileVerified : user.mobileVerified),
    emailVerified: boolIn(emailVerified !== undefined ? emailVerified : user.emailVerified),
  });
}
function setUserPassword(id, passwordHash) {
  stmt.updateUserPassword.run(passwordHash, id);
}
function usersOrderedByCreatedDesc() {
  return stmt.usersOrderedByCreatedDesc.all().map(rowToUser);
}
function updateUserProfile(profile) {
  stmt.updateUserProfile.run(profile);
}
function updateUserMobile(id, mobile, mobileVerified) {
  stmt.updateUserMobile.run({ id, mobile, mobileVerified: boolIn(mobileVerified) });
}
function updateUserEmail(id, email, emailVerified) {
  stmt.updateUserEmail.run({ id, email, emailVerified: boolIn(emailVerified) });
}

// ============ Books ============
const bookStmt = {
  insert: db.prepare(`
    INSERT INTO books (id, title, genre, blurb, description, author, publishingDate, pageCount,
                        language, coverImage, ebookFile, audioFile, price, priceLabel, cover,
                        hardCopyAvailable, currentStock, downloads, tag, isActive, setSize)
    VALUES (@id, @title, @genre, @blurb, @description, @author, @publishingDate, @pageCount,
            @language, @coverImage, @ebookFile, @audioFile, @price, @priceLabel, @cover,
            @hardCopyAvailable, @currentStock, @downloads, @tag, @isActive, @setSize)
  `),
  all: db.prepare(`SELECT * FROM books ORDER BY datetime(publishingDate) DESC`),
  byGenreCI: db.prepare(`SELECT * FROM books WHERE genre = ? COLLATE NOCASE ORDER BY datetime(publishingDate) DESC`),
  byId: db.prepare(`SELECT * FROM books WHERE id = ?`),
  existsId: db.prepare(`SELECT 1 FROM books WHERE id = ?`),
  update: db.prepare(`
    UPDATE books SET title=@title, genre=@genre, blurb=@blurb, description=@description, author=@author,
      publishingDate=@publishingDate, pageCount=@pageCount, language=@language,
      coverImage=@coverImage, ebookFile=@ebookFile, audioFile=@audioFile, hardCopyAvailable=@hardCopyAvailable,
      currentStock=@currentStock, tag=@tag, isActive=@isActive, setSize=@setSize, price=@price, priceLabel=@priceLabel
    WHERE id=@id
  `),
  decrementStock: db.prepare(`UPDATE books SET currentStock = MAX(0, currentStock - ?) WHERE id = ?`),
  incrementDownloads: db.prepare(`UPDATE books SET downloads = downloads + 1 WHERE id = ?`),
};
function rowToBook(row) {
  if (!row) return null;
  return { ...row, hardCopyAvailable: boolOut(row.hardCopyAvailable), isActive: boolOut(row.isActive) };
}
function loadBooks() {
  return bookStmt.all.all().map(rowToBook);
}
function loadBooksByGenre(genre) {
  return bookStmt.byGenreCI.all(genre).map(rowToBook);
}
function findBookById(id) {
  return rowToBook(bookStmt.byId.get(id));
}
function bookIdExists(id) {
  return !!bookStmt.existsId.get(id);
}
function insertBook(book) {
  bookStmt.insert.run({
    ...book,
    hardCopyAvailable: boolIn(book.hardCopyAvailable),
    currentStock: book.currentStock || 0,
    downloads: book.downloads || 0,
    tag: book.tag || null,
    isActive: boolIn(book.isActive !== undefined ? book.isActive : true),
    setSize: book.setSize || 0,
  });
}
function updateBook(book) {
  bookStmt.update.run({
    ...book,
    hardCopyAvailable: boolIn(book.hardCopyAvailable),
    currentStock: book.currentStock || 0,
    tag: book.tag || null,
    isActive: boolIn(book.isActive !== undefined ? book.isActive : true),
    setSize: book.setSize || 0,
  });
}
// Called when an order is marked Fulfilled — reduces stock by the shipped quantity (floors at 0).
function decrementBookStock(bookId, quantity) {
  bookStmt.decrementStock.run(quantity, bookId);
}
// Called each time a reader downloads the e-book file (including any individual set-item file).
function incrementBookDownloads(bookId) {
  bookStmt.incrementDownloads.run(bookId);
}

// ============ Book set items (volumes within a multi-book set) ============
const setItemStmt = {
  insert: db.prepare(`INSERT INTO book_set_items (bookId, bookNo, title, ebookFile, createdAt) VALUES (?, ?, ?, ?, ?)`),
  forBook: db.prepare(`SELECT * FROM book_set_items WHERE bookId = ? ORDER BY bookNo ASC`),
  byIdForBook: db.prepare(`SELECT * FROM book_set_items WHERE id = ? AND bookId = ?`),
  deleteById: db.prepare(`DELETE FROM book_set_items WHERE id = ?`),
  countForBook: db.prepare(`SELECT COUNT(*) AS n FROM book_set_items WHERE bookId = ?`),
  setSize: db.prepare(`UPDATE books SET setSize = ? WHERE id = ?`),
};
function addBookSetItem(bookId, item) {
  const info = setItemStmt.insert.run(bookId, item.bookNo, item.title, item.ebookFile || null, item.createdAt);
  syncBookSetSize(bookId);
  return { id: info.lastInsertRowid, bookId, ...item };
}
function findBookSetItems(bookId) {
  return setItemStmt.forBook.all(bookId);
}
function findBookSetItem(bookId, itemId) {
  return setItemStmt.byIdForBook.get(itemId, bookId);
}
function deleteBookSetItem(itemId, bookId) {
  setItemStmt.deleteById.run(itemId);
  if (bookId !== undefined) syncBookSetSize(bookId);
}
// Keeps books.setSize in lockstep with however many volumes actually exist for that book, so the
// admin never has to type this number by hand — it's always derived from the real child rows.
function syncBookSetSize(bookId) {
  const { n } = setItemStmt.countForBook.get(bookId);
  setItemStmt.setSize.run(n, bookId);
  return n;
}

// ============ Orders ============
// username/mobile/email are never in the orders table itself — every read here joins against
// users so the caller always gets the account's current contact details. The delivery name/address
// is the exception: it's captured on the order at checkout (it can differ from the account), and
// rowToOrder falls back to the account's details for older orders that don't have one.
const ORDER_SELECT = `
  SELECT orders.*, users.name AS accountName, users.address AS accountAddress, users.city AS accountCity,
         users.state AS accountState, users.pincode AS accountPincode, users.username AS username,
         users.mobile AS mobile, users.email AS email
  FROM orders JOIN users ON orders.userId = users.id
`;
const orderStmt = {
  insert: db.prepare(`
    INSERT INTO orders (bookId, bookTitle, userId, quantity, setItems, status, confirmed, createdAt, checkedOutAt)
    VALUES (@bookId, @bookTitle, @userId, @quantity, @setItems, @status, @confirmed, @createdAt, @checkedOutAt)
  `),
  byId: db.prepare(`${ORDER_SELECT} WHERE orders.id = ?`),
  byIdAndUser: db.prepare(`${ORDER_SELECT} WHERE orders.id = ? AND orders.userId = ?`),
  deleteById: db.prepare(`DELETE FROM orders WHERE id = ?`),
  cartForUser: db.prepare(`${ORDER_SELECT} WHERE orders.userId = ? AND orders.confirmed = 0`),
  cartForUserRaw: db.prepare(`SELECT * FROM orders WHERE userId = ? AND confirmed = 0`),
  checkoutOne: db.prepare(`
    UPDATE orders SET confirmed = 1, status = 'New', checkedOutAt = @now,
      shipName = @shipName, shipAddress = @shipAddress, shipCity = @shipCity,
      shipState = @shipState, shipPincode = @shipPincode
    WHERE id = @id
  `),
  mineForUser: db.prepare(`${ORDER_SELECT} WHERE orders.userId = ? ORDER BY datetime(orders.createdAt) DESC`),
  allConfirmed: db.prepare(`${ORDER_SELECT} WHERE orders.confirmed = 1 ORDER BY datetime(orders.checkedOutAt) DESC`),
  byIdConfirmed: db.prepare(`${ORDER_SELECT} WHERE orders.id = ? AND orders.confirmed = 1`),
  setStatus: db.prepare(`UPDATE orders SET status = ? WHERE id = ?`),
  setFulfilled: db.prepare(`UPDATE orders SET status = 'Fulfilled', shippingCompany = ?, shippingDate = ?, billNo = ? WHERE id = ?`),
};

function rowToOrder(row) {
  if (!row) return null;
  const {
    shippingCompany, shippingDate, billNo, confirmed, setItems,
    shipName, shipAddress, shipCity, shipState, shipPincode,
    accountName, accountAddress, accountCity, accountState, accountPincode,
    ...rest
  } = row;
  const order = { ...rest, confirmed: boolOut(confirmed) };
  // Where this order is going: the address captured at checkout, else the account's own address.
  const delivery = shipAddress
    ? { name: shipName, address: shipAddress, city: shipCity, state: shipState, pincode: shipPincode }
    : { name: accountName, address: accountAddress, city: accountCity, state: accountState, pincode: accountPincode };
  order.accountName = accountName;
  order.delivery = delivery;
  order.name = delivery.name;
  order.address = [delivery.address, delivery.city, delivery.state].filter(Boolean).join(", ")
    + (delivery.pincode ? ` - ${delivery.pincode}` : "");
  if (shippingCompany || shippingDate || billNo) {
    order.shippingDetails = { company: shippingCompany, shippingDate, billNo };
  }
  // setItems is stored as a JSON-encoded array of book numbers (only present for orders of a
  // multi-book set placed via the per-volume checkbox picker); plain single-book orders have none.
  order.setItems = setItems ? JSON.parse(setItems) : null;
  return order;
}

function insertOrder(order) {
  const info = orderStmt.insert.run({
    bookId: order.bookId,
    bookTitle: order.bookTitle,
    userId: order.userId,
    quantity: order.quantity || 1,
    setItems: order.setItems && order.setItems.length ? JSON.stringify(order.setItems) : null,
    status: order.status,
    confirmed: boolIn(order.confirmed),
    createdAt: order.createdAt,
    checkedOutAt: order.checkedOutAt || null,
  });
  return rowToOrder(orderStmt.byId.get(info.lastInsertRowid));
}
function findOrderForUser(id, userId) {
  return rowToOrder(orderStmt.byIdAndUser.get(id, userId));
}
function deleteOrder(id) {
  orderStmt.deleteById.run(id);
}
function cartForUser(userId) {
  return orderStmt.cartForUser.all(userId).map(rowToOrder);
}
// Confirms every item currently in the user's cart, atomically (all-or-nothing).
const checkoutTxn = db.transaction((userId, now, d) => {
  const cart = orderStmt.cartForUserRaw.all(userId);
  cart.forEach(o => orderStmt.checkoutOne.run({
    now, id: o.id,
    shipName: d.name, shipAddress: d.address, shipCity: d.city, shipState: d.state, shipPincode: d.pincode,
  }));
  return cart.map(o => rowToOrder(orderStmt.byId.get(o.id)));
});
// `delivery` = { name, address, city, state, pincode } — applied to every item in this checkout.
function checkoutCart(userId, delivery) {
  const now = new Date().toISOString();
  return checkoutTxn(userId, now, delivery);
}
function ordersForUser(userId) {
  return orderStmt.mineForUser.all(userId).map(rowToOrder);
}
function allConfirmedOrders() {
  return orderStmt.allConfirmed.all().map(rowToOrder);
}
function findConfirmedOrder(id) {
  return rowToOrder(orderStmt.byIdConfirmed.get(id));
}
function setOrderStatus(id, status) {
  orderStmt.setStatus.run(status, id);
}
// Reducing stock happens in the same transaction as marking Fulfilled, so a crash between the
// two can't leave stock decremented without the status change (or vice versa).
const setFulfilledTxn = db.transaction((id, shipping) => {
  const order = db.prepare(`SELECT bookId, quantity FROM orders WHERE id = ?`).get(id);
  orderStmt.setFulfilled.run(shipping.company, shipping.shippingDate, shipping.billNo, id);
  if (order) bookStmt.decrementStock.run(order.quantity, order.bookId);
});
function setOrderFulfilled(id, { company, shippingDate, billNo }) {
  setFulfilledTxn(id, { company, shippingDate, billNo });
}

// ============ Summaries (generalized: users or orders, sliced by total/state/city/year/month) ============
function countBy(list, keyFn) {
  const counts = {};
  list.forEach(item => {
    const key = keyFn(item) || "Unknown";
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.entries(counts)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count);
}
function summarize(list, dateFn) {
  const byYear = countBy(list, item => new Date(dateFn(item)).getFullYear());
  const byMonth = countBy(list, item => {
    const d = new Date(dateFn(item));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  return {
    total: list.length,
    byState: countBy(list, item => item.state),
    byCity: countBy(list, item => item.city),
    byYear: byYear.sort((a, b) => b.key - a.key),
    byMonth: byMonth.sort((a, b) => (a.key < b.key ? 1 : -1)),
  };
}
function usersSummary() {
  return summarize(loadUsers(), u => u.createdAt);
}
function ordersSummary() {
  // Confirmed orders only — "in cart" items were never actually placed.
  const orders = db
    .prepare(
      `SELECT orders.*, users.state AS state, users.city AS city, books.language AS bookLanguage
       FROM orders
       JOIN users ON orders.userId = users.id
       JOIN books ON orders.bookId = books.id
       WHERE orders.confirmed = 1`
    )
    .all();
  const base = summarize(orders, o => o.checkedOutAt || o.createdAt);
  return {
    ...base,
    byBook: countBy(orders, o => o.bookTitle),
    byLanguage: countBy(orders, o => o.bookLanguage),
  };
}

// ============ Book Feedback (rating + comment, one per user per book — resubmitting updates it) ============
const feedbackStmt = {
  upsert: db.prepare(`
    INSERT INTO book_feedback (bookId, userId, rating, comment, createdAt, updatedAt)
    VALUES (@bookId, @userId, @rating, @comment, @now, @now)
    ON CONFLICT(bookId, userId) DO UPDATE SET rating = @rating, comment = @comment, updatedAt = @now
  `),
  forBook: db.prepare(`
    SELECT book_feedback.*, users.name AS reviewerName
    FROM book_feedback JOIN users ON book_feedback.userId = users.id
    WHERE bookId = ? ORDER BY datetime(book_feedback.updatedAt) DESC
  `),
  byUserForBook: db.prepare(`SELECT * FROM book_feedback WHERE bookId = ? AND userId = ?`),
};
function upsertBookFeedback(bookId, userId, rating, comment) {
  feedbackStmt.upsert.run({ bookId, userId, rating, comment: comment || null, now: new Date().toISOString() });
  return feedbackStmt.byUserForBook.get(bookId, userId);
}
function feedbackForBook(bookId) {
  return feedbackStmt.forBook.all(bookId);
}
function feedbackByUserForBook(bookId, userId) {
  return feedbackStmt.byUserForBook.get(bookId, userId);
}

// ============ Contact messages ============
const contactStmt = {
  insert: db.prepare(`INSERT INTO contact_messages (userId, reason, message, status, createdAt) VALUES (?, ?, ?, 'New', ?)`),
  all: db.prepare(`
    SELECT contact_messages.*, users.name AS name, users.username AS username, users.mobile AS mobile, users.email AS email
    FROM contact_messages JOIN users ON contact_messages.userId = users.id
    ORDER BY datetime(contact_messages.createdAt) DESC
  `),
  byId: db.prepare(`SELECT * FROM contact_messages WHERE id = ?`),
  byUser: db.prepare(`
    SELECT id, reason, message, status, response, createdAt, respondedAt
    FROM contact_messages WHERE userId = ?
    ORDER BY datetime(createdAt) DESC, id DESC
  `),
  respond: db.prepare(`UPDATE contact_messages SET status = 'Responded', response = ?, respondedAt = ? WHERE id = ?`),
  setShowOnHome: db.prepare(`UPDATE contact_messages SET showOnHome = ? WHERE id = ?`),
  testimonialsForHome: db.prepare(`
    SELECT contact_messages.*, users.name AS name
    FROM contact_messages JOIN users ON contact_messages.userId = users.id
    WHERE contact_messages.reason = 'Testimonials' AND contact_messages.status = 'Responded' AND contact_messages.showOnHome = 1
    ORDER BY datetime(contact_messages.respondedAt) DESC
  `),
};
function rowToContactMessage(row) {
  if (!row) return null;
  return { ...row, showOnHome: boolOut(row.showOnHome) };
}
function insertContactMessage(userId, reason, message) {
  const info = contactStmt.insert.run(userId, reason, message, new Date().toISOString());
  return rowToContactMessage(contactStmt.byId.get(info.lastInsertRowid));
}
function allContactMessages() {
  return contactStmt.all.all().map(rowToContactMessage);
}
// A user's own messages (newest first), including admin's response once there is one.
function contactMessagesForUser(userId) {
  return contactStmt.byUser.all(userId);
}
function findContactMessage(id) {
  return rowToContactMessage(contactStmt.byId.get(id));
}
function respondToContactMessage(id, response) {
  contactStmt.respond.run(response, new Date().toISOString(), id);
  return rowToContactMessage(contactStmt.byId.get(id));
}
function setContactShowOnHome(id, showOnHome) {
  contactStmt.setShowOnHome.run(boolIn(showOnHome), id);
  return rowToContactMessage(contactStmt.byId.get(id));
}
function testimonialsForHome() {
  return contactStmt.testimonialsForHome.all();
}

// ============ Donations ============
const donationStmt = {
  insert: db.prepare(`
    INSERT INTO donations (userId, purpose, amount, upiTransactionId, screenshotImage, comments, eventName, createdAt)
    VALUES (@userId, @purpose, @amount, @upiTransactionId, @screenshotImage, @comments, @eventName, @createdAt)
  `),
  mineForUser: db.prepare(`SELECT * FROM donations WHERE userId = ? ORDER BY datetime(createdAt) DESC`),
  all: db.prepare(`
    SELECT donations.*, users.name AS name, users.username AS username, users.mobile AS mobile, users.email AS email
    FROM donations JOIN users ON donations.userId = users.id
    ORDER BY datetime(donations.createdAt) DESC
  `),
};
function insertDonation(donation) {
  const info = donationStmt.insert.run(donation);
  return db.prepare(`SELECT * FROM donations WHERE id = ?`).get(info.lastInsertRowid);
}
function donationsForUser(userId) {
  return donationStmt.mineForUser.all(userId);
}
function allDonations() {
  return donationStmt.all.all();
}

// ============ Carousel ============
const carouselStmt = {
  insert: db.prepare(`INSERT INTO carousel (imagePath, caption, linkUrl, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?)`),
  all: db.prepare(`SELECT * FROM carousel ORDER BY sortOrder ASC`),
  byId: db.prepare(`SELECT * FROM carousel WHERE id = ?`),
  deleteById: db.prepare(`DELETE FROM carousel WHERE id = ?`),
  maxSortOrder: db.prepare(`SELECT COALESCE(MAX(sortOrder), -1) AS m FROM carousel`),
  setSortOrder: db.prepare(`UPDATE carousel SET sortOrder = ? WHERE id = ?`),
};
function loadCarousel() {
  return carouselStmt.all.all();
}
function insertCarouselSlide(slide) {
  const nextOrder = carouselStmt.maxSortOrder.get().m + 1;
  const info = carouselStmt.insert.run(slide.imagePath, slide.caption, slide.linkUrl, nextOrder, slide.createdAt);
  return carouselStmt.byId.get(info.lastInsertRowid);
}
function findCarouselSlide(id) {
  return carouselStmt.byId.get(id);
}
function deleteCarouselSlide(id) {
  carouselStmt.deleteById.run(id);
}
// Swaps sortOrder with the neighboring slide in the given direction; returns the new full list.
const moveCarouselTxn = db.transaction((id, direction) => {
  const slides = carouselStmt.all.all();
  const index = slides.findIndex(s => s.id === id);
  if (index === -1) return null;
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= slides.length) return slides; // already at the end
  const a = slides[index];
  const b = slides[targetIndex];
  carouselStmt.setSortOrder.run(b.sortOrder, a.id);
  carouselStmt.setSortOrder.run(a.sortOrder, b.id);
  return carouselStmt.all.all();
});
function moveCarouselSlide(id, direction) {
  return moveCarouselTxn(id, direction);
}

// ============ Divine Blessings ============
const dbStmt = {
  insert: db.prepare(`INSERT INTO divine_blessings (id, title, details, description, image, createdAt) VALUES (@id, @title, @details, @description, @image, @createdAt)`),
  all: db.prepare(`SELECT * FROM divine_blessings ORDER BY datetime(createdAt) DESC`),
  byId: db.prepare(`SELECT * FROM divine_blessings WHERE id = ?`),
  existsId: db.prepare(`SELECT 1 FROM divine_blessings WHERE id = ?`),
  update: db.prepare(`UPDATE divine_blessings SET title=@title, details=@details, description=@description, image=@image WHERE id=@id`),
  deleteById: db.prepare(`DELETE FROM divine_blessings WHERE id = ?`),
};
function loadDivineBlessings() {
  return dbStmt.all.all();
}
function findDivineBlessing(id) {
  return dbStmt.byId.get(id);
}
function divineBlessingIdExists(id) {
  return !!dbStmt.existsId.get(id);
}
function insertDivineBlessing(entry) {
  dbStmt.insert.run(entry);
}
function updateDivineBlessing(entry) {
  dbStmt.update.run(entry);
}
function deleteDivineBlessing(id) {
  dbStmt.deleteById.run(id);
}

// ============ Events ============
const eventStmt = {
  insert: db.prepare(`INSERT INTO events (id, title, image, startDate, endDate, type, description, createdAt)
                       VALUES (@id, @title, @image, @startDate, @endDate, @type, @description, @createdAt)`),
  all: db.prepare(`SELECT * FROM events ORDER BY datetime(startDate) DESC`),
  byId: db.prepare(`SELECT * FROM events WHERE id = ?`),
  existsId: db.prepare(`SELECT 1 FROM events WHERE id = ?`),
  update: db.prepare(`UPDATE events SET title=@title, image=@image, startDate=@startDate, endDate=@endDate, type=@type, description=@description WHERE id=@id`),
  deleteById: db.prepare(`DELETE FROM events WHERE id = ?`), // ON DELETE CASCADE removes images/videos
};
const eventImageStmt = {
  insert: db.prepare(`INSERT INTO event_images (eventId, title, description, image, createdAt) VALUES (?, ?, ?, ?, ?)`),
  forEvent: db.prepare(`SELECT * FROM event_images WHERE eventId = ? ORDER BY id ASC`),
  byIdForEvent: db.prepare(`SELECT * FROM event_images WHERE id = ? AND eventId = ?`),
  deleteById: db.prepare(`DELETE FROM event_images WHERE id = ?`),
};
const eventVideoStmt = {
  insert: db.prepare(`INSERT INTO event_videos (eventId, title, shortDescription, youtubeLink, youtubeId, createdAt) VALUES (?, ?, ?, ?, ?, ?)`),
  forEvent: db.prepare(`SELECT * FROM event_videos WHERE eventId = ? ORDER BY id ASC`),
  byIdForEvent: db.prepare(`SELECT * FROM event_videos WHERE id = ? AND eventId = ?`),
  deleteById: db.prepare(`DELETE FROM event_videos WHERE id = ?`),
};

// Reassembles an event row plus its imageSections/videoSections, matching the old JSON shape.
function hydrateEvent(row) {
  if (!row) return null;
  return {
    ...row,
    imageSections: eventImageStmt.forEvent.all(row.id),
    videoSections: eventVideoStmt.forEvent.all(row.id),
  };
}
function loadEvents() {
  return eventStmt.all.all().map(hydrateEvent);
}
function findEvent(id) {
  return hydrateEvent(eventStmt.byId.get(id));
}
function eventIdExists(id) {
  return !!eventStmt.existsId.get(id);
}
function insertEvent(event) {
  eventStmt.insert.run(event);
}
function updateEvent(event) {
  eventStmt.update.run(event);
}
function deleteEvent(id) {
  // Collect file paths the caller needs to unlink before rows disappear.
  const event = findEvent(id);
  eventStmt.deleteById.run(id); // cascades to event_images / event_videos
  return event;
}
function addEventImage(eventId, item) {
  const info = eventImageStmt.insert.run(eventId, item.title, item.description, item.image, item.createdAt);
  return { id: info.lastInsertRowid, eventId, ...item };
}
function findEventImage(eventId, imageId) {
  return eventImageStmt.byIdForEvent.get(imageId, eventId);
}
function deleteEventImage(imageId) {
  eventImageStmt.deleteById.run(imageId);
}
function addEventVideo(eventId, item) {
  const info = eventVideoStmt.insert.run(eventId, item.title, item.shortDescription, item.youtubeLink, item.youtubeId, item.createdAt);
  return { id: info.lastInsertRowid, eventId, ...item };
}
function findEventVideo(eventId, videoId) {
  return eventVideoStmt.byIdForEvent.get(videoId, eventId);
}
function deleteEventVideo(videoId) {
  eventVideoStmt.deleteById.run(videoId);
}

// ============ Session store (drop-in for express-session) ============
// Same interface as the old FileSessionStore, backed by the sessions table instead of a JSON blob.
// Because every op is a single indexed SQL statement, concurrent requests no longer race on a
// shared read-modify-write of one file.
const session = require("express-session");
const sessionStmt = {
  get: db.prepare(`SELECT sess, expires FROM sessions WHERE sid = ?`),
  upsert: db.prepare(`INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
                       ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires`),
  destroy: db.prepare(`DELETE FROM sessions WHERE sid = ?`),
  deleteExpired: db.prepare(`DELETE FROM sessions WHERE expires < ?`),
};

class SQLiteSessionStore extends session.Store {
  constructor() {
    super();
    // Best-effort periodic sweep of expired sessions so the table doesn't grow forever.
    this._cleanupTimer = setInterval(() => {
      try {
        sessionStmt.deleteExpired.run(Date.now());
      } catch (e) {
        // ignore — non-critical housekeeping
      }
    }, 60 * 60 * 1000);
    this._cleanupTimer.unref();
  }
  get(sid, cb) {
    try {
      const row = sessionStmt.get.get(sid);
      if (!row) return cb(null, null);
      if (row.expires && Date.now() > row.expires) {
        sessionStmt.destroy.run(sid);
        return cb(null, null);
      }
      cb(null, JSON.parse(row.sess));
    } catch (e) {
      cb(e);
    }
  }
  set(sid, sessionData, cb) {
    try {
      const expires =
        sessionData.cookie && sessionData.cookie.expires
          ? new Date(sessionData.cookie.expires).getTime()
          : Date.now() + 7 * 24 * 60 * 60 * 1000;
      sessionStmt.upsert.run(sid, JSON.stringify(sessionData), expires);
      if (cb) cb();
    } catch (e) {
      if (cb) cb(e);
    }
  }
  destroy(sid, cb) {
    try {
      sessionStmt.destroy.run(sid);
      if (cb) cb();
    } catch (e) {
      if (cb) cb(e);
    }
  }
  touch(sid, sessionData, cb) {
    this.set(sid, sessionData, cb);
  }
}

module.exports = {
  db,
  SQLiteSessionStore,
  // users
  loadUsers, insertUser, findUserByUsername, findUserByMobile, findUserByEmail, findUserById,
  setUserVerification, setUserPassword, usersOrderedByCreatedDesc, nextUserId,
  updateUserProfile, updateUserMobile, updateUserEmail,
  // books
  loadBooks, loadBooksByGenre, findBookById, bookIdExists, insertBook, updateBook,
  decrementBookStock, incrementBookDownloads,
  // book set items
  addBookSetItem, findBookSetItems, findBookSetItem, deleteBookSetItem, syncBookSetSize,
  // orders
  insertOrder, findOrderForUser, deleteOrder, cartForUser, checkoutCart, ordersForUser,
  allConfirmedOrders, findConfirmedOrder, setOrderStatus, setOrderFulfilled,
  // book feedback
  upsertBookFeedback, feedbackForBook, feedbackByUserForBook,
  // contact messages
  insertContactMessage, allContactMessages, contactMessagesForUser, findContactMessage, respondToContactMessage,
  setContactShowOnHome, testimonialsForHome,
  // summaries
  usersSummary, ordersSummary,
  // donations
  insertDonation, donationsForUser, allDonations,
  // carousel
  loadCarousel, insertCarouselSlide, findCarouselSlide, deleteCarouselSlide, moveCarouselSlide,
  // divine blessings
  loadDivineBlessings, findDivineBlessing, divineBlessingIdExists, insertDivineBlessing,
  updateDivineBlessing, deleteDivineBlessing,
  // events
  loadEvents, findEvent, eventIdExists, insertEvent, updateEvent, deleteEvent,
  addEventImage, findEventImage, deleteEventImage, addEventVideo, findEventVideo, deleteEventVideo,
};
