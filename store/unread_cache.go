package store

import (
	"context"
	"maps"
	"sync"
)

type unreadCountCache struct {
	mu          sync.RWMutex
	valid       bool
	writeGen    uint64
	dataVersion int64
	perTag      map[string]int64
	total       int64
}

func (s *Store) bumpWriteGen() {
	s.writeGen.Add(1)
}

// InvalidateUnreadCountCache explicitly invalidates the cached unread counts.
func (s *Store) InvalidateUnreadCountCache() {
	s.bumpWriteGen()
}

func (s *Store) currentDataVersion(ctx context.Context) (int64, error) {
	if s.DB == nil {
		return 0, nil
	}
	var dv int64
	if err := s.DB.QueryRowContext(ctx, "PRAGMA data_version").Scan(&dv); err != nil {
		return 0, err
	}
	return dv, nil
}

func (s *Store) getUnreadCountSnapshot(ctx context.Context) (map[string]int64, int64, error) {
	genBefore := s.writeGen.Load()
	dvBefore, err := s.currentDataVersion(ctx)
	if err != nil {
		return nil, 0, err
	}

	s.unreadCache.mu.RLock()
	if s.unreadCache.valid && s.unreadCache.writeGen == genBefore && s.unreadCache.dataVersion == dvBefore {
		perTag := maps.Clone(s.unreadCache.perTag)
		total := s.unreadCache.total
		s.unreadCache.mu.RUnlock()
		return perTag, total, nil
	}
	s.unreadCache.mu.RUnlock()

	rows, err := s.Queries.CountUnreadItemsPerTag(ctx)
	if err != nil {
		return nil, 0, err
	}
	total, err := s.Queries.CountTotalUnreadItems(ctx)
	if err != nil {
		return nil, 0, err
	}

	perTag := make(map[string]int64, len(rows))
	for _, r := range rows {
		perTag[r.TagID] = r.Count
	}
	s.unreadCacheLoads.Add(1)

	// Only store in cache if no write occurred while we were loading.
	if s.writeGen.Load() == genBefore {
		s.unreadCache.mu.Lock()
		if s.writeGen.Load() == genBefore {
			s.unreadCache.perTag = maps.Clone(perTag)
			s.unreadCache.total = total
			s.unreadCache.writeGen = genBefore
			s.unreadCache.dataVersion = dvBefore
			s.unreadCache.valid = true
		}
		s.unreadCache.mu.Unlock()
	}

	return perTag, total, nil
}

// CountUnreadItemsPerTag returns unread item counts per tag, backed by the store's unread count cache.
func (s *Store) CountUnreadItemsPerTag(ctx context.Context) ([]CountUnreadItemsPerTagRow, error) {
	perTag, _, err := s.getUnreadCountSnapshot(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]CountUnreadItemsPerTagRow, 0, len(perTag))
	for tagID, count := range perTag {
		rows = append(rows, CountUnreadItemsPerTagRow{
			TagID: tagID,
			Count: count,
		})
	}
	return rows, nil
}

// CountTotalUnreadItems returns the total unread item count, backed by the store's unread count cache.
func (s *Store) CountTotalUnreadItems(ctx context.Context) (int64, error) {
	_, total, err := s.getUnreadCountSnapshot(ctx)
	if err != nil {
		return 0, err
	}
	return total, nil
}
