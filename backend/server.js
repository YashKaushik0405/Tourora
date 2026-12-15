import http from "node:http";
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash, createPublicKey, verify } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scrypt = promisify(scryptCallback);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const databasePath = path.join(dataDir, "database.json");
const port = Number(process.env.PORT || 4173);
const maxBodyBytes = 1024 * 1024;
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const emptyDatabase = () => ({ users: [], sessions: [], bookings: [], wishlists: {} });
const aiPlanRequests = new Map();
const planInterests = new Set(["nature", "culture", "spiritual", "family", "food"]);
const planOrigins = new Set(["Ranchi", "Jamshedpur", "Deoghar"]);
const planPaces = new Set(["relaxed", "balanced", "packed"]);
const planBudgets = new Set(["budget-conscious", "moderate", "flexible"]);
const planDestinations = [
  { id: "hundru", name: "Hundru Falls", district: "Ranchi", category: "nature", context: "Subarnarekha River waterfall; roughly 45 km from Ranchi." },
  { id: "patratu", name: "Patratu Valley", district: "Ramgarh", category: "nature", context: "Scenic valley and reservoir views; drive carefully and stop only at safe viewpoints." },
  { id: "netarhat", name: "Netarhat", district: "Latehar", category: "nature", context: "Hill station with forested hills and sunrise or sunset viewpoints." },
  { id: "baidyanath", name: "Baidyanath Temple", district: "Deoghar", category: "spiritual", context: "Major pilgrimage complex in Deoghar; local arrangements vary on festival days." },
  { id: "lodh", name: "Lodh Falls", district: "Latehar", category: "nature", context: "Forest waterfall in the Netarhat region; check road and access conditions locally." },
  { id: "jonha", name: "Jonha Falls", district: "Ranchi", category: "nature", context: "Waterfall southeast of Ranchi, also known as Gautamdhara." },
  { id: "dassam", name: "Dassam Falls", district: "Ranchi", category: "nature", context: "Kanchi River waterfall near Taimara village; check local safety guidance." },
  { id: "rock-garden", name: "Ranchi Rock Garden", district: "Ranchi", category: "family", context: "Landscaped garden and viewpoint above Kanke Dam." },
  { id: "jubilee-park", name: "Jubilee Park", district: "East Singhbhum", category: "family", context: "Urban garden with lawns and family recreation in Jamshedpur." },
  { id: "dalma", name: "Dalma Wildlife Sanctuary", district: "East Singhbhum", category: "nature", context: "Forested sanctuary near Jamshedpur; verify entry, trail, and wildlife guidance locally." },
  { id: "local-food", name: "Local Jharkhand cuisine", district: "Ask locally", category: "food", context: "Try regional dishes such as dhuska or thekua at an independently verified local eatery; Tourora has no live restaurant listings." },
  { id: "tribal-culture", name: "Jharkhand culture stop", district: "Local recommendation", category: "culture", context: "Explore a locally verified museum, craft market, or cultural site; confirm current hours and availability." },
];
function validatePlanRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) input = {};
  const startDate = typeof input.startDate === "string" ? input.startDate : "";
  const parsedDate = new Date(`${startDate}T00:00:00.000Z`);
  const today = new Date().toISOString().slice(0, 10);
  const interests = Array.isArray(input.interests) ? [...new Set(input.interests)] : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== startDate || startDate < today) throw Object.assign(new Error("Choose a valid start date that is today or later."), { status: 400 });
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 3) throw Object.assign(new Error("Trip length must be between 1 and 3 days."), { status: 400 });
  if (!planOrigins.has(input.origin) || !planPaces.has(input.pace) || !planBudgets.has(input.budget)) throw Object.assign(new Error("Choose a valid starting city, pace, and budget style."), { status: 400 });
  if (interests.length < 1 || interests.length > 3 || interests.some((interest) => !planInterests.has(interest))) throw Object.assign(new Error("Choose between 1 and 3 listed interests."), { status: 400 });
  return { startDate, days: input.days, origin: input.origin, pace: input.pace, budget: input.budget, interests };
}
function allowAiPlan(userId) {
  const now = Date.now();
  const recent = (aiPlanRequests.get(userId) || []).filter((time) => now - time < 60_000);
  if (recent.length >= 5) throw Object.assign(new Error("You have reached the planner limit. Try again in a minute."), { status: 429 });
  aiPlanRequests.set(userId, [...recent, now]);
}
function planJsonSchema() {
  const activity = {
    type: "object", additionalProperties: false,
    properties: { placeId: { type: "string", enum: planDestinations.map((place) => place.id) }, startTime: { type: "string" }, endTime: { type: "string" }, activity: { type: "string" }, reason: { type: "string" } },
    required: ["placeId", "startTime", "endTime", "activity", "reason"],
  };
  return {
    type: "object", additionalProperties: false,
    properties: { title: { type: "string" }, summary: { type: "string" }, days: { type: "array", items: { type: "object", additionalProperties: false, properties: { dayNumber: { type: "integer" }, theme: { type: "string" }, activities: { type: "array", items: activity } }, required: ["dayNumber", "theme", "activities"] } } },
    required: ["title", "summary", "days"],
  };
}
function validateGeneratedPlan(plan, requestedDays) {
  if (!plan || typeof plan.title !== "string" || typeof plan.summary !== "string" || !Array.isArray(plan.days) || plan.days.length !== requestedDays) throw Object.assign(new Error("The AI returned an incomplete plan. Please try again."), { status: 502 });
  const known = new Map(planDestinations.map((place) => [place.id, place]));
  const days = plan.days.map((day, index) => {
    if (day.dayNumber !== index + 1 || typeof day.theme !== "string" || !Array.isArray(day.activities) || day.activities.length < 2 || day.activities.length > 4) throw Object.assign(new Error("The AI returned an invalid schedule. Please try again."), { status: 502 });
    const activities = day.activities.map((item) => {
      const place = known.get(item.placeId);
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (!place || !timePattern.test(item.startTime) || !timePattern.test(item.endTime) || item.endTime <= item.startTime || typeof item.activity !== "string" || typeof item.reason !== "string") throw Object.assign(new Error("The AI returned an invalid time block. Please try again."), { status: 502 });
      return { ...item, place: place.name, district: place.district };
    });
    return { ...day, activities };
  });
  return { title: plan.title.slice(0, 100), summary: plan.summary.slice(0, 300), days };
}
async function createAiPlan(preferences) {
  const apiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) throw Object.assign(new Error("The AI planner is not configured on this server yet."), { status: 503 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let response;
  try {
    response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", signal: controller.signal,
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-5.4-mini", store: false,
        instructions: "You are Tourora, a careful trip planner for Jharkhand, India. Build a useful time-blocked itinerary from the supplied preferences and the supplied curated destination catalog only. Use only supplied place IDs; never invent places, business names, opening hours, travel durations, prices, or live conditions. Explain practical assumptions briefly. Select only sites that plausibly fit the selected interests and starting city. Keep plans realistic: 2 to 4 activities per day, with sensible breaks and no overly precise claims about transit. For food, recommend only the generic Local Jharkhand cuisine catalog entry. Respect the requested pace, budget style, date, and trip length. Return only the requested structured output.",
        input: JSON.stringify({ preferences, destinationCatalog: planDestinations }),
        text: { format: { type: "json_schema", name: "tourora_trip_plan", strict: true, schema: planJsonSchema() } },
        max_output_tokens: 2200,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 429) throw Object.assign(new Error("The AI service is busy. Please wait a moment and try again."), { status: 503 });
      console.error("OpenAI planner request failed:", response.status, payload.error?.code || "unknown_error");
      throw Object.assign(new Error("The AI planner could not create a plan right now. Please try again."), { status: 502 });
    }
    const text = payload.output_text || payload.output?.flatMap((item) => item.content || []).find((item) => item.type === "output_text")?.text;
    if (!text) throw Object.assign(new Error("The AI returned no itinerary. Please try again."), { status: 502 });
    let plan;
    try { plan = JSON.parse(text); }
    catch { throw Object.assign(new Error("The AI returned an unreadable itinerary. Please try again."), { status: 502 }); }
    return validateGeneratedPlan(plan, preferences.days);
  } catch (error) {
    if (error.name === "AbortError") throw Object.assign(new Error("The planner took too long to respond. Please try again."), { status: 504 });
    if (error.status) throw error;
    console.error("OpenAI planner connection failed:", error.message);
    throw Object.assign(new Error("Could not reach the AI planner. Check the server connection and try again."), { status: 503 });
  } finally {
    clearTimeout(timeout);
  }
}
let database = emptyDatabase();
let pendingWrite = Promise.resolve();

await mkdir(dataDir, { recursive: true });
try {
  database = { ...emptyDatabase(), ...JSON.parse(await readFile(databasePath, "utf8")) };
} catch (error) {
  if (error.code !== "ENOENT") throw new Error(`Cannot read backend database: ${error.message}`);
  await persist();
}

function persist() {
  const snapshot = JSON.stringify(database, null, 2);
  pendingWrite = pendingWrite.then(async () => {
    const temporary = `${databasePath}.tmp`;
    await writeFile(temporary, snapshot, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, databasePath);
  });
  return pendingWrite;
}

function sendJson(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > maxBodyBytes) {
        reject(Object.assign(new Error("Request body is too large."), { status: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); }
      catch { reject(Object.assign(new Error("Send valid JSON."), { status: 400 })); }
    });
    request.on("error", reject);
  });
}

function getCookie(request, name) {
  const cookies = request.headers.cookie || "";
  const entry = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

function cookieHeader(request, token, maxAge = Math.floor(sessionLifetimeMs / 1000)) {
  const secure = request.socket.encrypted ? "; Secure" : "";
  return `tourora_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function currentUser(request) {
  const token = getCookie(request, "tourora_session");
  if (!token) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const session = database.sessions.find((item) => item.tokenHash === tokenHash && item.expiresAt > Date.now());
  return session ? database.users.find((item) => item.id === session.userId) || null : null;
}

let googleKeyCache = { keys: [], expiresAt: 0 };
async function verifyGoogleCredential(token) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  if (!clientId) throw Object.assign(new Error("Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID to the server environment."), { status: 503 });
  if (typeof token !== "string" || token.length > 12000) throw Object.assign(new Error("Google credential is missing or too large."), { status: 401 });
  const parts = token.split(".");
  if (parts.length !== 3) throw Object.assign(new Error("Google credential is invalid."), { status: 401 });
  let header, claims;
  try { header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); }
  catch { throw Object.assign(new Error("Google credential is invalid."), { status: 401 }); }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw Object.assign(new Error("Google credential signing method is not accepted."), { status: 401 });
  if (googleKeyCache.expiresAt <= Date.now()) {
    let response;
    try { response = await fetch("https://www.googleapis.com/oauth2/v3/certs"); }
    catch { throw Object.assign(new Error("Unable to reach Google's sign-in service. Try again."), { status: 503 }); }
    if (!response.ok) throw Object.assign(new Error("Google sign-in verification is temporarily unavailable."), { status: 503 });
    const body = await response.json();
    if (!Array.isArray(body.keys)) throw Object.assign(new Error("Google signing keys could not be loaded."), { status: 503 });
    const cacheHeader = response.headers.get("cache-control") || "";
    const maxAge = Number(cacheHeader.match(/max-age=(\d+)/i)?.[1] || 3600);
    googleKeyCache = { keys: body.keys, expiresAt: Date.now() + Math.min(maxAge, 86400) * 1000 };
  }
  const jwk = googleKeyCache.keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw Object.assign(new Error("Google signing key was not recognized. Try again."), { status: 401 });
  let signatureValid = false;
  try { signatureValid = verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url")); }
  catch { signatureValid = false; }
  const now = Math.floor(Date.now() / 1000);
  const audienceMatches = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId) && claims.azp === clientId);
  if (!signatureValid || !audienceMatches || !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || !Number.isFinite(claims.exp) || claims.exp <= now || (Number.isFinite(claims.iat) && claims.iat > now + 120) || typeof claims.sub !== "string" || !claims.sub || claims.email_verified !== true || !validEmail(claims.email)) {
    throw Object.assign(new Error("Google could not verify this sign-in. Please try again."), { status: 401 });
  }
  return { sub: claims.sub, email: claims.email.toLowerCase(), name: cleanString(claims.name, 80) };
}
function publicUser(user) { return { id: user.id, email: user.email, name: user.name }; }
function validEmail(email) { return typeof email === "string" && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function cleanString(value, max = 160) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

async function createSession(request, response, user) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = Date.now();
  database.sessions = database.sessions.filter((session) => session.expiresAt > now);
  database.sessions.push({ tokenHash, userId: user.id, expiresAt: now + sessionLifetimeMs });
  await persist();
  response.setHeader("Set-Cookie", cookieHeader(request, token));
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  const expected = `${request.socket.encrypted ? "https" : "http"}://${request.headers.host}`;
  return origin === expected;
}

async function api(request, response, url) {
  const method = request.method;
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && !sameOrigin(request)) {
    return sendJson(response, 403, { error: "Cross-origin request rejected." });
  }

  if (url.pathname === "/api/health" && method === "GET") {
    return sendJson(response, 200, { status: "ok", service: "Tourora API" });
  }

  if (url.pathname === "/api/config" && method === "GET") {
    return sendJson(response, 200, { googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim() || null, aiPlannerEnabled: Boolean((process.env.OPENAI_API_KEY || "").trim()) });
  }

  if (url.pathname === "/api/auth/google" && method === "POST") {
    const body = await readBody(request);
    const identity = await verifyGoogleCredential(body.credential);
    let user = database.users.find((item) => item.googleSub === identity.sub);
    if (!user) {
      user = database.users.find((item) => item.email === identity.email);
      if (user?.googleSub && user.googleSub !== identity.sub) return sendJson(response, 409, { error: "This email is already linked to another Google account." });
      if (!user) {
        user = { id: randomBytes(16).toString("hex"), email: identity.email, name: identity.name || identity.email.split("@")[0], createdAt: new Date().toISOString() };
        database.users.push(user);
      }
      user.googleSub = identity.sub;
      if (!user.name && identity.name) user.name = identity.name;
      await persist();
    }
    await createSession(request, response, user);
    return sendJson(response, 200, { user: publicUser(user) });
  }
  if (url.pathname === "/api/auth/register" && method === "POST") {
    const body = await readBody(request);
    const email = cleanString(body.email, 254).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const name = cleanString(body.name, 80) || email.split("@")[0];
    if (!validEmail(email)) return sendJson(response, 400, { error: "Enter a valid email address." });
    if (password.length < 8 || password.length > 128) return sendJson(response, 400, { error: "Password must be between 8 and 128 characters." });
    if (database.users.some((user) => user.email === email)) return sendJson(response, 409, { error: "An account with this email already exists. Sign in instead." });
    const salt = randomBytes(16).toString("hex");
    const derived = await scrypt(password, salt, 64);
    const user = { id: randomBytes(16).toString("hex"), email, name, salt, passwordHash: derived.toString("hex"), createdAt: new Date().toISOString() };
    database.users.push(user);
    await persist();
    await createSession(request, response, user);
    return sendJson(response, 201, { user: publicUser(user) });
  }

  if (url.pathname === "/api/auth/login" && method === "POST") {
    const body = await readBody(request);
    const email = cleanString(body.email, 254).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const user = database.users.find((item) => item.email === email);
    if (!user || !user.salt || !user.passwordHash || !password) return sendJson(response, 401, { error: "Email or password is incorrect." });
    const actual = await scrypt(password, user.salt, 64);
    const expected = Buffer.from(user.passwordHash, "hex");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return sendJson(response, 401, { error: "Email or password is incorrect." });
    await createSession(request, response, user);
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (url.pathname === "/api/auth/logout" && method === "POST") {
    const token = getCookie(request, "tourora_session");
    if (token) {
      const tokenHash = createHash("sha256").update(token).digest("hex");
      database.sessions = database.sessions.filter((session) => session.tokenHash !== tokenHash);
      await persist();
    }
    return sendJson(response, 200, { ok: true }, { "Set-Cookie": cookieHeader(request, "", 0) });
  }

  if (url.pathname === "/api/auth/me" && method === "GET") {
    const user = currentUser(request);
    return sendJson(response, 200, { user: user ? publicUser(user) : null });
  }

  const user = currentUser(request);
  if (url.pathname.startsWith("/api/") && !user && !["/api/health"].includes(url.pathname)) {
    return sendJson(response, 401, { error: "Sign in to continue." });
  }

  if (url.pathname === "/api/ai/plan" && method === "POST") {
    if (!process.env.OPENAI_API_KEY?.trim()) return sendJson(response, 503, { error: "The AI planner is not configured on this server yet." });
    const preferences = validatePlanRequest(await readBody(request));
    allowAiPlan(user.id);
    const plan = await createAiPlan(preferences);
    return sendJson(response, 200, { plan });
  }
  if (url.pathname === "/api/bookings" && method === "GET") {
    const bookings = database.bookings.filter((booking) => booking.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sendJson(response, 200, { bookings });
  }

  if (url.pathname === "/api/bookings" && method === "POST") {
    const body = await readBody(request);
    const destination = cleanString(body.destination, 160);
    const travelerName = cleanString(body.travelerName, 80);
    const date = cleanString(body.date, 10);
    const travelers = Number(body.travelers);
    const image = cleanString(body.image, 2048);
    const dateValue = new Date(`${date}T00:00:00.000Z`);
    if (!destination || !travelerName || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dateValue.getTime()) || dateValue.toISOString().slice(0, 10) !== date) {
      return sendJson(response, 400, { error: "Add a destination, traveller name, and valid planned date." });
    }
    if (date < new Date().toISOString().slice(0, 10)) return sendJson(response, 400, { error: "Planned date cannot be in the past." });
    if (!Number.isInteger(travelers) || travelers < 1 || travelers > 20) return sendJson(response, 400, { error: "Travellers must be between 1 and 20." });
    if (image && !image.startsWith("assets/") && !/^https:\/\/images\.unsplash\.com\//.test(image)) return sendJson(response, 400, { error: "Choose a valid destination image." });
    const booking = { id: randomBytes(12).toString("hex"), userId: user.id, destination, travelerName, date, travelers, image, createdAt: new Date().toISOString() };
    database.bookings.push(booking);
    await persist();
    return sendJson(response, 201, { booking });
  }

  const bookingMatch = url.pathname.match(/^\/api\/bookings\/([a-f0-9]{24})$/);
  if (bookingMatch && method === "DELETE") {
    const index = database.bookings.findIndex((booking) => booking.id === bookingMatch[1] && booking.userId === user.id);
    if (index < 0) return sendJson(response, 404, { error: "Itinerary item not found." });
    database.bookings.splice(index, 1);
    await persist();
    return sendJson(response, 200, { ok: true });
  }

  if (url.pathname === "/api/wishlist" && method === "GET") {
    return sendJson(response, 200, { places: database.wishlists[user.id] || [] });
  }

  if (url.pathname === "/api/wishlist" && method === "PUT") {
    const body = await readBody(request);
    const name = cleanString(body.name, 160);
    if (!name || typeof body.saved !== "boolean") return sendJson(response, 400, { error: "Choose a place and saved state." });
    const current = new Set(database.wishlists[user.id] || []);
    if (body.saved) current.add(name); else current.delete(name);
    if (current.size > 200) return sendJson(response, 400, { error: "Your saved places list is full." });
    database.wishlists[user.id] = [...current];
    await persist();
    return sendJson(response, 200, { places: database.wishlists[user.id] });
  }

  return sendJson(response, 404, { error: "API route not found." });
}

const mimeTypes = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".md": "text/plain; charset=utf-8" };
async function staticFile(request, response, url) {
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return sendJson(response, 400, { error: "Invalid path." }); }
  if (pathname === "/") pathname = "/index.html";
  if (pathname.startsWith("/backend") || pathname.split("/").some((part) => part.startsWith("."))) return sendJson(response, 404, { error: "Not found." });
  const allowed = /^\/(?:index|places|foods|events|bookings|dashboard)\.html$/.test(pathname) || /^\/(?:script\.js|style\.css|SOURCES\.md)$/.test(pathname) || pathname.startsWith("/assets/") || pathname === "/planner.js";
  if (!allowed) return sendJson(response, 404, { error: "Not found." });
  const filename = path.resolve(root, `.${pathname}`);
  if (!filename.startsWith(`${root}${path.sep}`)) return sendJson(response, 403, { error: "Forbidden." });
  try {
    const content = await readFile(filename);
    const headers = { "Content-Type": mimeTypes[path.extname(filename).toLowerCase()] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer-when-downgrade", "Cache-Control": "no-cache" };
    response.writeHead(200, headers);
    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    sendJson(response, error.code === "ENOENT" ? 404 : 500, { error: error.code === "ENOENT" ? "Not found." : "Unable to read file." });
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) await api(request, response, url);
    else if (["GET", "HEAD"].includes(request.method)) await staticFile(request, response, url);
    else sendJson(response, 405, { error: "Method not allowed." }, { Allow: "GET, HEAD" });
  } catch (error) {
    if (!response.headersSent) sendJson(response, error.status || 500, { error: error.status ? error.message : "Something went wrong on the server." });
    else response.destroy();
    if (!error.status) console.error(error);
  }
});

server.listen(port, "127.0.0.1", () => console.log(`Tourora is running at http://127.0.0.1:${port}`));
function shutdown() { console.log("Stopping Tourora…"); server.close(() => process.exit(0)); }
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
export { server };

