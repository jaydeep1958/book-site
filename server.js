const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const archiver = require("archiver");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(
  session({
    store: new db.SQLiteSessionStore(),
    secret: process.env.SESSION_SECRET || "dev-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      // secure: true, // enable once served over HTTPS in production
    },
  })
);
app.use(express.static(path.join(__dirname, "public")));

// ============ Admin allow-list (checked dynamically at login, not stored per-user) ============
function parseList(envVal) {
  return (envVal || "").split(",").map(s => s.trim()).filter(Boolean);
}
const ADMIN_USERNAMES = parseList(process.env.ADMIN_USERNAMES).map(u => u.toLowerCase());
const ADMIN_PHONES = parseList(process.env.ADMIN_PHONES); // kept from the original phone-only version
const ADMIN_EMAILS = parseList(process.env.ADMIN_EMAILS).map(e => e.toLowerCase());

function isAdminUser(user) {
  return (
    ADMIN_USERNAMES.includes(user.username.toLowerCase()) ||
    ADMIN_PHONES.includes(user.mobile) ||
    ADMIN_EMAILS.includes(user.email.toLowerCase())
  );
}

function buildSessionUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    address: user.address,
    mobile: user.mobile,
    email: user.email,
    languagePreference: user.languagePreference,
    age: user.age,
    profession: user.profession,
    isAdmin: isAdminUser(user),
  };
}

// ============ Validation ============
const PHONE_RE = /^\+?[1-9]\d{7,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_.]{3,20}$/;
const PINCODE_RE = /^[1-9][0-9]{5}$/;
const LANGUAGES = ["English", "Hindi", "Gujarati"];
const EVENT_TYPES = ["Updhyan", "Sibir", "Diksha", "Pravesh", "Others"];

function extractYoutubeId(url) {
  const match = String(url || "").match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}
const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
  "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

// Login (and forgot-password) accept a username, mobile number, or email in one field.
function detectIdentifierChannel(identifier) {
  const value = String(identifier || "").trim();
  if (EMAIL_RE.test(value)) return "email";
  if (PHONE_RE.test(value)) return "mobile";
  return "username";
}
function findUserByIdentifier(identifier) {
  const channel = detectIdentifierChannel(identifier);
  if (channel === "email") return db.findUserByEmail(identifier);
  if (channel === "mobile") return db.findUserByMobile(identifier.trim());
  return db.findUserByUsername(identifier);
}

function maskMobile(mobile) {
  if (!mobile || mobile.length < 5) return mobile;
  return mobile.slice(0, 3) + "•".repeat(Math.max(mobile.length - 5, 3)) + mobile.slice(-2);
}
function maskEmail(email) {
  const [user, domain] = String(email || "").split("@");
  if (!domain) return email;
  const maskedUser = user.length <= 2 ? user[0] + "•" : user[0] + "•".repeat(user.length - 2) + user.slice(-1);
  return `${maskedUser}@${domain}`;
}

// ============ OTP store (in-memory; keyed by context:channel:identifier) ============
const otpStore = new Map(); // key -> { code, expiresAt, attempts, lastSentAt }
const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

function otpKey(context, channel, identifier) {
  return `${context}:${channel}:${identifier}`;
}

async function requestOtp(context, channel, identifier) {
  const key = otpKey(context, channel, identifier);
  const existing = otpStore.get(key);
  if (existing && Date.now() - existing.lastSentAt < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - existing.lastSentAt)) / 1000);
    return { ok: false, status: 429, error: `Please wait ${waitSec}s before requesting another code.` };
  }

  const code = crypto.randomInt(100000, 999999).toString();
  otpStore.set(key, { code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0, lastSentAt: Date.now() });

  const message = `Your Veer Gautam verification code is ${code}. It expires in 5 minutes.`;
  try {
    if (channel === "mobile") await sendSms(identifier, message);
    else await sendEmail(identifier, "Your verification code", message);
  } catch (err) {
    console.error(`${channel} send failed:`, err.message);
    return { ok: false, status: 500, error: "Could not send the code right now. Please try again." };
  }

  return { ok: true, devOtp: isDevMode(channel) ? code : undefined };
}

function verifyOtp(context, channel, identifier, otp) {
  const key = otpKey(context, channel, identifier);
  const record = otpStore.get(key);
  if (!record) return { ok: false, status: 400, error: "Request a new code first." };
  if (Date.now() > record.expiresAt) {
    otpStore.delete(key);
    return { ok: false, status: 400, error: "That code expired. Request a new one." };
  }
  record.attempts += 1;
  if (record.attempts > MAX_ATTEMPTS) {
    otpStore.delete(key);
    return { ok: false, status: 429, error: "Too many incorrect attempts. Request a new code." };
  }
  if (record.code !== String(otp || "").trim()) {
    return { ok: false, status: 400, error: "Incorrect code. Please try again." };
  }
  otpStore.delete(key);
  return { ok: true };
}

// ---- SMS sending, pluggable (Twilio if configured, else console log) ----
async function sendSms(mobile, message) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = process.env;
  if (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_FROM_NUMBER) {
    // Requires `npm install twilio` — only loaded if you've configured it.
    const twilioClient = require("twilio")(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    await twilioClient.messages.create({ body: message, from: TWILIO_FROM_NUMBER, to: mobile });
    return;
  }
  console.log(`[DEV SMS] To ${mobile}: ${message}`);
}

// ---- Email sending, pluggable (SMTP via nodemailer if configured, else console log) ----
async function sendEmail(to, subject, message) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
    // Requires `npm install nodemailer` — only loaded if you've configured it.
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
    await transporter.sendMail({ from: SMTP_FROM || SMTP_USER, to, subject, text: message });
    return;
  }
  console.log(`[DEV EMAIL] To ${to} — ${subject}: ${message}`);
}

function isDevMode(channel) {
  if (channel === "mobile") {
    return !(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
  }
  return !(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

// ---- CAPTCHA, pluggable (built-in arithmetic challenge by default, Google reCAPTCHA if configured) ----
const captchaStore = new Map(); // captchaId -> { answer, expiresAt }
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function captchaProvider() {
  return process.env.RECAPTCHA_SITE_KEY && process.env.RECAPTCHA_SECRET ? "recaptcha" : "builtin";
}

app.get("/api/captcha-config", (req, res) => {
  const provider = captchaProvider();
  res.json(provider === "recaptcha" ? { provider, siteKey: process.env.RECAPTCHA_SITE_KEY } : { provider });
});

app.get("/api/captcha", (req, res) => {
  if (captchaProvider() !== "builtin") return res.status(400).json({ error: "Built-in captcha is disabled; reCAPTCHA is configured." });
  const a = crypto.randomInt(2, 10);
  const b = crypto.randomInt(2, 10);
  const captchaId = crypto.randomUUID();
  captchaStore.set(captchaId, { answer: a + b, expiresAt: Date.now() + CAPTCHA_TTL_MS });
  res.json({ captchaId, question: `${a} + ${b} = ?` });
});

// Verifies whatever captcha payload the client sent, according to the active provider.
// Returns { ok: true } or { ok: false, status, error }.
async function verifyCaptcha({ captchaId, captchaAnswer, captchaToken }) {
  if (captchaProvider() === "recaptcha") {
    if (!captchaToken) return { ok: false, status: 400, error: "Please complete the captcha." };
    try {
      const params = new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET, response: captchaToken });
      const verifyRes = await fetch("https://www.google.com/recaptcha/api/siteverify", { method: "POST", body: params });
      const data = await verifyRes.json();
      if (!data.success) return { ok: false, status: 400, error: "Captcha verification failed. Please try again." };
      return { ok: true };
    } catch (err) {
      return { ok: false, status: 500, error: "Could not verify captcha right now. Please try again." };
    }
  }

  // Built-in arithmetic captcha
  if (!captchaId || captchaAnswer === undefined) return { ok: false, status: 400, error: "Please answer the captcha." };
  const record = captchaStore.get(captchaId);
  captchaStore.delete(captchaId); // single-use either way
  if (!record) return { ok: false, status: 400, error: "That captcha expired. Please try a new one." };
  if (Date.now() > record.expiresAt) return { ok: false, status: 400, error: "That captcha expired. Please try a new one." };
  if (Number(captchaAnswer) !== record.answer) return { ok: false, status: 400, error: "That captcha answer isn't right. Please try again." };
  return { ok: true };
}

// ============ Auth middleware ============
function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Please log in to do that." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Please log in to do that." });
  }
  if (!req.session.user.isAdmin) {
    return res.status(403).json({ error: "You don't have access to this." });
  }
  next();
}

function logInUser(req, user, res, callback) {
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: "Could not start a session. Please try again." });
    req.session.user = buildSessionUser(user);
    callback(req.session.user);
  });
}

// ============ Signup ============
app.post("/api/auth/signup", (req, res) => {
  const { name, address, city, state, pincode, username, password, mobile, email, languagePreference, age, profession } = req.body || {};

  if (!name || !name.trim()) return res.status(400).json({ error: "Name is required." });
  if (!address || !address.trim()) return res.status(400).json({ error: "Address is required." });
  if (!city || !city.trim()) return res.status(400).json({ error: "City is required." });
  if (!INDIAN_STATES.includes(state)) return res.status(400).json({ error: "Please select a valid state." });
  if (!PINCODE_RE.test(pincode || "")) return res.status(400).json({ error: "Enter a valid 6-digit pincode." });
  if (!USERNAME_RE.test(username || "")) return res.status(400).json({ error: "Username must be 3-20 characters (letters, numbers, underscore, dot)." });
  if (!password || password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  if (!PHONE_RE.test(mobile || "")) return res.status(400).json({ error: "Enter a valid mobile number, e.g. +919876543210" });
  if (!EMAIL_RE.test(email || "")) return res.status(400).json({ error: "Enter a valid email address." });
  if (!LANGUAGES.includes(languagePreference)) return res.status(400).json({ error: `Language preference must be one of: ${LANGUAGES.join(", ")}` });

  const ageNum = Number(age);
  if (!Number.isInteger(ageNum) || ageNum < 13 || ageNum > 120) {
    return res.status(400).json({ error: "Enter a valid age (13-120)." });
  }
  if (!profession || !profession.trim()) return res.status(400).json({ error: "Profession is required." });

  if (db.findUserByUsername(username)) return res.status(409).json({ error: "That username is already taken." });
  if (db.findUserByMobile(mobile)) return res.status(409).json({ error: "That mobile number is already registered." });
  if (db.findUserByEmail(email)) return res.status(409).json({ error: "That email is already registered." });

  const user = {
    id: db.nextUserId(),
    name: name.trim(),
    address: address.trim(),
    city: city.trim(),
    state,
    pincode: pincode.trim(),
    username,
    passwordHash: bcrypt.hashSync(password, 10),
    mobile,
    email,
    languagePreference,
    age: ageNum,
    profession: profession.trim(),
    mobileVerified: false,
    emailVerified: false,
    createdAt: new Date().toISOString(),
  };

  try {
    db.insertUser(user);
  } catch (err) {
    // Unique-constraint race (two signups with the same identifier at the same instant)
    return res.status(409).json({ error: "That username, mobile, or email is already registered." });
  }

  res.json({ ok: true, username: user.username });
});

// Request/verify OTP to activate a new account via mobile or email (user's choice — only one is required)
app.post("/api/auth/signup/request-otp", async (req, res) => {
  const { username, channel } = req.body || {};
  if (!["mobile", "email"].includes(channel)) return res.status(400).json({ error: "Invalid verification channel." });
  const user = db.findUserByUsername(username);
  if (!user) return res.status(404).json({ error: "Account not found." });

  const identifier = channel === "mobile" ? user.mobile : user.email;
  const result = await requestOtp("signup", channel, identifier);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, devOtp: result.devOtp });
});

app.post("/api/auth/signup/verify-otp", (req, res) => {
  const { username, channel, otp } = req.body || {};
  if (!["mobile", "email"].includes(channel)) return res.status(400).json({ error: "Invalid verification channel." });

  const user = db.findUserByUsername(username);
  if (!user) return res.status(404).json({ error: "Account not found." });

  const identifier = channel === "mobile" ? user.mobile : user.email;
  const result = verifyOtp("signup", channel, identifier, otp);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  db.setUserVerification(user.id, channel === "mobile" ? { mobileVerified: true } : { emailVerified: true });
  const updated = db.findUserById(user.id);

  logInUser(req, updated, res, (sessionUser) => res.json({ ok: true, user: sessionUser }));
});

// ============ Login: username, mobile, or email + password ============
app.post("/api/auth/login/password", (req, res) => {
  const { identifier, password } = req.body || {};
  const user = findUserByIdentifier(identifier);
  if (!user || !bcrypt.compareSync(password || "", user.passwordHash)) {
    return res.status(400).json({ error: "Incorrect username/mobile/email or password." });
  }
  if (!user.mobileVerified && !user.emailVerified) {
    return res.status(403).json({ error: "Please verify your mobile or email first.", needsVerification: true, username: user.username });
  }
  logInUser(req, user, res, (sessionUser) => res.json({ ok: true, user: sessionUser }));
});

// ============ Login: mobile or email + OTP (channel auto-detected from the identifier) ============
app.post("/api/auth/login/otp/request-otp", async (req, res) => {
  const { identifier } = req.body || {};
  const channel = detectIdentifierChannel(identifier);
  if (channel === "username") return res.status(400).json({ error: "Enter a mobile number or email address for OTP login." });

  const user = channel === "mobile" ? db.findUserByMobile(identifier.trim()) : db.findUserByEmail(identifier);
  const verified = user && (channel === "mobile" ? user.mobileVerified : user.emailVerified);
  if (!verified) return res.status(400).json({ error: `No verified account found for that ${channel === "mobile" ? "mobile number" : "email"}.` });

  const idValue = channel === "mobile" ? user.mobile : user.email.toLowerCase();
  const result = await requestOtp("login", channel, idValue);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, channel, devOtp: result.devOtp });
});

app.post("/api/auth/login/otp/verify-otp", (req, res) => {
  const { identifier, otp } = req.body || {};
  const channel = detectIdentifierChannel(identifier);
  if (channel === "username") return res.status(400).json({ error: "Enter a mobile number or email address for OTP login." });

  const user = channel === "mobile" ? db.findUserByMobile(identifier.trim()) : db.findUserByEmail(identifier);
  if (!user) return res.status(404).json({ error: "Account not found." });

  const idValue = channel === "mobile" ? user.mobile : user.email.toLowerCase();
  const result = verifyOtp("login", channel, idValue, otp);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  logInUser(req, user, res, (sessionUser) => res.json({ ok: true, user: sessionUser }));
});

// ============ Forgot password: identifier + captcha, then OTP, then a new password ============
// Step 1: look up the account (captcha required here — this is the enumeration/abuse-prone step).
app.post("/api/auth/forgot-password/lookup", async (req, res) => {
  const { identifier, captchaId, captchaAnswer, captchaToken } = req.body || {};

  const captchaResult = await verifyCaptcha({ captchaId, captchaAnswer, captchaToken });
  if (!captchaResult.ok) return res.status(captchaResult.status).json({ error: captchaResult.error });

  const user = findUserByIdentifier(identifier);
  if (!user) return res.status(404).json({ error: "No account found for that username, mobile, or email." });

  res.json({
    ok: true,
    username: user.username,
    channels: {
      mobile: user.mobileVerified ? { available: true, masked: maskMobile(user.mobile) } : { available: false },
      email: user.emailVerified ? { available: true, masked: maskEmail(user.email) } : { available: false },
    },
  });
});

// Step 2: send an OTP to the chosen (already-verified) channel.
app.post("/api/auth/forgot-password/request-otp", async (req, res) => {
  const { username, channel } = req.body || {};
  if (!["mobile", "email"].includes(channel)) return res.status(400).json({ error: "Invalid channel." });
  const user = db.findUserByUsername(username);
  if (!user) return res.status(404).json({ error: "Account not found." });
  if (channel === "mobile" && !user.mobileVerified) return res.status(400).json({ error: "Mobile isn't verified on this account." });
  if (channel === "email" && !user.emailVerified) return res.status(400).json({ error: "Email isn't verified on this account." });

  const identifier = channel === "mobile" ? user.mobile : user.email.toLowerCase();
  const result = await requestOtp("reset-password", channel, identifier);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, devOtp: result.devOtp });
});

// Step 3: verify the OTP and set the new password.
app.post("/api/auth/forgot-password/reset", (req, res) => {
  const { username, channel, otp, newPassword } = req.body || {};
  if (!["mobile", "email"].includes(channel)) return res.status(400).json({ error: "Invalid channel." });
  if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });

  const user = db.findUserByUsername(username);
  if (!user) return res.status(404).json({ error: "Account not found." });

  const identifier = channel === "mobile" ? user.mobile : user.email.toLowerCase();
  const result = verifyOtp("reset-password", channel, identifier, otp);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  db.setUserPassword(user.id, bcrypt.hashSync(newPassword, 10));

  res.json({ ok: true });
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/auth/me", (req, res) => {
  res.json({ user: (req.session && req.session.user) || null });
});

// ============ Profile ============
app.get("/api/profile", requireAuth, (req, res) => {
  const user = db.findUserById(req.session.user.id);
  if (!user) return res.status(404).json({ error: "Account not found." });
  const { passwordHash, ...safe } = user;
  res.json({ user: safe });
});

// Updates the fields that don't need re-verification (name/address/city/state/pincode/age/
// profession/languagePreference). Mobile and email go through their own OTP-gated routes below.
app.put("/api/profile", requireAuth, (req, res) => {
  const { name, address, city, state, pincode, age, profession, languagePreference } = req.body || {};

  if (!name || !name.trim()) return res.status(400).json({ error: "Name is required." });
  if (!address || !address.trim()) return res.status(400).json({ error: "Address is required." });
  if (!city || !city.trim()) return res.status(400).json({ error: "City is required." });
  if (!INDIAN_STATES.includes(state)) return res.status(400).json({ error: "Please select a valid state." });
  if (!PINCODE_RE.test(pincode || "")) return res.status(400).json({ error: "Enter a valid 6-digit pincode." });
  if (!LANGUAGES.includes(languagePreference)) return res.status(400).json({ error: `Language preference must be one of: ${LANGUAGES.join(", ")}` });
  const ageNum = Number(age);
  if (!Number.isInteger(ageNum) || ageNum < 13 || ageNum > 120) {
    return res.status(400).json({ error: "Enter a valid age (13-120)." });
  }
  if (!profession || !profession.trim()) return res.status(400).json({ error: "Profession is required." });

  db.updateUserProfile({
    id: req.session.user.id,
    name: name.trim(),
    address: address.trim(),
    city: city.trim(),
    state,
    pincode: pincode.trim(),
    languagePreference,
    age: ageNum,
    profession: profession.trim(),
  });

  const updated = db.findUserById(req.session.user.id);
  req.session.user = buildSessionUser(updated);
  res.json({ ok: true, user: req.session.user });
});

// Changing mobile or email requires proving ownership of the NEW number/address via OTP, same as
// signup — so these are a separate request-otp/confirm pair rather than part of the plain update above.
app.post("/api/profile/change-mobile/request-otp", requireAuth, async (req, res) => {
  const { mobile } = req.body || {};
  if (!PHONE_RE.test(mobile || "")) return res.status(400).json({ error: "Enter a valid mobile number, e.g. +919876543210" });
  const existing = db.findUserByMobile(mobile);
  if (existing && existing.id !== req.session.user.id) return res.status(409).json({ error: "That mobile number is already registered to another account." });

  const result = await requestOtp("profile-change-mobile", "mobile", mobile);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, devOtp: result.devOtp });
});

app.post("/api/profile/change-mobile/confirm", requireAuth, (req, res) => {
  const { mobile, otp } = req.body || {};
  if (!PHONE_RE.test(mobile || "")) return res.status(400).json({ error: "Enter a valid mobile number." });

  const result = verifyOtp("profile-change-mobile", "mobile", mobile, otp);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  db.updateUserMobile(req.session.user.id, mobile, true);
  const updated = db.findUserById(req.session.user.id);
  req.session.user = buildSessionUser(updated);
  res.json({ ok: true, user: req.session.user });
});

app.post("/api/profile/change-email/request-otp", requireAuth, async (req, res) => {
  const { email } = req.body || {};
  if (!EMAIL_RE.test(email || "")) return res.status(400).json({ error: "Enter a valid email address." });
  const existing = db.findUserByEmail(email);
  if (existing && existing.id !== req.session.user.id) return res.status(409).json({ error: "That email is already registered to another account." });

  const result = await requestOtp("profile-change-email", "email", email.toLowerCase());
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, devOtp: result.devOtp });
});

app.post("/api/profile/change-email/confirm", requireAuth, (req, res) => {
  const { email, otp } = req.body || {};
  if (!EMAIL_RE.test(email || "")) return res.status(400).json({ error: "Enter a valid email address." });

  const result = verifyOtp("profile-change-email", "email", email.toLowerCase(), otp);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  db.updateUserEmail(req.session.user.id, email, true);
  const updated = db.findUserById(req.session.user.id);
  req.session.user = buildSessionUser(updated);
  res.json({ ok: true, user: req.session.user });
});

// ============ Books API ============
app.get("/api/books", (req, res) => {
  const { genre } = req.query;
  const books = genre ? db.loadBooksByGenre(genre) : db.loadBooks();
  res.json(books.filter(b => b.isActive));
});

app.get("/api/books/:id", (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).json({ error: "Book not found" });
  res.json(book);
});

// Tracks e-book downloads (not reads-online, not audiobook downloads — see the books schema note).
// Redirects to the actual file so the browser's download behavior is unchanged.
app.get("/api/books/:id/download", (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book || !book.ebookFile) return res.status(404).send("Not found");
  db.incrementBookDownloads(book.id);
  res.redirect(book.ebookFile);
});

// ============ Book feedback (rating + comment). One entry per logged-in user per book —
// submitting again updates their existing entry rather than adding a duplicate. ============
app.get("/api/books/:id/feedback", (req, res) => {
  if (!db.findBookById(req.params.id)) return res.status(404).json({ error: "Book not found" });
  const entries = db.feedbackForBook(req.params.id);
  const average = entries.length ? entries.reduce((sum, e) => sum + e.rating, 0) / entries.length : null;
  res.json({ average, count: entries.length, entries });
});

app.post("/api/books/:id/feedback", requireAuth, (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).json({ error: "Book not found" });

  const rating = Number((req.body || {}).rating);
  const { comment } = req.body || {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: "Rating must be a whole number from 1 to 5." });
  }

  const entry = db.upsertBookFeedback(book.id, req.session.user.id, rating, comment ? comment.trim() : "");
  res.json({ ok: true, entry });
});

// ============ Orders (cart model — requires a logged-in account, no form details needed) ============
// Adding a book pulls everything (name, address, contact) from the account. It starts unconfirmed
// ("in cart") and stays invisible to admin until the user checks out.
app.post("/api/orders", requireAuth, (req, res) => {
  const { bookId } = req.body || {};
  if (!bookId) return res.status(400).json({ error: "bookId is required" });

  const matchedBook = db.findBookById(bookId);
  if (!matchedBook) return res.status(404).json({ error: "Book not found." });

  let setItems = null;
  let quantity = Math.max(1, parseInt(req.body.quantity, 10) || 1);

  if (matchedBook.setSize > 0) {
    // Ordering a set means picking specific volumes by number (checkboxes on the detail page) —
    // quantity is derived from that selection, not typed in separately.
    const requested = Array.isArray(req.body.setItems) ? req.body.setItems : [];
    const bookNos = requested.map(n => Number(n)).filter(n => Number.isInteger(n));
    if (!bookNos.length) return res.status(400).json({ error: "Select at least one book from the set." });

    const validNos = new Set(db.findBookSetItems(matchedBook.id).map(i => i.bookNo));
    const invalid = bookNos.filter(n => !validNos.has(n));
    if (invalid.length) return res.status(400).json({ error: `Not part of this set: ${invalid.join(", ")}` });

    setItems = [...new Set(bookNos)].sort((a, b) => a - b);
    quantity = setItems.length;
  }

  // Name, address, username, mobile, and email are deliberately not passed here — they're not
  // stored on the order at all. db.insertOrder only records userId, and every read joins back
  // to the users table for that contact info, so it always reflects the account's current details.
  const order = db.insertOrder({
    bookId,
    bookTitle: matchedBook.title,
    userId: req.session.user.id,
    quantity,
    setItems,
    status: "In cart",
    confirmed: false,
    createdAt: new Date().toISOString(),
    checkedOutAt: null,
  });

  res.json({ ok: true, order });
});

// Remove an item still in the cart (can't remove an already-checked-out order)
app.delete("/api/orders/:id", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const order = db.findOrderForUser(id, req.session.user.id);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.confirmed) return res.status(400).json({ error: "That order is already confirmed and can't be removed." });
  db.deleteOrder(id);
  res.json({ ok: true });
});

// Confirm everything currently in the cart — this is the point at which admin can see it.
// The checkout popup sends the delivery details (pre-filled from the account, editable for a
// different address). They're saved on the orders only — the account's own address is untouched.
app.post("/api/orders/checkout", requireAuth, (req, res) => {
  const cartItems = db.cartForUser(req.session.user.id);
  if (!cartItems.length) return res.status(400).json({ error: "Your cart is empty." });

  const { name, address, city, state, pincode } = req.body || {};
  const delivery = {
    name: String(name || "").trim(),
    address: String(address || "").trim(),
    city: String(city || "").trim(),
    state,
    pincode: String(pincode || "").trim(),
  };
  if (!delivery.name) return res.status(400).json({ error: "Name is required." });
  if (!delivery.address) return res.status(400).json({ error: "Address is required." });
  if (!delivery.city) return res.status(400).json({ error: "City is required." });
  if (!INDIAN_STATES.includes(delivery.state)) return res.status(400).json({ error: "Please select a valid state." });
  if (!PINCODE_RE.test(delivery.pincode)) return res.status(400).json({ error: "Enter a valid 6-digit pincode." });

  const checkedOut = db.checkoutCart(req.session.user.id, delivery);
  res.json({ ok: true, orders: checkedOut });
});

app.get("/api/orders/mine", requireAuth, (req, res) => {
  res.json(db.ordersForUser(req.session.user.id));
});

// ============ Admin: orders (only ever sees checked-out/confirmed orders) ============
app.get("/api/admin/orders", requireAdmin, (req, res) => {
  res.json(db.allConfirmedOrders());
});

app.post("/api/admin/orders/:id/status", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const { status, shippingCompany, shippingDate, billNo } = req.body || {};
  const allowed = ["New", "Contacted", "Fulfilled", "Cancelled"];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${allowed.join(", ")}` });
  }
  const order = db.findConfirmedOrder(id);
  if (!order) return res.status(404).json({ error: "Order not found" });

  if (status === "Fulfilled") {
    if (!shippingCompany || !shippingCompany.trim()) return res.status(400).json({ error: "Shipping company is required." });
    if (!shippingDate) return res.status(400).json({ error: "Shipping date is required." });
    if (!billNo || !billNo.trim()) return res.status(400).json({ error: "Bill number is required." });

    const shippingDetails = { company: shippingCompany.trim(), shippingDate, billNo: billNo.trim() };
    db.setOrderFulfilled(id, { company: shippingDetails.company, shippingDate: shippingDetails.shippingDate, billNo: shippingDetails.billNo });

    const message = `Good news — your order for "${order.bookTitle}" has shipped via ${shippingDetails.company} on ${shippingDetails.shippingDate}. Bill No: ${shippingDetails.billNo}.`;
    try {
      await sendSms(order.mobile, message);
    } catch (err) {
      console.error("Shipping SMS failed:", err.message);
    }
    try {
      await sendEmail(order.email, "Your book has shipped", message);
    } catch (err) {
      console.error("Shipping email failed:", err.message);
    }
  } else {
    db.setOrderStatus(id, status);
  }

  res.json({ ok: true, order: db.findConfirmedOrder(id) });
});

// General contact message (not tied to a book order — reason + free text, reviewed by admin)
const CONTACT_REASONS = [
  "Website feedback / issue",
  "Require specific book",
  "Queries",
  "Testimonials",
  "Event queries",
  "Jainism Queries",
];

app.post("/api/contact", requireAuth, (req, res) => {
  const { reason, message } = req.body || {};
  if (!CONTACT_REASONS.includes(reason)) return res.status(400).json({ error: `Reason must be one of: ${CONTACT_REASONS.join(", ")}` });
  if (!message || !message.trim()) return res.status(400).json({ error: "Message is required." });

  const saved = db.insertContactMessage(req.session.user.id, reason, message.trim());
  res.json({ ok: true, message: saved });
});

// The logged-in user's own previous messages, with admin's response (if any). Always scoped to
// the session user, so nobody can read another account's conversation.
app.get("/api/contact/mine", requireAuth, (req, res) => {
  res.json(db.contactMessagesForUser(req.session.user.id));
});

// Testimonials shown on the home page: only messages submitted with reason "Testimonials" that
// admin has responded to, and that admin hasn't since removed from the home page.
app.get("/api/testimonials", (req, res) => {
  res.json(db.testimonialsForHome());
});

// ============ Admin: contact messages ============
app.get("/api/admin/contact", requireAdmin, (req, res) => {
  res.json(db.allContactMessages());
});

app.post("/api/admin/contact/:id/respond", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { response } = req.body || {};
  if (!response || !response.trim()) return res.status(400).json({ error: "A response is required." });

  const existing = db.findContactMessage(id);
  if (!existing) return res.status(404).json({ error: "Message not found." });

  const updated = db.respondToContactMessage(id, response.trim());
  res.json({ ok: true, message: updated });
});

// Lets admin pull a responded testimonial off the home page (or restore it) without deleting it.
app.post("/api/admin/contact/:id/home-visibility", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { showOnHome } = req.body || {};
  const existing = db.findContactMessage(id);
  if (!existing) return res.status(404).json({ error: "Message not found." });

  const updated = db.setContactShowOnHome(id, !!showOnHome);
  res.json({ ok: true, message: updated });
});

// ============ Carousel (home page banner images) ============
app.get("/api/carousel", (req, res) => {
  res.json(db.loadCarousel());
});

// ============ Divine Blessings (admin-editable list) ============
app.get("/api/divine-blessings", (req, res) => {
  res.json(db.loadDivineBlessings());
});

app.get("/api/divine-blessings/:id", (req, res) => {
  const entry = db.findDivineBlessing(req.params.id);
  if (!entry) return res.status(404).json({ error: "Not found." });
  res.json(entry);
});

app.post(
  "/api/admin/divine-blessings",
  requireAdmin,
  (req, res, next) => {
    upload.single("divineBlessingImage")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, details, description } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!details || !details.trim()) return res.status(400).json({ error: "Details are required." });

    const entry = {
      id: uniqueSlug(slugify(title), db.divineBlessingIdExists),
      title: title.trim(),
      details: details.trim(),
      description: description && description.trim() ? description.trim() : null,
      image: req.file ? `/uploads/divine-blessings/${req.file.filename}` : null,
      createdAt: new Date().toISOString(),
    };
    db.insertDivineBlessing(entry);

    res.json({ ok: true, entry });
  }
);

app.put(
  "/api/admin/divine-blessings/:id",
  requireAdmin,
  (req, res, next) => {
    upload.single("divineBlessingImage")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, details, description } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!details || !details.trim()) return res.status(400).json({ error: "Details are required." });

    const entry = db.findDivineBlessing(req.params.id);
    if (!entry) return res.status(404).json({ error: "Not found." });

    const updated = {
      id: entry.id,
      title: title.trim(),
      details: details.trim(),
      description: description && description.trim() ? description.trim() : null,
      image: entry.image,
    };

    if (req.file) {
      if (entry.image) fs.unlink(path.join(__dirname, "public", entry.image.replace(/^\//, "")), () => {});
      updated.image = `/uploads/divine-blessings/${req.file.filename}`;
    }

    db.updateDivineBlessing(updated);
    res.json({ ok: true, entry: db.findDivineBlessing(entry.id) });
  }
);

app.delete("/api/admin/divine-blessings/:id", requireAdmin, (req, res) => {
  const entry = db.findDivineBlessing(req.params.id);
  if (!entry) return res.status(404).json({ error: "Not found." });

  db.deleteDivineBlessing(entry.id);
  if (entry.image) fs.unlink(path.join(__dirname, "public", entry.image.replace(/^\//, "")), () => {});

  res.json({ ok: true });
});

// ============ Events ============
app.get("/api/events", (req, res) => {
  res.json(db.loadEvents());
});

app.get("/api/events/:id", (req, res) => {
  const event = db.findEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found." });
  res.json(event);
});

app.post(
  "/api/admin/events",
  requireAdmin,
  (req, res, next) => {
    upload.single("eventImage")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, type, startDate, endDate, description } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!EVENT_TYPES.includes(type)) return res.status(400).json({ error: `Type must be one of: ${EVENT_TYPES.join(", ")}` });
    if (!startDate || !endDate) return res.status(400).json({ error: "Start and end dates are required." });
    if (new Date(startDate) > new Date(endDate)) return res.status(400).json({ error: "Start date must be on or before the end date." });
    if (!description || !description.trim()) return res.status(400).json({ error: "Description is required." });

    const event = {
      id: uniqueSlug(slugify(title), db.eventIdExists),
      title: title.trim(),
      image: req.file ? `/uploads/events/${req.file.filename}` : null,
      startDate,
      endDate,
      type,
      description: description.trim(),
      createdAt: new Date().toISOString(),
    };
    db.insertEvent(event);

    res.json({ ok: true, event: db.findEvent(event.id) });
  }
);

app.put(
  "/api/admin/events/:id",
  requireAdmin,
  (req, res, next) => {
    upload.single("eventImage")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, type, startDate, endDate, description } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!EVENT_TYPES.includes(type)) return res.status(400).json({ error: `Type must be one of: ${EVENT_TYPES.join(", ")}` });
    if (!startDate || !endDate) return res.status(400).json({ error: "Start and end dates are required." });
    if (new Date(startDate) > new Date(endDate)) return res.status(400).json({ error: "Start date must be on or before the end date." });
    if (!description || !description.trim()) return res.status(400).json({ error: "Description is required." });

    const event = db.findEvent(req.params.id);
    if (!event) return res.status(404).json({ error: "Event not found." });

    const updated = {
      id: event.id,
      title: title.trim(),
      type,
      startDate,
      endDate,
      description: description.trim(),
      image: event.image,
    };

    if (req.file) {
      if (event.image) fs.unlink(path.join(__dirname, "public", event.image.replace(/^\//, "")), () => {});
      updated.image = `/uploads/events/${req.file.filename}`;
    }

    db.updateEvent(updated);
    res.json({ ok: true, event: db.findEvent(event.id) });
  }
);

app.delete("/api/admin/events/:id", requireAdmin, (req, res) => {
  const event = db.findEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found." });

  const removed = db.deleteEvent(event.id); // cascades image/video rows in the DB
  if (removed.image) fs.unlink(path.join(__dirname, "public", removed.image.replace(/^\//, "")), () => {});
  removed.imageSections.forEach(img => {
    if (img.image) fs.unlink(path.join(__dirname, "public", img.image.replace(/^\//, "")), () => {});
  });

  res.json({ ok: true });
});

// ---- Event details: image section entries ----
app.post(
  "/api/admin/events/:id/images",
  requireAdmin,
  (req, res, next) => {
    upload.single("image")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, description } = req.body || {};
    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!description || !description.trim()) return res.status(400).json({ error: "Description is required." });
    if (!req.file) return res.status(400).json({ error: "An image is required." });

    const event = db.findEvent(req.params.id);
    if (!event) return res.status(404).json({ error: "Event not found." });

    const item = db.addEventImage(event.id, {
      title: title.trim(),
      description: description.trim(),
      image: `/uploads/event-details/${req.file.filename}`,
      createdAt: new Date().toISOString(),
    });

    res.json({ ok: true, item });
  }
);

app.delete("/api/admin/events/:id/images/:imageId", requireAdmin, (req, res) => {
  const event = db.findEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found." });

  const imgId = Number(req.params.imageId);
  const image = db.findEventImage(event.id, imgId);
  if (!image) return res.status(404).json({ error: "Image not found." });

  db.deleteEventImage(imgId);
  if (image.image) fs.unlink(path.join(__dirname, "public", image.image.replace(/^\//, "")), () => {});

  res.json({ ok: true });
});

// ---- Event details: video section entries ----
app.post("/api/admin/events/:id/videos", requireAdmin, (req, res) => {
  const { title, shortDescription, youtubeLink } = req.body || {};
  if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
  if (!shortDescription || !shortDescription.trim()) return res.status(400).json({ error: "Short description is required." });
  const youtubeId = extractYoutubeId(youtubeLink);
  if (!youtubeId) return res.status(400).json({ error: "Enter a valid YouTube link." });

  const event = db.findEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found." });

  const item = db.addEventVideo(event.id, {
    title: title.trim(),
    shortDescription: shortDescription.trim(),
    youtubeLink: youtubeLink.trim(),
    youtubeId,
    createdAt: new Date().toISOString(),
  });

  res.json({ ok: true, item });
});

app.delete("/api/admin/events/:id/videos/:videoId", requireAdmin, (req, res) => {
  const event = db.findEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found." });

  const vidId = Number(req.params.videoId);
  const video = db.findEventVideo(event.id, vidId);
  if (!video) return res.status(404).json({ error: "Video not found." });

  db.deleteEventVideo(vidId);
  res.json({ ok: true });
});

// ============ Admin: registered users ============
// Never send passwordHash to the client — strip it from every user record before responding.
function sanitizeUser(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

app.get("/api/admin/users", requireAdmin, (req, res) => {
  res.json(db.usersOrderedByCreatedDesc().map(sanitizeUser));
});

// ============ Admin: generalized summary (users or orders, by total/state/city/year/year-month) ============
app.get("/api/admin/summary", requireAdmin, (req, res) => {
  const { entity } = req.query;
  if (!["users", "orders"].includes(entity)) {
    return res.status(400).json({ error: "entity must be 'users' or 'orders'." });
  }
  res.json(entity === "orders" ? db.ordersSummary() : db.usersSummary());
});

// ============ File uploads (covers, ebooks, audiobooks) ============
const UPLOAD_ROOT = path.join(__dirname, "public", "uploads");
const UPLOAD_DIRS = {
  coverImage: path.join(UPLOAD_ROOT, "covers"),
  ebookFile: path.join(UPLOAD_ROOT, "ebooks"),
  audioFile: path.join(UPLOAD_ROOT, "audio"),
  carouselImage: path.join(UPLOAD_ROOT, "carousel"),
  divineBlessingImage: path.join(UPLOAD_ROOT, "divine-blessings"),
  eventImage: path.join(UPLOAD_ROOT, "events"),
  image: path.join(UPLOAD_ROOT, "event-details"), // field name "image" — see note by ALLOWED_TYPES.image
  donationScreenshot: path.join(UPLOAD_ROOT, "donations"),
  setItemEbook: path.join(UPLOAD_ROOT, "set-items"),
};
Object.values(UPLOAD_DIRS).forEach(dir => fs.mkdirSync(dir, { recursive: true }));

const ALLOWED_TYPES = {
  coverImage: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  ebookFile: { mimes: ["application/pdf"], exts: [".pdf"], label: "a PDF" },
  audioFile: { mimes: ["audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/m4a", "audio/aac", "audio/ogg"], exts: [".mp3", ".m4a", ".wav", ".aac", ".ogg"], label: "an audio file (mp3, m4a, wav, aac, ogg)" },
  carouselImage: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  divineBlessingImage: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  eventImage: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  // NOTE: this key must match the <input name="..."> on the "add image" form in
  // admin-event-details.html (name="image") and the upload.single("image") call on the
  // /api/admin/events/:id/images route below — a mismatch here is what previously produced
  // multer's "Unexpected file field" error on that upload.
  image: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  donationScreenshot: { mimes: ["image/jpeg", "image/png", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".webp"], label: "an image (jpg, png, webp)" },
  setItemEbook: { mimes: ["application/pdf"], exts: [".pdf"], label: "a PDF" },
};

// Keep the uploaded file's own name instead of generating one, so files stay human-readable in
// the uploads folder. If a file with that exact name already exists in the destination folder,
// append -1, -2, etc. rather than overwriting it.
function safeBaseName(originalName) {
  const ext = path.extname(originalName);
  const base = path
    .basename(originalName, ext)
    .trim()
    .replace(/[^a-zA-Z0-9 _.-]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 150);
  return { base: base || "file", ext };
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIRS[file.fieldname] || UPLOAD_ROOT),
    filename: (req, file, cb) => {
      const dir = UPLOAD_DIRS[file.fieldname] || UPLOAD_ROOT;
      const { base, ext } = safeBaseName(file.originalname);
      let candidate = `${base}${ext}`;
      let n = 1;
      while (fs.existsSync(path.join(dir, candidate))) {
        candidate = `${base}-${n}${ext}`;
        n += 1;
      }
      cb(null, candidate);
    },
  }),
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB ceiling; tune per your hosting
  fileFilter: (req, file, cb) => {
    const rule = ALLOWED_TYPES[file.fieldname];
    if (!rule) return cb(new Error("Unexpected file field."));
    const ext = path.extname(file.originalname).toLowerCase();
    if (!rule.mimes.includes(file.mimetype) && !rule.exts.includes(ext)) {
      const label = { coverImage: "Cover image", ebookFile: "E-book file", audioFile: "Audio file", carouselImage: "Carousel image", divineBlessingImage: "Image", eventImage: "Event image", image: "Image", donationScreenshot: "Screenshot", setItemEbook: "E-book file" }[file.fieldname] || "File";
      return cb(new Error(`${label} must be ${rule.label}.`));
    }
    cb(null, true);
  },
});

// The admin book forms send each checkbox field as a hidden "false" input followed by a
// same-named checkbox "true" input (so unchecked boxes still submit something). When the box
// IS checked, multer sees the field name twice and puts both values in an array — so the last
// value in that array (or the raw string, if only one value came through) is the real one.
function checkboxBool(value) {
  if (Array.isArray(value)) return value[value.length - 1] === "true";
  return value === "true";
}

function slugify(title) {
  return title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "book";
}
// existsFn(slug) -> boolean; works against any of the DB's *IdExists helpers.
function uniqueSlug(base, existsFn) {
  let slug = base;
  let n = 2;
  while (existsFn(slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  return slug;
}

// Create a new book (admin only). Cover image, ebook PDF, and audiobook file are all optional individually.
app.post(
  "/api/admin/books",
  requireAdmin,
  (req, res, next) => {
    upload.fields([
      { name: "coverImage", maxCount: 1 },
      { name: "ebookFile", maxCount: 1 },
      { name: "audioFile", maxCount: 1 },
    ])(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, category, shortDescription, description, author, publishingDate, pageCount, language } = req.body || {};

    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!category || !category.trim()) return res.status(400).json({ error: "Category is required." });
    if (!shortDescription || !shortDescription.trim()) return res.status(400).json({ error: "Short description is required." });
    if (!author || !author.trim()) return res.status(400).json({ error: "Author is required." });
    if (!publishingDate) return res.status(400).json({ error: "Publishing date is required." });
    if (!LANGUAGES.includes(language)) return res.status(400).json({ error: `Language must be one of: ${LANGUAGES.join(", ")}` });

    const pageCountNum = Number(pageCount);
    if (!Number.isInteger(pageCountNum) || pageCountNum <= 0) {
      return res.status(400).json({ error: "Page count must be a positive whole number." });
    }

    // Price is optional — books can be free ("Reading is the cost" is the long-standing default
    // priceLabel for that case). If a price is given but no explicit label, default to "₹<price>".
    const priceNum = Number(req.body.price);
    const price = Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0;
    const priceLabel = req.body.priceLabel && req.body.priceLabel.trim()
      ? req.body.priceLabel.trim()
      : (price > 0 ? `₹${price}` : "Reading is the cost");

    const id = uniqueSlug(slugify(title), db.bookIdExists);

    const files = req.files || {};
    const coverImage = files.coverImage ? `/uploads/covers/${files.coverImage[0].filename}` : null;
    const ebookFile = files.ebookFile ? `/uploads/ebooks/${files.ebookFile[0].filename}` : null;
    const audioFile = files.audioFile ? `/uploads/audio/${files.audioFile[0].filename}` : null;

    // Defaults to available when no e-book/audio was uploaded; the admin form can still override
    // this explicitly either way (via the hidden+checkbox pair), this fallback only covers
    // requests that omit the field entirely.
    const hardCopyAvailable = req.body.hardCopyAvailable !== undefined
      ? checkboxBool(req.body.hardCopyAvailable)
      : !(ebookFile || audioFile);

    const isActive = req.body.isActive !== undefined ? checkboxBool(req.body.isActive) : true;

    const currentStockNum = Number(req.body.currentStock);
    const currentStock = Number.isFinite(currentStockNum) && currentStockNum >= 0 ? Math.floor(currentStockNum) : 0;

    // setSize is never taken from the form — it's always derived from actual book_set_items rows
    // (see db.syncBookSetSize), so a freshly-created book always starts as a regular single book.
    const setSize = 0;

    const book = {
      id,
      title: title.trim(),
      genre: category.trim(),
      blurb: shortDescription.trim(),
      // Long-form description (shown on the book detail page) is optional and falls back to the
      // short description/blurb when left blank — same pattern as Divine Blessings' Description field.
      description: description && description.trim() ? description.trim() : shortDescription.trim(),
      author: author.trim(),
      publishingDate,
      pageCount: pageCountNum,
      language,
      coverImage,
      ebookFile,
      audioFile,
      price,
      priceLabel,
      cover: "#4B4536",
      hardCopyAvailable,
      currentStock,
      downloads: 0,
      tag: req.body.tag && req.body.tag.trim() ? req.body.tag.trim() : null,
      isActive,
      setSize,
    };

    db.insertBook(book);

    res.json({ ok: true, book: db.findBookById(id) });
  }
);

// List all books (admin view — same data as the public catalog, kept separate for future admin-only fields)
app.get("/api/admin/books", requireAdmin, (req, res) => {
  res.json(db.loadBooks());
});

// Update an existing book's details. Files are optional — omit any of them to keep what's already there.
app.put(
  "/api/admin/books/:id",
  requireAdmin,
  (req, res, next) => {
    upload.fields([
      { name: "coverImage", maxCount: 1 },
      { name: "ebookFile", maxCount: 1 },
      { name: "audioFile", maxCount: 1 },
    ])(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { title, category, shortDescription, description, author, publishingDate, pageCount, language } = req.body || {};

    if (!title || !title.trim()) return res.status(400).json({ error: "Title is required." });
    if (!category || !category.trim()) return res.status(400).json({ error: "Category is required." });
    if (!shortDescription || !shortDescription.trim()) return res.status(400).json({ error: "Short description is required." });
    if (!author || !author.trim()) return res.status(400).json({ error: "Author is required." });
    if (!publishingDate) return res.status(400).json({ error: "Publishing date is required." });
    if (!LANGUAGES.includes(language)) return res.status(400).json({ error: `Language must be one of: ${LANGUAGES.join(", ")}` });

    const pageCountNum = Number(pageCount);
    if (!Number.isInteger(pageCountNum) || pageCountNum <= 0) {
      return res.status(400).json({ error: "Page count must be a positive whole number." });
    }

    const book = db.findBookById(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found." });

    const files = req.files || {};

    function replaceFile(fieldName, uploadDir, currentPath) {
      if (!files[fieldName]) return currentPath; // keep existing
      // best-effort cleanup of the old file; ignore errors (e.g. already gone)
      if (currentPath) {
        fs.unlink(path.join(__dirname, "public", currentPath.replace(/^\//, "")), () => {});
      }
      return `/uploads/${uploadDir}/${files[fieldName][0].filename}`;
    }

    const priceNum = Number(req.body.price);
    const price = Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : book.price;
    const priceLabel = req.body.priceLabel !== undefined
      ? (req.body.priceLabel.trim() ? req.body.priceLabel.trim() : (price > 0 ? `₹${price}` : "Reading is the cost"))
      : book.priceLabel;

    const updated = {
      id: book.id,
      title: title.trim(),
      genre: category.trim(),
      blurb: shortDescription.trim(),
      // Long-form description is optional and falls back to the short description/blurb when
      // left blank — same pattern as Divine Blessings' Description field.
      description: description && description.trim() ? description.trim() : shortDescription.trim(),
      author: author.trim(),
      publishingDate,
      pageCount: pageCountNum,
      language,
      coverImage: replaceFile("coverImage", "covers", book.coverImage),
      ebookFile: replaceFile("ebookFile", "ebooks", book.ebookFile),
      audioFile: replaceFile("audioFile", "audio", book.audioFile),
      // Edit form always sends an explicit true/false (hidden+checkbox pair); fall back to the
      // book's current value if the field is ever omitted (e.g. a direct API call).
      hardCopyAvailable: req.body.hardCopyAvailable !== undefined
        ? checkboxBool(req.body.hardCopyAvailable)
        : book.hardCopyAvailable,
      isActive: req.body.isActive !== undefined ? checkboxBool(req.body.isActive) : book.isActive,
      currentStock: (() => {
        const n = Number(req.body.currentStock);
        return Number.isFinite(n) && n >= 0 ? Math.floor(n) : book.currentStock;
      })(),
      tag: req.body.tag !== undefined ? (req.body.tag.trim() ? req.body.tag.trim() : null) : book.tag,
      // setSize is never edited via this form — it's kept in sync automatically whenever a set
      // item is added or removed (see db.syncBookSetSize), so we just carry the current value.
      setSize: book.setSize,
      price,
      priceLabel,
    };

    db.updateBook(updated);
    res.json({ ok: true, book: db.findBookById(book.id) });
  }
);

// ============ Book set items (multi-volume sets) ============
// A book counts as a "set" when its setSize > 0. Each item is one volume: a number, a title,
// and (for e-book sets) its own downloadable file.
app.get("/api/books/:id/set-items", (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).json({ error: "Book not found." });
  res.json(db.findBookSetItems(book.id));
});

// Tracks the download against the parent book's counter (same convention as the single-file
// /api/books/:id/download route) then redirects to the actual file.
app.get("/api/books/:id/set-items/:itemId/download", (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).send("Not found");
  const item = db.findBookSetItem(book.id, Number(req.params.itemId));
  if (!item || !item.ebookFile) return res.status(404).send("Not found");
  db.incrementBookDownloads(book.id);
  res.redirect(item.ebookFile);
});

// Streams a ZIP of every set item that has an e-book file attached — built on the fly, nothing
// stored on disk. Each download of the ZIP counts once against the parent book's downloads.
app.get("/api/books/:id/set-items/zip", (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).send("Not found");
  const items = db.findBookSetItems(book.id).filter(i => i.ebookFile);
  if (!items.length) return res.status(404).send("No downloadable files in this set.");

  db.incrementBookDownloads(book.id);

  res.attachment(`${slugify(book.title)}-set.zip`);
  const archive = archiver("zip", { zlib: { level: 9 } });
  archive.on("error", (err) => {
    console.error("ZIP build failed:", err.message);
    if (!res.headersSent) res.status(500).end();
  });
  archive.pipe(res);

  items.forEach(item => {
    const filePath = path.join(__dirname, "public", item.ebookFile.replace(/^\//, ""));
    if (fs.existsSync(filePath)) {
      const ext = path.extname(item.ebookFile) || ".pdf";
      archive.file(filePath, { name: `${String(item.bookNo).padStart(2, "0")} - ${item.title}${ext}` });
    }
  });

  archive.finalize();
});

app.post(
  "/api/admin/books/:id/set-items",
  requireAdmin,
  (req, res, next) => {
    upload.single("setItemEbook")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const book = db.findBookById(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found." });

    const { title } = req.body || {};
    const bookNo = Number(req.body.bookNo);
    if (!Number.isInteger(bookNo) || bookNo <= 0) return res.status(400).json({ error: "Book No. must be a positive whole number." });
    if (!title || !title.trim()) return res.status(400).json({ error: "Book title is required." });

    const item = db.addBookSetItem(book.id, {
      bookNo,
      title: title.trim(),
      ebookFile: req.file ? `/uploads/set-items/${req.file.filename}` : null,
      createdAt: new Date().toISOString(),
    });

    res.json({ ok: true, item });
  }
);

app.delete("/api/admin/books/:id/set-items/:itemId", requireAdmin, (req, res) => {
  const book = db.findBookById(req.params.id);
  if (!book) return res.status(404).json({ error: "Book not found." });

  const item = db.findBookSetItem(book.id, Number(req.params.itemId));
  if (!item) return res.status(404).json({ error: "Item not found." });

  db.deleteBookSetItem(item.id, book.id);
  if (item.ebookFile) fs.unlink(path.join(__dirname, "public", item.ebookFile.replace(/^\//, "")), () => {});

  res.json({ ok: true });
});

// ============ Admin: carousel management ============
app.post(
  "/api/admin/carousel",
  requireAdmin,
  (req, res, next) => {
    upload.single("carouselImage")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    if (!req.file) return res.status(400).json({ error: "An image is required." });
    const { caption, linkUrl } = req.body || {};

    const slide = db.insertCarouselSlide({
      imagePath: `/uploads/carousel/${req.file.filename}`,
      caption: caption && caption.trim() ? caption.trim() : null,
      linkUrl: linkUrl && linkUrl.trim() ? linkUrl.trim() : null,
      createdAt: new Date().toISOString(),
    });

    res.json({ ok: true, slide });
  }
);

app.delete("/api/admin/carousel/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const slide = db.findCarouselSlide(id);
  if (!slide) return res.status(404).json({ error: "Slide not found." });

  db.deleteCarouselSlide(id);
  fs.unlink(path.join(__dirname, "public", slide.imagePath.replace(/^\//, "")), () => {});

  res.json({ ok: true });
});

app.post("/api/admin/carousel/:id/move", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { direction } = req.body || {};
  if (!["up", "down"].includes(direction)) return res.status(400).json({ error: "direction must be 'up' or 'down'." });

  if (!db.findCarouselSlide(id)) return res.status(404).json({ error: "Slide not found." });

  const slides = db.moveCarouselSlide(id, direction);
  res.json({ ok: true, slides });
});

// ============ Donations ============
const DONATION_PURPOSES = ["Event Registration", "Books", "Sadharan", "Vayavach", "Sadharmic", "Education"];

app.post(
  "/api/donations",
  requireAuth,
  (req, res, next) => {
    upload.single("donationScreenshot")(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  (req, res) => {
    const { purpose, amount, upiTransactionId, comments, eventName } = req.body || {};

    if (!DONATION_PURPOSES.includes(purpose)) return res.status(400).json({ error: `Purpose must be one of: ${DONATION_PURPOSES.join(", ")}` });
    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) return res.status(400).json({ error: "Enter a valid donation amount." });
    if (!upiTransactionId || !upiTransactionId.trim()) return res.status(400).json({ error: "UPI transaction ID is required." });
    if (!req.file) return res.status(400).json({ error: "A payment screenshot is required." });

    const donation = db.insertDonation({
      userId: req.session.user.id,
      purpose,
      amount: amountNum,
      upiTransactionId: upiTransactionId.trim(),
      screenshotImage: `/uploads/donations/${req.file.filename}`,
      comments: comments && comments.trim() ? comments.trim() : null,
      eventName: eventName && eventName.trim() ? eventName.trim() : null,
      createdAt: new Date().toISOString(),
    });

    res.json({ ok: true, donation });
  }
);

app.get("/api/donations/mine", requireAuth, (req, res) => {
  res.json(db.donationsForUser(req.session.user.id));
});

app.get("/api/admin/donations", requireAdmin, (req, res) => {
  res.json(db.allDonations());
});

// ============ Pages ============
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/books", (req, res) => res.sendFile(path.join(__dirname, "public", "books.html")));
app.get("/ebooks", (req, res) => res.sendFile(path.join(__dirname, "public", "ebooks.html")));
app.get("/book/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "book.html")));
app.get("/about", (req, res) => res.sendFile(path.join(__dirname, "public", "about.html")));
app.get("/donate", (req, res) => res.sendFile(path.join(__dirname, "public", "donate.html")));
app.get("/admin/donations", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-donations.html")));
app.get("/contact", (req, res) => res.sendFile(path.join(__dirname, "public", "contact.html")));
app.get("/signup", (req, res) => res.sendFile(path.join(__dirname, "public", "signup.html")));
app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "public", "login.html")));
app.get("/forgot-password", (req, res) => res.sendFile(path.join(__dirname, "public", "forgot-password.html")));
app.get("/orders", (req, res) => res.sendFile(path.join(__dirname, "public", "orders.html")));
app.get("/profile", (req, res) => res.sendFile(path.join(__dirname, "public", "profile.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
app.get("/admin/orders", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-orders.html")));
app.get("/admin/contact", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-contact.html")));
app.get("/admin/books", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-books.html")));
app.get("/admin/books/new", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-add-book.html")));
app.get("/admin/books/:id/edit", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-edit-book.html")));
app.get("/admin/books/:id/set-items", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-book-set-items.html")));
app.get("/admin/users", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-users.html")));
app.get("/admin/summary", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-summary.html")));
app.get("/admin/carousel", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-carousel.html")));
app.get("/admin/divine-blessings", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-divine-blessings.html")));
app.get("/admin/divine-blessings/new", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-add-divine-blessing.html")));
app.get("/admin/divine-blessings/:id/edit", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-edit-divine-blessing.html")));
app.get("/divine-blessings", (req, res) => res.sendFile(path.join(__dirname, "public", "divine-blessings.html")));
app.get("/divine-blessings/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "divine-blessing-detail.html")));
app.get("/events", (req, res) => res.sendFile(path.join(__dirname, "public", "events.html")));
app.get("/events/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "event-detail.html")));
app.get("/admin/events", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-events.html")));
app.get("/admin/events/new", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-add-event.html")));
app.get("/admin/events/:id/edit", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-edit-event.html")));
app.get("/admin/events/:id/details", (req, res) => res.sendFile(path.join(__dirname, "public", "admin-event-details.html")));

app.listen(PORT, () => console.log(`Book site running at http://localhost:${PORT}`));
