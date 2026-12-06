-- FITCOACH visual refresh for coach Daoud Taherpour.
-- Keep the existing account, database records and saved contact details intact.
UPDATE site_settings
SET value = json_set(
  value,
  '$.name', 'داوود طاهرپور',
  '$.coachName', 'داوود طاهرپور',
  '$.title', 'مربی بدنسازی و طراحی برنامه تمرینی',
  '$.tagline', 'قوی‌تر شو؛',
  '$.description', 'برنامه تمرینی متناسب با هدف، سطح آمادگی و شرایط زندگی تو؛ همراه با پیگیری و بازبینی مسیر.',
  '$.primaryColor', '#D6F36A',
  '$.accentColor', '#C9A97A',
  '$.background', '#090D0B',
  '$.surface', '#171C18',
  '$.instagram', 'https://www.instagram.com/davud_taherpur/'
)
WHERE setting_key = 'brand';

UPDATE site_settings
SET value = json_set(value, '$.navigation', json('[
  {"href":"/","label":"خانه","enabled":true},
  {"href":"/about","label":"درباره مربی","enabled":true},
  {"href":"/services","label":"حوزه‌های تمرین","enabled":true},
  {"href":"/packages","label":"برنامه‌ها","enabled":true},
  {"href":"/gallery","label":"گالری","enabled":true},
  {"href":"/contact","label":"ارتباط","enabled":true}
]'))
WHERE setting_key = 'website';

UPDATE site_settings
SET value = (
  SELECT json_group_array(
    json_set(
      item.value, '$.title',
      CASE json_extract(item.value, '$.key')
        WHEN 'hero' THEN 'قوی‌تر شو؛ با برنامه، نه با حدس.'
        WHEN 'method' THEN 'هر بدن، یک مسیر متفاوت.'
        WHEN 'services' THEN 'تمرین برای هدفی که داری.'
        WHEN 'blueprint' THEN 'مسیر پیشرفت، سه قدم روشن دارد.'
        WHEN 'packages' THEN 'مدل همکاری را انتخاب کن.'
        WHEN 'results' THEN 'پیشرفت را ثبت کن؛ نه فقط احساس.'
        WHEN 'journal' THEN 'دانش، بخشی از تمرین است.'
        WHEN 'gallery' THEN 'تمرین را از نزدیک ببین.'
        WHEN 'testimonials' THEN 'تجربه شاگردان'
        WHEN 'about' THEN 'همراه مسیر تمرین تو.'
        WHEN 'cta' THEN 'برای تغییر، از یک قدم درست شروع کن.'
        ELSE json_extract(item.value, '$.title')
      END
    )
  )
  FROM json_each(site_settings.value) AS item
)
WHERE setting_key = 'home_sections';


-- Add new editorial sections only when they are not already configured.
UPDATE site_settings
SET value = json_insert(value, '$[#]', json('{"key":"gallery","enabled":true,"title":"تمرین را از نزدیک ببین.","description":"تصاویر اختصاصی مربی و فضای تمرین.","order":7.1}'))
WHERE setting_key = 'home_sections'
  AND NOT EXISTS (SELECT 1 FROM json_each(site_settings.value) WHERE json_extract(value, '$.key') = 'gallery');

UPDATE site_settings
SET value = json_insert(value, '$[#]', json('{"key":"testimonials","enabled":true,"title":"تجربه شاگردان","description":"بازخوردهای تأییدشده شاگردان.","order":7.2}'))
WHERE setting_key = 'home_sections'
  AND NOT EXISTS (SELECT 1 FROM json_each(site_settings.value) WHERE json_extract(value, '$.key') = 'testimonials');

UPDATE site_settings
SET value = json_insert(value, '$[#]', json('{"key":"about","enabled":true,"title":"همراه مسیر تمرین تو.","description":"آشنایی با مربی و نگاه او به تمرین.","order":7.3}'))
WHERE setting_key = 'home_sections'
  AND NOT EXISTS (SELECT 1 FROM json_each(site_settings.value) WHERE json_extract(value, '$.key') = 'about');

UPDATE site_settings
SET value = json_insert(value, '$[#]', json('{"key":"cta","enabled":true,"title":"برای تغییر، از یک قدم درست شروع کن.","description":"ارزیابی اولیه را کامل کن تا مسیر مناسب تو بررسی شود.","order":12}'))
WHERE setting_key = 'home_sections'
  AND NOT EXISTS (SELECT 1 FROM json_each(site_settings.value) WHERE json_extract(value, '$.key') = 'cta');
