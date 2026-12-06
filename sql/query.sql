-- name: GetFeed :one
SELECT
  f.*,
  ff.last_fetched_at,
  ff.next_fetch
FROM
  feeds f
LEFT JOIN
  feed_fetcher ff ON f.id = ff.feed_id
WHERE
  f.id = ?;

-- name: GetFeedByURL :one
SELECT
  f.*,
  ff.last_fetched_at,
  ff.next_fetch
FROM
  feeds f
LEFT JOIN
  feed_fetcher ff ON f.id = ff.feed_id
WHERE
  f.url = ?;

-- name: ListFeeds :many
SELECT
  f.*,
  ff.last_fetched_at,
  ff.next_fetch
FROM
  feeds f
LEFT JOIN
  feed_fetcher ff ON f.id = ff.feed_id
WHERE
  (sqlc.narg('tag_id') IS NULL OR EXISTS (
    SELECT 1 FROM feed_tags ft WHERE ft.feed_id = f.id AND ft.tag_id = sqlc.narg('tag_id')
  ))
ORDER BY
  f.updated_at ASC;

-- name: ListFeedsByIDs :many
SELECT
  f.*,
  ff.last_fetched_at,
  ff.next_fetch
FROM
  feeds f
LEFT JOIN
  feed_fetcher ff ON f.id = ff.feed_id
WHERE
  f.id IN (sqlc.slice('ids'));

-- name: CreateFeed :one
INSERT INTO feeds (
  id,
  url,
  link,
  title,
  description,
  lang,
  image_url,
  copyright,
  feed_type,
  feed_version
) VALUES (
  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
RETURNING *;

-- name: UpdateFeed :one
UPDATE
  feeds
SET
  link = COALESCE(?, link),
  title = COALESCE(?, title),
  description = COALESCE(?, description),
  lang = COALESCE(?, lang),
  image_url = COALESCE(?, image_url),
  copyright = COALESCE(?, copyright),
  feed_type = COALESCE(?, feed_type),
  feed_version = COALESCE(?, feed_version),
  updated_at = (strftime('%FT%TZ', 'now'))
WHERE
  id = ?
RETURNING *;

-- name: DeleteFeed :exec
DELETE FROM
  feeds
WHERE
  id = ?;

-- name: CreateItem :one
INSERT INTO items (
  id,
  url,
  title,
  description,
  published_at,
  author,
  guid,
  content,
  image_url,
  categories
) VALUES (
  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
ON CONFLICT(url) DO UPDATE SET
  title = excluded.title,
  description = excluded.description,
  author = excluded.author,
  guid = excluded.guid,
  content = excluded.content,
  image_url = excluded.image_url,
  categories = excluded.categories,
  updated_at = (strftime('%FT%TZ', 'now'))
RETURNING *;

-- name: CreateFeedItem :exec
INSERT INTO feed_items (
  feed_id,
  item_id,
  published_at
) VALUES (
  ?, ?, ?
)
ON CONFLICT(feed_id, item_id) DO UPDATE SET
  published_at = excluded.published_at,
  updated_at = (strftime('%FT%TZ', 'now'));

-- name: CreateItemRead :exec
INSERT INTO item_reads (
  item_id
) VALUES (
  ?
)
ON CONFLICT(item_id) DO NOTHING;

-- name: MarkFeedFetched :exec
INSERT INTO feed_fetcher (
  feed_id,
  last_fetched_at,
  next_fetch
) VALUES (
  ?, ?, ?
)
ON CONFLICT(feed_id) DO UPDATE SET
  last_fetched_at = COALESCE(excluded.last_fetched_at, feed_fetcher.last_fetched_at),
  next_fetch = COALESCE(excluded.next_fetch, feed_fetcher.next_fetch),
  updated_at = (strftime('%FT%TZ', 'now'));

-- name: GetItem :one
SELECT
  i.id,
  i.url,
  i.title,
  i.description,
  i.published_at,
  i.author,
  i.guid,
  i.content,
  i.image_url,
  i.categories,
  i.created_at,
  fi.feed_id,
  CAST(COALESCE(ir.is_read, 0) AS INTEGER) AS is_read
FROM
  items i
JOIN
  feed_items fi ON i.id = fi.item_id
LEFT JOIN
  item_reads ir ON i.id = ir.item_id
WHERE
  i.id = ?;

-- name: ListItems :many
SELECT
  i.id,
  i.url,
  i.title,
  CAST(COALESCE(SUBSTR(i.description, 1, 140), '') AS TEXT) AS description,
  i.published_at,
  i.author,
  i.guid,
  i.content,
  i.image_url,
  i.categories,
  i.created_at,
  CAST((SELECT fi.feed_id FROM feed_items fi WHERE fi.item_id = i.id LIMIT 1) AS TEXT) AS feed_id,
  CAST(COALESCE((SELECT ir.is_read FROM item_reads ir WHERE ir.item_id = i.id), 0) AS INTEGER) AS is_read
FROM
  items i
WHERE
  i.created_at >= COALESCE(sqlc.narg('since'), '') AND
  (i.created_at, i.id) > (COALESCE(sqlc.narg('created_at_cursor'), ''), COALESCE(sqlc.narg('id_cursor'), '')) AND
  EXISTS (SELECT 1 FROM feed_items fi WHERE fi.item_id = i.id) AND
  (sqlc.narg('feed_id') IS NULL OR EXISTS (SELECT 1 FROM feed_items fi WHERE fi.item_id = i.id AND fi.feed_id = sqlc.narg('feed_id'))) AND
  (sqlc.narg('is_read') IS NULL OR COALESCE((SELECT ir.is_read FROM item_reads ir WHERE ir.item_id = i.id), 0) = sqlc.narg('is_read')) AND
  (sqlc.narg('tag_id') IS NULL OR EXISTS (
    SELECT 1 FROM feed_items fi
    JOIN feed_tags ft ON fi.feed_id = ft.feed_id
    WHERE fi.item_id = i.id AND ft.tag_id = sqlc.narg('tag_id')
  )) AND
  (sqlc.narg('is_blocked') IS NULL OR (CASE WHEN EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = i.id) THEN 1 ELSE 0 END = sqlc.narg('is_blocked')))
ORDER BY
  i.created_at ASC,
  i.id ASC
LIMIT sqlc.arg('limit');

-- name: ListItemsByReadStatus :many
SELECT
  i.id,
  i.url,
  i.title,
  CAST(COALESCE(SUBSTR(i.description, 1, 140), '') AS TEXT) AS description,
  i.published_at,
  i.author,
  i.guid,
  i.content,
  i.image_url,
  i.categories,
  i.created_at,
  CAST((SELECT fi.feed_id FROM feed_items fi WHERE fi.item_id = ir.item_id LIMIT 1) AS TEXT) AS feed_id,
  CAST(ir.is_read AS INTEGER) AS is_read
FROM
  item_reads ir
JOIN
  items i ON i.id = ir.item_id
WHERE
  ir.is_read = sqlc.arg('is_read') AND
  ir.item_created_at >= COALESCE(sqlc.narg('since'), '') AND
  (ir.item_created_at, ir.item_id) > (COALESCE(sqlc.narg('created_at_cursor'), ''), COALESCE(sqlc.narg('id_cursor'), '')) AND
  EXISTS (SELECT 1 FROM feed_items fi WHERE fi.item_id = ir.item_id) AND
  (sqlc.narg('feed_id') IS NULL OR EXISTS (SELECT 1 FROM feed_items fi WHERE fi.item_id = ir.item_id AND fi.feed_id = sqlc.narg('feed_id'))) AND
  (sqlc.narg('tag_id') IS NULL OR EXISTS (
    SELECT 1 FROM feed_items fi
    JOIN feed_tags ft ON fi.feed_id = ft.feed_id
    WHERE fi.item_id = ir.item_id AND ft.tag_id = sqlc.narg('tag_id')
  )) AND
  (sqlc.narg('is_blocked') IS NULL OR (CASE WHEN EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = ir.item_id) THEN 1 ELSE 0 END = sqlc.narg('is_blocked')))
ORDER BY
  ir.item_created_at ASC,
  ir.item_id ASC
LIMIT sqlc.arg('limit');

-- name: ListRecentItemPublishedDates :many
SELECT
  published_at
FROM
  feed_items
WHERE
  feed_id = ? AND published_at IS NOT NULL
ORDER BY
  published_at DESC
LIMIT ?;

-- name: ListRecentItemHybridDates :many
SELECT
  strftime('%FT%TZ', datetime(COALESCE(published_at, created_at))) AS timestamp
FROM
  feed_items
WHERE
  feed_id = ?
ORDER BY
  datetime(COALESCE(published_at, created_at)) DESC
LIMIT ?;

-- name: CountUnreadItemsPerFeed :many
SELECT
  fi.feed_id,
  COUNT(DISTINCT fi.item_id) AS count
FROM
  item_reads ir
JOIN
  feed_items fi ON ir.item_id = fi.item_id
WHERE
  ir.is_read = 0 AND
  NOT EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = fi.item_id)
GROUP BY
  fi.feed_id;

-- name: CountUnreadItemsPerTag :many
SELECT
  ft.tag_id,
  COUNT(DISTINCT fi.item_id) AS count
FROM
  item_reads ir
JOIN
  feed_items fi ON ir.item_id = fi.item_id
JOIN
  feed_tags ft ON fi.feed_id = ft.feed_id
WHERE
  ir.is_read = 0 AND
  NOT EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = ir.item_id)
GROUP BY
  ft.tag_id;

-- name: CountFeedsPerTag :many
SELECT
  ft.tag_id,
  COUNT(DISTINCT ft.feed_id) AS count
FROM
  feed_tags ft
GROUP BY
  ft.tag_id;

-- name: CountTotalUnreadItems :one
SELECT
  COUNT(*) AS count
FROM
  item_reads ir
WHERE
  ir.is_read = 0 AND
  EXISTS (SELECT 1 FROM feed_items fi WHERE fi.item_id = ir.item_id) AND
  NOT EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = ir.item_id);

-- name: CountItems :one
SELECT
  COUNT(DISTINCT i.id)
FROM
  items i
JOIN
  feed_items fi ON i.id = fi.item_id
LEFT JOIN
  item_reads ir ON i.id = ir.item_id
LEFT JOIN
  item_blocks ib ON i.id = ib.item_id
WHERE
  (sqlc.narg('feed_id') IS NULL OR fi.feed_id = sqlc.narg('feed_id')) AND
  (sqlc.narg('is_read') IS NULL OR COALESCE(ir.is_read, 0) = sqlc.narg('is_read')) AND
  (sqlc.narg('tag_id') IS NULL OR EXISTS (
    SELECT 1 FROM feed_tags ft WHERE ft.feed_id = fi.feed_id AND ft.tag_id = sqlc.narg('tag_id')
  )) AND
  (sqlc.narg('since') IS NULL OR i.created_at >= sqlc.narg('since')) AND
  (sqlc.narg('is_blocked') IS NULL OR (CASE WHEN ib.item_id IS NOT NULL THEN 1 ELSE 0 END = sqlc.narg('is_blocked')));


-- name: ListItemRead :many
SELECT
  item_id,
  is_read,
  updated_at
FROM
  item_reads
WHERE
  (updated_at, item_id) > (
    CASE
      WHEN sqlc.narg('updated_at_cursor') IS NOT NULL AND sqlc.narg('item_id_cursor') IS NOT NULL
        THEN sqlc.narg('updated_at_cursor')
      ELSE COALESCE(sqlc.narg('updated_after'), '')
    END,
    CASE
      WHEN sqlc.narg('updated_at_cursor') IS NOT NULL AND sqlc.narg('item_id_cursor') IS NOT NULL
        THEN sqlc.narg('item_id_cursor')
      ELSE ''
    END
  )
ORDER BY
  updated_at ASC,
  item_id ASC
LIMIT sqlc.arg('limit');


-- name: SetItemRead :one
INSERT INTO item_reads (
  item_id,
  is_read,
  read_at
) VALUES (
  ?, ?, ?
)
ON CONFLICT(item_id) DO UPDATE SET
  is_read = excluded.is_read,
  read_at = excluded.read_at,
  updated_at = (strftime('%FT%TZ', 'now'))
RETURNING *;

-- name: CreateTag :one
INSERT INTO tags (
  id,
  name
) VALUES (
  ?, ?
)
ON CONFLICT(name) DO UPDATE SET
  name = excluded.name
RETURNING *;

-- name: GetTagByName :one
SELECT
  *
FROM
  tags
WHERE
  name = ?;

-- name: ListTags :many
SELECT
  *
FROM
  tags
ORDER BY
  updated_at ASC;

-- name: DeleteTag :exec
DELETE FROM
  tags
WHERE
  id = ?;

-- name: CreateFeedTag :exec
INSERT INTO feed_tags (
  feed_id,
  tag_id
) VALUES (
  ?, ?
)
ON CONFLICT(feed_id, tag_id) DO NOTHING;

-- name: DeleteFeedTags :exec
DELETE FROM
  feed_tags
WHERE
  feed_id = ?;

-- name: DeleteFeedTag :exec
DELETE FROM
  feed_tags
WHERE
  feed_id = ? AND tag_id = ?;

-- name: ListTagsByFeedId :many
SELECT
  t.*
FROM
  tags t
JOIN
  feed_tags ft ON t.id = ft.tag_id
WHERE
  ft.feed_id = ?
ORDER BY
  t.name ASC;

-- name: ListTagsByFeedIDs :many
SELECT
  ft.feed_id,
  t.*
FROM
  tags t
JOIN
  feed_tags ft ON t.id = ft.tag_id
WHERE
  ft.feed_id IN (sqlc.slice('feed_ids'))
ORDER BY
  t.name ASC;

-- name: ListItemFeeds :many
SELECT
  fi.feed_id,
  f.title AS feed_title,
  fi.published_at,
  fi.created_at
FROM
  feed_items fi
JOIN
  feeds f ON fi.feed_id = f.id
WHERE
  fi.item_id = ?
ORDER BY
  fi.created_at ASC,
  fi.feed_id ASC;

-- name: ListFeedTags :many
SELECT
  feed_id,
  tag_id
FROM
  feed_tags
WHERE
  (sqlc.narg('feed_id') IS NULL OR feed_id = sqlc.narg('feed_id'))
  AND (sqlc.narg('tag_id') IS NULL OR tag_id = sqlc.narg('tag_id'));

-- name: GetFeedFetcher :one
SELECT
  *
FROM
  feed_fetcher
WHERE
  feed_id = ?;

-- name: UpsertFeedFetcher :one
INSERT INTO feed_fetcher (
  feed_id,
  etag,
  last_modified,
  last_fetched_at,
  next_fetch
) VALUES (
  ?, ?, ?, ?, ?
)
ON CONFLICT(feed_id) DO UPDATE SET
  etag = excluded.etag,
  last_modified = excluded.last_modified,
  last_fetched_at = COALESCE(excluded.last_fetched_at, feed_fetcher.last_fetched_at),
  next_fetch = COALESCE(excluded.next_fetch, feed_fetcher.next_fetch),
  updated_at = (strftime('%FT%TZ', 'now'))
RETURNING *;

-- name: DeleteFeedFetcher :exec
DELETE FROM
  feed_fetcher
WHERE
  feed_id = ?;

-- name: ListFeedsToFetch :many
SELECT
  f.*,
  ff.last_fetched_at,
  ff.next_fetch,
  ff.etag,
  ff.last_modified
FROM
  feeds f
LEFT JOIN
  feed_fetcher ff ON f.id = ff.feed_id
WHERE
  ff.next_fetch IS NULL OR ff.next_fetch <= (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
ORDER BY
  ff.next_fetch ASC;

-- name: CreateURLParsingRule :one
INSERT INTO url_parsing_rules (
  id,
  domain,
  rule_type,
  pattern
) VALUES (
  ?, ?, ?, ?
)
RETURNING *;

-- name: GetURLParsingRuleByDomain :one
SELECT
  *
FROM
  url_parsing_rules
WHERE
  domain = ? AND rule_type = ?;

-- name: ListURLParsingRules :many
SELECT
  *
FROM
  url_parsing_rules
ORDER BY
  domain ASC, rule_type ASC;

-- name: GetURLParsingRule :one
SELECT
  *
FROM
  url_parsing_rules
WHERE
  id = ?;

-- name: DeleteURLParsingRule :exec
DELETE FROM
  url_parsing_rules
WHERE
  id = ?;

-- name: CreateItemBlockRule :one
INSERT INTO item_block_rules (
  id,
  rule_type,
  rule_value,
  domain
) VALUES (
  ?, ?, ?, ?
)
RETURNING *;

-- name: GetItemBlockRuleByValue :one
SELECT
  *
FROM
  item_block_rules
WHERE
  rule_type = ? AND 
  rule_value = ? AND 
  domain = ?;

-- name: ListItemBlockRules :many
SELECT
  *
FROM
  item_block_rules
ORDER BY
  rule_type ASC, rule_value ASC;

-- name: DeleteItemBlockRule :exec
DELETE FROM
  item_block_rules
WHERE
  id = ?;

-- name: CreateItemBlock :exec
INSERT INTO item_blocks (
  item_id,
  rule_id
) VALUES (
  ?, ?
)
ON CONFLICT(item_id, rule_id) DO NOTHING;

-- name: ListItemBlocks :many
SELECT
  *
FROM
  item_blocks
WHERE
  item_id = ?;

-- name: DeleteItemBlocksByRuleID :exec
DELETE FROM
  item_blocks
WHERE
  rule_id = ?;

-- name: ListItemsForBlocking :many
SELECT DISTINCT
  i.id, i.url, i.title, i.description, i.published_at, i.author, i.guid, i.content, i.image_url, i.categories, i.created_at, i.updated_at,
  CAST(COALESCE(ir.is_read, 0) AS INTEGER) AS is_read
FROM
  items i
LEFT JOIN
  item_reads ir ON i.id = ir.item_id;

-- name: GetFeedUpdateDistribution :many
SELECT
  CAST(strftime('%w', CASE WHEN published_at IS NOT NULL THEN published_at ELSE created_at END) AS INTEGER) as day_of_week,
  CAST(strftime('%H', CASE WHEN published_at IS NOT NULL THEN published_at ELSE created_at END) AS INTEGER) as hour_of_day,
  COUNT(*) as count
FROM
  feed_items
WHERE
  feed_id = ? AND
  datetime(CASE WHEN published_at IS NOT NULL THEN published_at ELSE created_at END) >= datetime('now', '-14 days')
GROUP BY
  day_of_week, hour_of_day;


-- name: CountUnreadItemsByFeedID :one
SELECT
  COUNT(DISTINCT fi.item_id) AS count
FROM
  feed_items fi
LEFT JOIN
  item_reads ir ON fi.item_id = ir.item_id
WHERE
  fi.feed_id = ? AND
  COALESCE(ir.is_read, 0) = 0 AND
  NOT EXISTS (SELECT 1 FROM item_blocks ib WHERE ib.item_id = fi.item_id);

-- name: CreateIgnoreWindow :one
INSERT INTO ignore_windows (
  id,
  name,
  start_time,
  end_time,
  days_of_week,
  timezone
) VALUES (
  ?, ?, ?, ?, ?, ?
)
RETURNING *;

-- name: GetIgnoreWindow :one
SELECT * FROM ignore_windows WHERE id = ?;

-- name: ListIgnoreWindows :many
SELECT * FROM ignore_windows ORDER BY name ASC;

-- name: UpdateIgnoreWindow :one
UPDATE ignore_windows
SET
  name = COALESCE(?, name),
  start_time = COALESCE(?, start_time),
  end_time = COALESCE(?, end_time),
  days_of_week = COALESCE(?, days_of_week),
  timezone = COALESCE(?, timezone),
  updated_at = (strftime('%FT%TZ', 'now'))
WHERE id = ?
RETURNING *;

-- name: DeleteIgnoreWindow :exec
DELETE FROM ignore_windows WHERE id = ?;

-- name: ListFeedIgnoreWindows :many
SELECT feed_id, ignore_window_id FROM feed_ignore_windows
WHERE
  (sqlc.narg('feed_id') IS NULL OR feed_id = sqlc.narg('feed_id'))
  AND (sqlc.narg('ignore_window_id') IS NULL OR ignore_window_id = sqlc.narg('ignore_window_id'));

-- name: ListIgnoreWindowsByFeedID :many
SELECT iw.* FROM ignore_windows iw
JOIN feed_ignore_windows fiw ON iw.id = fiw.ignore_window_id
WHERE fiw.feed_id = ?
ORDER BY iw.name ASC;

-- name: CreateFeedIgnoreWindow :exec
INSERT INTO feed_ignore_windows (feed_id, ignore_window_id)
VALUES (?, ?)
ON CONFLICT(feed_id, ignore_window_id) DO NOTHING;

-- name: DeleteFeedIgnoreWindow :exec
DELETE FROM feed_ignore_windows
WHERE feed_id = ? AND ignore_window_id = ?;

-- name: DeleteFeedIgnoreWindowsByFeedID :exec
DELETE FROM feed_ignore_windows WHERE feed_id = ?;

-- name: ListTagIgnoreWindows :many
SELECT tag_id, ignore_window_id FROM tag_ignore_windows
WHERE
  (sqlc.narg('tag_id') IS NULL OR tag_id = sqlc.narg('tag_id'))
  AND (sqlc.narg('ignore_window_id') IS NULL OR ignore_window_id = sqlc.narg('ignore_window_id'));

-- name: ListIgnoreWindowsByTagID :many
SELECT iw.* FROM ignore_windows iw
JOIN tag_ignore_windows tiw ON iw.id = tiw.ignore_window_id
WHERE tiw.tag_id = ?
ORDER BY iw.name ASC;

-- name: CreateTagIgnoreWindow :exec
INSERT INTO tag_ignore_windows (tag_id, ignore_window_id)
VALUES (?, ?)
ON CONFLICT(tag_id, ignore_window_id) DO NOTHING;

-- name: DeleteTagIgnoreWindow :exec
DELETE FROM tag_ignore_windows
WHERE tag_id = ? AND ignore_window_id = ?;

-- name: DeleteTagIgnoreWindowsByTagID :exec
DELETE FROM tag_ignore_windows WHERE tag_id = ?;

-- name: ListActiveIgnoreWindowsForFeed :many
SELECT DISTINCT iw.*
FROM ignore_windows iw
LEFT JOIN feed_ignore_windows fiw ON iw.id = fiw.ignore_window_id AND fiw.feed_id = sqlc.arg('feed_id')
LEFT JOIN tag_ignore_windows tiw ON iw.id = tiw.ignore_window_id
LEFT JOIN feed_tags ft ON tiw.tag_id = ft.tag_id AND ft.feed_id = sqlc.arg('feed_id')
WHERE fiw.feed_id IS NOT NULL OR ft.feed_id IS NOT NULL
ORDER BY iw.name ASC;

-- name: UpsertItemEmbed :exec
INSERT INTO item_embeds (
  item_id,
  provider,
  embed_url,
  width,
  height
) VALUES (
  ?, ?, ?, ?, ?
)
ON CONFLICT(item_id) DO UPDATE SET
  provider = excluded.provider,
  embed_url = excluded.embed_url,
  width = excluded.width,
  height = excluded.height,
  updated_at = (strftime('%FT%TZ', 'now'));

-- name: GetItemEmbed :one
SELECT
  item_id,
  provider,
  embed_url,
  width,
  height,
  created_at,
  updated_at
FROM
  item_embeds
WHERE
  item_id = ?;

-- name: ItemExistsByURL :one
SELECT EXISTS(SELECT 1 FROM items WHERE url = ?) AS exists_flag;

