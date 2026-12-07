const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const appRoot = $('#app');
let siteData = null;
let currentUser = null;
let csrfToken = null;
let currentSettingsTab = 'brand';
let activeAdminPage = 'overview';
let activeClientPage = 'overview';
let cachedClients = null;
let galleryLightboxTrigger = null;
let galleryLightboxCloseTimer = null;

const themePresets = {
  paper: { label: 'کاغذ و زرشکی', primary: '#8E3F49', accent: '#B58B61', bg: '#F3EFE7', bgSoft: '#EAE4DA', surface: '#FFFCF6', surface2: '#E4DDD2', surface3: '#D5CBBE', text: '#282622', muted: '#68635B', quiet: '#8F877D' },
  ninjutsu: { label: 'مشکی و قرمز', primary: '#D71920', accent: '#F04449', bg: '#080808', bgSoft: '#101010', surface: '#141414', surface2: '#1E1E1E', surface3: '#292929', text: '#F4F4F4', muted: '#A0A0A0', quiet: '#707070' },
  black: { label: 'مشکی و طلایی', primary: '#D8B66C', accent: '#F0D8A5', bg: '#090A0D', bgSoft: '#101217', surface: '#171A21', surface2: '#202530', surface3: '#2B3340', text: '#F4F1EA', muted: '#B0B4BC', quiet: '#858B96' },
  red: { label: 'قرمز و گرافیتی', primary: '#FF5968', accent: '#FFB18A', bg: '#10090C', bgSoft: '#180D12', surface: '#211319', surface2: '#2C1A22', surface3: '#3A222C', text: '#F8EFF0', muted: '#C4AEB4', quiet: '#927D84' },
  blue: { label: 'آبی و یخی', primary: '#58BFFF', accent: '#9ADDEB', bg: '#07111B', bgSoft: '#0B1926', surface: '#122333', surface2: '#1A3043', surface3: '#25435A', text: '#EEF7FC', muted: '#A8C1D0', quiet: '#7792A3' },
  green: { label: 'سبز و زیتونی', primary: '#B8DE72', accent: '#D4B78C', bg: '#0A100D', bgSoft: '#111A14', surface: '#18231B', surface2: '#223127', surface3: '#2D4032', text: '#F0F4E9', muted: '#AEBBAA', quiet: '#81907D' },
  purple: { label: 'بنفش و ارغوانی', primary: '#C19AFF', accent: '#F2A5D1', bg: '#0F0B17', bgSoft: '#171023', surface: '#21182E', surface2: '#2C203D', surface3: '#3B2B50', text: '#F4EFFB', muted: '#B9AFC9', quiet: '#8C819E' },
  orange: { label: 'نارنجی و ذغالی', primary: '#FF9C52', accent: '#FFD18C', bg: '#140D08', bgSoft: '#1C130C', surface: '#261A10', surface2: '#352315', surface3: '#49301C', text: '#F8F1E8', muted: '#C3B09C', quiet: '#92816F' }
};
const coreHomeSections = ['hero','about','services','packages','gallery','cta'];
const publicInstructionPattern = /ارزیابی|از پنل مدیریت|پنل مدیریت|مدیر سایت|مدیر می.?تواند|ادمین|بارگذاری|آپلود|\badmin\b|\bupload\b|\bdashboard\b/i;

function safeWebUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.startsWith('//') || raw.includes('\\')) return '';
  try {
    const url = new URL(raw, location.origin);
    if (url.origin === location.origin && ['http:','https:'].includes(url.protocol)) return `${url.pathname}${url.search}${url.hash}`;
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}
function publicCopy(value, fallback = '') {
  const text = String(value ?? '').trim();
  return !text || publicInstructionPattern.test(text) ? fallback : text;
}
function galleryPreviewItems(limit = 8, imageOnly = false) {
  return (siteData?.gallery || [])
    .filter(item => (item.media_type === 'image' || item.media_type === 'video') && (!imageOnly || item.media_type === 'image'))
    .slice(0, Math.max(0, Number(limit) || 0));
}
function applyTheme(presetKey) {
  const theme = themePresets[presetKey] || themePresets.black;
  const root = document.documentElement;
  const vars = {
    '--primary': theme.primary, '--accent': theme.accent, '--bg': theme.bg, '--bg-soft': theme.bgSoft,
    '--surface': theme.surface, '--surface-2': theme.surface2, '--surface-3': theme.surface3,
    '--text': theme.text, '--muted': theme.muted, '--quiet': theme.quiet,
    '--line': presetKey === 'paper' ? 'rgba(43,38,31,.13)' : 'rgba(255,255,255,.09)', '--line-strong': presetKey === 'paper' ? 'rgba(43,38,31,.22)' : 'rgba(255,255,255,.17)',
    '--primary-soft': `color-mix(in srgb, ${theme.primary} 9%, transparent)`,
    '--primary-glow': `color-mix(in srgb, ${theme.primary} 15%, transparent)`,
    '--primary-glow-strong': `color-mix(in srgb, ${theme.primary} 22%, transparent)`,
    '--primary-line': `color-mix(in srgb, ${theme.primary} 45%, transparent)`,
    '--primary-line-soft': `color-mix(in srgb, ${theme.primary} 18%, transparent)`,
    '--primary-text': presetKey === 'paper' ? '#F9F4EB' : '#FFFFFF'
  };
  for (const [name,value] of Object.entries(vars)) root.style.setProperty(name,value);
  root.style.colorScheme = presetKey === 'paper' ? 'light' : 'dark';
  root.dataset.theme = presetKey in themePresets ? presetKey : 'paper';
}

const adminNav = [
  { group: 'نمای کلی', items: [['overview','داشبورد','◈']] },
  { group: 'مدیریت وب‌سایت', items: [['cms','مدیریت محتوا','▤'],['pages','صفحات','▧'],['sections','بخش‌های صفحه','▦'],['services','خدمات','✦'],['packages','پکیج‌ها و قیمت‌ها','◈'],['gallery','گالری رسانه','▧'],['testimonials','نظرات شاگردان','❝'],['blog','مقالات','▤']] },
  { group: 'مدیریت شاگردان', items: [['clients','شاگردان','♙'],['checkins','گزارش‌های هفتگی','◷'],['swap-requests','درخواست جایگزین حرکت','◇'],['workoutplans','برنامه تمرین','▥'],['workoutdays','روزهای تمرین','▦'],['exercises','حرکات ورزشی','✦'],['exerciseCategories','دسته‌بندی حرکات','▤'],['exerciseLibrary','بانک حرکات','✦'],['nutritionplans','برنامه تغذیه','♧'],['nutritiondays','روزهای تغذیه','▦'],['meals','وعده‌ها','◉'],['fooditems','مواد غذایی','◌'],['foodCatalog','بانک مواد غذایی','◍']] },
  { group: 'فروش و ارتباط', items: [['orders','سفارش‌ها','▣'],['payments','پرداخت‌ها','▣'],['subscriptions','اشتراک‌ها','⏱'],['appointments','نوبت‌ها','▦'],['messages','پیام‌ها','✉'],['notifications','اعلان‌ها','◉']] },
  { group: 'گزارش و تنظیمات', items: [['analytics','تحلیل و گزارش','▥'],['users','کاربران و نقش‌ها','♙'],['roles','مجوزها','⚙'],['audit-logs','گزارش فعالیت‌ها','≋'],['settings','تنظیمات سامانه','⚙']]
  }
];

const resourceConfig = {
  services: { label:'خدمات', columns:[['title','عنوان'],['slug','شناسه'],['description','توضیحات'],['is_active','وضعیت']], fields:[['title','عنوان','text',true],['slug','شناسه انگلیسی','text',true],['description','توضیحات','textarea'],['icon','آیکون/نماد','text'],['cover_url','تصویر کاور','file'],['is_active','فعال باشد','checkbox'],['display_order','ترتیب نمایش','number']] },
  packages: { label:'پکیج‌ها', columns:[['title','عنوان'],['price','قیمت'],['duration_days','مدت (روز)'],['total_sessions','جلسه'],['is_active','وضعیت']], fields:[['title','عنوان پکیج','text',true],['slug','شناسه انگلیسی','text',true],['description','توضیحات','textarea'],['cover_url','تصویر کاور','file'],['price','قیمت به تومان','number',true],['compare_price','قیمت قبل از تخفیف','number'],['currency','واحد پول','text'],['duration_days','مدت اعتبار (روز)','number',true],['total_sessions','تعداد جلسات','number'],['features','امکانات (JSON Array)','json'],['is_featured','پکیج ویژه','checkbox'],['is_active','فعال باشد','checkbox'],['display_order','ترتیب نمایش','number']] },
  pages: { label:'صفحات', columns:[['title','عنوان'],['slug','نشانی'],['page_type','نوع'],['status','وضعیت']], fields:[['title','عنوان','text',true],['slug','نشانی انگلیسی','text',true],['page_type','نوع صفحه','text'],['meta_title','عنوان SEO','text'],['meta_description','توضیحات SEO','textarea'],['status','وضعیت','select',false,['draft','published','archived']]] },
  sections: { label:'بخش‌های صفحات', columns:[['section_key','شناسه بخش'],['title','عنوان'],['display_order','ترتیب'],['is_enabled','فعال']], fields:[['page_id','صفحه','relation',true,'pages'],['section_key','شناسه بخش','text',true],['title','عنوان','text'],['content','متن بخش','textarea'],['display_order','ترتیب','number'],['is_enabled','فعال باشد','checkbox']] },
  gallery: { label:'گالری', columns:[['title','عنوان'],['category','دسته‌بندی'],['media_type','نوع'],['is_public','عمومی']], fields:[['title','عنوان','text'],['description','توضیحات','textarea'],['media_url','فایل رسانه','file',true],['media_type','نوع رسانه','select',true,['image','video']],['category','دسته‌بندی (برای نتایج از results استفاده کن)','text'],['is_public','نمایش عمومی','checkbox'],['client_consent','رضایت کتبی برای انتشار تصویر شاگرد ثبت شده است','checkbox'],['display_order','ترتیب','number']] },
  testimonials: { label:'نظرات شاگردان', columns:[['client_name','نام شاگرد'],['rating','امتیاز'],['is_approved','تأیید'],['is_public','نمایش']], fields:[['client_name','نام نمایشی','text',true],['body','متن نظر','textarea',true],['rating','امتیاز ۱ تا ۵','number'],['avatar_url','تصویر شاگرد','file'],['is_approved','تأیید شده','checkbox'],['is_public','نمایش عمومی','checkbox'],['client_consent','رضایت شاگرد برای انتشار ثبت شده','checkbox']] },
  blog: { label:'مقالات', columns:[['title','عنوان'],['category','دسته'],['status','وضعیت'],['published_at','زمان انتشار']], fields:[['title','عنوان','text',true],['slug','شناسه انگلیسی','text',true],['excerpt','خلاصه','textarea'],['content','متن مقاله','textarea',true],['cover_url','تصویر کاور','file'],['category','دسته‌بندی','text'],['tags','برچسب‌ها (JSON Array)','json'],['seo_title','عنوان SEO','text'],['seo_description','توضیحات SEO','textarea'],['status','وضعیت','select',false,['draft','published','archived']],['published_at','زمان انتشار','text']] },
  workoutplans: { label:'برنامه‌های تمرینی', columns:[['title','عنوان'],['user_id','شناسه شاگرد'],['status','وضعیت'],['starts_at','شروع']], fields:[['user_id','شاگرد','relation',true,'clients'],['title','عنوان برنامه','text',true],['description','توضیحات','textarea'],['starts_at','تاریخ شروع','date'],['ends_at','تاریخ پایان','date'],['status','وضعیت','select',false,['draft','active','completed','archived']],['attachment_url','فایل PDF برنامه','file']] },
  workoutdays: { label:'روزهای تمرین', columns:[['title','عنوان'],['plan_id','شناسه برنامه'],['day_number','شماره روز']], fields:[['plan_id','برنامه تمرین','relation',true,'workoutplans'],['title','عنوان روز','text',true],['day_number','شماره روز','number'],['notes','یادداشت','textarea'],['display_order','ترتیب','number']] },
  exerciseCategories: { label:'دسته‌بندی حرکات', columns:[['name','دسته'],['description','توضیحات']], fields:[['name','نام دسته','text',true],['description','توضیحات','textarea'],['display_order','ترتیب','number']] },
  exerciseLibrary: { label:'بانک حرکات', columns:[['name','نام حرکت'],['category_id','دسته'],['default_sets','ست پیش‌فرض'],['default_repetitions','تکرار پیش‌فرض']], fields:[['category_id','دسته‌بندی','relation',true,'exerciseCategories'],['name','نام حرکت','text',true],['description','توضیحات','textarea'],['image_url','تصویر حرکت','file'],['video_url','لینک ویدئو','text'],['instructions','نحوه اجرا','textarea'],['default_sets','ست پیش‌فرض','number'],['default_repetitions','تکرار پیش‌فرض','text'],['default_rest_seconds','استراحت پیش‌فرض (ثانیه)','number'],['display_order','ترتیب','number']] },
  exercises: { label:'حرکات ورزشی', columns:[['name','نام حرکت'],['day_id','روز برنامه'],['sets','ست'],['repetitions','تکرار']], fields:[['catalog_exercise_id','انتخاب از بانک حرکات','relation',false,'exerciseLibrary'],['day_id','روز تمرینی','relation',true,'workoutdays'],['name','نام حرکت','text'],['description','توضیحات','textarea'],['image_url','تصویر حرکت','file'],['video_url','لینک ویدئو','text'],['sets','تعداد ست','number'],['repetitions','تکرار','text'],['rest_seconds','استراحت (ثانیه)','number'],['instructions','نحوه اجرا','textarea'],['display_order','ترتیب','number']] },
  nutritionplans: { label:'برنامه‌های تغذیه', columns:[['title','عنوان'],['user_id','شناسه شاگرد'],['status','وضعیت'],['starts_at','شروع']], fields:[['user_id','شاگرد','relation',true,'clients'],['title','عنوان برنامه','text',true],['description','توضیحات','textarea'],['starts_at','تاریخ شروع','date'],['ends_at','تاریخ پایان','date'],['status','وضعیت','select',false,['draft','active','completed','archived']],['attachment_url','فایل PDF برنامه','file']] },
  nutritiondays: { label:'روزهای تغذیه', columns:[['title','عنوان'],['plan_id','برنامه'],['day_number','شماره روز']], fields:[['plan_id','برنامه تغذیه','relation',true,'nutritionplans'],['title','عنوان روز','text',true],['day_number','شماره روز','number'],['display_order','ترتیب','number']] },
  meals: { label:'وعده‌های غذایی', columns:[['title','وعده'],['day_id','روز'],['meal_time','زمان']], fields:[['day_id','روز برنامه','relation',true,'nutritiondays'],['title','عنوان وعده','text',true],['meal_time','زمان','text'],['notes','توضیحات','textarea'],['display_order','ترتیب','number']] },
  foodCatalog: { label:'بانک مواد غذایی', columns:[['name','نام ماده غذایی'],['default_unit','واحد پیش‌فرض'],['calories','کالری']], fields:[['name','نام ماده غذایی','text',true],['default_quantity','مقدار پیش‌فرض','text'],['default_unit','واحد پیش‌فرض','text'],['calories','کالری','number'],['protein','پروتئین (گرم)','number'],['carbohydrates','کربوهیدرات (گرم)','number'],['fat','چربی (گرم)','number'],['substitutions','جایگزین‌ها','textarea'],['notes','توضیحات','textarea']] },
  fooditems: { label:'مواد غذایی', columns:[['name','نام خوراکی'],['meal_id','وعده'],['quantity','مقدار'],['calories','کالری']], fields:[['catalog_food_id','انتخاب از بانک مواد غذایی','relation',false,'foodCatalog'],['meal_id','وعده غذایی','relation',true,'meals'],['name','نام خوراکی','text'],['quantity','مقدار','text'],['unit','واحد','text'],['calories','کالری','number'],['protein','پروتئین (گرم)','number'],['carbohydrates','کربوهیدرات (گرم)','number'],['fat','چربی (گرم)','number'],['substitutions','جایگزین‌ها','textarea'],['notes','توضیحات','textarea'],['display_order','ترتیب','number']] },
  appointments: { label:'نوبت‌ها', columns:[['title','عنوان'],['user_id','شناسه شاگرد'],['starts_at','شروع'],['status','وضعیت']], fields:[['user_id','شاگرد','relation',true,'clients'],['title','عنوان','text'],['starts_at','شروع (ISO یا تاریخ)','text',true],['ends_at','پایان (ISO یا تاریخ)','text',true],['status','وضعیت','select',false,['requested','confirmed','completed','cancelled','rejected']],['client_note','یادداشت شاگرد','textarea'],['admin_note','یادداشت مدیر','textarea']] },
  notifications: { label:'اعلان‌ها', columns:[['title','عنوان'],['notification_type','نوع'],['is_read','خوانده شده']], fields:[['user_id','شناسه کاربر','text',true],['title','عنوان','text',true],['body','متن','textarea'],['notification_type','نوع','text'],['link','پیوند','text'],['is_read','خوانده شده','checkbox']] }
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function faNumber(value) { return new Intl.NumberFormat('fa-IR').format(Number(value || 0)); }
function money(value, currency = 'تومان') { return `${faNumber(value)} <small>${esc(currency)}</small>`; }
function dateText(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? esc(value) : new Intl.DateTimeFormat('fa-IR', { dateStyle:'medium', timeStyle: value.includes?.('T') ? 'short' : undefined }).format(date);
}
function statusText(value) {
  const map = {pending:'در انتظار',awaiting_payment:'در انتظار پرداخت',payment_submitted:'رسید ارسال‌شده',paid:'پرداخت‌شده',approved:'تأییدشده',active:'فعال',completed:'تکمیل‌شده',cancelled:'لغوشده',refunded:'بازپرداخت',new:'جدید',contacted:'تماس گرفته شد',converted:'تبدیل شد',closed:'بسته‌شده',resolved:'پاسخ داده شد',new:'جدید',contacted:'تماس گرفته شد',converted:'تبدیل شد',closed:'بسته‌شده',resolved:'پاسخ داده شد',submitted:'در انتظار بررسی',verified:'تأیید شده',rejected:'رد شده',expired:'منقضی',suspended:'متوقف',requested:'درخواست‌شده',confirmed:'تأییدشده',draft:'پیش‌نویس',published:'منتشرشده',archived:'بایگانی',true:'بله',false:'خیر'};
  return map[String(value)] || esc(value || '—');
}
function statusPill(value) {
  const positive = ['active','completed','paid','approved','verified','confirmed','published','true'];
  const negative = ['cancelled','refunded','rejected','expired','suspended','archived','false'];
  const cls = positive.includes(String(value)) ? 'success' : negative.includes(String(value)) ? 'danger' : 'warning';
  return `<span class="status ${cls}">${statusText(value)}</span>`;
}
function toast(message, error = false) {
  const root = $('#toast-root'); const node = document.createElement('div'); node.className = `toast${error ? ' error' : ''}`; node.textContent = message; root.append(node);
  setTimeout(() => node.remove(), 3500);
}
async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type','application/json');
  if (!['GET','HEAD','OPTIONS'].includes(String(options.method || 'GET').toUpperCase()) && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  headers.set('X-Requested-With', 'FITCOACH');
  const response = await fetch(url, { credentials:'same-origin', cache:'no-store', ...options, headers });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) { const error = new Error(data?.error || data || `Request failed (${response.status})`); error.status = response.status; error.code = data?.code || ''; error.next = data?.next || ''; throw error; }
  return data;
}
function setMetaTag(key, value, attribute = 'name') {
  if (!value) return;
  let element = document.head.querySelector(`meta[${attribute}=\"${key}\"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.append(element);
  }
  element.setAttribute('content', value);
}
async function loadSite(force = false) {
  if (siteData && !force) return siteData;
  siteData = await api('/api/public/site');
  const brand = siteData.settings?.brand || {};
  const website = siteData.settings?.website || {};
  const appearance = siteData.settings?.appearance || {};
  applyTheme(appearance.preset || 'ninjutsu');
  const title = publicCopy(website.seoTitle, `${publicCopy(brand.name, 'FITCOACH')} | مربی‌گری شخصی`);
  const description = publicCopy(website.seoDescription, publicCopy(brand.description, 'مربی‌گری شخصی متناسب با هدف و شرایط تو.'));
  document.title = title;
  setMetaTag('description', description);
  setMetaTag('og:title', title, 'property');
  setMetaTag('og:description', description, 'property');
  setMetaTag('og:type', 'website', 'property');
  const ogImage = safeWebUrl(website.ogImage);
  if (ogImage) setMetaTag('og:image', new URL(ogImage, location.origin).href, 'property');
  let icon = document.head.querySelector('link[rel=\"icon\"]');
  if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.append(icon); }
  icon.href = safeWebUrl(brand.favicon) || '/favicon.svg';
  return siteData;
}
async function loadUser() {
  const data = await api('/api/auth/me'); currentUser = data.user; csrfToken = data.csrfToken || null; return currentUser;
}
function brandMark() {
  const b = siteData?.settings?.brand || {};
  const logo = safeWebUrl(b.logo);
  return logo ? `<img src="${esc(logo)}" alt="لوگو" class="brand-logo">` : `<span class="brand-mark" aria-hidden="true"><i>D</i><b>T</b></span>`;
}
function publicHeader(active = '') {
  const b = siteData?.settings?.brand || {};
  const website = siteData?.settings?.website || {};
  const defaults = [
    {href:'/',label:'خانه'},
    {href:'/about',label:'داستان مربی'},
    {href:'/services',label:'زمینه‌های تمرین'},
    {href:'/packages',label:'دوره‌ها و قیمت'},
    {href:'/gallery',label:'گالری'},
    {href:'/contact',label:'ارتباط'}
  ];
  const configuredLinks = (Array.isArray(website.navigation) ? website.navigation : defaults)
    .filter(item => item && item.enabled !== false && typeof item.href === 'string' && item.href.startsWith('/') && !item.href.startsWith('//') && !item.href.includes('\\') && typeof item.label === 'string' && publicCopy(item.label, ''))
    .filter(item => item.href !== '/blog' || website.showBlog !== false)
    .filter(item => item.href !== '/gallery' || website.showGallery !== false)
    .filter(item => item.href !== '/testimonials' || website.showTestimonials !== false);
  const configuredHrefs = new Set(configuredLinks.map(item => item.href));
  const dynamicLinks = (siteData?.pages || [])
    .filter(page => page.slug && page.title)
    .map(page => ({ href: `/${encodeURIComponent(page.slug)}`, label: page.title }))
    .filter(item => !configuredHrefs.has(item.href));
  const links = [...configuredLinks, ...dynamicLinks];
  return `<header class="site-header"><div class="container header-inner">
    <a class="brand" href="/" data-link aria-label="صفحه اصلی ${esc(publicCopy(b.name || b.coachName, 'داوود طاهرپور'))}">
      ${brandMark()}<span class="brand-copy"><strong>${esc(publicCopy(b.name || b.coachName, 'داوود طاهرپور'))}</strong><small>PERSONAL COACHING / IRAN</small></span>
    </a>
    <nav class="nav" id="public-nav">${links.map(({href,label})=>`<a href="${esc(href)}" data-link class="${active===href?'active':''}">${esc(label)}</a>`).join('')}</nav>
    <div class="header-actions">
      <a class="header-login" href="${currentUser ? (currentUser.role==='client'?'/client':'/admin') : '/login'}" data-link>${currentUser ? 'پنل من' : 'ورود شاگردان'}</a>
      <a class="btn btn-primary btn-small" href="/packages" data-link>انتخاب دوره</a>
      <button class="menu-toggle" data-action="toggle-nav" aria-label="باز کردن منو">منو</button>
    </div>
  </div></header>`;
}
function publicFooter() {
  const b = siteData?.settings?.brand || {};
  const telegram = telegramProfileUrl(b.telegram);
  return `<footer class="site-footer"><div class="container footer-inner">
    <div class="footer-main"><a class="brand footer-brand" href="/" data-link>${brandMark()}<span class="brand-copy"><strong>${esc(publicCopy(b.coachName || b.name, 'داوود طاهرپور'))}</strong><small>TRAIN WITH INTENT</small></span></a><p>${esc(publicCopy(b.description, 'تمرین هدفمند، برنامه‌ریزی‌شده و متناسب با زندگی واقعی.'))}</p></div>
    <div class="footer-column"><span class="footer-label">گشت‌وگذار</span><a href="/about" data-link>داستان مربی</a><a href="/services" data-link>زمینه‌های تمرین</a><a href="/packages" data-link>دوره‌ها و قیمت</a></div>
    <div class="footer-column"><span class="footer-label">ارتباط مستقیم</span>${telegram?`<a href="${esc(telegram)}" target="_blank" rel="noopener noreferrer">تلگرام</a>`:''}${safeWebUrl(b.instagram)?`<a href="${esc(safeWebUrl(b.instagram))}" target="_blank" rel="noopener noreferrer">اینستاگرام</a>`:''}${b.phone?`<a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>`:''}<a href="/contact" data-link>صفحه تماس</a></div>
    <div class="footer-bottom"><span>${esc(publicCopy(siteData?.settings?.website?.footerText, 'تمامی حقوق محفوظ است.'))}</span><span>داوود طاهرپور <i>·</i> مربی بدنسازی</span><a href="#top" data-top>بازگشت به بالا</a></div>
  </div></footer>`;
}
function sectionHead(eyebrow, title, description = '') {
  const cleanDescription = publicCopy(description, '');
  return `<div class="section-head"><div><span class="eyebrow">${esc(eyebrow)}</span><h2>${esc(title)}</h2></div>${cleanDescription ? `<p>${esc(cleanDescription)}</p>` : ''}</div>`;
}
function telegramProfileUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      if (!['t.me','www.t.me','telegram.me','www.telegram.me'].includes(url.hostname.toLowerCase())) return '';
      return `https://t.me/${url.pathname.replace(/^\/+|\/+$/g,'')}`;
    }
  } catch { return ''; }
  const handle = raw.replace(/^@/,'').replace(/^t\.me\//i,'').trim();
  return /^[A-Za-z0-9_]{5,64}$/.test(handle) ? `https://t.me/${handle}` : '';
}
function packageTelegramUrl(pkg) {
  const base = telegramProfileUrl(siteData?.settings?.brand?.telegram);
  if (!base) return '';
  const coachName = publicCopy(siteData?.settings?.brand?.coachName, 'داوود طاهرپور');
  const details = [pkg.title, Number(pkg.price) > 0 ? `${faNumber(pkg.price)} ${pkg.currency || 'تومان'}` : 'قیمت با هماهنگی', pkg.duration_days ? `${faNumber(pkg.duration_days)} روز` : '', pkg.total_sessions ? `${faNumber(pkg.total_sessions)} جلسه` : ''].filter(Boolean).join('، ');
  const message = `سلام ${coachName} عزیز. برای خرید و شروع دوره «${details}» پیام می‌دهم. لطفاً مراحل پرداخت و هماهنگی را راهنمایی کنید.`;
  return `${base}?text=${encodeURIComponent(message)}`;
}
function packageCard(pkg, index = 0) {
  const features = Array.isArray(pkg.features) ? pkg.features : [];
  const telegramUrl = packageTelegramUrl(pkg);
  const priceMarkup = Number(pkg.price) > 0 ? money(pkg.price, pkg.currency || 'تومان') : 'قیمت با هماهنگی';
  const duration = [pkg.duration_days ? `${faNumber(pkg.duration_days)} روز` : '', pkg.total_sessions ? `${faNumber(pkg.total_sessions)} جلسه` : ''].filter(Boolean).join(' · ');
  return `<article class="course-card ${pkg.is_featured ? 'is-featured' : ''}">
    <div class="course-card-top"><span class="course-index">${index + 1}</span>${pkg.is_featured ? '<span class="course-recommend">پیشنهاد مربی</span>' : '<span class="course-kicker">TRAINING PROGRAM</span>'}</div>
    <h3>${esc(publicCopy(pkg.title, 'دورهٔ تمرینی'))}</h3><p class="course-description">${esc(publicCopy(pkg.description, 'جزئیات این دوره از طریق ارتباط مستقیم با مربی هماهنگ می‌شود.'))}</p>
    <div class="course-price-label">هزینهٔ دوره</div><div class="course-price">${priceMarkup}</div>
    ${duration ? `<div class="course-duration">${duration}</div>` : ''}
    ${features.length ? `<ul class="feature-list">${features.slice(0,5).map(item=>publicCopy(item,'')).filter(Boolean).map(item=>`<li>${esc(item)}</li>`).join('')}</ul>` : '<div class="course-note">جزئیات برنامه و نحوهٔ همکاری در گفت‌وگو با مربی مشخص می‌شود.</div>'}
    ${telegramUrl ? `<a class="btn btn-primary course-action" href="${esc(telegramUrl)}" target="_blank" rel="noopener noreferrer">هماهنگی و خرید از تلگرام</a>` : `<a class="btn btn-primary course-action" href="/contact" data-link>هماهنگی با مربی</a>`}
    <small class="course-footnote">بدون فرم ارزیابی؛ انتخاب دوره و گفت‌وگوی مستقیم.</small>
  </article>`;
}
function servicesMarkup() {
  const items = siteData?.services || [];
  return items.length ? `<div class="service-cards-grid goal-cards">${items.map((item,index)=>`<article class="goal-card"><span class="practice-number">${Number(index+1)}</span><div><h3>${esc(publicCopy(item.title, 'زمینهٔ تمرینی'))}</h3><p>${esc(publicCopy(item.description, 'جزئیات این مسیر به‌زودی معرفی می‌شود.'))}</p></div></article>`).join('')}</div>` : `<div class="public-empty"><strong>فعلاً زمینهٔ تمرینی برای نمایش وجود ندارد.</strong><p>جزئیات مسیرهای تمرینی به‌زودی معرفی می‌شوند.</p></div>`;
}
function packagesMarkup(limit = 3) {
  const items = (siteData?.packages || []).slice(0,limit);
  return items.length ? `<div class="package-layout">${items.map(packageCard).join('')}</div>` : `<div class="public-empty package-public-empty"><strong>در حال حاضر دوره‌ای برای ثبت‌نام باز نیست.</strong><p>دوره‌های جدید و هزینه‌های آن‌ها به‌زودی در همین صفحه معرفی می‌شوند.</p><a class="btn btn-primary" href="/contact" data-link>ارتباط با مربی</a></div>`;
}
function galleryMarkup() {
  const resultsPage = location.pathname === '/results';
  const items = galleryPreviewItems(30)
    .filter(item => resultsPage ? item.category === 'results' && Number(item.client_consent) === 1 : item.category !== 'results')
    .filter(item => safeWebUrl(item.media_url));
  const renderItem = (item,index) => `<button type="button" class="gallery-item" data-action="gallery-open" data-media-url="${esc(safeWebUrl(item.media_url))}" data-media-type="${esc(item.media_type||'image')}" data-media-title="${esc(publicCopy(item.title,'تصویر تمرین'))}" data-media-description="${esc(publicCopy(item.description,''))}" aria-haspopup="dialog" aria-label="نمایش بزرگ تصویر: ${esc(publicCopy(item.title,'تصویر تمرین'))}">${item.media_type==='image'?`<img src="${esc(safeWebUrl(item.media_url))}" alt="${esc(publicCopy(item.title,'تصویر تمرین'))}" loading="lazy" decoding="async">`:`<span class="gallery-video-fallback">ویدئو</span>`}<span class="gallery-caption"><b>${Number(index+1)}</b><strong>${esc(publicCopy(item.title,'تصویر تمرین'))}</strong></span></button>`;
  const rows = [];
  for (let cursor = 0, rowIndex = 0; cursor < items.length; rowIndex += 1) {
    const count = rowIndex % 2 === 0 ? 4 : 3;
    const group = items.slice(cursor, cursor + count);
    rows.push(`<div class="gallery-row ${count === 4 ? 'gallery-row-four' : 'gallery-row-three'}">${group.map((item,index)=>renderItem(item,cursor+index)).join('')}</div>`);
    cursor += count;
  }
  return items.length ? `<div class="gallery-grid">${rows.join('')}</div>` : `<div class="public-empty"><strong>${resultsPage ? 'هنوز نتیجهٔ قابل انتشار با رضایت ثبت‌شده‌ای وجود ندارد.' : 'هنوز تصویری برای نمایش وجود ندارد.'}</strong><p>${resultsPage ? 'نتایج فقط پس از ثبت رضایت صریح شاگرد در این صفحه نمایش داده می‌شوند.' : 'به‌زودی تصاویر تازه‌ای از تمرین‌ها و فضای ورزشی اینجا می‌بینی.'}</p></div>`;
}
function testimonialMarkup() {
  const items = siteData?.testimonials || [];
  return items.length ? `<div class="quote-list">${items.map(item=>`<article class="quote-entry"><span class="quote-mark">“</span><div><p>${esc(publicCopy(item.body, 'بازخورد این شاگرد به‌زودی منتشر می‌شود.'))}</p><strong>${esc(publicCopy(item.client_name, 'شاگرد'))}</strong><small>${'★'.repeat(Math.max(1,Math.min(5,Number(item.rating)||5)))}</small></div></article>`).join('')}</div>` : `<div class="public-empty"><strong>هنوز بازخوردی برای نمایش منتشر نشده است.</strong></div>`;
}
function blogMarkup() {
  const posts = siteData?.posts || [];
  return posts.length ? `<div class="journal-list">${posts.slice(0,4).map((post,index)=>`<article class="journal-entry">${safeWebUrl(post.cover_url)?`<a class="journal-thumb-frame" href="/blog/${encodeURIComponent(post.slug)}" data-link><span class="journal-thumb"><img src="${esc(safeWebUrl(post.cover_url))}" alt="${esc(publicCopy(post.title, 'تصویر یادداشت'))}" loading="lazy"></span></a>`:''}<span class="journal-index">${index+1}</span><div><span class="eyebrow">${esc(publicCopy(post.category, 'یادداشت'))}</span><h3>${esc(publicCopy(post.title, 'یادداشت مربی'))}</h3><p>${esc(publicCopy(post.excerpt, 'خلاصهٔ این یادداشت به‌زودی منتشر می‌شود.'))}</p><a href="/blog/${encodeURIComponent(post.slug)}" data-link class="text-link">خواندن یادداشت</a></div></article>`).join('')}</div>` : `<div class="editorial-empty"><span class="eyebrow">دفتر مربی</span><p>یادداشت‌های آموزشی و تجربه‌های مربی به‌مرور در این قسمت منتشر می‌شوند.</p></div>`;
}
function homePage() {
  const settings = siteData?.settings || {};
  const brand = settings.brand || {};
  const website = settings.website || {};
  const saved = Array.isArray(settings.home_sections) ? settings.home_sections : [];
  const keys = ['hero','about','services','packages','gallery','cta'];
  const valid = saved.filter(item => keys.includes(item.key));
  const sectionFor = key => valid.find(item => item.key === key) || {};
  const titleFor = (key, fallback) => publicCopy(sectionFor(key).title, fallback);
  const descriptionFor = (key, fallback) => publicCopy(sectionFor(key).description, fallback);
  const defaults = [...keys];
  const order = valid.length
    ? [...valid.filter(item => item.enabled !== false).sort((a,b) => Number(a.order || 0) - Number(b.order || 0)).map(item => item.key), ...defaults.filter(key => !valid.some(item => item.key === key))]
    : defaults;
  const coachName = publicCopy(brand.coachName, 'داوود طاهرپور');
  const coachTitle = publicCopy(brand.title, 'مربی بدنسازی و طراحی برنامه تمرینی');
  const coachDescription = publicCopy(brand.description, 'تمرین هدفمند با برنامه‌ریزی دقیق، اجرای درست و استمرار ساخته می‌شود.');
  const stock = {
    hero: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1900&q=88',
    about: 'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&w=1200&q=86',
    training: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=1200&q=86',
    gallery: 'https://images.unsplash.com/photo-1534258936925-c58bed479fcb?auto=format&fit=crop&w=1200&q=86'
  };
  const heroImage = safeWebUrl(brand.heroImage) || stock.hero;
  const img = (src, alt, cls = '', eager = false) => `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"${eager ? ' fetchpriority="high"' : ''}>`;
  const services = (siteData?.services || []).slice(0,3);
  const packages = (siteData?.packages || []).slice(0,3);
  const gallery = galleryPreviewItems(3, true).filter(item => safeWebUrl(item.media_url));
  const telegram = telegramProfileUrl(brand.telegram);
  const serviceCards = services.length ? services.map((item,index) => `
    <article class="goal-card">
      <span class="practice-number">${index + 1}</span>
      <div><h3>${esc(publicCopy(item.title, 'زمینهٔ تمرینی'))}</h3><p>${esc(publicCopy(item.description, ''))}</p></div>
    </article>`).join('') : `<div class="public-empty"><strong>هنوز زمینهٔ تمرینی منتشر نشده است.</strong><p>جزئیات خدمات به‌زودی در همین بخش قرار می‌گیرد.</p></div>`;

  const content = {
    hero: `<section class="cover-section">
      <div class="cover-background">${img(heroImage, `فضای تمرین ${coachName}`, 'cover-background-image', true)}</div>
      <div class="cover-shade"></div>
      <div class="container cover-inner">
        <div class="cover-copy">
          <span class="eyebrow">PERSONAL COACHING · FITNESS</span>
          <h1>قوی‌تر شدن،<br><em>تصادفی نیست.</em></h1>
          <p class="cover-description">${esc(coachDescription)}</p>
          <p class="cover-subtitle">${esc(coachTitle)} · ${esc(coachName)}</p>
          <div class="cover-actions">
            <a class="btn btn-primary" href="/packages" data-link>مشاهده دوره‌ها</a>
            <a class="btn btn-glass" href="/about" data-link>آشنایی با مربی</a>
          </div>
        </div>
        <div class="cover-meta"><span>تمرین با هدف</span><span>برنامه متناسب با تو</span><span>پیگیری مسیر پیشرفت</span></div>
      </div>
    </section>`,
    about: `<section class="section-block about-section">
      <div class="container about-grid">
        <div class="about-visual"><div class="about-photo">${img(safeWebUrl(brand.heroImage) || stock.about, `تصویر ${coachName}`)}</div></div>
        <div class="about-copy">
          <span class="eyebrow">THE COACH</span>
          <h2>${esc(titleFor('about','تمرین باید برای زندگی تو ساخته شود.'))}</h2>
          <p class="about-role">${esc(coachTitle)}</p>
          <p>${esc(descriptionFor('about',coachDescription))}</p>
          <div class="about-signature"><span class="signature-mark">DT</span><span><strong>${esc(coachName)}</strong><small>مربی بدنسازی</small></span></div>
          <a class="text-link" href="/about" data-link>بیشتر درباره مربی</a>
        </div>
      </div>
    </section>`,
    services: `<section class="section-block practice-section">
      <div class="container">
        <div class="section-topline"><div><span class="eyebrow">AREAS OF PRACTICE</span><h2>${esc(titleFor('services','هر هدف، روش خودش را می‌خواهد.'))}</h2></div><p>${esc(descriptionFor('services','مسیرهای تمرینی را ببین و برای انتخاب برنامه مناسب با مربی گفت‌وگو کن.'))}</p></div>
        <div class="practice-layout">
          <div class="practice-visual"><div class="practice-photo">${img(stock.training,'تمرین قدرتی')}</div></div>
          <div class="practice-list"><div class="practice-cards">${serviceCards}</div><a class="text-link practice-more" href="/services" data-link>مشاهده همه زمینه‌های تمرین</a></div>
        </div>
      </div>
    </section>`,
    packages: `<section class="section-block course-section">
      <div class="container">
        <div class="section-topline course-heading"><div><span class="eyebrow">COACHING PLANS</span><h2>${esc(titleFor('packages','برای شروع، یک مسیر انتخاب کن.'))}</h2></div><p>${esc(descriptionFor('packages','هزینه و جزئیات هر دوره را ببین و برای خرید و شروع کار مستقیماً با مربی هماهنگ کن.'))}</p></div>
        ${packages.length ? `<div class="course-grid">${packages.map(packageCard).join('')}</div>` : `<div class="course-empty"><div><h3>در حال حاضر دوره‌ای برای ثبت‌نام باز نیست.</h3><p>دوره‌های تازه به‌محض آماده‌شدن در همین صفحه معرفی می‌شوند.</p></div><a class="btn btn-primary" href="${telegram || '/contact'}" ${telegram?'target="_blank" rel="noopener noreferrer"':'data-link'}>گفت‌وگو با مربی</a></div>`}
        ${packages.length ? `<div class="course-bottomline"><span>جزئیات و هزینهٔ هر دوره در همین صفحه قابل مشاهده است.</span><a href="/packages" data-link>همه دوره‌ها</a></div>` : ''}
      </div>
    </section>`,
    gallery: website.showGallery === false ? '' : `<section class="section-block gallery-section">
      <div class="container gallery-showcase">
        <div class="gallery-showcase-copy"><span class="eyebrow">INSIDE THE GYM</span><h2>${esc(titleFor('gallery','تمرین را از نزدیک ببین.'))}</h2><p>${esc(descriptionFor('gallery','لحظه‌هایی از تمرین، فضای ورزشی و مسیر پیشرفت.'))}</p><a class="btn btn-primary" href="/gallery" data-link>مشاهده گالری کامل</a></div>
        <div class="gallery-diamond-cluster" aria-label="تصاویر منتشرشده از فضای تمرین">${gallery.length ? gallery.map((item,index) => { const layout = gallery.length === 1 ? 'single' : gallery.length === 2 ? `pair${index+1}` : `d${index+1}`; return `<button type="button" class="gallery-diamond-item ${layout}" data-action="gallery-open" data-media-url="${esc(safeWebUrl(item.media_url))}" data-media-type="image" data-media-title="${esc(publicCopy(item.title,'تصویر تمرین'))}" data-media-description="${esc(publicCopy(item.description,''))}" aria-haspopup="dialog" aria-label="نمایش بزرگ تصویر: ${esc(publicCopy(item.title,'تصویر تمرین'))}">${img(safeWebUrl(item.media_url),item.title || 'تصویر تمرین')}<span class="gallery-caption"><strong>${esc(item.title || 'فضای تمرین')}</strong></span></button>`; }).join('') : `<div class="gallery-diamond-empty">هنوز تصویری منتشر نشده است.</div>`}</div>
      </div>
    </section>`,
    cta: `<section class="section-block final-section"><div class="container"><div class="final-panel"><div class="final-copy"><span class="eyebrow">YOUR NEXT STEP</span><h2>${esc(titleFor('cta','شروع مسیر، با یک گفت‌وگوی ساده.'))}</h2><p>${esc(descriptionFor('cta','دوره را انتخاب کن و برای پرداخت و هماهنگی، مستقیم با مربی گفت‌وگو کن.'))}</p></div><div class="final-action"><a class="btn btn-light" href="${telegram || '/contact'}" ${telegram?'target="_blank" rel="noopener noreferrer"':'data-link'}>پیام به مربی</a></div></div></div></section>`
  };
  return `${publicHeader('/')}<main id="top" class="studio-home">${order.map(key => content[key] || '').filter(Boolean).join('')}</main>${publicFooter()}`;
}

async function contentPage(pathname) {
  if (pathname === '/start') return contentPage('/packages');
  if (pathname.startsWith('/blog/')) {
    const slug = decodeURIComponent(pathname.split('/').pop());
    const post = await api(`/api/public/blog/${encodeURIComponent(slug)}`);
    return `${publicHeader('/blog')}<main id="top" class="public-page container"><a href="/blog" data-link class="text-link article-back">بازگشت به یادداشت‌ها</a><article class="article-page">${safeWebUrl(post.cover_url)?`<img src="${esc(safeWebUrl(post.cover_url))}" alt="${esc(publicCopy(post.title, 'تصویر یادداشت'))}" class="article-cover">`:''}<span class="eyebrow">${esc(publicCopy(post.category, 'یادداشت'))}</span><h1>${esc(publicCopy(post.title, 'یادداشت مربی'))}</h1><p class="muted">${dateText(post.published_at)}</p><div class="prose">${esc(publicCopy(post.content, 'متن این یادداشت به‌زودی منتشر می‌شود.')).replace(/\n/g,'<br>')}</div></article></main>${publicFooter()}`;
  }
  const titles = { '/about':['درباره مربی','رویکرد، تجربه و روش کار'], '/services':['مدل‌های همکاری','مسیری متناسب با هدف و شرایط تو'], '/packages':['مسیرهای همکاری','خدمات و تعرفه‌های به‌روز'], '/gallery':['گالری','تصاویر و ویدئوهای منتشرشده'], '/results':['پیشرفت','نمونه‌های تأییدشده و قابل انتشار'], '/testimonials':['بازخورد شاگردان','تجربه‌های منتشرشده با تأیید'], '/blog':['دفتر مربی','یادداشت‌های تمرین و تغذیه'], '/contact':['در ارتباط باشیم','برای هماهنگی و پاسخ به پرسش‌ها'], '/faq':['پرسش‌های متداول','پاسخ به پرسش‌های پرتکرار'] };
  let [title,subtitle] = titles[pathname] || ['صفحه',''];
  let content = '';
  if (pathname === '/services') content = servicesMarkup();
  else if (pathname === '/packages') content = packagesMarkup(50);
  else if (pathname === '/gallery' || pathname === '/results') content = galleryMarkup();
  else if (pathname === '/testimonials') content = testimonialMarkup();
  else if (pathname === '/blog') content = blogMarkup();
  else if (pathname === '/about') { const b=siteData.settings.brand||{}; const aboutImage=safeWebUrl(b.heroImage)||'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&w=1200&q=86'; content=`<div class="about-band"><div class="about-art-frame"><div class="about-art"><img src="${esc(aboutImage)}" alt="تمرین قدرتی" loading="lazy"></div></div><div class="about-story"><span class="eyebrow">ABOUT THE COACH</span><h2>${esc(b.coachName||'داوود طاهرپور')}</h2><p class="about-role"><strong>${esc(publicCopy(b.title, 'مربی بدنسازی و طراحی برنامه تمرینی'))}</strong></p><p>${esc(publicCopy(b.description, 'معرفی و رویکرد مربی به‌زودی منتشر می‌شود.'))}</p><a class="btn btn-primary" href="/packages" data-link>مشاهده دوره‌ها</a></div></div>`; }
  else if (pathname === '/contact') { const b=siteData.settings.brand||{}; const telegram=telegramProfileUrl(b.telegram); content=`<div class="contact-layout"><section class="contact-aside"><span class="eyebrow">CONTACT</span><h2>برای شروع،<br>مستقیم گفت‌وگو کنیم.</h2><p>برای انتخاب دوره، اطلاع از جزئیات و هماهنگی شروع تمرین با مربی در ارتباط باش.</p><div class="contact-links">${b.phone?`<a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>`:''}${b.email?`<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`:''}${safeWebUrl(b.instagram)?`<a href="${esc(safeWebUrl(b.instagram))}" target="_blank" rel="noopener noreferrer">اینستاگرام</a>`:''}${telegram?`<a href="${esc(telegram)}" target="_blank" rel="noopener noreferrer">تلگرام</a>`:''}${safeWebUrl(b.whatsapp)?`<a href="${esc(safeWebUrl(b.whatsapp))}" target="_blank" rel="noopener noreferrer">واتساپ</a>`:''}</div></section><section class="contact-form-surface"><form data-form="contact" class="form-grid contact-form"><div class="field"><label for="contact-name">نام</label><input id="contact-name" name="name" required maxlength="120" autocomplete="name"></div><div class="field"><label for="contact-email">ایمیل</label><input id="contact-email" name="email" type="email" maxlength="254" autocomplete="email"></div><div class="field"><label for="contact-phone">شماره تماس</label><input id="contact-phone" name="phone" maxlength="40" autocomplete="tel"></div><div class="field full"><label for="contact-message">پیام</label><textarea id="contact-message" name="message" required maxlength="3000" rows="5"></textarea></div><div class="field honeypot" aria-hidden="true"><label>وب‌سایت</label><input name="website" tabindex="-1" autocomplete="off"></div><div class="field full"><button class="btn btn-primary" type="submit">ارسال پیام</button><small class="form-note">برای پاسخ‌گویی، شماره تماس یا ایمیل را وارد کن.</small></div></form></section></div>`; }
  else if (pathname === '/faq') content = `<div class="faq-list"><details><summary>چطور همکاری را شروع کنم؟</summary><p>از بخش دوره‌ها برنامه مناسب را انتخاب کن و از طریق تلگرام برای خرید و هماهنگی به مربی پیام بده.</p></details><details><summary>برنامه‌ها کجا نمایش داده می‌شوند؟</summary><p>پس از فعال‌شدن حساب و تخصیص برنامه، از پنل شاگرد به تمرین و تغذیه دسترسی خواهی داشت.</p></details><details><summary>پرداخت چگونه انجام می‌شود؟</summary><p>روش پرداخت را مستقیماً با مربی در تلگرام هماهنگ می‌کنی؛ پس از تأیید پرداخت، ادامهٔ همکاری انجام می‌شود.</p></details></div>`;
  else {
    try {
      const page = await api(`/api/public/pages/${encodeURIComponent(pathname.replace(/^\//,''))}`);
      title = publicCopy(page.title, title);
      subtitle = publicCopy(page.meta_description, subtitle);
      const publicSections = (Array.isArray(page.sections) ? page.sections : []).map(section => {
        const heading = publicCopy(section.title || section.section_key, '');
        const rawBody = typeof section.content === 'string' ? section.content : (section.content?.text || section.content?.body || section.content?.paragraph || '');
        return { heading, body: publicCopy(rawBody, '') };
      }).filter(section => section.heading || section.body);
      content = publicSections.length ? `<div class="article-page"><h1>${esc(publicCopy(page.title, title))}</h1>${publicSections.map(section=>`<section class="plan-day">${section.heading?`<h3>${esc(section.heading)}</h3>`:''}<div class="prose">${esc(section.body).replace(/\n/g,'<br>')}</div></section>`).join('')}</div>` : `<div class="public-empty"><strong>محتوای این صفحه هنوز منتشر نشده است.</strong></div>`;
    } catch { content = `<div class="public-empty"><strong>این صفحه هنوز منتشر نشده است.</strong><p>محتوای تازه به‌زودی در دسترس قرار می‌گیرد.</p></div>`; }
  }
  return `${publicHeader(pathname)}<main id="top" class="public-page container"><header class="public-page-heading"><span class="eyebrow">FITCOACH / STUDIO</span><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></header><div class="public-page-content">${content}</div></main>${publicFooter()}`;
}

function authPage(isRegister) {
  return `${publicHeader('')}<main class="auth-wrap"><section class="auth-card"><span class="eyebrow">حساب کاربری FITCOACH</span><h1>${isRegister?'ساخت حساب شاگرد':'خوش برگشتی'}</h1><p class="muted">${isRegister?'برای مشاهده برنامه‌ها و پیگیری مسیر خود ثبت‌نام کن.':'برای ورود به پنل شخصی خود اطلاعات را وارد کن.'}</p><form id="auth-form" data-form="${isRegister?'register':'login'}" class="form-grid" style="margin-top:22px">${isRegister?`<div class="field full"><label>نام و نام خانوادگی</label><input name="full_name" required autocomplete="name"></div><div class="field full"><label>شماره تماس</label><input name="phone" autocomplete="tel"></div>`:''}<div class="field full"><label>ایمیل</label><input type="email" name="email" required autocomplete="email"></div><div class="field full"><label>رمز عبور</label><input type="password" name="password" required minlength="${isRegister?12:1}" maxlength="128" autocomplete="${isRegister?'new-password':'current-password'}"></div><div class="field full"><button class="btn btn-primary" type="submit" style="width:100%">${isRegister?'ایجاد حساب':'ورود به حساب'}</button></div></form><p class="muted" style="margin-bottom:0">${isRegister?'حساب داری؟':'هنوز حساب نداری؟'} <a href="${isRegister?'/login':'/register'}" data-link style="color:var(--primary)">${isRegister?'وارد شو':'ثبت‌نام شاگرد'}</a></p></section></main>${publicFooter()}`;
}

function panelSidebar(active, client = false) {
  const menu = client ? [
    ['overview','نمای کلی','◈','/client'],['workouts','برنامه تمرین','▥','/client/workouts'],['nutrition','برنامه تغذیه','♧','/client/nutrition'],['progress','اندازه‌ها','◉','/client/progress'],['checkins','گذرنامه پیشرفت','◷','/client/checkins'],['orders','سفارش‌ها','▣','/client/orders'],['payments','پرداخت‌ها','▣','/client/payments'],['appointments','نوبت‌ها','▦','/client/appointments'],['messages','پیام‌ها','✉','/client/messages'],['profile','پروفایل','♙','/client/profile']
  ] : adminNav.flatMap(group=>group.items.map(item=>[item[0],item[1],item[2],`/admin/${item[0]}`]));
  let html = `<aside class="sidebar" id="panel-sidebar"><a class="brand" href="/" data-link>${brandMark()}<span>${esc(siteData?.settings?.brand?.name||'FITCOACH')}</span></a>`;
  if (!client) {
    const allowedForAdmin = new Set(['overview','cms','pages','sections','services','packages','gallery','testimonials','blog','clients','checkins','swap-requests','workoutplans','workoutdays','exercises','nutritionplans','nutritiondays','meals','fooditems','orders','payments','subscriptions','appointments','messages','notifications','analytics','users','audit-logs','settings','roles']);
    const allowedForCoach = new Set(['clients','checkins','swap-requests','workoutplans','workoutdays','exercises','exerciseCategories','exerciseLibrary','nutritionplans','nutritiondays','meals','fooditems','foodCatalog','appointments','messages']);
    adminNav.forEach(group=>{ const visible = group.items.filter(item => currentUser?.role === 'owner' ? allowedForAdmin.has(item[0]) : currentUser?.role === 'coach' ? allowedForCoach.has(item[0]) : allowedForAdmin.has(item[0]) && !['settings','roles'].includes(item[0])); if (!visible.length) return; const expanded = visible.some(item=>item[0]===active); html += `<details class="side-group" ${expanded?'open':''}><summary class="side-label">${group.group}</summary><nav class="side-nav">${visible.map(([key,label,icon])=>`<a href="/admin/${key}" data-link class="side-link ${active===key?'active':''}"><span class="side-icon">${icon}</span>${label}</a>`).join('')}</nav></details>`; });
  } else {
    html += `<div class="side-label">پنل شاگرد</div><nav class="side-nav">${menu.map(([key,label,icon,url])=>`<a href="${url}" data-link class="side-link ${active===key?'active':''}"><span class="side-icon">${icon}</span>${label}</a>`).join('')}</nav>`;
  }
  html += `<hr><a class="side-link" href="/" data-link><span class="side-icon">⌂</span>مشاهده وب‌سایت</a><button class="side-link" data-action="logout" style="width:100%;background:transparent;border:0;text-align:right">خروج از حساب</button></aside>`;
  return html;
}
function panelFrame(active, content, client = false) {
  const roleTitle = client ? 'پنل شاگرد' : 'پنل مدیریت';
  return `<div class="panel-shell">${panelSidebar(active,client)}<button class="sidebar-backdrop" data-action="toggle-sidebar" aria-label="بستن منو"></button><main class="panel-main"><header class="panel-topbar"><div style="display:flex;align-items:center;gap:12px"><button class="btn btn-secondary btn-small mobile-side-toggle" data-action="toggle-sidebar">منو</button><strong class="topbar-title">${roleTitle}</strong></div><div style="display:flex;align-items:center;gap:12px"><span class="muted">${esc(currentUser?.full_name||currentUser?.email||'کاربر')}</span><span class="status success">${client?'شاگرد':currentUser?.role==='owner'?'مالک':currentUser?.role==='coach'?'مربی':'مدیر'}</span></div></header><div class="panel-content">${content}</div></main></div>`;
}
function pageTitle(title, subtitle = '', action = '') {
  return `<div class="page-title"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function dataTable(rows, columns, actions = '') {
  if (!rows.length) return `<div class="empty"><strong>هنوز رکوردی وجود ندارد</strong>برای شروع، اولین مورد را اضافه کنید.</div>`;
  return `<div class="table-wrap"><table><thead><tr>${columns.map(col=>`<th>${esc(col[1])}</th>`).join('')}${actions?'<th>عملیات</th>':''}</tr></thead><tbody>${rows.map(row=>`<tr>${columns.map(([key])=>`<td>${formatCell(key,row[key])}</td>`).join('')}${actions?`<td><div class="table-actions">${actions(row)}</div></td>`:''}</tr>`).join('')}</tbody></table></div>`;
}
function formatCell(key, value) {
  if (key === 'price' || key === 'amount') return `${faNumber(value)} تومان`;
  if (['is_active','is_public','is_approved','is_read'].includes(key)) return statusPill(value);
  if (key === 'status') return statusPill(value);
  if (key.endsWith('_at') || key === 'starts_at' || key === 'ends_at') return dateText(value);
  if (key === 'body' || key === 'description' || key === 'details') return esc(String(value||'').slice(0,100)) + (String(value||'').length>100?'…':'');
  if (Array.isArray(value)) return esc(value.join('، '));
  if (value && typeof value === 'object') return esc(JSON.stringify(value));
  return esc(value ?? '—');
}
function statCard(label, value, note = '') { return `<div class="stat-card"><span>${label}</span><strong>${value}</strong>${note?`<small>${note}</small>`:''}</div>`; }

async function renderAdmin(page) {
  if (!currentUser || !['owner','admin','coach'].includes(currentUser.role)) { navigate('/login'); return; }
  if (currentUser.role === 'coach' && ['overview','analytics','settings','users','roles','audit-logs','payments','orders','subscriptions'].includes(page)) page = 'workoutplans';
  activeAdminPage = page;
  const titles = {overview:['داشبورد مدیریتی','نمای کلی عملکرد واقعی سامانه'],cms:['مدیریت محتوا','کنترل محتوای اصلی وب‌سایت'],pages:['صفحات وب‌سایت','ایجاد و مدیریت صفحات'],sections:['بخش‌های صفحه','مدیریت سکشن‌های قابل استفاده مجدد'],services:['خدمات','مدیریت خدمات قابل ارائه'],packages:['پکیج‌ها و قیمت‌ها','تعریف تعرفه، مدت و جزئیات خدمات'],gallery:['گالری رسانه','مدیریت عکس و ویدئو'],testimonials:['نظرات شاگردان','بازبینی و انتشار بازخوردها'],blog:['مقالات','مدیریت محتوای آموزشی'],clients:['مدیریت شاگردان','پرونده و وضعیت شاگردان'],checkins:['گزارش‌های هفتگی','ثبت و استمرار تمرین شاگردان'],'swap-requests':['درخواست جایگزین حرکت','بررسی درخواست‌های شاگردان'],workoutplans:['برنامه‌های تمرین','ساخت برنامه و اختصاص به شاگرد'],workoutdays:['روزهای تمرین','ساختار روزهای هر برنامه'],exercises:['حرکات ورزشی','حرکات، ست، تکرار و دستور اجرا'],exerciseCategories:['دسته‌بندی حرکات','گروه‌بندی و مدیریت دسته‌های بانک حرکات'],exerciseLibrary:['بانک حرکات','حرکات آماده برای استفاده در برنامه‌ها'],foodCatalog:['بانک مواد غذایی','مواد غذایی و ارزش تغذیه‌ای قابل استفاده مجدد'],nutritionplans:['برنامه‌های تغذیه','ساخت و اختصاص برنامه غذایی'],nutritiondays:['روزهای تغذیه','روزهای برنامه غذایی'],meals:['وعده‌های غذایی','مدیریت وعده‌ها'],fooditems:['مواد غذایی','مقدار و ارزش تغذیه‌ای'],orders:['سفارش‌ها','پیگیری خرید خدمات'],payments:['پرداخت‌ها','بررسی رسیدها و تأیید پرداخت'],subscriptions:['اشتراک‌ها','وضعیت اشتراک و تاریخ انقضا'],appointments:['نوبت‌ها','مدیریت درخواست جلسات'],messages:['پیام‌ها','ارتباط با شاگردان'],notifications:['اعلان‌ها','اطلاع‌رسانی داخلی'],analytics:['گزارش‌ها','عملکرد و روند فروش'],users:['کاربران','حساب‌ها و نقش‌های سامانه'],roles:['مجوزها','کنترل دسترسی نقش‌ها'], 'audit-logs':['گزارش فعالیت‌ها','ردیابی تغییرات مهم سامانه'],settings:['تنظیمات سامانه','برند، وب‌سایت، پرداخت و صفحه اصلی'] };
  const [title,subtitle] = titles[page] || ['مدیریت',''];
  let content = '';
  try {
    if (page === 'overview' || page === 'analytics') content = await adminOverview();
    else if (page === 'settings') content = await adminSettings();
    else if (page === 'cms') content = `<div class="card-grid">${[['pages','صفحات','مدیریت صفحات مستقل و اطلاعات SEO'],['sections','بخش‌های صفحه','تعریف ترتیب و محتوای بخش‌ها'],['services','خدمات','ویرایش خدمات قابل ارائه'],['packages','پکیج‌ها','قیمت‌گذاری و امکانات'],['gallery','گالری','بارگذاری تصویر و ویدئو'],['blog','مقالات','انتشار و مدیریت مقاله']].map(([key,name,desc])=>`<a class="card" href="/admin/${key}" data-link><span class="eyebrow">مدیریت محتوا</span><h3>${name}</h3><p>${desc}</p><span class="muted">ورود به بخش</span></a>`).join('')}</div>`;
    else if (page === 'clients') content = await adminClients();
    else if (page === 'checkins') content = await adminCheckins();
    else if (page === 'swap-requests') content = await adminSwapRequests();
    else if (page === 'orders') content = await adminOrders();
    else if (page === 'payments') content = await adminPayments();
    else if (page === 'users') content = await adminUsers();
    else if (page === 'roles') content = await adminRoles();
    else if (page === 'audit-logs') content = await adminAudit();
    else if (page === 'messages') content = await adminMessages();
    else if (page === 'subscriptions') content = await adminSubscriptions();
    else if (resourceConfig[page]) content = await adminResource(page);
    else if (page === 'notifications') content = await adminNotifications();
    else content = `<div class="empty"><strong>این بخش آماده نشده است.</strong></div>`;
  } catch (error) { content = `<div class="empty"><strong>بارگذاری این بخش انجام نشد.</strong>${esc(error.message)}</div>`; }
  appRoot.innerHTML = panelFrame(page, `${pageTitle(title,subtitle,(['services','packages','pages','sections','gallery','testimonials','blog','workoutplans','workoutdays','exercises','nutritionplans','nutritiondays','meals','fooditems','appointments','notifications'].includes(page)?`<button class="btn btn-primary" data-action="new-record" data-resource="${page}">افزودن مورد</button>`:''))}${content}`);
}
async function adminOverview() {
  const data = await api('/api/admin/overview'); const s = data.stats; const tasks = data.tasks || {};
  const bars = data.revenue || []; const max = Math.max(1,...bars.map(x=>Number(x.amount)));
  const taskItems = [
    ['رسیدهای منتظر بررسی',s.pendingPayments||0,'/admin/payments'],
    ['درخواست جایگزین حرکت',tasks.pendingSwaps||0,'/admin/swap-requests'],
    ['شاگردان بدون گزارش هفتگی',tasks.missingWeeklyReports||0,'/admin/checkins']
  ];
  const hasTasks = taskItems.some(item=>Number(item[1])>0);
  const desk = `<section class="coach-desk panel-box"><div class="desk-heading"><div><span class="eyebrow">COACH’S DESK / TODAY</span><h2>میز کار امروز</h2><p class="muted">اولویت‌هایی که بهتر است پیش از پایان روز بررسی شوند.</p></div><span class="desk-date">${dateText(new Date().toISOString())}</span></div><div class="desk-queue">${taskItems.map(([label,count,url],index)=>`<a href="${url}" data-link class="desk-task"><span class="desk-task-index">${index+1}</span><span class="desk-task-label">${label}</span><strong class="${Number(count)>0?'has-pending':''}">${faNumber(count)}</strong></a>`).join('')}</div>${hasTasks?'':'<p class="desk-clear">فعلاً مورد معوقی ثبت نشده است؛ می‌توانی روی برنامه‌ریزی شاگردان تمرکز کنی.</p>'}${data.upcomingAppointments?.length?`<div class="desk-appointments"><span class="eyebrow">UP NEXT / نوبت‌های بعدی</span>${data.upcomingAppointments.map(item=>`<div class="desk-appointment"><span>${dateText(item.starts_at)}</span><strong>${esc(item.full_name||'شاگرد')}</strong><small>${esc(item.title)}</small></div>`).join('')}</div>`:''}</section>`;
  return `<div class="stats-grid">${statCard('کل شاگردان',faNumber(s.clients))}${statCard('شاگردان فعال',faNumber(s.activeClients))}${statCard('کل سفارش‌ها',faNumber(s.orders))}${statCard('سفارش‌های باز',faNumber(s.pendingOrders))}${statCard('درآمد امروز',`${faNumber(s.revenueToday)} <small>تومان</small>`)}${statCard('درآمد این ماه',`${faNumber(s.revenueMonth)} <small>تومان</small>`)}${statCard('درآمد سال',`${faNumber(s.revenueYear)} <small>تومان</small>`)}${statCard('رسیدهای در انتظار',faNumber(s.pendingPayments))}${statCard('نوبت‌های پیش‌رو',faNumber(s.upcomingAppointments))}${statCard('اشتراک رو به انقضا',faNumber(s.expiringSubscriptions))}</div>${desk}<div class="panel-grid"><section class="panel-box"><h3>روند درآمد ماهانه</h3>${bars.length?`<div class="chart-bars">${bars.map(item=>`<div class="chart-bar" style="height:${Math.max(4,Number(item.amount)/max*100)}%"><span>${esc(item.month)}</span></div>`).join('')}</div><div class="chart-caption">ارقام از پرداخت‌های تأییدشده محاسبه شده‌اند.</div>`:`<div class="empty">هنوز پرداخت تأییدشده‌ای برای گزارش وجود ندارد.</div>`}</section><section class="panel-box"><h3>پکیج‌های پرفروش</h3>${data.popularPackages?.length?`<div class="list-stack">${data.popularPackages.map(item=>`<div class="list-row"><div><strong>${esc(item.title)}</strong><small>تعداد سفارش ثبت‌شده</small></div><b>${faNumber(item.sales)}</b></div>`).join('')}</div>`:`<div class="empty">اطلاعات فروش پس از ثبت سفارش نمایش داده می‌شود.</div>`}</section><section class="panel-box"><h3>وضعیت سفارش‌ها</h3>${data.orderStatuses?.length?`<div class="list-stack">${data.orderStatuses.map(item=>`<div class="list-row"><strong>${statusText(item.status)}</strong><b>${faNumber(item.count)}</b></div>`).join('')}</div>`:`<div class="empty">سفارشی وجود ندارد.</div>`}</section><section class="panel-box"><h3>دسترسی سریع</h3><div class="list-stack"><a class="list-row" href="/admin/packages" data-link><strong>مدیریت پکیج‌ها</strong></a><a class="list-row" href="/admin/clients" data-link><strong>مشاهده شاگردان</strong></a><a class="list-row" href="/admin/payments" data-link><strong>بررسی پرداخت‌ها</strong></a><a class="list-row" href="/admin/settings" data-link><strong>تنظیمات برند و سایت</strong></a></div></section></div>`;
}
async function adminResource(resource) {
  const cfg = resourceConfig[resource]; const rows = await api(`/api/admin/${resource}`);
  return `<div class="toolbar"><input class="searchbox" placeholder="جستجو در این فهرست..." data-table-search><span class="muted">${faNumber(rows.length)} رکورد</span></div><div data-resource-table="${resource}">${dataTable(rows,cfg.columns,row=>`<button class="btn btn-secondary btn-small" data-action="edit-record" data-resource="${resource}" data-id="${esc(row.id)}">ویرایش</button><button class="btn btn-danger btn-small" data-action="delete-record" data-resource="${resource}" data-id="${esc(row.id)}">حذف</button>`)}</div>`;
}
async function adminClients() {
  cachedClients = await api('/api/admin/clients');
  return `<div class="toolbar"><input class="searchbox" placeholder="جستجوی نام، ایمیل یا تلفن..." data-client-search><span class="muted">${faNumber(cachedClients.length)} شاگرد</span></div><div data-client-table>${dataTable(cachedClients,[['full_name','نام'],['email','ایمیل'],['phone','تلفن'],['fitness_goal','هدف'],['subscription_status','اشتراک'],['created_at','عضویت']])}</div><div class="muted" style="margin-top:12px">ساخت حساب جدید از بخش «کاربران» و با دسترسی مالک انجام می‌شود. برای حفظ حریم خصوصی، فقط اطلاعات ضروری در فهرست عمومی نمایش داده شده‌اند.</div>`;
}

async function adminCheckins() {
  const rows = await api('/api/admin/checkins');
  return `<div class="toolbar"><span class="muted">گزارش‌های شاگردان</span><input class="searchbox" placeholder="جستجوی شاگرد یا یادداشت..." data-table-search></div>${dataTable(rows,[['full_name','شاگرد'],['scheduled_date','تاریخ'],['completed','وضعیت تمرین'],['effort_score','تلاش'],['energy_score','انرژی'],['note','یادداشت']])}`;
}
async function adminSwapRequests() {
  const rows = await api('/api/admin/swap-requests');
  if (!rows.length) return `<div class="editorial-empty"><strong>درخواستی برای جایگزینی حرکت وجود ندارد.</strong><p>درخواست‌های ثبت‌شده توسط شاگردان در این بخش ظاهر می‌شوند.</p></div>`;
  return `<div class="intake-admin-list">${rows.map(row=>`<article class="panel-box"><div class="intake-admin-head"><div><span class="eyebrow">${dateText(row.created_at)}</span><h3>${esc(row.exercise_name)}</h3><p class="muted">${esc(row.full_name||row.email)}</p></div>${statusPill(row.status)}</div><p>${esc(row.reason||'دلیل خاصی ثبت نشده است')}</p>${row.requested_alternative?`<p class="muted">جایگزین پیشنهادی شاگرد: ${esc(row.requested_alternative)}</p>`:''}<form class="form-grid" data-form="swap-response" data-id="${esc(row.id)}"><div class="field"><label>وضعیت</label><select name="status"><option value="resolved">پاسخ داده شد</option><option value="pending" ${row.status==='pending'?'selected':''}>در انتظار</option><option value="rejected">رد درخواست</option></select></div><div class="field full"><label>پاسخ مربی</label><textarea name="coach_response">${esc(row.coach_response||'')}</textarea></div><div class="field full"><button class="btn btn-primary">ثبت پاسخ</button></div></form></article>`).join('')}</div>`;
}

async function adminOrders() {
  const rows = await api('/api/admin/orders');
  return dataTable(rows,[['order_number','شماره'],['full_name','شاگرد'],['email','ایمیل'],['package_title','پکیج'],['amount','مبلغ'],['status','وضعیت'],['created_at','تاریخ']]);
}
async function adminPayments() {
  const rows = await api('/api/admin/payments');
  return dataTable(rows,[['full_name','شاگرد'],['order_number','سفارش'],['amount','مبلغ'],['method','روش'],['transaction_reference','کد پیگیری'],['status','وضعیت'],['created_at','تاریخ']],row=>`${safeWebUrl(row.receipt_url)?`<a class="btn btn-secondary btn-small" href="${esc(safeWebUrl(row.receipt_url))}" target="_blank" rel="noopener noreferrer">رسید</a>`:''}${row.status==='submitted'?`<button class="btn btn-primary btn-small" data-action="verify-payment" data-id="${esc(row.id)}">تأیید</button><button class="btn btn-danger btn-small" data-action="reject-payment" data-id="${esc(row.id)}">رد</button>`:''}`);
}
async function adminUsers() {
  const rows = await api('/api/admin/users');
  const ownerCanCreate = currentUser.role === 'owner';
  return `<div class="toolbar">${ownerCanCreate?'<button class="btn btn-primary" data-action="new-user">ساخت کاربر</button>':''}<span class="muted">اطلاعات هویتی، راه تماس، نقش و وضعیت حساب‌ها از این بخش قابل مدیریت‌اند.</span></div>${dataTable(rows,[['full_name','نام'],['email','ایمیل'],['phone','تلفن'],['role','نقش'],['is_active','وضعیت'],['created_at','تاریخ عضویت']],row=>ownerCanCreate&&row.id!==currentUser.id?`<button class="btn btn-secondary btn-small" data-action="user-edit" data-id="${esc(row.id)}" data-full-name="${esc(row.full_name||'')}" data-email="${esc(row.email||'')}" data-phone="${esc(row.phone||'')}" data-role="${esc(row.role)}" data-active="${row.is_active}">ویرایش حساب</button>`:'')}`;
}
async function adminRoles() {
  if (currentUser.role !== 'owner') return `<div class="empty"><strong>دسترسی محدود است</strong>مدیریت مجوزها فقط در اختیار مالک سامانه است.</div>`;
  const rows = await api('/api/admin/roles');
  return `<div class="list-stack">${rows.map(role=>`<article class="panel-box"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><h3>${esc(role.label)}</h3><small class="muted">${esc(role.role_key)}</small></div>${role.role_key==='owner'?'<span class="tag">غیرقابل تغییر</span>':`<button class="btn btn-secondary btn-small" data-action="edit-role" data-role="${esc(role.role_key)}">ویرایش مجوزها</button>`}</div><pre style="white-space:pre-wrap;overflow-wrap:anywhere;color:#aabbb6;direction:ltr;text-align:left;font-size:.78rem">${esc(JSON.stringify(role.permissions,null,2))}</pre></article>`).join('')}</div>`;
}
async function adminAudit() {
  const rows = await api('/api/admin/audit-logs');
  return dataTable(rows,[['full_name','کاربر'],['email','ایمیل'],['action','رویداد'],['target_type','نوع'],['target_id','شناسه'],['created_at','زمان']]);
}
async function adminMessages() {
  const isCoach = currentUser.role === 'coach';
  const [rows,clients,contacts] = await Promise.all([api('/api/admin/messages'),api('/api/admin/clients'),isCoach?Promise.resolve([]):api('/api/admin/contact-requests')]);
  const options = clients.map(c=>`<option value="${esc(c.id)}">${esc(c.full_name||c.email)} — ${esc(c.email)}</option>`).join('');
  const contactRows = contacts.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.email||'—')}</td><td>${esc(item.phone||'—')}</td><td>${esc(item.message)}</td><td>${statusPill(item.status)}</td><td><select data-contact-status="${esc(item.id)}"><option value="new" ${item.status==='new'?'selected':''}>جدید</option><option value="in_progress" ${item.status==='in_progress'?'selected':''}>در حال پیگیری</option><option value="closed" ${item.status==='closed'?'selected':''}>بسته‌شده</option></select><button class="btn btn-secondary btn-small" data-action="save-contact-status" data-id="${esc(item.id)}">ذخیره</button></td></tr>`).join('');
  const contactPanel = isCoach ? '' : `<section class="panel-box" style="margin-bottom:18px"><h3>درخواست‌های تماس سایت</h3>${contacts.length?`<div class="table-wrap"><table><thead><tr><th>نام</th><th>ایمیل</th><th>تلفن</th><th>پیام</th><th>وضعیت</th><th>پیگیری</th></tr></thead><tbody>${contactRows}</tbody></table></div>`:'<div class="empty">درخواست تماسی ثبت نشده است.</div>'}</section>`;
  return `${contactPanel}<div class="panel-box" style="margin-bottom:18px"><h3>ارسال پیام به شاگرد</h3><form id="admin-message-form" data-form="admin-message" class="form-grid"><div class="field full"><label>گیرنده</label><select name="recipient_id" required>${options}</select></div><div class="field full"><label>موضوع</label><input name="subject"></div><div class="field full"><label>متن پیام</label><textarea name="body" required></textarea></div><div class="field full"><button class="btn btn-primary">ارسال پیام</button></div></form></div>${dataTable(rows,[['sender_name','فرستنده'],['recipient_name','گیرنده'],['subject','موضوع'],['body','متن'],['created_at','تاریخ']])}`;
}
async function adminSubscriptions() {
  const rows = await api('/api/admin/subscriptions');
  return dataTable(rows,[['full_name','شاگرد'],['email','ایمیل'],['package_title','پکیج'],['starts_at','شروع'],['ends_at','پایان'],['status','وضعیت'],['remaining_sessions','جلسات باقی‌مانده']],row=>`<button class="btn btn-secondary btn-small" data-action="subscription-edit" data-id="${esc(row.id)}" data-status="${esc(row.status)}" data-end="${esc(row.ends_at||'')}" data-sessions="${esc(row.remaining_sessions)}">مدیریت اشتراک</button>`);
}

async function adminNotifications() {
  const rows = await api('/api/admin/notifications');
  return dataTable(rows,[['title','عنوان'],['body','متن'],['notification_type','نوع'],['is_read','خوانده شده'],['created_at','تاریخ']]);
}
async function adminSettings() {
  if (currentUser.role !== 'owner') return `<div class="empty"><strong>تنظیمات کلان فقط در اختیار مالک است.</strong></div>`;
  const rows = await api('/api/admin/settings');
  const settings = Object.fromEntries(rows.map(row=>[row.setting_key,row.value]));
  const data = settings[currentSettingsTab] ?? {};
  const labels = {brand:'هویت برند',appearance:'ترکیب رنگ',website:'وب‌سایت',payment:'پرداخت',home_sections:'صفحه اصلی'};
  let fields = '';
  if (currentSettingsTab === 'brand') {
    const textFields = [['name','نام برند'],['coachName','نام مربی'],['title','عنوان حرفه‌ای'],['tagline','شعار اصلی'],['description','معرفی کوتاه'],['phone','شماره تماس'],['email','ایمیل'],['instagram','لینک اینستاگرام'],['telegram','لینک تلگرام'],['whatsapp','لینک واتساپ']];
    fields = textFields.map(([key,label])=>`<div class="field ${['description','tagline'].includes(key)?'full':''}"><label>${label}</label>${['description','tagline'].includes(key)?`<textarea name="${key}">${esc(data[key]||'')}</textarea>`:`<input name="${key}" value="${esc(data[key]||'')}">`}</div>`).join('');
    fields += '<div class="field full hint">نام کاربری تلگرام را با یا بدون @ وارد کن؛ برای نمونه @coachname یا https://t.me/coachname.</div>';
    fields += [['logo','لوگو'],['heroImage','تصویر اصلی صفحه'],['favicon','آیکون مرورگر (Favicon)']].map(([key,label])=>`<div class="field"><label>${label}</label><input type="file" name="${key}__file" accept="image/*"><input type="hidden" name="${key}" value="${esc(data[key]||'')}"><span class="hint">${data[key]?`فایل فعلی: ${esc(data[key])}`:'برای نمایش تصویر بارگذاری کنید.'}</span></div>`).join('');
  } else if (currentSettingsTab === 'appearance') {
    const selected = data.preset || 'ninjutsu';
    fields = `<div class="field full"><p class="hint">یکی از ترکیب‌های آماده را انتخاب کن. رنگ اصلی، مکمل، پس‌زمینه و کارت‌ها با هم تغییر می‌کنند. انتخاب جدید پس از ذخیره روی سایت و پنل‌ها اعمال می‌شود.</p><div class="palette-grid">${Object.entries(themePresets).map(([key,theme])=>`<label class="palette-option"><input type="radio" name="preset" value="${key}" ${selected===key?'checked':''}><span class="palette-swatch"><span class="palette-colors"><i style="background:${theme.bg}"></i><i style="background:${theme.surface}"></i><i style="background:${theme.primary}"></i><i style="background:${theme.accent}"></i></span><strong>${theme.label}</strong><small>${key==='ninjutsu'?'مشکی و قرمز؛ مطابق هویت بصری سایت':key==='paper'?'گرم، تحریریه‌ای و اصیل':key==='black'?'رسمی و لوکس':key==='red'?'انرژی و قدرت':key==='blue'?'آرام و مدرن':key==='green'?'طبیعی و ورزشی':key==='purple'?'خاص و متفاوت':'گرم و پرتحرک'}</small></span></label>`).join('')}</div></div>`;
  } else if (currentSettingsTab === 'website') {
    fields = [['registrationEnabled','ثبت‌نام شاگردان فعال باشد'],['maintenanceMode','حالت تعمیر و نگهداری'],['showBlog','نمایش مقالات'],['showGallery','نمایش گالری'],['showTestimonials','نمایش نظرات']].map(([key,label])=>`<div class=\"field\"><label style=\"display:flex;align-items:center;gap:10px\"><input type=\"checkbox\" name=\"${key}\" ${data[key]?'checked':''}> ${label}</label></div>`).join('')
      + `<div class=\"field full\"><label>عنوان SEO سایت</label><input name=\"seoTitle\" value=\"${esc(data.seoTitle||'')}\" placeholder=\"عنوانی که در تب مرورگر و نتایج جستجو دیده می‌شود\"></div>`
      + `<div class=\"field full\"><label>توضیحات SEO</label><textarea name=\"seoDescription\" placeholder=\"توضیح کوتاه و واقعی درباره خدمات مربی\">${esc(data.seoDescription||'')}</textarea></div>`
      + `<div class=\"field full\"><label>تصویر اشتراک‌گذاری (Open Graph)</label><input type=\"file\" name=\"ogImage__file\" accept=\"image/*\"><input type=\"hidden\" name=\"ogImage\" value=\"${esc(data.ogImage||'')}\"><span class=\"hint\">${data.ogImage?`تصویر فعلی: ${esc(data.ogImage)}`:'تصویر مخصوص اشتراک لینک در شبکه‌های اجتماعی.'}</span></div>`
      + `<div class=\"field full\"><label>متن کپی‌رایت فوتر</label><input name=\"footerText\" value=\"${esc(data.footerText||'')}\"></div>`
      + `<div class=\"field full\"><label>منوی سایت (JSON Array)</label><textarea name=\"navigation\" data-json-field rows=\"10\" dir=\"ltr\" style=\"text-align:left;font-family:monospace\">${esc(JSON.stringify(data.navigation||[{href:'/',label:'خانه',enabled:true},{href:'/about',label:'درباره مربی',enabled:true},{href:'/services',label:'خدمات',enabled:true},{href:'/packages',label:'تعرفه‌ها',enabled:true},{href:'/gallery',label:'گالری',enabled:true},{href:'/blog',label:'مقالات',enabled:true},{href:'/contact',label:'تماس',enabled:true}],null,2))}</textarea><span class=\"hint\">هر گزینه شامل href، label و enabled است؛ مسیرها باید داخلی و با / شروع شوند.</span></div>`;
  } else if (currentSettingsTab === 'payment') {
    fields = `<div class="field"><label style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="manualEnabled" ${data.manualEnabled!==false?'checked':''}> پرداخت دستی فعال باشد</label></div><div class="field"><label style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="onlineEnabled" ${data.onlineEnabled?'checked':''}> نمایش وضعیت درگاه آنلاین</label></div>` + [['bankName','نام بانک'],['cardNumber','شماره کارت / حساب'],['accountHolder','نام صاحب حساب'],['provider','نام درگاه (اطلاعاتی)']].map(([key,label])=>`<div class="field"><label>${label}</label><input name="${key}" value="${esc(data[key]||'')}"></div>`).join('') + `<div class="field full"><label>راهنمای پرداخت</label><textarea name="instructions">${esc(data.instructions||'')}</textarea></div><div class="field full"><div class="empty">درگاه آنلاین در این نسخه به‌صورت عملیاتی متصل نشده است. فعال‌کردن این گزینه به‌تنهایی پرداخت را انجام نمی‌دهد؛ تا زمان پیاده‌سازی و اعتبارسنجی callback درگاه واقعی، رسید دستی و تأیید مدیر مسیر معتبر پرداخت است.</div></div>`;
  } else {
    const defaults = [
      ['hero','نمای اصلی','معرفی مربی و دعوت به مشاهده دوره‌ها.'],
      ['services','خدمات','حوزه‌های تمرینی و مدل‌های همکاری.'],
      ['packages','دوره‌ها و قیمت‌ها','تعرفه و جزئیات هر دوره به‌صورت شفاف.'],
      ['gallery','گالری','تصاویر مربی و فضای تمرین.'],
      ['about','درباره مربی','اطلاعات معرفی از بخش هویت برند دریافت می‌شود.'],
      ['cta','ارتباط با مربی','برای خرید و هماهنگی مستقیم پیام بده.']
    ];
    const allowedKeys = new Set(defaults.map(([key])=>key));
    const list = Array.isArray(data) && data.length ? data.filter(item=>allowedKeys.has(item.key)).map(item=>item.key==='cta' && /ارزیابی/.test(item.description||'') ? {...item,description:'برای خرید و هماهنگی، مستقیماً با مربی پیام بده.'} : item) : defaults.map(([key,title,description],index)=>({key,title,description,enabled:true,order:index+1}));
    const byKey = new Map(defaults.map(([key,title,description],index)=>[key,{key,title,description,enabled:true,order:index+1}]));
    list.forEach(item=>byKey.set(item.key,{...byKey.get(item.key),...item}));
    const normalized = [...byKey.values()].sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0));
    fields = `<div class="field full"><p class="hint">نمایش هر بخش را روشن یا خاموش کن، عنوان و توضیحش را تغییر بده و با عدد ترتیب، جای آن را در صفحه مشخص کن. بخش‌های خاموش دوباره به انتهای صفحه اضافه نمی‌شوند.</p></div><div class="field full home-section-manager">${normalized.map((item,index)=>`<article class="home-section-item" data-home-section="${esc(item.key)}"><div class="home-section-top"><span class="eyebrow">${index+1} / ${esc(item.key)}</span><label class="inline-check"><input type="checkbox" data-section-enabled ${item.enabled!==false?'checked':''}> نمایش بخش</label></div><div class="form-grid"><div class="field"><label>عنوان نمایشی</label><input data-section-title value="${esc(item.title||'')}"></div><div class="field"><label>ترتیب نمایش</label><input data-section-order type="number" min="1" value="${esc(item.order||index+1)}"></div><div class="field full"><label>توضیح کوتاه</label><textarea data-section-description rows="2" placeholder="اختیاری؛ متن پیش‌فرض حفظ می‌شود">${esc(item.description||'')}</textarea></div></div></article>`).join('')}</div>`;
  }
  return `<div class="settings-tabs">${Object.keys(labels).map(key=>`<button class="settings-tab ${currentSettingsTab===key?'active':''}" data-action="settings-tab" data-tab="${key}">${labels[key]}</button>`).join('')}</div><div class="panel-box"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:14px"><h3>${labels[currentSettingsTab]}</h3><span class="tag">قابل ویرایش</span></div><form data-form="settings" id="settings-form"><div class="form-grid">${fields}</div><div class="form-actions"><button class="btn btn-primary">ذخیره تنظیمات</button><button type="button" class="btn btn-secondary" data-action="reset-settings">بازخوانی</button></div></form></div>`;
}

async function renderClient(page) {
  if (!currentUser) { navigate('/login'); return; }
  if (currentUser.role !== 'client') { navigate('/admin'); return; }
  const map = {'':'overview',overview:'overview',workouts:'workouts',nutrition:'nutrition',progress:'progress',checkins:'checkins',orders:'orders',payments:'payments',appointments:'appointments',messages:'messages',profile:'profile'};
  const active = map[page] || 'overview'; activeClientPage = active;
  let content = '';
  try {
    if (active === 'overview') content = await clientOverview();
    else if (active === 'workouts') content = await clientWorkouts();
    else if (active === 'nutrition') content = await clientNutrition();
    else if (active === 'progress') content = await clientProgress();
    else if (active === 'checkins') content = await clientCheckins();
    else if (active === 'orders') content = await clientOrders();
    else if (active === 'payments') content = await clientPayments();
    else if (active === 'appointments') content = await clientAppointments();
    else if (active === 'messages') content = await clientMessages();
    else if (active === 'profile') content = await clientProfile();
  } catch (error) { content = `<div class="empty"><strong>بارگذاری اطلاعات انجام نشد.</strong>${esc(error.message)}</div>`; }
  const titles = {overview:['داشبورد من','نمای کلی برنامه‌ها و مسیر پیشرفت'],workouts:['برنامه تمرین','برنامه‌های اختصاصی و حرکات روزانه'],nutrition:['برنامه تغذیه','وعده‌ها و جزئیات تغذیه'],progress:['ثبت پیشرفت','اندازه‌ها و تاریخچه تغییرات'],checkins:['گذرنامه پیشرفت','گزارش تمرین و مرور هفته'],orders:['سفارش‌ها','خدمات خریداری‌شده و وضعیت سفارش'],payments:['پرداخت‌ها','سوابق پرداخت و رسیدها'],appointments:['نوبت‌ها','درخواست و پیگیری جلسه'],messages:['پیام‌ها','ارتباط مستقیم با مربی'],profile:['پروفایل من','اطلاعات حساب و هدف تمرینی']};
  appRoot.innerHTML = panelFrame(active, `${pageTitle(...titles[active])}${content}`, true);
}
async function clientOverview() {
  const [data, weekly] = await Promise.all([api('/api/client/overview'),api('/api/client/weekly-review')]);
  const subscription = data.subscriptions?.[0];
  const completion = Number(weekly.entries||0) ? Math.round((Number(weekly.completed||0)/Number(weekly.entries))*100) : 0;
  return `<div class="client-welcome"><div><span class="eyebrow">YOUR PROGRESS PASSPORT</span><h2>${esc(currentUser?.full_name||'خوش آمدی')}</h2><p>به‌جای مقایسه با دیگران، روند خودت را دنبال کن.</p></div><a class="btn btn-primary" href="/client/checkins" data-link>ثبت گزارش تمرین</a></div>
  <div class="stats-grid">${statCard('وضعیت اشتراک',subscription?statusText(subscription.status):'بدون اشتراک')}${statCard('جلسات باقی‌مانده',subscription?faNumber(subscription.remaining_sessions):'—')}${statCard('درصد تکمیل گزارش هفته',`${faNumber(completion)}٪`)}${statCard('پیام‌های خوانده‌نشده',faNumber(data.unreadMessages))}</div>
  <section class="panel-box passport-week"><div class="passport-head"><div><span class="eyebrow">WEEKLY REVIEW</span><h3>مرور این هفته</h3></div><a class="text-link" href="/client/checkins" data-link>مشاهده جزئیات</a></div><div class="week-track">${(weekly.recent||[]).slice(0,7).reverse().map(row=>`<div class="week-cell ${row.completed?'done':''}"><small>${dateText(row.scheduled_date)}</small><strong>${row.completed?'انجام شد':'ثبت شد'}</strong></div>`).join('') || '<div class="editorial-empty" style="grid-column:1/-1">هنوز گزارشی برای این هفته ثبت نشده است.</div>'}</div><div class="checkin-metrics"><div class="checkin-metric"><strong>${weekly.average_effort==null?'—':faNumber(weekly.average_effort)}/10</strong><small>میانگین تلاش</small></div><div class="checkin-metric"><strong>${weekly.average_energy==null?'—':faNumber(weekly.average_energy)}/5</strong><small>میانگین انرژی</small></div><div class="checkin-metric"><strong>${faNumber(weekly.completed||0)} / ${faNumber(weekly.entries||0)}</strong><small>تمرین تکمیل‌شده</small></div></div></section>
  <div class="panel-grid"><section class="panel-box"><h3>برنامه‌های فعال</h3>${data.workouts.length||data.nutrition.length?`<div class="list-stack">${data.workouts.map(x=>`<a class="list-row" href="/client/workouts" data-link><div><strong>${esc(x.title)}</strong><small>برنامه تمرینی</small></div></a>`).join('')}${data.nutrition.map(x=>`<a class="list-row" href="/client/nutrition" data-link><div><strong>${esc(x.title)}</strong><small>برنامه تغذیه</small></div></a>`).join('')}</div>`:`<div class="empty">پس از تخصیص برنامه، اینجا مسیر تمرینت را می‌بینی.</div>`}</section><section class="panel-box"><h3>نوبت‌های پیش‌رو</h3>${data.appointments.length?`<div class="list-stack">${data.appointments.map(x=>`<div class="list-row"><div><strong>${esc(x.title)}</strong><small>${dateText(x.starts_at)}</small></div>${statusPill(x.status)}</div>`).join('')}</div>`:`<div class="empty">نوبتی ثبت نشده است.</div>`}</section><section class="panel-box"><h3>سفارش‌های اخیر</h3>${data.orders.length?dataTable(data.orders.slice(0,4),[['order_number','شماره'],['amount','مبلغ'],['status','وضعیت']]):'<div class="empty">هنوز سفارشی ندارید.</div>'}</section><section class="panel-box"><h3>آخرین اندازه‌ها</h3>${data.progress.length?`<div class="list-stack">${data.progress.slice(0,4).map(x=>`<div class="list-row"><div><strong>${x.weight?`${faNumber(x.weight)} کیلوگرم`:'ثبت اندازه'}</strong><small>${dateText(x.recorded_at)}</small></div><a href="/client/progress" data-link>جزئیات</a></div>`).join('')}</div>`:'<div class="empty">هنوز اطلاعات پیشرفتی ثبت نکرده‌ای.</div>'}</section></div>`;
}

async function clientWorkouts() {
  const plans = await api('/api/client/workouts');
  if (!plans.length) return `<div class="empty"><strong>برنامه تمرینی ندارید</strong>پس از تخصیص برنامه توسط مربی، جزئیات آن در این بخش نمایش داده می‌شود.</div>`;
  return plans.map(plan=>`<section class="panel-box" style="margin-bottom:18px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h3>${esc(plan.title)}</h3><p class="muted">${esc(plan.description)}</p></div>${statusPill(plan.status)}</div>${safeWebUrl(plan.attachment_url)?`<a class="btn btn-secondary btn-small" href="${esc(safeWebUrl(plan.attachment_url))}" target="_blank" rel="noopener noreferrer">دریافت فایل PDF</a>`:''}${plan.days.map(day=>`<div class="plan-day"><strong>${esc(day.title)}</strong><p class="muted">${esc(day.notes)}</p>${day.exercises.map(ex=>`<div class="exercise-row"><div><strong>${esc(ex.name)}</strong><div class="muted">${esc(ex.description)} ${ex.instructions?`· ${esc(ex.instructions)}`:''}</div>${ex.video_url?`<a href="${esc(safeWebUrl(ex.video_url))}" target="_blank" rel="noreferrer" class="eyebrow">مشاهده ویدئو</a>`:''}<button type="button" class="text-link swap-link" data-action="request-swap" data-exercise="${esc(ex.id)}" data-name="${esc(ex.name)}">درخواست جایگزین حرکت</button></div><div class="tag">${faNumber(ex.sets)} ست · ${esc(ex.repetitions)} تکرار · ${faNumber(ex.rest_seconds)} ثانیه استراحت</div></div>`).join('')||'<p class="muted">حرکتی برای این روز ثبت نشده است.</p>'}</div>`).join('')}</section>`).join('');
}
async function clientNutrition() {
  const plans = await api('/api/client/nutrition');
  if (!plans.length) return `<div class="empty"><strong>برنامه تغذیه ندارید</strong>برنامه غذایی پس از تخصیص مربی در این صفحه قرار می‌گیرد.</div>`;
  return plans.map(plan=>`<section class="panel-box" style="margin-bottom:18px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h3>${esc(plan.title)}</h3><p class="muted">${esc(plan.description)}</p></div>${statusPill(plan.status)}</div>${safeWebUrl(plan.attachment_url)?`<a class="btn btn-secondary btn-small" href="${esc(safeWebUrl(plan.attachment_url))}" target="_blank" rel="noopener noreferrer">دریافت فایل PDF</a>`:''}${plan.days.map(day=>`<div class="plan-day"><strong>${esc(day.title)}</strong>${day.meals.map(meal=>`<div style="padding:12px 0;border-top:1px solid var(--line)"><strong>${esc(meal.title)}</strong><span class="muted"> · ${esc(meal.meal_time)}</span><p class="muted">${esc(meal.notes)}</p>${meal.foods.map(food=>`<div class="list-row" style="margin-top:7px"><div><strong>${esc(food.name)}</strong><small>${esc(food.quantity)} ${esc(food.unit)} ${food.substitutions?` · جایگزین: ${esc(food.substitutions)}`:''}</small></div><span class="muted">${food.calories?`${faNumber(food.calories)} kcal`:''}</span></div>`).join('')}</div>`).join('')}</div>`).join('')}</section>`).join('');
}
function progressWeightChart(rows) {
  const points = [...rows].filter(row=>row.weight!==null && row.weight!==undefined && Number.isFinite(Number(row.weight))).reverse();
  if (points.length < 2) return `<div class="empty">برای نمایش نمودار وزن، دست‌کم دو ثبت وزن لازم است.</div>`;
  const values = points.map(row=>Number(row.weight));
  const min = Math.min(...values); const max = Math.max(...values); const span = max-min || 1;
  const coords = values.map((value,index)=>`${30+(index/(values.length-1))*540},${125-((value-min)/span)*90}`).join(' ');
  return `<div class="weight-chart"><svg viewBox="0 0 600 160" role="img" aria-label="نمودار تغییرات وزن"><line x1="30" y1="125" x2="570" y2="125" stroke="var(--line)" stroke-width="1"/><polyline points="${coords}" fill="none" stroke="var(--primary)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${values.map((value,index)=>`<circle cx="${30+(index/(values.length-1))*540}" cy="${125-((value-min)/span)*90}" r="5" fill="var(--accent)"/>`).join('')}</svg><div class="chart-caption">کمترین وزن: ${faNumber(min)} · بیشترین وزن: ${faNumber(max)} · آخرین ثبت: ${faNumber(values[values.length-1])} کیلوگرم</div></div>`;
}
async function clientProgress() {
  const data = await api('/api/client/overview'); const rows = data.progress || [];
  return `<section class="panel-box" style="margin-bottom:18px"><h3>روند تغییرات وزن</h3>${progressWeightChart(rows)}</section><section class="panel-box" style="margin-bottom:18px"><h3>ثبت اندازه و وضعیت جدید</h3><form data-form="progress" class="form-grid"><div class="field"><label>وزن (کیلوگرم)</label><input name="weight" type="number" step="0.1" min="0"></div><div class="field"><label>قد (سانتی‌متر)</label><input name="height" type="number" step="0.1" min="0"></div><div class="field"><label>دور کمر (سانتی‌متر)</label><input name="waist" type="number" step="0.1" min="0"></div><div class="field"><label>دور سینه</label><input name="chest" type="number" step="0.1" min="0"></div><div class="field"><label>دور باسن</label><input name="hips" type="number" step="0.1" min="0"></div><div class="field"><label>دور بازو</label><input name="arm" type="number" step="0.1" min="0"></div><div class="field"><label>دور ران</label><input name="thigh" type="number" step="0.1" min="0"></div><div class="field"><label>تصویر پیشرفت</label><input name="photo" type="file" accept="image/*"></div><div class="field full"><label>یادداشت</label><textarea name="notes" placeholder="حس و وضعیت خودت را بنویس..."></textarea></div><div class="field full"><button class="btn btn-primary">ثبت اطلاعات</button></div></form></section><section class="panel-box"><h3>تاریخچه پیشرفت</h3>${rows.length?dataTable(rows,[['recorded_at','تاریخ'],['weight','وزن'],['height','قد'],['waist','کمر'],['chest','سینه'],['hips','باسن'],['notes','یادداشت']]):'<div class="empty">هنوز رکوردی ثبت نشده است.</div>'}</section>`;
}
async function clientCheckins() {
  const [rows,weekly] = await Promise.all([api('/api/client/checkins'),api('/api/client/weekly-review')]);
  const today = new Date().toISOString().slice(0,10);
  return `<div class="checkin-card" style="margin-bottom:18px"><div><span class="eyebrow">WEEKLY REVIEW</span><h3>گزارش امروزت را ثبت کن</h3><p class="muted">این گزارش به مربی کمک می‌کند برنامه را براساس اجرای واقعی بازبینی کند.</p></div><div class="checkin-metrics"><div class="checkin-metric"><strong>${faNumber(weekly.completed||0)}</strong><small>تمرین کامل‌شده</small></div><div class="checkin-metric"><strong>${faNumber(weekly.entries||0)}</strong><small>گزارش این هفته</small></div></div></div>
  <section class="panel-box" style="margin-bottom:18px"><form data-form="checkin" class="form-grid"><div class="field"><label>تاریخ تمرین</label><input name="scheduled_date" type="date" value="${today}" required></div><div class="field"><label>تمرین انجام شد؟</label><select name="completed"><option value="true">بله، کامل انجام شد</option><option value="false">انجام نشد / ناقص ماند</option></select></div><div class="field"><label>میزان تلاش (۱ تا ۱۰)</label><input name="effort_score" type="number" min="1" max="10"></div><div class="field"><label>سطح انرژی (۱ تا ۵)</label><input name="energy_score" type="number" min="1" max="5"></div><div class="field full"><label>یادداشت برای مربی</label><textarea name="note" maxlength="500" placeholder="تمرین چطور پیش رفت؟ چه چیزی سخت یا آسان بود؟"></textarea></div><div class="field full"><button class="btn btn-primary">ثبت در گذرنامهٔ پیشرفت</button></div></form></section>
  <section class="panel-box"><h3>تاریخچهٔ گزارش‌ها</h3>${rows.length?dataTable(rows,[['scheduled_date','تاریخ'],['completed','وضعیت'],['effort_score','تلاش'],['energy_score','انرژی'],['note','یادداشت']]):'<div class="empty">هنوز گزارشی ثبت نکرده‌ای.</div>'}</section>`;
}

async function clientOrders() {
  const [orders,payments] = await Promise.all([api('/api/client/orders'),api('/api/client/payments')]);
  const packages = siteData?.packages || [];
  return `<section class="panel-box" style="margin-bottom:18px"><h3>انتخاب خدمت</h3><p class="muted">پکیج موردنظر را انتخاب کنید. سفارش با مبلغ ثبت‌شده در سامانه ایجاد می‌شود.</p><div class="card-grid">${packages.length?packages.map(pkg=>`<article class="card"><h3>${esc(pkg.title)}</h3><div class="price">${money(pkg.price,pkg.currency)}</div><p>${esc(pkg.description)}</p><button class="btn btn-primary" data-action="buy-package" data-id="${esc(pkg.id)}">ثبت سفارش</button></article>`).join(''):'<div class="empty">در حال حاضر پکیجی برای خرید فعال نیست.</div>'}</div></section><section class="panel-box"><h3>سفارش‌های من</h3>${orders.length?dataTable(orders,[['order_number','شماره'],['package_snapshot','جزئیات'],['amount','مبلغ'],['status','وضعیت'],['created_at','تاریخ']],row=>row.status==='awaiting_payment'||row.status==='payment_submitted'?`<button class="btn btn-primary btn-small" data-action="pay-order" data-id="${esc(row.id)}">ارسال رسید</button>`:''):'<div class="empty">سفارشی ندارید.</div>'}</section><div class="muted" style="margin-top:12px">پرداخت فقط پس از بررسی و تأیید مسئول سامانه نهایی می‌شود.</div>`;
}
async function clientPayments() {
  const rows = await api('/api/client/payments');
  return dataTable(rows,[['amount','مبلغ'],['method','روش'],['transaction_reference','کد پیگیری'],['status','وضعیت'],['receipt_url','رسید'],['created_at','تاریخ']]);
}
async function clientAppointments() {
  const rows = await api('/api/client/appointments');
  return `<section class="panel-box" style="margin-bottom:18px"><h3>درخواست نوبت جدید</h3><form data-form="appointment" class="form-grid"><div class="field"><label>عنوان جلسه</label><input name="title" value="جلسه مربی‌گری"></div><div class="field"><label>زمان شروع</label><input name="starts_at" type="datetime-local" required></div><div class="field"><label>زمان پایان</label><input name="ends_at" type="datetime-local" required></div><div class="field full"><label>توضیحات</label><textarea name="client_note"></textarea></div><div class="field full"><button class="btn btn-primary">ثبت درخواست</button></div></form></section><section class="panel-box"><h3>نوبت‌های من</h3>${rows.length?dataTable(rows,[['title','جلسه'],['starts_at','شروع'],['ends_at','پایان'],['status','وضعیت'],['client_note','یادداشت']]):'<div class="empty">نوبتی ثبت نشده است.</div>'}</section>`;
}
async function clientMessages() {
  const rows = await api('/api/client/messages');
  return `<section class="panel-box" style="margin-bottom:18px"><h3>ارسال پیام به مربی</h3><form data-form="client-message" class="form-grid"><div class="field full"><label>موضوع</label><input name="subject"></div><div class="field full"><label>متن پیام</label><textarea name="body" required></textarea></div><div class="field full"><button class="btn btn-primary">ارسال پیام</button></div></form></section><section class="panel-box"><h3>گفت‌وگو</h3>${rows.length?`<div class="list-stack">${rows.map(row=>`<div class="list-row" style="align-items:flex-start"><div><strong>${esc(row.sender_name||row.sender_email)}</strong><small>${dateText(row.created_at)} · ${esc(row.subject||'بدون موضوع')}</small><p>${esc(row.body)}</p></div></div>`).join('')}</div>`:'<div class="empty">گفت‌وگویی ندارید.</div>'}</section>`;
}
async function clientProfile() {
  const data = await api('/api/client/overview'); const p = data.profile || {};
  return `<section class="panel-box"><h3>ویرایش اطلاعات پروفایل</h3><form data-form="profile" class="form-grid"><div class="field"><label>نام و نام خانوادگی</label><input name="full_name" value="${esc(p.full_name)}" required></div><div class="field"><label>شماره تماس</label><input name="phone" value="${esc(p.phone)}"></div><div class="field"><label>هدف تمرینی</label><input name="fitness_goal" value="${esc(p.fitness_goal)}"></div><div class="field"><label>روش ارتباط ترجیحی</label><select name="preferred_contact"><option value="telegram" ${p.preferred_contact==='telegram'?'selected':''}>تلگرام</option><option value="whatsapp" ${p.preferred_contact==='whatsapp'?'selected':''}>واتساپ</option><option value="phone" ${p.preferred_contact==='phone'?'selected':''}>تماس تلفنی</option><option value="email" ${p.preferred_contact==='email'?'selected':''}>ایمیل</option></select></div><div class="field full"><button class="btn btn-primary">ذخیره تغییرات</button></div></form></section>`;
}

async function openResourceForm(resource, id = '') {
  const cfg = resourceConfig[resource]; const row = id ? (await api(`/api/admin/${resource}`)).find(item=>item.id===id) || {} : {};
  if (!cfg) return;
  const fields = [];
  for (const [key,label,type,required,extra] of cfg.fields) {
    const value = row[key];
    if (type === 'checkbox') { const defaults = { services: { is_active: true }, packages: { is_active: true }, gallery: { is_public: true }, sections: { is_enabled: true } }; const checked = value === undefined ? defaults[resource]?.[key] === true : Boolean(value); fields.push(`<div class="field"><label style="display:flex;align-items:center;gap:9px"><input type="checkbox" name="${key}" ${checked?'checked':''}> ${label}</label></div>`); }
    else if (type === 'textarea') { const textValue = resource === 'sections' && key === 'content' && value && typeof value === 'object' ? (value.text || value.body || '') : (value || ''); fields.push(`<div class="field full"><label>${label}</label><textarea name="${key}" ${required?'required':''}>${esc(textValue)}</textarea></div>`); }
    else if (type === 'json') fields.push(`<div class="field full"><label>${label}</label><textarea name="${key}" data-json-field rows="5" dir="ltr" style="text-align:left;font-family:monospace">${esc(JSON.stringify(value ?? (key==='features'||key==='tags'?[]:{}),null,2))}</textarea></div>`);
    else if (type === 'select') { const selectedValue = value === undefined && resource === 'pages' && key === 'status' ? 'published' : value; fields.push(`<div class="field"><label>${label}</label><select name="${key}" ${required?'required':''}>${extra.map(opt=>`<option value="${esc(opt)}" ${String(selectedValue ?? '')===String(opt)?'selected':''}>${statusText(opt)}</option>`).join('')}</select></div>`); }
    else if (type === 'relation') {
      let rows = [];
      try { rows = await api(`/api/admin/${extra}`); } catch {}
      const opts = rows.map(item=>`<option value="${esc(item.id)}" ${value===item.id?'selected':''}>${esc(item.full_name||item.title||item.name||item.email||item.id)}</option>`).join('');
      fields.push(`<div class="field"><label>${label}</label><select name="${key}" ${required?'required':''}><option value="">انتخاب کنید</option>${opts}</select></div>`);
    }
    else if (type === 'file') fields.push(`<div class="field"><label>${label}</label><input type="file" name="${key}__file" accept="image/*,application/pdf"><span class="hint">${value?`فایل فعلی: ${esc(value)}`:'تصویر یا PDF بارگذاری کنید.'}</span><input type="hidden" name="${key}" value="${esc(value||'')}"></div>`);
    else fields.push(`<div class="field"><label>${label}</label><input name="${key}" type="${type==='number'?'number':type==='date'?'date':'text'}" ${type==='number'?'step="any"':''} value="${esc(value??'')}" ${required?'required':''}></div>`);
  }
  showModal(`<div class="modal-head"><h2>${id?'ویرایش':'افزودن'} ${cfg.label}</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="resource" data-resource="${resource}" data-id="${esc(id)}"><div class="form-grid">${fields.join('')}</div><div class="form-actions"><button class="btn btn-primary">ذخیره</button><button type="button" class="btn btn-secondary" data-action="close-modal">انصراف</button></div></form>`);
}
function showModal(content) { $('#modal-root')?.remove(); const wrap=document.createElement('div');wrap.id='modal-root';wrap.className='modal-backdrop';wrap.innerHTML=`<div class="modal">${content}</div>`;document.body.append(wrap); }
function closeModal() { $('#modal-root')?.remove(); }
async function openGalleryLightbox(trigger) {
  const mediaUrl = safeWebUrl(trigger.dataset.mediaUrl);
  if (!mediaUrl) { toast('نشانی رسانه معتبر نیست.', true); return; }
  closeGalleryLightbox(true);
  galleryLightboxTrigger = trigger;
  const sourceRect = trigger.getBoundingClientRect();
  const title = publicCopy(trigger.dataset.mediaTitle, 'تصویر تمرین');
  const description = publicCopy(trigger.dataset.mediaDescription, '');
  const mediaType = trigger.dataset.mediaType === 'video' ? 'video' : 'image';
  const media = mediaType === 'video'
    ? `<video class="gallery-lightbox-video" src="${esc(mediaUrl)}" controls autoplay playsinline></video>`
    : `<img class="gallery-lightbox-image" src="${esc(mediaUrl)}" alt="${esc(title)}" decoding="async">`;
  const root = document.createElement('div');
  root.id = 'gallery-lightbox';
  root.className = 'gallery-lightbox';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  root.innerHTML = `<button type="button" class="gallery-lightbox-close" data-action="gallery-close" aria-label="بستن تصویر">×</button><div class="gallery-lightbox-panel"><div class="gallery-lightbox-media">${media}</div><div class="gallery-lightbox-caption"><strong>${esc(title)}</strong>${description ? `<p>${esc(description)}</p>` : ''}</div></div>`;
  root.addEventListener('click', event => {
    if (!event.target.closest('.gallery-lightbox-image, .gallery-lightbox-video, .gallery-lightbox-close')) closeGalleryLightbox();
  });
  document.body.append(root);
  document.documentElement.classList.add('gallery-lightbox-lock');
  const image = root.querySelector('.gallery-lightbox-image');
  if (image?.decode) await image.decode().catch(() => {});
  requestAnimationFrame(() => {
    if (!root.isConnected) return;
    root.classList.add('is-open');
    const targetRect = image?.getBoundingClientRect();
    if (image && targetRect?.width && sourceRect.width && typeof image.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const dx = sourceRect.left + sourceRect.width / 2 - (targetRect.left + targetRect.width / 2);
      const dy = sourceRect.top + sourceRect.height / 2 - (targetRect.top + targetRect.height / 2);
      image.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sourceRect.width / targetRect.width}, ${sourceRect.height / targetRect.height})` },
        { transform: 'translate(0, 0) scale(1, 1)' }
      ], { duration: 390, easing: 'cubic-bezier(.2,.72,.24,1)' });
    }
  });
  root.querySelector('.gallery-lightbox-close')?.focus({ preventScroll: true });
}
function closeGalleryLightbox(immediate = false) {
  const root = $('#gallery-lightbox');
  if (galleryLightboxCloseTimer) { clearTimeout(galleryLightboxCloseTimer); galleryLightboxCloseTimer = null; }
  if (!root) {
    if (immediate) { galleryLightboxTrigger = null; document.documentElement.classList.remove('gallery-lightbox-lock'); }
    return;
  }
  const trigger = galleryLightboxTrigger;
  const finish = () => {
    if (galleryLightboxCloseTimer) { clearTimeout(galleryLightboxCloseTimer); galleryLightboxCloseTimer = null; }
    root.remove();
    document.documentElement.classList.remove('gallery-lightbox-lock');
    galleryLightboxTrigger = null;
    trigger?.focus?.({ preventScroll: true });
  };
  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
  if (root.classList.contains('is-closing')) return;
  root.classList.remove('is-open');
  root.classList.add('is-closing');
  const image = root.querySelector('.gallery-lightbox-image');
  if (trigger?.isConnected && image && typeof image.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const currentRect = image.getBoundingClientRect();
    const targetRect = trigger.getBoundingClientRect();
    if (currentRect.width && currentRect.height && targetRect.width && targetRect.height) {
      const dx = targetRect.left + targetRect.width / 2 - (currentRect.left + currentRect.width / 2);
      const dy = targetRect.top + targetRect.height / 2 - (currentRect.top + currentRect.height / 2);
      const animation = image.animate([
        { transform: 'translate(0, 0) scale(1, 1)' },
        { transform: `translate(${dx}px, ${dy}px) scale(${targetRect.width / currentRect.width}, ${targetRect.height / currentRect.height})` }
      ], { duration: 300, easing: 'cubic-bezier(.4,0,.7,.3)' });
      galleryLightboxCloseTimer = setTimeout(finish, 420);
      animation.finished.then(finish).catch(finish);
      return;
    }
  }
  galleryLightboxCloseTimer = setTimeout(finish, 320);
}
function handleGlobalKeydown(event) {
  const root = $('#gallery-lightbox');
  if (!root) return;
  if (event.key === 'Escape') { event.preventDefault(); closeGalleryLightbox(); }
  if (event.key === 'Tab') {
    const focusable = [...root.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),video[controls]')];
    if (!focusable.length) { event.preventDefault(); return; }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  }
}
async function openPaymentForm(orderId) {
  const paymentSettings = siteData?.settings?.payment || {};
  showModal(`<div class="modal-head"><h2>ارسال رسید پرداخت</h2><button class="close-btn" data-action="close-modal">بستن</button></div><div class="card" style="margin-bottom:15px"><strong>اطلاعات واریز</strong><p>${esc(paymentSettings.bankName||'نام بانک تنظیم نشده')}</p><p>${esc(paymentSettings.accountHolder||'')}</p><p style="font-size:1.15rem;color:var(--primary);direction:ltr;text-align:right">${esc(paymentSettings.cardNumber||'شماره کارت تنظیم نشده')}</p><p class="muted">${esc(paymentSettings.instructions||'پس از پرداخت اطلاعات را ارسال کنید.')}</p></div><form data-form="payment" data-order-id="${esc(orderId)}" class="form-grid"><div class="field"><label>روش پرداخت</label><select name="method"><option value="bank_transfer">کارت به کارت / واریز</option><option value="cash">نقدی</option></select></div><div class="field"><label>کد پیگیری</label><input name="transaction_reference"></div><div class="field full"><label>تصویر رسید (اختیاری)</label><input type="file" name="receipt_file" accept="image/*,application/pdf"></div><div class="field full"><button class="btn btn-primary">ارسال برای بررسی</button></div></form>`);
}
async function openNewUser() {
  showModal(`<div class="modal-head"><h2>ایجاد حساب کاربری</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="new-user" class="form-grid"><div class="field"><label>نام و نام خانوادگی</label><input name="full_name" required></div><div class="field"><label>تلفن</label><input name="phone"></div><div class="field"><label>ایمیل</label><input name="email" type="email" required></div><div class="field"><label>نقش</label><select name="role"><option value="client">شاگرد</option><option value="coach">مربی</option><option value="admin">مدیر</option></select></div><div class="field full"><label>رمز عبور اولیه (حداقل ۱۲ نویسه)</label><input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div><div class="field full"><button class="btn btn-primary">ساخت حساب</button></div></form>`);
}

function openSubscriptionEditor(id,status,end,sessions) {
  const endValue = end ? new Date(end).toISOString().slice(0,16) : '';
  showModal(`<div class="modal-head"><h2>مدیریت اشتراک</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="subscription-update" data-id="${esc(id)}" class="form-grid"><div class="field"><label>وضعیت</label><select name="status"><option value="active" ${status==='active'?'selected':''}>فعال</option><option value="pending" ${status==='pending'?'selected':''}>در انتظار</option><option value="suspended" ${status==='suspended'?'selected':''}>متوقف</option><option value="expired" ${status==='expired'?'selected':''}>منقضی</option><option value="cancelled" ${status==='cancelled'?'selected':''}>لغو شده</option></select></div><div class="field"><label>جلسات باقی‌مانده</label><input name="remaining_sessions" type="number" min="0" step="1" value="${esc(sessions)}"></div><div class="field full"><label>تاریخ پایان (اختیاری)</label><input name="ends_at" type="datetime-local" value="${esc(endValue)}"></div><div class="field full"><button class="btn btn-primary">ذخیره تغییرات</button></div></form>`);
}

async function openRoleEditor(roleKey) {
  const rows = await api('/api/admin/roles'); const role = rows.find(x=>x.role_key===roleKey); if (!role) return;
  showModal(`<div class="modal-head"><h2>مجوزهای نقش ${esc(role.label)}</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="role" data-role="${esc(roleKey)}"><div class="field"><label>مجوزها (JSON)</label><textarea name="permissions" rows="14" dir="ltr" style="text-align:left;font-family:monospace">${esc(JSON.stringify(role.permissions,null,2))}</textarea></div><div class="form-actions"><button class="btn btn-primary">ذخیره مجوزها</button></div></form>`);
}
function openUserRole(user) {
  showModal(`<div class="modal-head"><h2>ویرایش حساب کاربر</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="user-update" data-id="${esc(user.id)}" class="form-grid"><div class="field"><label>نام و نام خانوادگی</label><input name="full_name" value="${esc(user.full_name||'')}" required maxlength="120"></div><div class="field"><label>شماره تماس</label><input name="phone" value="${esc(user.phone||'')}" maxlength="40"></div><div class="field full"><label>ایمیل</label><input name="email" type="email" value="${esc(user.email||'')}" required maxlength="254"></div><div class="field"><label>نقش</label><select name="role"><option value="client" ${user.role==='client'?'selected':''}>شاگرد</option><option value="coach" ${user.role==='coach'?'selected':''}>مربی</option><option value="admin" ${user.role==='admin'?'selected':''}>مدیر</option></select></div><div class="field"><label>وضعیت حساب</label><select name="is_active"><option value="true" ${['true','1'].includes(String(user.active))?'selected':''}>فعال</option><option value="false" ${!['true','1'].includes(String(user.active))?'selected':''}>غیرفعال</option></select></div><div class="field full"><label>رمز عبور جدید (اختیاری)</label><input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" placeholder="برای حفظ رمز فعلی خالی بگذار"></div><div class="field full hint">با تغییر ایمیل، نقش، وضعیت یا رمز، نشست‌های قبلی این حساب باطل می‌شوند.</div><div class="field full"><button class="btn btn-primary">ذخیره تغییرات حساب</button></div></form>`);
}

async function navigate(path, replace = false) {
  if (replace) history.replaceState({},'',path); else history.pushState({},'',path);
  await render(); window.scrollTo({top:0,behavior:'instant'});
}
async function render() {
  try {
    await loadSite(); await loadUser();
    const path = location.pathname;
    if (path === '/login' || path === '/register') { appRoot.innerHTML = authPage(path==='/register'); return; }
    if (path === '/admin' || path.startsWith('/admin/')) {
      if (!currentUser) { await navigate('/login',true); return; }
      if (currentUser.role === 'client') { await navigate('/client',true); return; }
      const page = path.split('/')[2] || 'overview'; await renderAdmin(page); return;
    }
    if (path === '/client' || path.startsWith('/client/')) {
      if (!currentUser) { await navigate('/login',true); return; }
      const page = path.split('/')[2] || 'overview'; await renderClient(page); return;
    }
    if (path === '/') { appRoot.innerHTML = homePage(); return; }
    appRoot.innerHTML = await contentPage(path);
  } catch (error) {
    const migrationIssue = error?.code === 'D1_MIGRATIONS_REQUIRED' || /no such table/i.test(error?.message || '');
    const details = migrationIssue ? 'ساختار دیتابیس Remote هنوز آماده نیست. پس از ورود به پوشه پروژه، Migrationهای Remote را اجرا کن.' : (error?.message || 'خطای نامشخص');
    appRoot.innerHTML = `${publicHeader()}<main class="system-error-wrap"><div class="system-error"><span class="eyebrow">SYSTEM / DATABASE</span><h1>سایت در حال حاضر آماده نیست.</h1><p>${esc(details)}</p>${migrationIssue ? '<code>npm run db:migrate:remote</code>' : ''}<a class="btn btn-primary" href="/api/health" target="_blank" rel="noreferrer">بررسی وضعیت دیتابیس</a></div></main>${publicFooter()}`;
  }
}

async function uploadFile(file, visibility = 'private') {
  const form = new FormData(); form.append('file',file); form.append('visibility',visibility);
  const result = await api('/api/upload',{method:'POST',body:form}); return result.url;
}
function stableJson(value) {
  const normalize = item => Array.isArray(item) ? item.map(normalize) : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key,normalize(item[key])])) : item;
  return JSON.stringify(normalize(value));
}
function formObject(form) {
  const data = {};
  for (const [key,value] of new FormData(form).entries()) {
    if (key.endsWith('__file') || key === 'photo' || key === 'receipt_file') continue;
    const named = form.elements.namedItem(key);
    const input = named && typeof RadioNodeList !== 'undefined' && named instanceof RadioNodeList ? named[0] : named;
    if (input?.type === 'checkbox') { data[key] = input.checked; continue; }
    if (input?.dataset?.jsonField !== undefined) { try { data[key] = JSON.parse(value || '{}'); } catch { throw new Error(`JSON field ${key} is invalid.`); } continue; }
    if (input?.type === 'number') { data[key] = value === '' ? null : Number(value); continue; }
    data[key] = value;
  }
  form.querySelectorAll('input[type=checkbox][name]').forEach(input => { data[input.name] = input.checked; });
  return data;
}
async function handleSubmit(event) {
  const form = event.target.closest('form[data-form]'); if (!form) return;
  event.preventDefault(); const type = form.dataset.form; const button = form.querySelector('button[type="submit"],button:not([type])'); if (button) { button.disabled=true; button.dataset.oldText=button.textContent; button.textContent='در حال ذخیره...'; }
  try {
    if (type === 'login' || type === 'register') {
      const data = formObject(form); await api(`/api/auth/${type}`,{method:'POST',body:JSON.stringify(data)}); await loadUser(); toast(type==='login'?'ورود انجام شد.':'حساب کاربری ساخته شد.'); closeModal(); await navigate(currentUser?.role==='client'?'/client':'/admin'); return;
    }
    if (type === 'checkin') {
      const data=formObject(form); data.completed=data.completed==='true'; data.effort_score=data.effort_score===''?null:Number(data.effort_score); data.energy_score=data.energy_score===''?null:Number(data.energy_score); await api('/api/client/checkins',{method:'POST',body:JSON.stringify(data)}); toast('گزارش در گذرنامهٔ پیشرفت ثبت شد.'); await renderClient('checkins'); return;
    }
    if (type === 'swap-request') { const data=formObject(form); data.exercise_id=form.dataset.exercise; await api('/api/client/exercise-swap-requests',{method:'POST',body:JSON.stringify(data)}); closeModal(); toast('درخواست برای بررسی به مربی ارسال شد.'); return; }
    if (type === 'swap-response') { const data=formObject(form); await api(`/api/admin/swap-requests/${form.dataset.id}`,{method:'PATCH',body:JSON.stringify(data)}); toast('پاسخ مربی ثبت شد.'); await renderAdmin('swap-requests'); return; }
    if (type === 'contact') {
      await api('/api/public/contact',{method:'POST',body:JSON.stringify(formObject(form))});
      toast('پیام شما ثبت شد؛ مربی پس از بررسی با شما تماس می‌گیرد.'); form.reset(); return;
    }
    if (type === 'resource') {
      const data = formObject(form); const cfg = resourceConfig[form.dataset.resource];
      for (const [key] of cfg.fields) {
        const fileInput = form.elements.namedItem(`${key}__file`);
        if (fileInput?.files?.[0]) {
          const isPublicBrandAsset = form.dataset.resource === undefined && ['logo','heroImage','favicon'].includes(key);
          const isPublicServiceAsset = form.dataset.resource === 'services' && key === 'cover_url' && data.is_active === true;
          const isPublicPackageAsset = form.dataset.resource === 'packages' && key === 'cover_url' && data.is_active === true;
          const isPublicPostAsset = form.dataset.resource === 'blog' && key === 'cover_url' && data.status === 'published';
          const isPublicGalleryAsset = form.dataset.resource === 'gallery' && key === 'media_url' && data.is_public === true && (data.category !== 'results' || data.client_consent === true);
          const isPublicTestimonialAsset = form.dataset.resource === 'testimonials' && key === 'avatar_url' && data.is_public === true && data.is_approved === true && data.client_consent === true;
          const visibility = (isPublicBrandAsset || isPublicServiceAsset || isPublicPackageAsset || isPublicPostAsset || isPublicGalleryAsset || isPublicTestimonialAsset) ? 'public' : 'private';
          data[key] = await uploadFile(fileInput.files[0], visibility);
        }
      }
      const url = form.dataset.id ? `/api/admin/${form.dataset.resource}/${form.dataset.id}` : `/api/admin/${form.dataset.resource}`;
      await api(url,{method:form.dataset.id?'PATCH':'POST',body:JSON.stringify(data)});
      let publicRefreshFailed = false;
      if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(form.dataset.resource)) { siteData=null; try { await loadSite(true); } catch { publicRefreshFailed = true; } }
      closeModal(); toast(publicRefreshFailed ? 'اطلاعات در دیتابیس ذخیره شد؛ برای تازه‌سازی نمایش عمومی صفحه را دوباره بارگذاری کن.' : 'اطلاعات ذخیره شد.'); await renderAdmin(activeAdminPage); return;
    }
    if (type === 'settings') {
      const parsed = formObject(form);
      for (const key of (currentSettingsTab === 'brand' ? ['logo','heroImage','favicon'] : currentSettingsTab === 'website' ? ['ogImage'] : [])) { const fileInput=form.elements.namedItem(`${key}__file`); if (fileInput?.files?.[0]) parsed[key]=await uploadFile(fileInput.files[0],'public'); }
      const value = currentSettingsTab === 'home_sections'
        ? [...form.querySelectorAll('[data-home-section]')].map(card=>({key:card.dataset.homeSection,enabled:card.querySelector('[data-section-enabled]').checked,title:card.querySelector('[data-section-title]').value.trim(),description:card.querySelector('[data-section-description]').value.trim(),order:Number(card.querySelector('[data-section-order]').value)||999}))
        : parsed;
      await api(`/api/admin/settings/${currentSettingsTab}`,{method:'PUT',body:JSON.stringify({value})});
      const persistedRows = await api('/api/admin/settings');
      const persisted = persistedRows.find(row => row.setting_key === currentSettingsTab)?.value;
      const savedMatches = Array.isArray(value) ? stableJson(persisted) === stableJson(value) : value && typeof value === 'object' ? !!persisted && Object.keys(value).every(key => stableJson(persisted[key]) === stableJson(value[key])) : stableJson(persisted) === stableJson(value);
      if (!savedMatches) throw new Error('ذخیره در سرور تأیید نشد؛ مقدار بازخوانی‌شده با فرم یکسان نیست. دوباره تلاش کن.');
      siteData=null;
      let publicRefreshWarning = false;
      try { await loadSite(true); } catch { publicRefreshWarning = true; }
      await renderAdmin('settings');
      toast(publicRefreshWarning ? 'تنظیمات در دیتابیس ذخیره و تأیید شد؛ بازخوانی سایت عمومی ناموفق بود، صفحه را تازه کن.' : 'تنظیمات ذخیره و از دیتابیس بازخوانی شد.');
      return;
    }
    if (type === 'new-user') {
      const created = await api('/api/admin/users',{method:'POST',body:JSON.stringify(formObject(form))});
      closeModal();
      try {
        await renderAdmin('users');
        toast(`حساب ${created.full_name || created.email} ساخته شد و در فهرست کاربران قرار گرفت.`);
      } catch {
        toast('حساب در دیتابیس ساخته شد، اما تازه‌سازی فهرست انجام نشد. صفحه کاربران را دوباره باز کن.', true);
      }
      return;
    }
    if (type === 'user-update') {
      const data=formObject(form); data.is_active=['true','1'].includes(String(data.is_active)); if (!data.password) delete data.password; const updated=await api(`/api/admin/users/${form.dataset.id}`,{method:'PATCH',body:JSON.stringify(data)}); closeModal(); toast(`حساب ${updated.full_name || updated.email} با موفقیت به‌روزرسانی شد.`); await renderAdmin('users'); return;
    }
    if (type === 'role') {
      const permissions=JSON.parse(form.elements.permissions.value); await api(`/api/admin/roles/${form.dataset.role}`,{method:'PUT',body:JSON.stringify({permissions})}); closeModal(); toast('مجوزها ذخیره شدند.'); await renderAdmin('roles'); return;
    }
    if (type === 'subscription-update') {
      const data=formObject(form); if(data.ends_at) data.ends_at=new Date(data.ends_at).toISOString(); else delete data.ends_at; data.remaining_sessions=Number(data.remaining_sessions); await api(`/api/admin/subscriptions/${form.dataset.id}`,{method:'PATCH',body:JSON.stringify(data)}); closeModal(); toast('اشتراک به‌روزرسانی شد.'); await renderAdmin('subscriptions'); return;
    }
    if (type === 'admin-message') {
      await api('/api/admin/messages',{method:'POST',body:JSON.stringify(formObject(form))}); toast('پیام ارسال شد.'); await renderAdmin('messages'); return;
    }
    if (type === 'progress') {
      const data=formObject(form); const photo=form.elements.photo.files[0]; if (photo) data.photo_url=await uploadFile(photo); await api('/api/client/progress',{method:'POST',body:JSON.stringify(data)}); toast('اطلاعات پیشرفت ثبت شد.'); await renderClient('progress'); return;
    }
    if (type === 'profile') {
      await api('/api/client/profile',{method:'PATCH',body:JSON.stringify(formObject(form))}); toast('پروفایل ذخیره شد.'); await loadUser(); await renderClient('profile'); return;
    }
    if (type === 'client-message') {
      await api('/api/client/messages',{method:'POST',body:JSON.stringify(formObject(form))}); toast('پیام ارسال شد.'); await renderClient('messages'); return;
    }
    if (type === 'payment') {
      const data=formObject(form); const file=form.elements.receipt_file.files[0]; if (file) data.receipt_url=await uploadFile(file); await api(`/api/client/orders/${form.dataset.orderId}/payment`,{method:'POST',body:JSON.stringify(data)}); closeModal(); toast('رسید برای بررسی ارسال شد.'); await renderClient('orders'); return;
    }
    if (type === 'appointment') {
      const data=formObject(form); data.starts_at=new Date(data.starts_at).toISOString(); data.ends_at=new Date(data.ends_at).toISOString(); await api('/api/client/appointments',{method:'POST',body:JSON.stringify(data)}); toast('درخواست نوبت ثبت شد.'); await renderClient('appointments'); return;
    }
  } catch (error) { toast(error.message || 'خطا در ذخیره اطلاعات',true); }
  finally { if (button) { button.disabled=false; button.textContent=button.dataset.oldText||'ذخیره'; } }
}

async function handleClick(event) {
  const link = event.target.closest('a[data-link]');
  if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && link.target !== '_blank') { event.preventDefault(); await navigate(link.getAttribute('href')); return; }
  const button = event.target.closest('[data-action]'); if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === 'request-swap') { showModal(`<div class="modal-head"><h2>درخواست جایگزین حرکت</h2><button class="close-btn" data-action="close-modal">بستن</button></div><form data-form="swap-request" data-exercise="${esc(button.dataset.exercise)}" class="form-grid"><p class="field full muted">حرکت: ${esc(button.dataset.name)}</p><div class="field full"><label>دلیل درخواست</label><textarea name="reason" required maxlength="500" placeholder="مثلاً نبود دستگاه یا دشواری اجرای حرکت..."></textarea></div><div class="field full"><label>حرکت جایگزین پیشنهادی (اختیاری)</label><input name="requested_alternative" maxlength="200"></div><div class="field full"><button class="btn btn-primary">ارسال درخواست به مربی</button></div></form>`); return; }
    if (action === 'toggle-nav') { $('#public-nav')?.classList.toggle('open'); return; }
    if (action === 'toggle-sidebar') { const sidebar=$('#panel-sidebar'); const opened=sidebar?.classList.toggle('open')||false; sidebar?.closest('.panel-shell')?.classList.toggle('menu-open',opened); return; }
    if (action === 'gallery-open') { await openGalleryLightbox(button); return; }
    if (action === 'gallery-close') { closeGalleryLightbox(); return; }
    if (action === 'close-modal') { closeModal(); return; }
    if (action === 'logout') { await api('/api/auth/logout',{method:'POST'}); currentUser=null; csrfToken=null; toast('از حساب خارج شدید.'); await navigate('/'); return; }
    if (action === 'buy-package') {
      const packageId=button.dataset.id; if (!currentUser) { await navigate('/login'); toast('برای ثبت سفارش ابتدا وارد شوید.'); return; }
      if (currentUser.role!=='client') { toast('ثبت سفارش از حساب شاگرد انجام می‌شود.',true); return; }
      await api('/api/client/orders',{method:'POST',body:JSON.stringify({package_id:packageId})}); toast('سفارش ثبت شد.'); await navigate('/client/orders'); return;
    }
    if (action === 'new-record') { await openResourceForm(button.dataset.resource); return; }
    if (action === 'edit-record') { await openResourceForm(button.dataset.resource,button.dataset.id); return; }
    if (action === 'delete-record') {
      if (!confirm('این مورد حذف شود؟')) return;
      await api(`/api/admin/${button.dataset.resource}/${button.dataset.id}`,{method:'DELETE'});
      let publicRefreshFailed = false;
      if (['services','packages','pages','sections','gallery','testimonials','blog'].includes(button.dataset.resource)) { siteData=null; try { await loadSite(true); } catch { publicRefreshFailed = true; } }
      toast(publicRefreshFailed ? 'رکورد حذف شد؛ نمایش عمومی را برای تازه‌سازی دوباره بارگذاری کن.' : 'رکورد حذف شد.'); await renderAdmin(activeAdminPage); return;
    }
    if (action === 'verify-payment' || action === 'reject-payment') { const status=action==='verify-payment'?'verified':'rejected'; if (!confirm(status==='verified'?'پرداخت تأیید و اشتراک فعال شود؟':'این رسید رد شود؟')) return; await api(`/api/admin/payments/${button.dataset.id}/verify`,{method:'POST',body:JSON.stringify({status})}); toast(status==='verified'?'پرداخت تأیید و اشتراک فعال شد.':'رسید رد شد.'); await renderAdmin('payments'); return; }
    if (action === 'settings-tab') { currentSettingsTab=button.dataset.tab; await renderAdmin('settings'); return; }
    if (action === 'reset-settings') { await renderAdmin('settings'); return; }
    if (action === 'new-user') { await openNewUser(); return; }
    if (action === 'user-edit') { openUserRole({id:button.dataset.id,full_name:button.dataset.fullName,email:button.dataset.email,phone:button.dataset.phone,role:button.dataset.role,active:button.dataset.active}); return; }
    if (action === 'edit-role') { await openRoleEditor(button.dataset.role); return; }
    if (action === 'pay-order') { await openPaymentForm(button.dataset.id); return; }
    if (action === 'subscription-edit') { openSubscriptionEditor(button.dataset.id,button.dataset.status,button.dataset.end,button.dataset.sessions); return; }
    if (action === 'save-contact-status') { const select=document.querySelector(`[data-contact-status="${CSS.escape(button.dataset.id)}"]`); await api(`/api/admin/contact-requests/${button.dataset.id}`,{method:'PATCH',body:JSON.stringify({status:select?.value||'new'})}); toast('وضعیت درخواست به‌روزرسانی شد.'); await renderAdmin('messages'); return; }
  } catch (error) { toast(error.message || 'عملیات انجام نشد.',true); }
}

function handleInput(event) {
  if (event.target.matches('[data-table-search]')) {
    const root = event.target.closest('.toolbar')?.nextElementSibling; if (!root) return;
    const query=event.target.value.toLowerCase(); $$('tbody tr',root).forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(query));
  }
  if (event.target.matches('[data-client-search]')) {
    const root=$('[data-client-table]'); if (!root) return; const query=event.target.value.toLowerCase(); $$('tbody tr',root).forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(query));
  }
}

document.addEventListener('submit', handleSubmit, true);
document.addEventListener('click', handleClick);
document.addEventListener('input', handleInput);
document.addEventListener('keydown', handleGlobalKeydown);
window.addEventListener('popstate', render);

render();
