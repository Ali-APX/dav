import { Hono } from 'hono';
import { connectDatabase, isUniqueError, isAppointmentConflict } from './db.js';
import { attachSession, clearSession, createSession, readSession } from './auth.js';
import { hashPassword, validatePassword, verifyPassword } from './passwords.js';

export const app = new Hono();
const ADMIN_ROLES = new Set(['owner', 'admin', 'coach']);
const OWNER_ROLES = new Set(['owner']);
const MAX_UPLOAD_BYTES = 1_500_000;

const resources = {
  services: { table: 'services', columns: ['title','slug','description','icon','cover_url','is_active','display_order'], order: 'display_order ASC, created_at DESC', deletable: true },
  packages: { table: 'packages', columns: ['title','slug','description','cover_url','price','compare_price','currency','duration_days','total_sessions','features','is_featured','is_active','display_order'], order: 'display_order ASC, created_at DESC', deletable: true },
  pages: { table: 'pages', columns: ['title','slug','page_type','meta_title','meta_description','status'], order: 'updated_at DESC', deletable: true },
  sections: { table: 'page_sections', columns: ['page_id','section_key','title','content','display_order','is_enabled'], order: 'display_order ASC', deletable: true },
  gallery: { table: 'gallery_items', columns: ['title','description','media_url','media_type','category','is_public','client_consent','display_order'], order: 'display_order ASC, created_at DESC', deletable: true },
  testimonials: { table: 'testimonials', columns: ['client_name','body','rating','avatar_url','is_approved','is_public','client_consent'], order: 'created_at DESC', deletable: true },
  blog: { table: 'blog_posts', columns: ['title','slug','excerpt','content','cover_url','category','tags','seo_title','seo_description','status','published_at'], order: 'updated_at DESC', deletable: true },
  workoutplans: { table: 'workout_plans', columns: ['user_id','title','description','starts_at','ends_at','status','attachment_url','created_by'], order: 'created_at DESC', deletable: false },
  workoutdays: { table: 'workout_days', columns: ['plan_id','title','day_number','notes','display_order'], order: 'display_order ASC', deletable: true },
  exerciseCategories: { table: 'exercise_categories', columns: ['name','description','display_order'], order: 'display_order ASC, name ASC', deletable: true },
  exerciseLibrary: { table: 'exercise_library', columns: ['category_id','name','description','image_url','video_url','instructions','default_sets','default_repetitions','default_rest_seconds','display_order'], order: 'display_order ASC, name ASC', deletable: true },
  foodCatalog: { table: 'food_catalog', columns: ['name','default_quantity','default_unit','calories','protein','carbohydrates','fat','substitutions','notes'], order: 'name ASC', deletable: true },
  exercises: { table: 'exercises', columns: ['day_id','catalog_exercise_id','name','description','image_url','video_url','sets','repetitions','rest_seconds','instructions','display_order'], order: 'display_order ASC', deletable: true },
  nutritionplans: { table: 'nutrition_plans', columns: ['user_id','title','description','starts_at','ends_at','status','attachment_url','created_by'], order: 'created_at DESC', deletable: false },
  nutritiondays: { table: 'nutrition_days', columns: ['plan_id','title','day_number','display_order'], order: 'display_order ASC', deletable: true },
  meals: { table: 'meals', columns: ['day_id','title','meal_time','notes','display_order'], order: 'display_order ASC', deletable: true },
  fooditems: { table: 'food_items', columns: ['meal_id','catalog_food_id','name','quantity','unit','calories','protein','carbohydrates','fat','substitutions','notes','display_order'], order: 'display_order ASC', deletable: true },
  appointments: { table: 'appointments', columns: ['user_id','coach_id','title','starts_at','ends_at','status','client_note','admin_note'], order: 'starts_at DESC', deletable: false },
  notifications: { table: 'notifications', columns: ['user_id','title','body','notification_type','link','is_read'], order: 'created_at DESC', deletable: false }
};

function cleanText(value, max = 5000) {
  return String(value ?? '').trim().slice(0, max);
}
function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').toLowerCase());
}
function userView(row) {
  return row ? { id: row.id, email: row.email, role: row.role, is_active: row.is_active, full_name: row.full_name || '', phone: row.phone || '', avatar_url: row.avatar_url || '', permissions: row.permissions || {} } : null;
}
function requirePermission(c, moduleName, action = 'view') {
  const user = c.get('user');
  if (!user) return c.json({ error: 'برای ادامه وارد حساب کاربری شوید.' }, 401);
  if (user.role === 'owner') return null;
  const permissions = user.permissions || {};
  const allowed = permissions[moduleName] || permissions['*'] || [];
  if (!Array.isArray(allowed) || !allowed.includes(action)) return c.json({ error: 'مجوز لازم برای این عملیات در نقش شما تعریف نشده است.' }, 403);
  return null;
}
function resourceModule(name) {
  if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(name)) return 'content';
  if (['workoutplans','workoutdays','exercises','nutritionplans','nutritiondays','meals','fooditems','exerciseCategories','exerciseLibrary','foodCatalog'].includes(name)) return 'plans';
  if (name === 'appointments') return 'appointments';
  if (name === 'notifications') return 'notifications';
  return 'content';
}
async function audit(db, actorId, action, targetType = '', targetId = '', details = {}) {
  await db.query('INSERT INTO audit_logs(actor_id, action, target_type, target_id, details) VALUES($1,$2,$3,$4,$5)', [actorId || null, action, targetType, String(targetId || ''), details]);
}
function requireSignedIn(c) {
  if (!c.get('user')) return c.json({ error: 'برای ادامه وارد حساب کاربری شوید.' }, 401);
  return null;
}
function requireAdmin(c, allowCoach = true) {
  const user = c.get('user');
  if (!user || !(allowCoach ? ADMIN_ROLES : new Set(['owner','admin'])).has(user.role)) {
    return c.json({ error: 'دسترسی لازم برای این بخش را ندارید.' }, 403);
  }
  return null;
}
function requireOwner(c) {
  const user = c.get('user');
  if (!user || !OWNER_ROLES.has(user.role)) return c.json({ error: 'این عملیات فقط برای مالک سامانه مجاز است.' }, 403);
  return null;
}
function jsonBody(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function stableJson(value) {
  const normalize = item => Array.isArray(item) ? item.map(normalize) : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key,normalize(item[key])])) : item;
  return JSON.stringify(normalize(value));
}
const JSON_COLUMNS = new Set(['features','content','tags','permissions','package_snapshot','details']);
function dbValue(key, value) {
  return JSON_COLUMNS.has(key) && value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
}
async function invalidatePublicCache(c) {
  try { await Promise.all([c.env?.FITCOACH_KV?.delete('public-site:v4'), c.env?.FITCOACH_KV?.delete('public-site:v3')]); } catch (error) { console.warn('KV cache invalidation skipped:', error?.message || error); }
}
function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}
function constantTimeStringEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
async function rateLimitKey(c, scope, identity = '') {
  const ip = c.req.header('CF-Connecting-IP') || c.req.header('X-Real-IP') || 'unknown';
  const secret = c.env?.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET is not configured for rate limiting.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const data = new TextEncoder().encode(`${scope}|${ip}|${identity}`);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
async function enforceRateLimit(c, scope, identity, limit, windowSeconds, blockSeconds = windowSeconds) {
  const db = c.get('db');
  const now = Math.floor(Date.now() / 1000);
  const keyHash = await rateLimitKey(c, scope, identity);
  await db.query(
    `INSERT INTO auth_rate_limits(scope,key_hash,window_started_at,attempts,blocked_until,updated_at)
     VALUES($1,$2,$3,1,NULL,$3)
     ON CONFLICT(scope,key_hash) DO UPDATE SET
       window_started_at=CASE WHEN auth_rate_limits.window_started_at <= $3-$4 THEN $3 ELSE auth_rate_limits.window_started_at END,
       attempts=CASE WHEN auth_rate_limits.window_started_at <= $3-$4 THEN 1 ELSE auth_rate_limits.attempts+1 END,
       blocked_until=CASE WHEN auth_rate_limits.window_started_at <= $3-$4 THEN NULL ELSE auth_rate_limits.blocked_until END,
       updated_at=$3`,
    [scope, keyHash, now, windowSeconds]
  );
  const row = (await db.query('SELECT attempts,blocked_until FROM auth_rate_limits WHERE scope=$1 AND key_hash=$2', [scope,keyHash])).rows[0];
  await db.query('DELETE FROM auth_rate_limits WHERE updated_at < $1', [now - 7 * 24 * 60 * 60]);
  if (Number(row?.blocked_until || 0) > now) return { limited: true, retryAfter: Number(row.blocked_until) - now, keyHash };
  if (Number(row?.attempts || 0) > limit) {
    const blockedUntil = now + blockSeconds;
    await db.query('UPDATE auth_rate_limits SET blocked_until=$1,updated_at=$1 WHERE scope=$2 AND key_hash=$3', [blockedUntil,scope,keyHash]);
    return { limited: true, retryAfter: blockSeconds, keyHash };
  }
  return { limited: false, keyHash };
}
async function clearRateLimit(c, entries) {
  const db = c.get('db');
  for (const [scope, identity] of entries) {
    const keyHash = await rateLimitKey(c, scope, identity);
    await db.query('DELETE FROM auth_rate_limits WHERE scope=$1 AND key_hash=$2', [scope,keyHash]);
  }
}
function isSameOriginMutation(c) {
  const origin = c.req.header('Origin');
  if (origin) {
    try { if (new URL(origin).origin !== new URL(c.req.url).origin) return false; }
    catch { return false; }
  }
  return c.req.header('Sec-Fetch-Site') !== 'cross-site';
}
async function coachOwnsResource(db, resourceName, data, coachId, recordId = null) {
  if (['exerciseCategories','exerciseLibrary','foodCatalog'].includes(resourceName)) return true;
  const currentQueries = {
    workoutplans: 'SELECT user_id FROM workout_plans WHERE id=$1', nutritionplans: 'SELECT user_id FROM nutrition_plans WHERE id=$1', appointments: 'SELECT user_id FROM appointments WHERE id=$1',
    workoutdays: 'SELECT plan_id FROM workout_days WHERE id=$1', exercises: 'SELECT day_id FROM exercises WHERE id=$1', nutritiondays: 'SELECT plan_id FROM nutrition_days WHERE id=$1', meals: 'SELECT day_id FROM meals WHERE id=$1', fooditems: 'SELECT meal_id FROM food_items WHERE id=$1'
  };
  const current = recordId && currentQueries[resourceName] ? (await db.query(currentQueries[resourceName], [recordId])).rows[0] || {} : {};
  let result;
  if (['workoutplans','nutritionplans','appointments'].includes(resourceName)) {
    const userId = data.user_id || current.user_id;
    if (!userId) return false;
    result = await db.query('SELECT 1 FROM user_profiles WHERE user_id=$1 AND assigned_coach_id=$2', [userId,coachId]);
  } else if (resourceName === 'workoutdays') {
    const planId = data.plan_id || current.plan_id; if (!planId) return false;
    result = await db.query('SELECT 1 FROM workout_plans w JOIN user_profiles p ON p.user_id=w.user_id WHERE w.id=$1 AND p.assigned_coach_id=$2', [planId,coachId]);
  } else if (resourceName === 'exercises') {
    const dayId = data.day_id || current.day_id; if (!dayId) return false;
    result = await db.query('SELECT 1 FROM workout_days d JOIN workout_plans w ON w.id=d.plan_id JOIN user_profiles p ON p.user_id=w.user_id WHERE d.id=$1 AND p.assigned_coach_id=$2', [dayId,coachId]);
  } else if (resourceName === 'nutritiondays') {
    const planId = data.plan_id || current.plan_id; if (!planId) return false;
    result = await db.query('SELECT 1 FROM nutrition_plans n JOIN user_profiles p ON p.user_id=n.user_id WHERE n.id=$1 AND p.assigned_coach_id=$2', [planId,coachId]);
  } else if (resourceName === 'meals') {
    const dayId = data.day_id || current.day_id; if (!dayId) return false;
    result = await db.query('SELECT 1 FROM nutrition_days d JOIN nutrition_plans n ON n.id=d.plan_id JOIN user_profiles p ON p.user_id=n.user_id WHERE d.id=$1 AND p.assigned_coach_id=$2', [dayId,coachId]);
  } else if (resourceName === 'fooditems') {
    const mealId = data.meal_id || current.meal_id; if (!mealId) return false;
    result = await db.query('SELECT 1 FROM meals m JOIN nutrition_days d ON d.id=m.day_id JOIN nutrition_plans n ON n.id=d.plan_id JOIN user_profiles p ON p.user_id=n.user_id WHERE m.id=$1 AND p.assigned_coach_id=$2', [mealId,coachId]);
  } else return false;
  return result.rowCount > 0;
}

async function applyCatalogDefaults(db, resourceName, data) {
  if (resourceName === 'exercises' && data.catalog_exercise_id) {
    const item = (await db.query('SELECT * FROM exercise_library WHERE id=$1', [data.catalog_exercise_id])).rows[0];
    if (!item) return 'حرکت انتخاب‌شده در بانک حرکات پیدا نشد.';
    const mapping = { name:'name', description:'description', image_url:'image_url', video_url:'video_url', instructions:'instructions', sets:'default_sets', repetitions:'default_repetitions', rest_seconds:'default_rest_seconds' };
    for (const [target, source] of Object.entries(mapping)) if (data[target] === undefined || data[target] === null || String(data[target]).trim() === '') data[target] = item[source] ?? '';
  }
  if (resourceName === 'fooditems' && data.catalog_food_id) {
    const item = (await db.query('SELECT * FROM food_catalog WHERE id=$1', [data.catalog_food_id])).rows[0];
    if (!item) return 'ماده غذایی انتخاب‌شده در بانک مواد غذایی پیدا نشد.';
    const mapping = { name:'name', quantity:'default_quantity', unit:'default_unit', calories:'calories', protein:'protein', carbohydrates:'carbohydrates', fat:'fat', substitutions:'substitutions', notes:'notes' };
    for (const [target, source] of Object.entries(mapping)) if (data[target] === undefined || data[target] === null || String(data[target]).trim() === '') data[target] = item[source] ?? '';
  }
  return null;
}

// One request-scoped database adapter backed by Cloudflare D1.
app.use('/api/*', async (c, next) => {
  let db;
  try {
    db = await connectDatabase(c.env || {});
    c.set('db', db);
    await next();
  } catch (error) {
    console.error('Request/database error:', error?.message || error);
    if (/D1 binding DB is not configured/i.test(String(error?.message || error))) {
      return c.json({ error: 'اتصال D1 در تنظیمات Worker تعریف نشده است.', code: 'D1_BINDING_MISSING' }, 503);
    }
    throw error;
  } finally {
    if (db) await db.end();
  }
});

app.use('/api/*', async (c, next) => {
  const session = await readSession(c);
  if (session?.id) {
    const result = await c.get('db').query(
      `SELECT u.id,u.email,u.role,u.is_active,u.session_version,p.full_name,p.phone,p.avatar_url,r.permissions
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=$1`, [session.id]
    );
    const row = result.rows[0];
    if (row?.is_active && Number(row.session_version || 1) === Number(session.sessionVersion || 1)) {
      c.set('user', userView(row));
      c.set('authSession', session);
      c.set('sessionVersion', Number(row.session_version || 1));
    }
  }

  const method = c.req.method.toUpperCase();
  if (!['GET','HEAD','OPTIONS'].includes(method)) {
    if (!isSameOriginMutation(c)) return c.json({ error: 'درخواست از مبدأ نامعتبر رد شد.' }, 403);
    const user = c.get('user');
    if (user) {
      const sessionForRequest = c.get('authSession');
      const suppliedToken = c.req.header('X-CSRF-Token');
      if (!sessionForRequest?.csrfToken || !constantTimeStringEqual(suppliedToken, sessionForRequest.csrfToken)) {
        return c.json({ error: 'نشست امنیتی منقضی شده است؛ صفحه را تازه‌سازی و دوباره وارد شوید.', code: 'CSRF_VALIDATION_FAILED' }, 403);
      }
    }
  }
  await next();
});

app.use('/api/client/*', async (c, next) => {
  const user = c.get('user');
  if (!user || user.role !== 'client') return c.json({ error: 'این بخش فقط برای حساب شاگرد در دسترس است.' }, 403);
  await next();
});

app.use('/api/*', async (c, next) => {
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Cache-Control', 'no-store');
  await next();
});

app.onError((error, c) => {
  console.error(error?.stack || error);
  if (isAppointmentConflict(error)) return c.json({ error: 'این بازه زمانی با یک نوبت دیگر تداخل دارد.' }, 409);
  if (isUniqueError(error)) return c.json({ error: 'این رکورد تکراری است.' }, 409);
  const message = String(error?.message || error || '');
  if (/no such table|no such column|has no column named/i.test(message)) {
    return c.json({ error: 'اتصال D1 برقرار است، اما ساختار دیتابیس کامل نیست. Migrationهای Remote را اجرا کنید.', code: 'D1_MIGRATIONS_REQUIRED', next: 'npm run db:migrate:remote' }, 503);
  }
  const isProduction = new URL(c.req.url).protocol === 'https:';
  const publicMessage = isProduction ? 'خطای داخلی سرور رخ داد.' : (message || 'خطای داخلی سرور');
  return c.json({ error: publicMessage, code: 'INTERNAL_ERROR' }, 500);
});

app.get('/api/health', async (c) => {
  const db = c.get('db');
  const result = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','user_profiles','roles','site_settings','services','packages','gallery_items','auth_rate_limits') ORDER BY name");
  const found = new Set(result.rows.map(row => row.name));
  const required = ['users','user_profiles','roles','site_settings','services','packages','gallery_items','auth_rate_limits'];
  const missing = required.filter(name => !found.has(name));
  const userColumns = await db.query('PRAGMA table_info(users)');
  if (!userColumns.rows.some(column => column.name === 'session_version')) missing.push('users.session_version');
  const clock = await db.query('SELECT CURRENT_TIMESTAMP AS database_time');
  if (missing.length) {
    return c.json({ ok: false, service: 'FITCOACH', database: 'connected', schema: 'not_migrated', missing_tables: missing, next: 'npm run db:migrate:remote' }, 503);
  }
  return c.json({ ok: true, service: 'FITCOACH', database: 'connected', schema: 'ready', time: clock.rows[0].database_time });
});

app.get('/api/public/site', async (c) => {
  // D1 is the source of truth. Do not serve CMS content from KV: KV is
  // eventually consistent, which can make a just-saved edit appear missing.
  const db = c.get('db');
  const [settings, services, packages, gallery, testimonials, posts, pages] = await Promise.all([
    db.query('SELECT setting_key,value FROM site_settings'),
    db.query('SELECT id,title,slug,description,icon,cover_url FROM services WHERE is_active=1 ORDER BY display_order,created_at DESC'),
    db.query('SELECT id,title,slug,description,cover_url,price,compare_price,currency,duration_days,total_sessions,features,is_featured FROM packages WHERE is_active=1 ORDER BY display_order,created_at DESC'),
    db.query("SELECT id,title,description,media_url,media_type,category,client_consent FROM gallery_items WHERE is_public=1 AND (category <> 'results' OR client_consent=1) ORDER BY display_order,created_at DESC LIMIT 30"),
    db.query('SELECT id,client_name,body,rating,avatar_url FROM testimonials WHERE is_approved=1 AND is_public=1 AND client_consent=1 ORDER BY created_at DESC LIMIT 12'),
    db.query("SELECT id,title,slug,excerpt,cover_url,category,published_at FROM blog_posts WHERE status='published' ORDER BY published_at DESC NULLS LAST LIMIT 6"),
    db.query("SELECT id,title,slug,meta_title,meta_description FROM pages WHERE status='published' ORDER BY updated_at DESC LIMIT 30")
  ]);
  const config = Object.fromEntries(settings.rows.map(row => [row.setting_key, row.value]));
  if (config.website?.maintenanceMode) return c.json({ maintenance: true, message: 'وب‌سایت موقتاً در دسترس نیست.' }, 503);
  const payload = { settings: config, services: services.rows, packages: packages.rows, gallery: gallery.rows, testimonials: testimonials.rows, posts: posts.rows, pages: pages.rows };
  return c.json(payload);
});

app.get('/api/public/blog/:slug', async (c) => {
  const result = await c.get('db').query("SELECT id,title,slug,excerpt,content,cover_url,category,tags,seo_title,seo_description,published_at FROM blog_posts WHERE slug=$1 AND status='published'", [c.req.param('slug')]);
  if (!result.rows[0]) return c.json({ error: 'مطلب پیدا نشد.' }, 404);
  return c.json(result.rows[0]);
});

app.post('/api/public/contact', async (c) => {
  const limited = await enforceRateLimit(c, 'contact-ip', '', 5, 15 * 60, 15 * 60);
  if (limited.limited) return c.json({ error: 'تعداد پیام‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.', retry_after: limited.retryAfter }, 429);
  const body = jsonBody(await c.req.json().catch(() => ({})));
  if (cleanText(body.website, 200)) return c.json({ ok: true }, 201); // Honeypot field for basic bot filtering.
  const name = cleanText(body.name, 120);
  const email = cleanText(body.email, 254).toLowerCase();
  const phone = cleanText(body.phone, 40);
  const message = cleanText(body.message, 3000);
  if (!name || !message || (!email && !phone) || (email && !validEmail(email))) {
    return c.json({ error: 'نام، متن پیام و دست‌کم یکی از ایمیل یا شماره تماس معتبر لازم است.' }, 400);
  }
  const result = await c.get('db').query(
    'INSERT INTO contact_requests(name,email,phone,message) VALUES($1,$2,$3,$4) RETURNING id',
    [name,email,phone,message]
  );
  const admins = await c.get('db').query("SELECT id FROM users WHERE role IN ('owner','admin') AND is_active=TRUE");
  for (const admin of admins.rows) {
    await c.get('db').query(
      'INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)',
      [admin.id,'درخواست تماس جدید',`${name}: ${message.slice(0,120)}`,'contact','/admin/messages']
    );
  }
  return c.json({ ok: true, id: result.rows[0].id }, 201);
});

app.post('/api/auth/register', async (c) => {
  const limited = await enforceRateLimit(c, 'register-ip', '', 5, 60 * 60, 60 * 60);
  if (limited.limited) return c.json({ error: 'درخواست‌های ثبت‌نام بیش از حد مجاز است. یک ساعت دیگر دوباره تلاش کنید.' }, 429);

  const db = c.get('db');
  const website = await db.query("SELECT value FROM site_settings WHERE setting_key='website'");
  if (website.rows[0]?.value?.registrationEnabled === false) return c.json({ error: 'ثبت‌نام در حال حاضر غیرفعال است.' }, 403);
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const email = cleanText(body.email, 254).toLowerCase();
  const password = String(body.password || '');
  const fullName = cleanText(body.full_name, 120);
  if (!validEmail(email)) return c.json({ error: 'ایمیل معتبر وارد کنید.' }, 400);
  if (!validatePassword(password)) return c.json({ error: 'رمز عبور باید ۱۲ تا ۱۲۸ نویسه داشته باشد.' }, 400);
  if (!fullName) return c.json({ error: 'نام و نام خانوادگی الزامی است.' }, 400);

  const id = newId();
  const passwordHash = await hashPassword(password);
  try {
    await db.batch([
      { sql: "INSERT INTO users(id,email,password_hash,role,is_active,session_version) VALUES($1,$2,$3,'client',1,1)", params: [id,email,passwordHash] },
      { sql: 'INSERT INTO user_profiles(user_id,full_name,phone) VALUES($1,$2,$3)', params: [id,fullName,cleanText(body.phone,40)] },
      { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [id,'client.registered','user',id,{}] }
    ]);
    const user = { id, email, role: 'client', is_active: true, session_version: 1, full_name: fullName };
    const session = await createSession(user, c.env || {});
    attachSession(c, session.token);
    return c.json({ user: { id, email, role: 'client', is_active: true, full_name: fullName }, csrfToken: session.csrfToken }, 201);
  } catch (error) {
    if (isUniqueError(error)) return c.json({ error: 'این ایمیل قبلاً ثبت شده است.' }, 409);
    throw error;
  }
});

app.post('/api/auth/login', async (c) => {
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const email = cleanText(body.email, 254).toLowerCase();
  const ipLimit = await enforceRateLimit(c, 'login-ip', '', 25, 15 * 60, 15 * 60);
  const accountLimit = await enforceRateLimit(c, 'login-account', email || 'invalid', 8, 15 * 60, 15 * 60);
  if (ipLimit.limited || accountLimit.limited) {
    const retryAfter = Math.max(ipLimit.retryAfter || 0, accountLimit.retryAfter || 0);
    c.header('Retry-After', String(retryAfter));
    return c.json({ error: 'تلاش‌های ورود بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.', retry_after: retryAfter }, 429);
  }

  const result = await c.get('db').query('SELECT id,email,password_hash,role,is_active,session_version FROM users WHERE email=$1', [email]);
  const user = result.rows[0];
  const verification = user?.is_active ? await verifyPassword(String(body.password || ''), user.password_hash) : { valid: false, needsUpgrade: false };
  if (!user || !user.is_active || !verification.valid) return c.json({ error: 'ایمیل یا رمز عبور صحیح نیست.' }, 401);

  let sessionVersion = Number(user.session_version || 1);
  if (verification.needsUpgrade && validatePassword(String(body.password || ''))) {
    const upgradedHash = await hashPassword(String(body.password));
    const upgraded = await c.get('db').query('UPDATE users SET password_hash=$1,session_version=session_version+1,updated_at=NOW() WHERE id=$2 RETURNING session_version', [upgradedHash,user.id]);
    sessionVersion = Number(upgraded.rows[0]?.session_version || sessionVersion + 1);
  }
  await c.get('db').query('UPDATE users SET last_login_at=NOW() WHERE id=$1', [user.id]);
  await clearRateLimit(c, [['login-ip',''],['login-account',email || 'invalid']]);
  const session = await createSession({ ...user, session_version: sessionVersion }, c.env || {});
  attachSession(c, session.token);
  return c.json({ user: { id: user.id, email: user.email, role: user.role }, csrfToken: session.csrfToken });
});

app.post('/api/auth/logout', (c) => { clearSession(c); return c.json({ ok: true }); });
app.get('/api/auth/me', async (c) => {
  const user = c.get('user');
  const session = c.get('authSession');
  let csrfToken = session?.csrfToken || null;
  if (user && !csrfToken) {
    const refreshed = await createSession({ ...user, session_version: c.get('sessionVersion') || 1 }, c.env || {});
    attachSession(c, refreshed.token);
    csrfToken = refreshed.csrfToken;
  }
  return c.json({ user: user || null, csrfToken });
});

app.get('/api/admin/overview', async (c) => {
  const denied = requireAdmin(c,false) || requirePermission(c,'analytics','view'); if (denied) return denied;
  const db = c.get('db');
  const [clients, activeClients, orders, pending, revenueToday, revenueMonth, revenueYear, pendingPayments, appointments, expiring, revenueSeries, statusRows, popular, pendingSwaps, missingReports, nextAppointments] = await Promise.all([
    db.query("SELECT COUNT(*) AS count FROM users WHERE role='client'"),
    db.query("SELECT COUNT(DISTINCT user_id) AS count FROM subscriptions WHERE status='active' AND ends_at>CURRENT_TIMESTAMP"),
    db.query('SELECT COUNT(*) AS count FROM orders'),
    db.query("SELECT COUNT(*) AS count FROM orders WHERE status IN ('pending','awaiting_payment','payment_submitted')"),
    db.query("SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE status='verified' AND date(verified_at)=date('now')"),
    db.query("SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE status='verified' AND verified_at>=date('now','start of month')"),
    db.query("SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE status='verified' AND verified_at>=date('now','start of year')"),
    db.query("SELECT COUNT(*) AS count FROM payments WHERE status='submitted'"),
    db.query("SELECT COUNT(*) AS count FROM appointments WHERE starts_at>=CURRENT_TIMESTAMP AND status IN ('requested','confirmed')"),
    db.query("SELECT COUNT(*) AS count FROM subscriptions WHERE status='active' AND ends_at BETWEEN CURRENT_TIMESTAMP AND datetime('now','+7 days')"),
    db.query("SELECT strftime('%Y-%m',verified_at) AS month,COALESCE(SUM(amount),0) AS amount FROM payments WHERE status='verified' AND verified_at>=datetime('now','-11 months') GROUP BY strftime('%Y-%m',verified_at) ORDER BY month"),
    db.query('SELECT status,COUNT(*) AS count FROM orders GROUP BY status'),
    db.query('SELECT p.title,COUNT(o.id) AS sales FROM packages p LEFT JOIN orders o ON o.package_id=p.id GROUP BY p.id ORDER BY sales DESC LIMIT 5'),
    db.query("SELECT COUNT(*) AS count FROM exercise_swap_requests WHERE status='pending'"),
    db.query("SELECT COUNT(DISTINCT w.user_id) AS count FROM workout_plans w WHERE w.status='active' AND (w.ends_at IS NULL OR w.ends_at>=CURRENT_TIMESTAMP) AND NOT EXISTS (SELECT 1 FROM checkin_records c WHERE c.user_id=w.user_id AND c.scheduled_date>=date('now','-7 days'))"),
    db.query("SELECT a.id,a.title,a.starts_at,p.full_name FROM appointments a LEFT JOIN user_profiles p ON p.user_id=a.user_id WHERE a.starts_at>=CURRENT_TIMESTAMP AND a.status IN ('requested','confirmed') ORDER BY a.starts_at LIMIT 5")
  ]);
  return c.json({
    stats: { clients: clients.rows[0].count, activeClients: activeClients.rows[0].count, orders: orders.rows[0].count, pendingOrders: pending.rows[0].count, revenueToday: Number(revenueToday.rows[0].amount), revenueMonth: Number(revenueMonth.rows[0].amount), revenueYear: Number(revenueYear.rows[0].amount), pendingPayments: pendingPayments.rows[0].count, upcomingAppointments: appointments.rows[0].count, expiringSubscriptions: expiring.rows[0].count },
    tasks: { pendingSwaps: pendingSwaps.rows[0].count, missingWeeklyReports: missingReports.rows[0].count },
    upcomingAppointments: nextAppointments.rows,
    revenue: revenueSeries.rows,
    orderStatuses: statusRows.rows,
    popularPackages: popular.rows
  });
});

app.get('/api/admin/settings', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT setting_key,value,updated_at FROM site_settings ORDER BY setting_key');
  return c.json(result.rows);
});

app.put('/api/admin/settings/:key', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const key = cleanText(c.req.param('key'), 80);
  const allowed = new Set(['brand','appearance','website','payment','home_sections']);
  if (!allowed.has(key)) return c.json({ error: 'کلید تنظیمات معتبر نیست.' }, 400);
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const incoming = body.value ?? (key === 'home_sections' ? [] : {});
  if (key === 'home_sections' ? !Array.isArray(incoming) : (!incoming || typeof incoming !== 'object' || Array.isArray(incoming))) {
    return c.json({ error: 'ساختار مقدار تنظیمات معتبر نیست.' }, 400);
  }
  if (key === 'website' && Array.isArray(incoming.navigation)) {
    const invalid = incoming.navigation.some(item => !item || typeof item !== 'object' || typeof item.label !== 'string' || !cleanText(item.label, 80) || typeof item.href !== 'string' || !item.href.startsWith('/') || item.href.startsWith('//') || item.href.includes('\\'));
    if (invalid) return c.json({ error: 'یکی از پیوندهای منو معتبر نیست؛ فقط مسیرهای داخلی سایت مجازند.' }, 400);
  }
  if (key === 'home_sections') {
    const allowed = new Set(['hero','services','packages','gallery','about','cta']);
    if (incoming.some(item => !item || !allowed.has(item.key) || typeof item.title !== 'string' || !Number.isFinite(Number(item.order)))) {
      return c.json({ error: 'ساختار یکی از بخش‌های صفحهٔ اصلی معتبر نیست.' }, 400);
    }
  }
  const db = c.get('db');
  const current = await db.query('SELECT value FROM site_settings WHERE setting_key=$1', [key]);
  const previous = current.rows[0]?.value;
  // Object settings are merged so fields added by future versions or hidden
  // from the current form are not silently erased by a partial update.
  const value = key === 'home_sections' ? incoming : { ...(previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}), ...incoming };
  const changedKeys = key === 'home_sections' ? ['sections'] : Object.keys(incoming).sort();
  await db.batch([
    { sql: 'INSERT INTO site_settings(setting_key,value,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(setting_key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()', params: [key,value] },
    { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,'settings.updated','setting',key,{ changed_keys: changedKeys }] }
  ]);
  await invalidatePublicCache(c);
  const result = await db.query('SELECT setting_key,value,updated_at FROM site_settings WHERE setting_key=$1', [key]);
  if (!result.rows[0] || stableJson(result.rows[0].value) !== stableJson(value)) {
    return c.json({ error: 'تنظیمات ذخیره شد اما راستی‌آزمایی مقدار ذخیره‌شده ناموفق بود.' }, 500);
  }
  return c.json(result.rows[0]);
});

app.get('/api/admin/clients', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c,'clients','view'); if (denied) return denied;
  const db = c.get('db');
  const q = `%${cleanText(c.req.query('q'), 100)}%`;
  const values = [q];
  let coachFilter = '';
  if (c.get('user').role === 'coach') { values.push(c.get('user').id); coachFilter = ` AND p.assigned_coach_id=$${values.length}`; }
  const result = await db.query(
    `SELECT u.id,u.email,u.is_active,u.created_at,p.full_name,p.phone,p.fitness_goal,p.assigned_coach_id,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) AS orders_count,
      (SELECT s.status FROM subscriptions s WHERE s.user_id=u.id ORDER BY s.created_at DESC LIMIT 1) AS subscription_status
     FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
     WHERE u.role='client' AND (u.email ILIKE $1 OR p.full_name ILIKE $1 OR p.phone ILIKE $1)${coachFilter}
     ORDER BY u.created_at DESC LIMIT 250`, values
  );
  return c.json(result.rows);
});

app.get('/api/admin/users', async (c) => {
  const denied = requireAdmin(c, false) || requirePermission(c,'users','view'); if (denied) return denied;
  const result = await c.get('db').query('SELECT u.id,u.email,u.role,u.is_active,u.created_at,p.full_name,p.phone FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY u.created_at DESC LIMIT 300');
  return c.json(result.rows);
});

app.post('/api/admin/users', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const limited = await enforceRateLimit(c, 'admin-user-create', c.get('user').id, 10, 60 * 60, 60 * 60);
  if (limited.limited) {
    c.header('Retry-After', String(limited.retryAfter));
    return c.json({ error: 'تعداد ساخت حساب در این بازه بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.' }, 429);
  }
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const email = cleanText(body.email, 254).toLowerCase();
  const role = ['admin','coach','client'].includes(body.role) ? body.role : 'client';
  const password = String(body.password || '');
  const fullName = cleanText(body.full_name, 120);
  if (!validEmail(email) || !validatePassword(password) || !fullName) return c.json({ error: 'نام، ایمیل معتبر و رمز ۱۲ تا ۱۲۸ نویسه‌ای لازم است.' }, 400);
  try {
    const id = newId();
    const passwordHash = await hashPassword(password);
    const actorId = c.get('user').id;
    await c.get('db').batch([
      { sql: 'INSERT INTO users(id,email,password_hash,role,is_active,session_version) VALUES($1,$2,$3,$4,1,1)', params: [id,email,passwordHash,role] },
      { sql: 'INSERT INTO user_profiles(user_id,full_name,phone,assigned_coach_id) VALUES($1,$2,$3,$4)', params: [id,fullName,cleanText(body.phone,40),body.assigned_coach_id || null] },
      { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [actorId,'user.created','user',id,{ role }] }
    ]);
    const result = await c.get('db').query('SELECT id,email,role,is_active,created_at FROM users WHERE id=$1', [id]);
    return c.json({ ...result.rows[0], full_name: fullName, phone: cleanText(body.phone,40) }, 201);
  } catch (error) {
    if (isUniqueError(error)) return c.json({ error: 'این ایمیل قبلاً ثبت شده است.' }, 409);
    throw error;
  }
});

app.patch('/api/admin/users/:id', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const id = c.req.param('id');
  if (id === c.get('user').id) return c.json({ error: 'ویرایش حساب مالک واردشده از این مسیر مجاز نیست.' }, 400);

  const db = c.get('db');
  const existing = await db.query('SELECT u.id,u.email,u.role,u.is_active,p.full_name,p.phone FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1', [id]);
  const current = existing.rows[0];
  if (!current) return c.json({ error: 'کاربر پیدا نشد.' }, 404);

  const userFields = [];
  const userValues = [];
  const profileFields = [];
  const profileValues = [];
  const auditFields = [];
  const authChanged = {};
  const nextEmail = body.email === undefined ? current.email : cleanText(body.email,254).toLowerCase();
  if (body.email !== undefined) {
    if (!validEmail(nextEmail)) return c.json({ error: 'ایمیل واردشده معتبر نیست.' }, 400);
    if (nextEmail !== current.email) { userValues.push(nextEmail); userFields.push(`email=$${userValues.length}`); auditFields.push('email'); authChanged.email = true; }
  }
  if (body.role !== undefined) {
    if (!['admin','coach','client'].includes(body.role)) return c.json({ error: 'نقش انتخاب‌شده معتبر نیست.' }, 400);
    if (body.role !== current.role) { userValues.push(body.role); userFields.push(`role=$${userValues.length}`); auditFields.push('role'); authChanged.role = true; }
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') return c.json({ error: 'وضعیت حساب معتبر نیست.' }, 400);
    if (Number(body.is_active) !== Number(current.is_active)) { userValues.push(body.is_active); userFields.push(`is_active=$${userValues.length}`); auditFields.push('is_active'); authChanged.is_active = true; }
  }
  if (body.password !== undefined && String(body.password) !== '') {
    const password = String(body.password);
    if (!validatePassword(password)) return c.json({ error: 'رمز جدید باید ۱۲ تا ۱۲۸ نویسه داشته باشد.' }, 400);
    userValues.push(await hashPassword(password)); userFields.push(`password_hash=$${userValues.length}`); auditFields.push('password'); authChanged.password = true;
  }
  if (body.full_name !== undefined) {
    const fullName = cleanText(body.full_name,120);
    if (!fullName) return c.json({ error: 'نام و نام خانوادگی نمی‌تواند خالی باشد.' }, 400);
    if (fullName !== String(current.full_name || '')) { profileValues.push(fullName); profileFields.push(`full_name=$${profileValues.length}`); auditFields.push('full_name'); }
  }
  if (body.phone !== undefined) {
    const phone = cleanText(body.phone,40);
    if (phone !== String(current.phone || '')) { profileValues.push(phone); profileFields.push(`phone=$${profileValues.length}`); auditFields.push('phone'); }
  }
  if (!auditFields.length) return c.json({ error: 'تغییری برای ذخیره ارسال نشده است.' }, 400);

  const operations = [];
  if (userFields.length) {
    if (Object.keys(authChanged).length) userFields.push('session_version=session_version+1');
    userFields.push('updated_at=NOW()');
    userValues.push(id);
    operations.push({ sql: `UPDATE users SET ${userFields.join(',')} WHERE id=$${userValues.length}`, params: userValues });
  }
  if (profileFields.length) {
    const profileColumns = profileFields.map(field => field.split('=')[0]);
    const profilePlaceholders = profileValues.map((_,index) => `$${index+2}`).join(',');
    const profileUpdates = profileColumns.map(column => `${column}=excluded.${column}`).join(',');
    operations.push({ sql: `INSERT INTO user_profiles(user_id,${profileColumns.join(',')}) VALUES($1,${profilePlaceholders}) ON CONFLICT(user_id) DO UPDATE SET ${profileUpdates},updated_at=NOW()`, params: [id,...profileValues] });
  }
  operations.push({ sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,'user.updated','user',id,{ changed_fields: auditFields }] });
  try {
    await db.batch(operations);
  } catch (error) {
    if (isUniqueError(error)) return c.json({ error: 'این ایمیل قبلاً برای حساب دیگری ثبت شده است.' }, 409);
    throw error;
  }
  const result = await db.query('SELECT u.id,u.email,u.role,u.is_active,u.created_at,p.full_name,p.phone FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1', [id]);
  return c.json(result.rows[0]);
});

app.get('/api/admin/roles', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT role_key,label,permissions,is_system FROM roles ORDER BY role_key');
  return c.json(result.rows);
});

app.put('/api/admin/roles/:key', async (c) => {
  const denied = requireOwner(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const key = c.req.param('key');
  if (!['owner','admin','coach','client'].includes(key)) return c.json({ error: 'نقش معتبر نیست.' }, 400);
  if (key === 'owner') return c.json({ error: 'مجوزهای مالک قابل تغییر نیست.' }, 403);
  const db = c.get('db');
  const existing = await db.query('SELECT role_key FROM roles WHERE role_key=$1', [key]);
  if (!existing.rows[0]) return c.json({ error: 'نقش پیدا نشد.' }, 404);
  await db.batch([
    { sql: 'UPDATE roles SET permissions=$1 WHERE role_key=$2', params: [jsonBody(body.permissions),key] },
    { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,'role.permissions_updated','role',key,{}] }
  ]);
  const result = await db.query('SELECT role_key,label,permissions FROM roles WHERE role_key=$1', [key]);
  return c.json(result.rows[0]);
});

app.get('/api/admin/orders', async (c) => {
  const denied = requireAdmin(c,false) || requirePermission(c,'commerce','view'); if (denied) return denied;
  const result = await c.get('db').query(
    `SELECT o.*,u.email,p.full_name,COALESCE(pkg.title,o.package_snapshot->>'title') AS package_title
     FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN packages pkg ON pkg.id=o.package_id
     ORDER BY o.created_at DESC LIMIT 300`
  );
  return c.json(result.rows);
});


app.get('/api/admin/subscriptions', async (c) => {
  const denied = requireAdmin(c,false) || requirePermission(c,'commerce','view'); if (denied) return denied;
  const result = await c.get('db').query(
    `SELECT s.*,u.email,p.full_name,pkg.title AS package_title FROM subscriptions s
     JOIN users u ON u.id=s.user_id LEFT JOIN user_profiles p ON p.user_id=u.id
     LEFT JOIN packages pkg ON pkg.id=s.package_id ORDER BY s.created_at DESC LIMIT 300`
  );
  return c.json(result.rows);
});

app.patch('/api/admin/subscriptions/:id', async (c) => {
  const denied = requireAdmin(c,false) || requirePermission(c,'commerce','edit'); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const allowedStatus = ['active','expired','suspended','cancelled','pending'];
  const sets = []; const values = [];
  if (allowedStatus.includes(body.status)) { values.push(body.status); sets.push(`status=$${values.length}`); }
  if (body.ends_at !== undefined) { values.push(body.ends_at || null); sets.push(`ends_at=$${values.length}`); }
  if (body.remaining_sessions !== undefined && Number.isInteger(Number(body.remaining_sessions)) && Number(body.remaining_sessions) >= 0) { values.push(Number(body.remaining_sessions)); sets.push(`remaining_sessions=$${values.length}`); }
  if (!sets.length) return c.json({ error: 'تغییر معتبری ارسال نشده است.' }, 400);
  values.push(c.req.param('id'));
  const result = await c.get('db').query(`UPDATE subscriptions SET ${sets.join(',')},updated_at=NOW() WHERE id=$${values.length} RETURNING *`, values);
  if (!result.rows[0]) return c.json({ error: 'اشتراک پیدا نشد.' }, 404);
  await audit(c.get('db'), c.get('user').id, 'subscription.updated', 'subscription', c.req.param('id'), body);
  return c.json(result.rows[0]);
});

app.get('/api/public/pages/:slug', async (c) => {
  const pageResult = await c.get('db').query("SELECT id,title,slug,page_type,meta_title,meta_description FROM pages WHERE slug=$1 AND status='published'", [c.req.param('slug')]);
  const page = pageResult.rows[0];
  if (!page) return c.json({ error: 'صفحه پیدا نشد.' }, 404);
  const sections = await c.get('db').query('SELECT id,section_key,title,content,display_order FROM page_sections WHERE page_id=$1 AND is_enabled=TRUE ORDER BY display_order', [page.id]);
  return c.json({ ...page, sections: sections.rows });
});

app.get('/api/admin/payments', async (c) => {
  const denied = requireAdmin(c,false) || requirePermission(c,'commerce','view'); if (denied) return denied;
  const result = await c.get('db').query(
    `SELECT pay.*,o.order_number,u.email,p.full_name FROM payments pay JOIN orders o ON o.id=pay.order_id JOIN users u ON u.id=pay.user_id LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY pay.created_at DESC LIMIT 300`
  );
  return c.json(result.rows);
});

app.post('/api/admin/payments/:id/verify', async (c) => {
  const denied = requireAdmin(c, false) || requirePermission(c, 'commerce', 'approve'); if (denied) return denied;
  const db = c.get('db');
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const paymentId = c.req.param('id');
  const status = body.status === 'rejected' ? 'rejected' : 'verified';

  const found = await db.query('SELECT * FROM payments WHERE id=?', [paymentId]);
  const payment = found.rows[0];
  if (!payment || payment.status !== 'submitted') return c.json({ error: 'پرداخت در وضعیت قابل بررسی نیست.' }, 409);

  const orderResult = await db.query(
    `SELECT o.*,p.duration_days,p.total_sessions FROM orders o
     LEFT JOIN packages p ON p.id=o.package_id WHERE o.id=?`, [payment.order_id]
  );
  const order = orderResult.rows[0];
  if (!order || !['payment_submitted', 'awaiting_payment'].includes(order.status)) {
    return c.json({ error: 'این سفارش قبلاً نهایی شده یا در وضعیت قابل تأیید نیست.' }, 409);
  }

  if (status === 'verified') {
    const existing = await db.query('SELECT id FROM subscriptions WHERE order_id=? LIMIT 1', [order.id]);
    if (existing.rowCount) return c.json({ error: 'برای این سفارش قبلاً اشتراک ایجاد شده است.' }, 409);
  }

  const snapshot = order.package_snapshot || {};
  const duration = Math.max(1, Number(order.duration_days || snapshot.duration_days || 30));
  const sessions = Math.max(0, Number(order.total_sessions ?? snapshot.total_sessions ?? 0));
  const actorId = c.get('user').id;
  const operations = [
    { sql: 'UPDATE payments SET status=?,verified_by=?,verified_at=CURRENT_TIMESTAMP WHERE id=? AND status=\'submitted\'', params: [status, actorId, paymentId] }
  ];

  if (status === 'verified') {
    operations.push(
      { sql: `INSERT INTO subscriptions(user_id,package_id,order_id,starts_at,ends_at,status,total_sessions,remaining_sessions)
              SELECT ?,?,?,CURRENT_TIMESTAMP,datetime('now','+' || ? || ' days'),'active',?,?
              WHERE EXISTS (SELECT 1 FROM payments WHERE id=? AND status='verified') AND changes()>0
              ON CONFLICT(order_id) DO NOTHING`, params: [order.user_id, order.package_id, order.id, duration, sessions, sessions, paymentId] },
      { sql: `UPDATE orders SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=?
              AND EXISTS (SELECT 1 FROM payments WHERE id=? AND status='verified') AND changes()>0`, params: [order.id, paymentId] },
      { sql: `INSERT INTO notifications(user_id,title,body,notification_type,link)
              SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payments WHERE id=? AND status='verified') AND changes()>0`,
        params: [order.user_id, 'پرداخت تأیید شد', 'سفارش شما تأیید و اشتراک فعال شد.', 'payment', '/client/orders', paymentId] }
    );
  } else {
    operations.push(
      { sql: `UPDATE orders SET status='awaiting_payment',updated_at=CURRENT_TIMESTAMP WHERE id=?
              AND EXISTS (SELECT 1 FROM payments WHERE id=? AND status='rejected') AND changes()>0`, params: [order.id, paymentId] },
      { sql: `INSERT INTO notifications(user_id,title,body,notification_type)
              SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM payments WHERE id=? AND status='rejected') AND changes()>0`,
        params: [payment.user_id, 'رسید پرداخت تأیید نشد', 'لطفاً اطلاعات پرداخت را بررسی و دوباره ارسال کنید.', 'payment', paymentId] }
    );
  }
  operations.push({
    sql: `INSERT INTO audit_logs(actor_id,action,target_type,target_id,details)
          SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payments WHERE id=? AND status=?) AND changes()>0`,
    params: [actorId, `payment.${status}`, 'payment', paymentId, { orderId: payment.order_id }, paymentId, status]
  });

  const batchResults = await db.batch(operations);
  if (Number(batchResults?.[0]?.meta?.changes || 0) === 0) {
    return c.json({ error: 'این پرداخت هم‌زمان توسط کاربر دیگری بررسی شده است.' }, 409);
  }
  const updated = await db.query('SELECT * FROM payments WHERE id=?', [paymentId]);
  return c.json(updated.rows[0] || { ok: true });
});

app.get('/api/admin/audit-logs', async (c) => {
  const denied = requireAdmin(c, false) || requirePermission(c,'audit','view'); if (denied) return denied;
  const result = await c.get('db').query(
    'SELECT l.*,u.email,p.full_name FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY l.created_at DESC LIMIT 300'
  );
  return c.json(result.rows);
});

app.get('/api/admin/contact-requests', async (c) => {
  const denied = requireAdmin(c, false) || requirePermission(c,'messages','view'); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM contact_requests ORDER BY created_at DESC LIMIT 300');
  return c.json(result.rows);
});

app.patch('/api/admin/contact-requests/:id', async (c) => {
  const denied = requireAdmin(c, false) || requirePermission(c,'messages','edit'); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  if (!['new','in_progress','closed'].includes(body.status)) return c.json({ error: 'وضعیت درخواست معتبر نیست.' }, 400);
  const result = await c.get('db').query(
    'UPDATE contact_requests SET status=$1,handled_by=$2,updated_at=NOW() WHERE id=$3 RETURNING *',
    [body.status,c.get('user').id,c.req.param('id')]
  );
  if (!result.rows[0]) return c.json({ error: 'درخواست پیدا نشد.' }, 404);
  await audit(c.get('db'), c.get('user').id, 'contact_request.updated', 'contact_request', c.req.param('id'), { status: body.status });
  return c.json(result.rows[0]);
});

app.get('/api/admin/messages', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c,'messages','view'); if (denied) return denied;
  const coachFilter = c.get('user').role === 'coach' ? 'WHERE (m.sender_id=$1 OR m.recipient_id=$1 OR m.sender_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1) OR m.recipient_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1))' : '';
  const values = c.get('user').role === 'coach' ? [c.get('user').id] : [];
  const result = await c.get('db').query(
    `SELECT m.*,s.email AS sender_email,sp.full_name AS sender_name,r.email AS recipient_email,rp.full_name AS recipient_name
     FROM messages m JOIN users s ON s.id=m.sender_id JOIN users r ON r.id=m.recipient_id
     LEFT JOIN user_profiles sp ON sp.user_id=s.id LEFT JOIN user_profiles rp ON rp.user_id=r.id ${coachFilter}
     ORDER BY m.created_at DESC LIMIT 300`, values
  );
  return c.json(result.rows);
});

app.post('/api/admin/messages', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c,'messages','create'); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const recipientId = cleanText(body.recipient_id, 64);
  const text = cleanText(body.body, 4000);
  if (!recipientId || !text) return c.json({ error: 'گیرنده و متن پیام لازم است.' }, 400);
  if (c.get('user').role === 'coach') {
    const assigned = await c.get('db').query('SELECT 1 FROM user_profiles WHERE user_id=$1 AND assigned_coach_id=$2', [recipientId,c.get('user').id]);
    if (!assigned.rowCount) return c.json({ error: 'این شاگرد به شما تخصیص داده نشده است.' }, 403);
  }
  const result = await c.get('db').query('INSERT INTO messages(sender_id,recipient_id,subject,body) VALUES($1,$2,$3,$4) RETURNING *', [c.get('user').id,recipientId,cleanText(body.subject,160),text]);
  await c.get('db').query('INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)', [recipientId,'پیام جدید از مربی',text.slice(0,160),'message','/client/messages']);
  return c.json(result.rows[0], 201);
});

app.get('/api/admin/notifications', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c,'notifications','view'); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 300');
  return c.json(result.rows);
});

app.get('/api/client/checkins', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const rows = await c.get('db').query('SELECT * FROM checkin_records WHERE user_id=? ORDER BY scheduled_date DESC LIMIT 90', [c.get('user').id]);
  return c.json(rows.rows);
});

app.post('/api/client/checkins', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const date = cleanText(body.scheduled_date, 10);
  const userId = c.get('user').id;
  const dayId = cleanText(body.workout_day_id, 80) || null;
  const effort = body.effort_score == null || body.effort_score === '' ? null : Number(body.effort_score);
  const energy = body.energy_score == null || body.energy_score === '' ? null : Number(body.energy_score);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 10)) || (energy !== null && (!Number.isInteger(energy) || energy < 1 || energy > 5))) {
    return c.json({ error: 'تاریخ یا امتیازهای ثبت‌شده معتبر نیستند.' }, 400);
  }
  if (dayId) {
    const owned = await c.get('db').query(
      `SELECT d.id FROM workout_days d JOIN workout_plans w ON w.id=d.plan_id WHERE d.id=? AND w.user_id=?`, [dayId,userId]
    );
    if (!owned.rowCount) return c.json({ error: 'این جلسه به برنامهٔ شما تعلق ندارد.' }, 403);
  }
  const completed = body.completed === true ? 1 : 0;
  const note = cleanText(body.note, 500);
  const existing = await c.get('db').query(
    `SELECT id FROM checkin_records WHERE user_id=? AND scheduled_date=? AND
     ((workout_day_id=? ) OR (workout_day_id IS NULL AND ? IS NULL)) LIMIT 1`, [userId,date,dayId,dayId]
  );
  let result;
  if (existing.rows[0]) {
    result = await c.get('db').query(
      `UPDATE checkin_records SET completed=?,effort_score=?,energy_score=?,note=? WHERE id=? RETURNING *`,
      [completed,effort,energy,note,existing.rows[0].id]
    );
  } else {
    result = await c.get('db').query(
      `INSERT INTO checkin_records(user_id,workout_day_id,scheduled_date,completed,effort_score,energy_score,note)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [userId,dayId,date,completed,effort,energy,note]
    );
  }
  return c.json(result.rows[0], existing.rows[0] ? 200 : 201);
});

app.get('/api/client/weekly-review', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const userId = c.get('user').id;
  const [summary, recent, progress] = await Promise.all([
    c.get('db').query(
      `SELECT COUNT(*) AS entries,COALESCE(SUM(completed),0) AS completed,
       ROUND(AVG(effort_score),1) AS average_effort,ROUND(AVG(energy_score),1) AS average_energy
       FROM checkin_records WHERE user_id=? AND scheduled_date>=date('now','-6 days')`, [userId]
    ),
    c.get('db').query('SELECT scheduled_date,completed,effort_score,energy_score,note FROM checkin_records WHERE user_id=? ORDER BY scheduled_date DESC LIMIT 7', [userId]),
    c.get('db').query('SELECT weight,recorded_at FROM progress_records WHERE user_id=? AND weight IS NOT NULL ORDER BY recorded_at DESC LIMIT 2', [userId])
  ]);
  const records = progress.rows;
  const delta = records.length > 1 ? Number(records[0].weight) - Number(records[1].weight) : null;
  return c.json({ ...summary.rows[0], recent: recent.rows, weightDelta: delta });
});

app.get('/api/client/exercise-swap-requests', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const rows = await c.get('db').query(
    `SELECT r.*,e.name AS exercise_name FROM exercise_swap_requests r
     JOIN exercises e ON e.id=r.exercise_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 50`, [c.get('user').id]
  );
  return c.json(rows.rows);
});

app.post('/api/client/exercise-swap-requests', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const exerciseId = cleanText(body.exercise_id, 80);
  const userId = c.get('user').id;
  const exercise = await c.get('db').query(
    `SELECT e.id,e.name FROM exercises e JOIN workout_days d ON d.id=e.day_id
     JOIN workout_plans w ON w.id=d.plan_id WHERE e.id=? AND w.user_id=?`, [exerciseId,userId]
  );
  if (!exercise.rows[0]) return c.json({ error: 'حرکت موردنظر در برنامهٔ فعال شما پیدا نشد.' }, 404);
  const result = await c.get('db').query(
    `INSERT INTO exercise_swap_requests(user_id,exercise_id,reason,requested_alternative)
     VALUES($1,$2,$3,$4) RETURNING *`,
    [userId,exerciseId,cleanText(body.reason,500),cleanText(body.requested_alternative,200)]
  );
  const coaches = await c.get('db').query("SELECT assigned_coach_id AS id FROM user_profiles WHERE user_id=?", [userId]);
  if (coaches.rows[0]?.id) await c.get('db').query(
    'INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)',
    [coaches.rows[0].id,'درخواست جایگزین حرکت',`برای حرکت «${exercise.rows[0].name}» درخواست جایگزین ثبت شده است.`, 'plan','/admin/swap-requests']
  );
  return c.json(result.rows[0], 201);
});

app.get('/api/admin/checkins', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c, 'clients', 'view'); if (denied) return denied;
  const user = c.get('user');
  const filter = user.role === 'coach' ? 'AND p.assigned_coach_id=?' : '';
  const params = user.role === 'coach' ? [user.id] : [];
  const rows = await c.get('db').query(
    `SELECT r.*,u.email,p.full_name FROM checkin_records r JOIN users u ON u.id=r.user_id
     LEFT JOIN user_profiles p ON p.user_id=u.id WHERE 1=1 ${filter} ORDER BY r.scheduled_date DESC LIMIT 300`, params
  );
  return c.json(rows.rows);
});

app.get('/api/admin/swap-requests', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c, 'plans', 'view'); if (denied) return denied;
  const user = c.get('user');
  const filter = user.role === 'coach' ? 'AND p.assigned_coach_id=?' : '';
  const params = user.role === 'coach' ? [user.id] : [];
  const rows = await c.get('db').query(
    `SELECT r.*,e.name AS exercise_name,u.email,p.full_name FROM exercise_swap_requests r
     JOIN exercises e ON e.id=r.exercise_id JOIN users u ON u.id=r.user_id
     LEFT JOIN user_profiles p ON p.user_id=u.id WHERE 1=1 ${filter} ORDER BY r.created_at DESC LIMIT 300`, params
  );
  return c.json(rows.rows);
});

app.patch('/api/admin/swap-requests/:id', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c, 'plans', 'edit'); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const status = ['resolved','rejected','pending'].includes(body.status) ? body.status : 'resolved';
  const result = await c.get('db').query(
    'UPDATE exercise_swap_requests SET status=?,coach_response=?,updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *',
    [status,cleanText(body.coach_response,800),c.req.param('id')]
  );
  if (!result.rows[0]) return c.json({ error: 'درخواست پیدا نشد.' }, 404);
  await c.get('db').query('INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)',
    [result.rows[0].user_id,'پاسخ مربی دربارهٔ جایگزین حرکت',cleanText(body.coach_response,160) || 'درخواستت بررسی شد.','plan','/client/workouts']);
  return c.json(result.rows[0]);
});


app.get('/api/admin/:resource', async (c) => {
  const denied = requireAdmin(c) || requirePermission(c,resourceModule(c.req.param('resource')),'view'); if (denied) return denied;
  const resource = resources[c.req.param('resource')];
  if (!resource) return c.json({ error: 'منبع اطلاعاتی شناخته‌شده نیست.' }, 404);
  const db = c.get('db');
  const limit = Math.min(Math.max(Number(c.req.query('limit') || 250), 1), 500);
  if (c.get('user').role === 'coach') {
    const coachId = c.get('user').id;
    const scopedWhere = {
      exerciseCategories: '1=$1', exerciseLibrary: '1=$1', foodCatalog: '1=$1',
      workoutplans: `user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1)`,
      nutritionplans: `user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1)`,
      appointments: `user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1)`,
      workoutdays: `plan_id IN (SELECT id FROM workout_plans WHERE user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1))`,
      exercises: `day_id IN (SELECT id FROM workout_days WHERE plan_id IN (SELECT id FROM workout_plans WHERE user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1)))`,
      nutritiondays: `plan_id IN (SELECT id FROM nutrition_plans WHERE user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1))`,
      meals: `day_id IN (SELECT id FROM nutrition_days WHERE plan_id IN (SELECT id FROM nutrition_plans WHERE user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1)))`,
      fooditems: `meal_id IN (SELECT id FROM meals WHERE day_id IN (SELECT id FROM nutrition_days WHERE plan_id IN (SELECT id FROM nutrition_plans WHERE user_id IN (SELECT user_id FROM user_profiles WHERE assigned_coach_id=$1))))`
    }[c.req.param('resource')];
    if (!scopedWhere) return c.json({ error: 'به این اطلاعات دسترسی ندارید.' }, 403);
    const result = await db.query(`SELECT * FROM ${resource.table} WHERE ${scopedWhere} ORDER BY ${resource.order} LIMIT $2`, [coachId,limit]);
    return c.json(result.rows);
  }
  const result = await db.query(`SELECT * FROM ${resource.table} ORDER BY ${resource.order} LIMIT $1`, [limit]);
  return c.json(result.rows);
});

app.post('/api/admin/:resource', async (c) => {
  const resourceName = c.req.param('resource');
  const denied = requireAdmin(c) || requirePermission(c,resourceModule(resourceName),'create'); if (denied) return denied;
  const resource = resources[resourceName];
  if (!resource) return c.json({ error: 'منبع اطلاعاتی شناخته‌شده نیست.' }, 404);
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const data = Object.fromEntries(resource.columns.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
  if (['workoutplans','nutritionplans'].includes(resourceName)) data.created_by = c.get('user').id;
  const catalogError = await applyCatalogDefaults(c.get('db'), resourceName, data);
  if (catalogError) return c.json({ error: catalogError }, 400);
  if (resourceName === 'pages' && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(String(data.slug || '')) || ['about','services','packages','gallery','results','testimonials','blog','contact','faq','login','register','admin','client'].includes(String(data.slug || '').toLowerCase()))) return c.json({ error: 'شناسه صفحه باید انگلیسی، بدون فاصله و غیرتکراری با مسیرهای اصلی سایت باشد.' }, 400);
  if (resourceName === 'sections' && data.page_id) {
    const page = await c.get('db').query('SELECT id FROM pages WHERE id=$1', [data.page_id]);
    if (!page.rows[0]) return c.json({ error: 'صفحه انتخاب‌شده پیدا نشد.' }, 400);
    if (typeof data.content === 'string') {
      let parsed = null;
      try { parsed = JSON.parse(data.content); } catch { parsed = null; }
      data.content = parsed && typeof parsed === 'object' ? parsed : { text: cleanText(data.content, 12000) };
    }
  }
  if (c.get('user').role === 'coach' && !(await coachOwnsResource(c.get('db'), resourceName, data, c.get('user').id))) return c.json({ error: 'این شاگرد یا برنامه به شما تخصیص داده نشده است.' }, 403);
  if (!Object.keys(data).length) return c.json({ error: 'داده معتبری ارسال نشده است.' }, 400);
  const id = newId();
  const keys = Object.keys(data);
  const values = keys.map(key => dbValue(key, data[key]));
  const columns = ['id', ...keys];
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const db = c.get('db');
  await db.batch([
    { sql: `INSERT INTO ${resource.table}(${columns.join(',')}) VALUES(${placeholders.join(',')})`, params: [id,...values] },
    { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,`${resourceName}.created`,resourceName,id,{}] }
  ]);
  const result = await db.query(`SELECT * FROM ${resource.table} WHERE id=$1`, [id]);
  if (!result.rows[0]) return c.json({ error: 'ذخیره اطلاعات تأیید نشد؛ دوباره فهرست را تازه‌سازی کنید.' }, 500);
  if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(resourceName)) await invalidatePublicCache(c);
  return c.json(result.rows[0], 201);
});

app.patch('/api/admin/:resource/:id', async (c) => {
  const resourceName = c.req.param('resource');
  const denied = requireAdmin(c) || requirePermission(c,resourceModule(resourceName),'edit'); if (denied) return denied;
  const resource = resources[resourceName];
  if (!resource) return c.json({ error: 'منبع اطلاعاتی شناخته‌شده نیست.' }, 404);
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const data = Object.fromEntries(resource.columns.filter(key => key !== 'created_by' && body[key] !== undefined).map(key => [key, body[key]]));
  if (!Object.keys(data).length) return c.json({ error: 'فیلدی برای ویرایش ارسال نشده است.' }, 400);
  if (resourceName === 'pages' && data.slug !== undefined && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(String(data.slug || '')) || ['about','services','packages','gallery','results','testimonials','blog','contact','faq','login','register','admin','client'].includes(String(data.slug || '').toLowerCase()))) return c.json({ error: 'شناسه صفحه باید انگلیسی، بدون فاصله و غیرتکراری با مسیرهای اصلی سایت باشد.' }, 400);
  const db = c.get('db');
  const catalogError = await applyCatalogDefaults(db, resourceName, data);
  if (catalogError) return c.json({ error: catalogError }, 400);
  const id = c.req.param('id');
  const exists = await db.query(`SELECT id FROM ${resource.table} WHERE id=$1`, [id]);
  if (!exists.rows[0]) return c.json({ error: 'رکورد پیدا نشد.' }, 404);
  if (resourceName === 'sections' && data.page_id) {
    const page = await db.query('SELECT id FROM pages WHERE id=$1', [data.page_id]);
    if (!page.rows[0]) return c.json({ error: 'صفحه انتخاب‌شده پیدا نشد.' }, 400);
    if (typeof data.content === 'string') {
      let parsed = null;
      try { parsed = JSON.parse(data.content); } catch { parsed = null; }
      data.content = parsed && typeof parsed === 'object' ? parsed : { text: cleanText(data.content, 12000) };
    }
  }
  if (c.get('user').role === 'coach' && !(await coachOwnsResource(db, resourceName, data, c.get('user').id, id))) return c.json({ error: 'این شاگرد یا برنامه به شما تخصیص داده نشده است.' }, 403);
  const keys = Object.keys(data);
  const values = keys.map(key => dbValue(key, data[key]));
  values.push(id);
  const updatedAt = ['services','packages','pages','sections','blog','workoutplans','nutritionplans'].includes(resourceName) ? ',updated_at=NOW()' : '';
  await db.batch([
    { sql: `UPDATE ${resource.table} SET ${keys.map((key,index) => `${key}=$${index + 1}`).join(',')}${updatedAt} WHERE id=$${values.length}`, params: values },
    { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,`${resourceName}.updated`,resourceName,id,{}] }
  ]);
  const result = await db.query(`SELECT * FROM ${resource.table} WHERE id=$1`, [id]);
  if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(resourceName)) await invalidatePublicCache(c);
  return c.json(result.rows[0]);
});

app.delete('/api/admin/:resource/:id', async (c) => {
  const resourceName = c.req.param('resource');
  const catalogResource = ['exerciseCategories','exerciseLibrary','foodCatalog'].includes(resourceName);
  const denied = requireAdmin(c, catalogResource) || requirePermission(c,resourceModule(resourceName),'delete'); if (denied) return denied;
  const resource = resources[resourceName];
  if (!resource || !resource.deletable) return c.json({ error: 'حذف این نوع داده از پنل مجاز نیست.' }, 403);
  const id = c.req.param('id');
  const db = c.get('db');
  const exists = await db.query(`SELECT id FROM ${resource.table} WHERE id=$1`, [id]);
  if (!exists.rows[0]) return c.json({ error: 'رکورد پیدا نشد.' }, 404);
  await db.batch([
    { sql: `DELETE FROM ${resource.table} WHERE id=$1`, params: [id] },
    { sql: 'INSERT INTO audit_logs(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)', params: [c.get('user').id,`${resourceName}.deleted`,resourceName,id,{}] }
  ]);
  if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(resourceName)) await invalidatePublicCache(c);
  return c.json({ ok: true });
});

app.get('/api/client/overview', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  if (c.get('user').role !== 'client') return c.json({ error: 'این بخش مخصوص حساب شاگرد است.' }, 403);
  const db = c.get('db'); const id = c.get('user').id;
  const [profile, subscriptions, workouts, nutrition, orders, progress, appointments, messages, notifications] = await Promise.all([
    db.query('SELECT full_name,phone,avatar_url,fitness_goal,preferred_contact FROM user_profiles WHERE user_id=$1',[id]),
    db.query('SELECT s.*,p.title AS package_title FROM subscriptions s LEFT JOIN packages p ON p.id=s.package_id WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 3',[id]),
    db.query("SELECT id,title,description,starts_at,ends_at,status,attachment_url FROM workout_plans WHERE user_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 3",[id]),
    db.query("SELECT id,title,description,starts_at,ends_at,status,attachment_url FROM nutrition_plans WHERE user_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 3",[id]),
    db.query('SELECT id,order_number,amount,currency,status,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5',[id]),
    db.query('SELECT id,weight,height,waist,chest,hips,arm,thigh,photo_url,notes,recorded_at FROM progress_records WHERE user_id=$1 ORDER BY recorded_at DESC LIMIT 8',[id]),
    db.query("SELECT id,title,starts_at,ends_at,status FROM appointments WHERE user_id=$1 AND starts_at>=NOW() AND status IN ('requested','confirmed') ORDER BY starts_at LIMIT 5",[id]),
    db.query('SELECT COUNT(*) AS count FROM messages WHERE recipient_id=$1 AND is_read=FALSE',[id]),
    db.query('SELECT id,title,body,notification_type,link,is_read,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8',[id])
  ]);
  return c.json({ profile: profile.rows[0] || {}, subscriptions: subscriptions.rows, workouts: workouts.rows, nutrition: nutrition.rows, orders: orders.rows, progress: progress.rows, appointments: appointments.rows, unreadMessages: messages.rows[0].count, notifications: notifications.rows });
});

app.patch('/api/client/profile', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const allowed = ['full_name','phone','avatar_url','fitness_goal','preferred_contact'];
  const data = Object.fromEntries(allowed.filter(key => body[key] !== undefined).map(key => [key,cleanText(body[key], key === 'fitness_goal' ? 1000 : 180)]));
  if (!Object.keys(data).length) return c.json({ error: 'تغییری برای ذخیره ارسال نشده است.' }, 400);
  const keys = Object.keys(data); const values = keys.map(key => data[key]); values.push(c.get('user').id);
  const result = await c.get('db').query(`UPDATE user_profiles SET ${keys.map((key,index) => `${key}=$${index + 1}`).join(',')},updated_at=NOW() WHERE user_id=$${values.length} RETURNING full_name,phone,avatar_url,fitness_goal,preferred_contact`, values);
  return c.json(result.rows[0] || {});
});

app.get('/api/client/workouts', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const plans = await c.get('db').query('SELECT * FROM workout_plans WHERE user_id=$1 ORDER BY created_at DESC', [c.get('user').id]);
  const output = [];
  for (const plan of plans.rows) {
    const days = await c.get('db').query('SELECT * FROM workout_days WHERE plan_id=$1 ORDER BY display_order,day_number', [plan.id]);
    const dayItems = [];
    for (const day of days.rows) {
      const exercises = await c.get('db').query('SELECT * FROM exercises WHERE day_id=$1 ORDER BY display_order', [day.id]);
      dayItems.push({ ...day, exercises: exercises.rows });
    }
    output.push({ ...plan, days: dayItems });
  }
  return c.json(output);
});

app.get('/api/client/nutrition', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const plans = await c.get('db').query('SELECT * FROM nutrition_plans WHERE user_id=$1 ORDER BY created_at DESC', [c.get('user').id]);
  const output = [];
  for (const plan of plans.rows) {
    const days = await c.get('db').query('SELECT * FROM nutrition_days WHERE plan_id=$1 ORDER BY display_order,day_number', [plan.id]);
    const dayItems = [];
    for (const day of days.rows) {
      const meals = await c.get('db').query('SELECT * FROM meals WHERE day_id=$1 ORDER BY display_order', [day.id]);
      const mealItems = [];
      for (const meal of meals.rows) {
        const foods = await c.get('db').query('SELECT * FROM food_items WHERE meal_id=$1 ORDER BY display_order', [meal.id]);
        mealItems.push({ ...meal, foods: foods.rows });
      }
      dayItems.push({ ...day, meals: mealItems });
    }
    output.push({ ...plan, days: dayItems });
  }
  return c.json(output);
});

app.get('/api/client/messages', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const result = await c.get('db').query(
    'SELECT m.*,s.email AS sender_email,sp.full_name AS sender_name,r.email AS recipient_email FROM messages m JOIN users s ON s.id=m.sender_id JOIN users r ON r.id=m.recipient_id LEFT JOIN user_profiles sp ON sp.user_id=s.id WHERE m.sender_id=$1 OR m.recipient_id=$1 ORDER BY m.created_at DESC LIMIT 100',
    [c.get('user').id]
  );
  await c.get('db').query('UPDATE messages SET is_read=TRUE WHERE recipient_id=$1', [c.get('user').id]);
  return c.json(result.rows);
});

app.post('/api/client/messages', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const text = cleanText(body.body, 4000);
  if (!text) return c.json({ error: 'متن پیام خالی است.' }, 400);
  const coachId = await c.get('db').query("SELECT COALESCE(p.assigned_coach_id,(SELECT id FROM users WHERE role='owner' ORDER BY created_at LIMIT 1)) AS id FROM user_profiles p WHERE p.user_id=$1", [c.get('user').id]);
  if (!coachId.rows[0]?.id) return c.json({ error: 'مربی برای این حساب مشخص نشده است.' }, 409);
  const result = await c.get('db').query('INSERT INTO messages(sender_id,recipient_id,subject,body) VALUES($1,$2,$3,$4) RETURNING *', [c.get('user').id,coachId.rows[0].id,cleanText(body.subject,160),text]);
  await c.get('db').query('INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)', [coachId.rows[0].id,'پیام جدید از شاگرد',text.slice(0,160),'message','/admin/messages']);
  return c.json(result.rows[0], 201);
});

app.post('/api/client/progress', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  if (body.photo_url && !/^\/media\/private\/[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(String(body.photo_url))) return c.json({ error: 'مسیر تصویر معتبر نیست.' }, 400);
  const numberFields = ['weight','height','waist','chest','hips','arm','thigh'];
  const values = numberFields.map(key => body[key] === '' || body[key] === undefined || body[key] === null ? null : Number(body[key]));
  if (values.some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 500))) return c.json({ error: 'یکی از اندازه‌ها معتبر نیست.' }, 400);
  const result = await c.get('db').query(
    'INSERT INTO progress_records(user_id,weight,height,waist,chest,hips,arm,thigh,photo_url,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
    [c.get('user').id,...values,cleanText(body.photo_url,500),cleanText(body.notes,2000)]
  );
  return c.json(result.rows[0], 201);
});

app.post('/api/client/orders', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const packageResult = await c.get('db').query('SELECT * FROM packages WHERE id=$1 AND is_active=TRUE', [body.package_id]);
  const pkg = packageResult.rows[0];
  if (!pkg) return c.json({ error: 'این پکیج در دسترس نیست.' }, 404);
  const order = await c.get('db').query(
    `INSERT INTO orders(user_id,package_id,package_snapshot,amount,currency,status,client_note)
     VALUES($1,$2,$3,$4,$5,'awaiting_payment',$6) RETURNING *`,
    [c.get('user').id,pkg.id,{ title: pkg.title, duration_days: pkg.duration_days, total_sessions: pkg.total_sessions, features: pkg.features },pkg.price,pkg.currency,cleanText(body.client_note,1000)]
  );
  await c.get('db').query('INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)', [c.get('user').id,'سفارش ثبت شد',`سفارش شماره ${order.rows[0].order_number} ایجاد شد. اکنون روش پرداخت را تکمیل کنید.`, 'order','/client/orders']);
  return c.json(order.rows[0], 201);
});

app.post('/api/client/orders/:id/payment', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  if (body.receipt_url && !/^\/media\/private\/[a-f0-9-]+\.(jpg|png|webp|gif|pdf)$/i.test(String(body.receipt_url))) return c.json({ error: 'مسیر رسید معتبر نیست.' }, 400);
  const db = c.get('db');
  const orderResult = await db.query("SELECT * FROM orders WHERE id=$1 AND user_id=$2 AND status IN ('awaiting_payment','payment_submitted') AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id=orders.id AND status='submitted')", [c.req.param('id'),c.get('user').id]);
  const order = orderResult.rows[0];
  if (!order) return c.json({ error: 'سفارش قابل پرداخت پیدا نشد.' }, 404);
  const paymentSettings = await db.query("SELECT value FROM site_settings WHERE setting_key='payment'");
  if (paymentSettings.rows[0]?.value?.manualEnabled === false) return c.json({ error: 'پرداخت دستی در حال حاضر غیرفعال است.' }, 403);
  let result;
  try {
    result = await db.query(
      `INSERT INTO payments(order_id,user_id,amount,method,status,transaction_reference,receipt_url)
       VALUES($1,$2,$3,$4,'submitted',$5,$6) RETURNING *`,
      [order.id,c.get('user').id,order.amount,cleanText(body.method || 'bank_transfer',40),cleanText(body.transaction_reference,120),cleanText(body.receipt_url,500)]
    );
  } catch (error) {
    if (isUniqueError(error)) return c.json({ error: 'برای این سفارش یک رسید در حال بررسی وجود دارد.' }, 409);
    throw error;
  }
  await db.query("UPDATE orders SET status='payment_submitted',updated_at=NOW() WHERE id=$1", [order.id]);
  const owners = await db.query("SELECT id FROM users WHERE role IN ('owner','admin') AND is_active=TRUE");
  for (const owner of owners.rows) await db.query('INSERT INTO notifications(user_id,title,body,notification_type,link) VALUES($1,$2,$3,$4,$5)', [owner.id,'رسید پرداخت جدید',`پرداخت سفارش ${order.order_number} برای بررسی ارسال شد.`, 'payment','/admin/payments']);
  return c.json(result.rows[0], 201);
});

app.get('/api/client/orders', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC', [c.get('user').id]);
  return c.json(result.rows);
});

app.get('/api/client/payments', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM payments WHERE user_id=$1 ORDER BY created_at DESC', [c.get('user').id]);
  return c.json(result.rows);
});

app.post('/api/client/appointments', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const body = jsonBody(await c.req.json().catch(() => ({})));
  const start = new Date(body.starts_at); const end = new Date(body.ends_at);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start <= new Date() || end <= start || end - start > 120 * 60 * 1000) {
    return c.json({ error: 'زمان جلسه معتبر نیست. جلسه باید حداکثر دو ساعت و در آینده باشد.' }, 400);
  }
  const conflict = await c.get('db').query(
    "SELECT 1 FROM appointments WHERE status IN ('requested','confirmed') AND starts_at<$2 AND ends_at>$1 LIMIT 1", [start.toISOString(),end.toISOString()]
  );
  if (conflict.rowCount) return c.json({ error: 'این بازه زمانی قبلاً رزرو شده است.' }, 409);
  try {
    const result = await c.get('db').query(
      'INSERT INTO appointments(user_id,title,starts_at,ends_at,client_note) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [c.get('user').id,cleanText(body.title || 'جلسه مربی‌گری',120),start.toISOString(),end.toISOString(),cleanText(body.client_note,1000)]
    );
    return c.json(result.rows[0], 201);
  } catch (error) {
    if (isAppointmentConflict(error)) return c.json({ error: 'این بازه زمانی هم‌زمان رزرو شده است.' }, 409);
    throw error;
  }
});

app.get('/api/client/notifications', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100', [c.get('user').id]);
  return c.json(result.rows);
});

app.post('/api/client/notifications/:id/read', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  await c.get('db').query('UPDATE notifications SET is_read=TRUE WHERE id=$1 AND user_id=$2', [c.req.param('id'),c.get('user').id]);
  return c.json({ ok: true });
});

app.get('/api/client/appointments', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const result = await c.get('db').query('SELECT * FROM appointments WHERE user_id=$1 ORDER BY starts_at DESC LIMIT 100', [c.get('user').id]);
  return c.json(result.rows);
});

app.post('/api/upload', async (c) => {
  const denied = requireSignedIn(c); if (denied) return denied;
  const form = await c.req.formData();
  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') return c.json({ error: 'فایلی دریافت نشد.' }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'برای ذخیره‌سازی مستقیم و امن، حداکثر حجم هر فایل ۱٫۵ مگابایت است. تصویر را فشرده کنید.' }, 413);
  const mime = String(file.type || '').toLowerCase();
  const allowed = new Map([
    ['image/jpeg','jpg'], ['image/png','png'], ['image/webp','webp'], ['image/gif','gif'], ['application/pdf','pdf']
  ]);
  if (!allowed.has(mime)) return c.json({ error: 'فقط تصویر JPG، PNG، WebP، GIF یا PDF مجاز است.' }, 415);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const startsWith = (...signature) => signature.every((value,index) => bytes[index] === value);
  const isWebp = startsWith(0x52,0x49,0x46,0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  const isGif = startsWith(0x47,0x49,0x46,0x38) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
  const signatures = {
    'image/jpeg': startsWith(0xff,0xd8,0xff),
    'image/png': startsWith(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a),
    'image/webp': isWebp,
    'image/gif': isGif,
    'application/pdf': startsWith(0x25,0x50,0x44,0x46,0x2d)
  };
  if (!signatures[mime]) return c.json({ error: 'محتوای فایل با نوع اعلام‌شده مطابقت ندارد.' }, 415);
  const requestedPublic = form.get('visibility') === 'public';
  const uploader = c.get('user');
  const permissions = uploader?.permissions || {};
  const contentPermissions = permissions.content || permissions['*'] || [];
  const canPublish = ['owner','admin'].includes(uploader?.role) || (uploader?.role === 'coach' && Array.isArray(contentPermissions) && ['create','edit'].some(action => contentPermissions.includes(action)));
  if (requestedPublic && !canPublish) return c.json({ error: 'نقش فعلی اجازه بارگذاری رسانه عمومی را ندارد.' }, 403);
  const visibility = requestedPublic ? 'public' : 'private';
  const key = `${visibility}/${crypto.randomUUID()}.${allowed.get(mime)}`;
  await c.get('db').query(
    'INSERT INTO media_assets(key,uploaded_by,visibility,content_type,file_size,blob_data) VALUES($1,$2,$3,$4,$5,$6)',
    [key, c.get('user').id, visibility, mime, file.size, bytes]
  );
  return c.json({ url: `/media/${key}`, key, content_type: mime, size: file.size }, 201);
});

app.get('/media/*', async (c) => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (!key || key.includes('..') || key.startsWith('/')) return c.text('Not found', 404);

  const db = connectDatabase(c.env || {});
  try {
    const access = await db.query(
      `SELECT a.key,a.uploaded_by,a.visibility,a.content_type,a.blob_data,u.role AS uploader_role
       FROM media_assets a JOIN users u ON u.id=a.uploaded_by WHERE a.key=?`, [key]
    );
    const asset = access.rows[0];
    if (!asset) return c.text('Not found', 404);

    if (asset.visibility === 'private') {
      const session = await readSession(c);
      if (!session?.id) return c.text('Not found', 404);
      const viewerResult = await db.query('SELECT id,role,session_version FROM users WHERE id=? AND is_active=1', [session.id]);
      const viewer = viewerResult.rows[0];
      if (!viewer || Number(viewer.session_version || 1) !== Number(session.sessionVersion || 1)) return c.text('Not found', 404);
      let allowed = ['owner','admin'].includes(viewer.role) || asset.uploaded_by === viewer.id;

      if (!allowed && viewer.role === 'client' && ['owner','admin','coach'].includes(asset.uploader_role)) {
        const referenced = await db.query(
          `SELECT 1 FROM workout_plans WHERE user_id=? AND created_by=? AND attachment_url=?
           UNION ALL SELECT 1 FROM nutrition_plans WHERE user_id=? AND created_by=? AND attachment_url=?
           UNION ALL SELECT 1 FROM exercises e JOIN workout_days d ON d.id=e.day_id JOIN workout_plans w ON w.id=d.plan_id
             WHERE w.user_id=? AND w.created_by=? AND e.image_url=? LIMIT 1`,
          [viewer.id, asset.uploaded_by, `/media/${key}`, viewer.id, asset.uploaded_by, `/media/${key}`, viewer.id, asset.uploaded_by, `/media/${key}`]
        );
        allowed = referenced.rowCount > 0;
      }

      if (!allowed && viewer.role === 'coach' && asset.uploader_role === 'client') {
        const referenced = await db.query(
          `SELECT 1 FROM progress_records r JOIN user_profiles p ON p.user_id=r.user_id
             WHERE p.assigned_coach_id=? AND r.photo_url=?
           UNION ALL SELECT 1 FROM workout_plans w JOIN user_profiles p ON p.user_id=w.user_id
             WHERE p.assigned_coach_id=? AND w.attachment_url=?
           UNION ALL SELECT 1 FROM nutrition_plans n JOIN user_profiles p ON p.user_id=n.user_id
             WHERE p.assigned_coach_id=? AND n.attachment_url=?
           UNION ALL SELECT 1 FROM user_profiles p WHERE p.assigned_coach_id=? AND p.avatar_url=? LIMIT 1`,
          [viewer.id, `/media/${key}`, viewer.id, `/media/${key}`, viewer.id, `/media/${key}`, viewer.id, `/media/${key}`]
        );
        allowed = referenced.rowCount > 0;
      }

      if (!allowed && viewer.role === 'coach' && ['owner','admin'].includes(asset.uploader_role)) {
        const referenced = await db.query(
          `SELECT 1 FROM workout_plans w JOIN user_profiles p ON p.user_id=w.user_id
             WHERE p.assigned_coach_id=? AND w.created_by=? AND w.attachment_url=?
           UNION ALL SELECT 1 FROM nutrition_plans n JOIN user_profiles p ON p.user_id=n.user_id
             WHERE p.assigned_coach_id=? AND n.created_by=? AND n.attachment_url=?
           UNION ALL SELECT 1 FROM exercises e JOIN workout_days d ON d.id=e.day_id JOIN workout_plans w ON w.id=d.plan_id
             JOIN user_profiles p ON p.user_id=w.user_id
             WHERE p.assigned_coach_id=? AND w.created_by=? AND e.image_url=? LIMIT 1`,
          [viewer.id, asset.uploaded_by, `/media/${key}`, viewer.id, asset.uploaded_by, `/media/${key}`, viewer.id, asset.uploaded_by, `/media/${key}`]
        );
        allowed = referenced.rowCount > 0;
      }
      if (!allowed) return c.text('Not found', 404);
    }

    const headers = new Headers({
      'Content-Type': asset.content_type,
      'Content-Length': String(asset.blob_data?.byteLength ?? asset.file_size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': asset.visibility === 'private' ? 'private, no-store' : 'public, max-age=3600'
    });
    const payload = asset.blob_data instanceof Uint8Array ? asset.blob_data : new Uint8Array(asset.blob_data || []);
    return new Response(payload, { headers });
  } catch (error) {
    console.error('Media delivery failed:', error?.message || error);
    return c.text('Not found', 404);
  }
});



export default app;
