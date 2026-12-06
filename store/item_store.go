package store

import (
	"context"
	"errors"
	"fmt"
)

type StoreListItemsParams struct {
	FeedID          interface{}
	IsRead          interface{}
	TagID           interface{}
	Since           interface{}
	CreatedAtCursor interface{}
	IDCursor        interface{}
	Limit           int64
	IsBlocked       interface{}
}

func (s *Store) ListItems(ctx context.Context, params StoreListItemsParams) ([]ListItemsRow, error) {
	if (params.CreatedAtCursor != nil && params.IDCursor == nil) || (params.CreatedAtCursor == nil && params.IDCursor != nil) {
		return nil, errors.New("both created_at_cursor and id_cursor must be provided together for pagination")
	}

	since, err := toOptionalString(params.Since)
	if err != nil {
		return nil, fmt.Errorf("invalid since parameter: %w", err)
	}
	createdAtCursor, err := toOptionalString(params.CreatedAtCursor)
	if err != nil {
		return nil, fmt.Errorf("invalid created_at_cursor parameter: %w", err)
	}
	idCursor, err := toOptionalString(params.IDCursor)
	if err != nil {
		return nil, fmt.Errorf("invalid id_cursor parameter: %w", err)
	}

	if isReadVal, ok, err := toOptionalInt64(params.IsRead); err != nil {
		return nil, fmt.Errorf("invalid is_read parameter: %w", err)
	} else if ok {
		rows, err := s.ListItemsByReadStatus(ctx, ListItemsByReadStatusParams{
			IsRead:          isReadVal,
			Since:           since,
			CreatedAtCursor: createdAtCursor,
			IDCursor:        idCursor,
			FeedID:          params.FeedID,
			TagID:           params.TagID,
			IsBlocked:       params.IsBlocked,
			Limit:           params.Limit,
		})
		if err != nil {
			return nil, err
		}
		result := make([]ListItemsRow, len(rows))
		for i, r := range rows {
			result[i] = ListItemsRow(r)
		}
		return result, nil
	}

	arg := ListItemsParams{
		FeedID:          params.FeedID,
		IsRead:          params.IsRead,
		TagID:           params.TagID,
		Since:           since,
		CreatedAtCursor: createdAtCursor,
		IDCursor:        idCursor,
		Limit:           params.Limit,
		IsBlocked:       params.IsBlocked,
	}
	return s.Queries.ListItems(ctx, arg)
}

func toOptionalString(v any) (*string, error) {
	if v == nil {
		return nil, nil
	}
	switch val := v.(type) {
	case string:
		return &val, nil
	case *string:
		return val, nil
	default:
		return nil, fmt.Errorf("expected string or *string, got %T", v)
	}
}

func toOptionalInt64(v any) (int64, bool, error) {
	if v == nil {
		return 0, false, nil
	}
	switch val := v.(type) {
	case int64:
		return val, true, nil
	case *int64:
		if val == nil {
			return 0, false, nil
		}
		return *val, true, nil
	case int:
		return int64(val), true, nil
	case *int:
		if val == nil {
			return 0, false, nil
		}
		return int64(*val), true, nil
	case bool:
		if val {
			return 1, true, nil
		}
		return 0, true, nil
	case *bool:
		if val == nil {
			return 0, false, nil
		}
		if *val {
			return 1, true, nil
		}
		return 0, true, nil
	default:
		return 0, false, fmt.Errorf("expected int64/int/bool, got %T", v)
	}
}

type StoreCountItemsParams struct {
	FeedID    interface{}
	IsRead    interface{}
	TagID     interface{}
	Since     interface{}
	IsBlocked interface{}
}

func (s *Store) CountItems(ctx context.Context, params StoreCountItemsParams) (int64, error) {
	return s.Queries.CountItems(ctx, CountItemsParams(params))
}

func (s *Store) GetItem(ctx context.Context, id string) (GetItemRow, error) {
	return s.Queries.GetItem(ctx, id)
}

func (s *Store) ListItemRead(ctx context.Context, params ListItemReadParams) ([]ListItemReadRow, error) {
	if (params.UpdatedAtCursor != nil && params.ItemIDCursor == nil) || (params.UpdatedAtCursor == nil && params.ItemIDCursor != nil) {
		return nil, errors.New("both UpdatedAtCursor and ItemIDCursor must be provided together for pagination")
	}
	return s.Queries.ListItemRead(ctx, params)
}
