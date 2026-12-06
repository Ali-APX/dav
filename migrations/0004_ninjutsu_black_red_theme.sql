-- Apply the requested black/red reference palette to the whole website and workspaces.
-- This changes only the visual preference; it does not touch business records.
INSERT INTO site_settings(setting_key, value)
VALUES ('appearance', '{"preset":"ninjutsu"}')
ON CONFLICT(setting_key) DO NOTHING;

UPDATE site_settings
SET value = json_set(value, '$.preset', 'ninjutsu')
WHERE setting_key = 'appearance';
