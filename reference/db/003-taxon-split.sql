-- Change set 02: TL-042 splits into TL-042A / TL-042B from 2026-11-01.
UPDATE taxa SET effective_from = '2000-01-01' WHERE effective_from IS NULL;
UPDATE taxa SET retired_on = '2026-11-01' WHERE code = 'TL-042' AND retired_on IS NULL;
INSERT OR IGNORE INTO taxa (code, name, group_name, description, parent_code, effective_from, retired_on) VALUES
  ('TL-042A', '东岸潮线柳莺', '柳莺类', '虚构子种：繁殖期见于北堤与芦汀东侧的潮线柳莺。', 'TL-042', '2026-11-01', NULL),
  ('TL-042B', '西岸潮线柳莺', '柳莺类', '虚构子种：繁殖期见于外滩与旧盐田西侧的潮线柳莺。', 'TL-042', '2026-11-01', NULL);
