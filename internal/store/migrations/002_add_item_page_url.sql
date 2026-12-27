-- 002_add_item_page_url.sql：为产物增加可选的页面访问地址
ALTER TABLE items ADD COLUMN page_url TEXT NOT NULL DEFAULT '';
