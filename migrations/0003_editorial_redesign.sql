-- FITCOACH redesign defaults. Keep existing user content and account records untouched.
INSERT INTO site_settings(setting_key, value)
VALUES ('appearance', '{"preset":"paper"}')
ON CONFLICT(setting_key) DO NOTHING;

-- Start the redesigned site with its editorial paper-and-burgundy identity.
UPDATE site_settings
SET value = json_set(value, '$.preset', 'paper')
WHERE setting_key = 'appearance';

UPDATE site_settings
SET value = json_set(value, '$.coachName', 'داوود طاهرپور', '$.name', 'داوود طاهرپور', '$.title', 'مربی بدنسازی و طراحی برنامه تمرینی')
WHERE setting_key = 'brand'
  AND (json_extract(value, '$.coachName') IS NULL OR json_extract(value, '$.coachName') = '' OR json_extract(value, '$.coachName') = 'نام مربی');

UPDATE site_settings
SET value = (
  SELECT json_group_array(
    CASE WHEN json_extract(item.value, '$.key') = 'cta'
      THEN json_set(item.value, '$.title', 'شروع مسیر، با یک گفت‌وگوی ساده.', '$.description', 'دوره را انتخاب کن، قیمت را ببین و برای پرداخت و شروع کار مستقیماً با مربی هماهنگ شو.')
      ELSE item.value END
  )
  FROM json_each(site_settings.value) AS item
)
WHERE setting_key = 'home_sections'
  AND EXISTS (SELECT 1 FROM json_each(site_settings.value) WHERE json_extract(value, '$.key') = 'cta');
