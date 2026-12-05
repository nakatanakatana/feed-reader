package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/nakatanakatana/feed-reader/internal/telemetry"
	"github.com/nakatanakatana/feed-reader/store"
)

const (
	speakerDeckProviderName   = "speakerdeck"
	speakerDeckOEmbedEndpoint = "https://speakerdeck.com/oembed.json"
	defaultEmbedTimeout       = 5 * time.Second
	maxOEmbedResponseBytes    = 1 << 20 // 1 MiB
)

// EmbedResolver resolves embed metadata for a feed item URL.
type EmbedResolver interface {
	Resolve(ctx context.Context, itemURL string) (*store.ItemEmbedInput, error)
}

// EmbedProvider handles embed resolution for a specific site.
type EmbedProvider interface {
	Name() string
	Matches(u *url.URL) bool
	Resolve(ctx context.Context, client *http.Client, itemURL string) (*store.ItemEmbedInput, error)
}

// RegistryEmbedResolver dispatches URLs to the first matching EmbedProvider.
type RegistryEmbedResolver struct {
	client    *http.Client
	providers []EmbedProvider
}

// NewRegistryEmbedResolver constructs a RegistryEmbedResolver with the given HTTP client and providers.
func NewRegistryEmbedResolver(client *http.Client, providers ...EmbedProvider) *RegistryEmbedResolver {
	if client == nil {
		client = &http.Client{
			Timeout: defaultEmbedTimeout,
			Transport: telemetry.NewHTTPTransport(&userAgentTransport{
				base: http.DefaultTransport,
				ua:   UserAgent,
			}),
		}
	}
	return &RegistryEmbedResolver{
		client:    client,
		providers: providers,
	}
}

// NewDefaultEmbedResolver creates an EmbedResolver configured with the built-in providers.
func NewDefaultEmbedResolver() *RegistryEmbedResolver {
	return NewRegistryEmbedResolver(nil, NewSpeakerDeckEmbedProvider())
}

// Resolve finds a matching provider for itemURL and resolves its embed metadata.
// Returns (nil, nil) when no provider matches.
func (r *RegistryEmbedResolver) Resolve(ctx context.Context, itemURL string) (*store.ItemEmbedInput, error) {
	parsed, err := url.Parse(strings.TrimSpace(itemURL))
	if err != nil {
		return nil, nil
	}
	for _, provider := range r.providers {
		if provider.Matches(parsed) {
			return provider.Resolve(ctx, r.client, itemURL)
		}
	}
	return nil, nil
}

// SpeakerDeckEmbedProvider resolves Speaker Deck presentation embeds via oEmbed.
type SpeakerDeckEmbedProvider struct {
	endpoint string
}

// NewSpeakerDeckEmbedProvider creates a SpeakerDeckEmbedProvider using the production oEmbed endpoint.
func NewSpeakerDeckEmbedProvider() *SpeakerDeckEmbedProvider {
	return &SpeakerDeckEmbedProvider{endpoint: speakerDeckOEmbedEndpoint}
}

// NewSpeakerDeckEmbedProviderWithEndpoint creates a SpeakerDeckEmbedProvider with a custom endpoint (for testing).
func NewSpeakerDeckEmbedProviderWithEndpoint(endpoint string) *SpeakerDeckEmbedProvider {
	return &SpeakerDeckEmbedProvider{endpoint: endpoint}
}

func (p *SpeakerDeckEmbedProvider) Name() string {
	return speakerDeckProviderName
}

var speakerDeckReservedPaths = map[string]struct{}{
	"about":       {},
	"c":           {},
	"categories":  {},
	"dmca":        {},
	"features":    {},
	"oembed.json": {},
	"p":           {},
	"player":      {},
	"privacy":     {},
	"pro":         {},
	"search":      {},
	"signin":      {},
	"signup":      {},
	"tos":         {},
}

func (p *SpeakerDeckEmbedProvider) Matches(u *url.URL) bool {
	if u == nil {
		return false
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host != "speakerdeck.com" && host != "www.speakerdeck.com" {
		return false
	}
	_, _, ok := parseSpeakerDeckPresentationPath(u.Path)
	return ok
}

func parseSpeakerDeckPresentationPath(rawPath string) (user string, slug string, ok bool) {
	trimmed := strings.Trim(rawPath, "/")
	if trimmed == "" {
		return "", "", false
	}
	parts := strings.Split(trimmed, "/")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", false
	}
	if _, reserved := speakerDeckReservedPaths[strings.ToLower(parts[0])]; reserved {
		return "", "", false
	}
	return parts[0], parts[1], true
}

type oEmbedResponse struct {
	HTML   string `json:"html"`
	Width  int64  `json:"width"`
	Height int64  `json:"height"`
}

var (
	iframeSrcDoubleQuoteRe = regexp.MustCompile(`(?i)<iframe\b[^>]*\bsrc="([^"]+)"`)
	iframeSrcSingleQuoteRe = regexp.MustCompile(`(?i)<iframe\b[^>]*\bsrc='([^']+)'`)
	speakerDeckPlayerIDRe  = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
)

func (p *SpeakerDeckEmbedProvider) Resolve(ctx context.Context, client *http.Client, itemURL string) (*store.ItemEmbedInput, error) {
	parsed, err := url.Parse(strings.TrimSpace(itemURL))
	if err != nil {
		return nil, fmt.Errorf("invalid speakerdeck url: %w", err)
	}
	user, slug, ok := parseSpeakerDeckPresentationPath(parsed.Path)
	if !ok {
		return nil, nil
	}

	canonicalURL := fmt.Sprintf("https://speakerdeck.com/%s/%s", user, slug)
	endpointURL, err := url.Parse(p.endpoint)
	if err != nil {
		return nil, fmt.Errorf("invalid oembed endpoint: %w", err)
	}
	q := endpointURL.Query()
	q.Set("url", canonicalURL)
	endpointURL.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpointURL.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("build oembed request: %w", err)
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch speakerdeck oembed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("speakerdeck oembed returned status %d", resp.StatusCode)
	}

	var payload oEmbedResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxOEmbedResponseBytes)).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode speakerdeck oembed: %w", err)
	}

	embedURL, err := extractSpeakerDeckPlayerURL(payload.HTML)
	if err != nil {
		return nil, err
	}

	result := &store.ItemEmbedInput{
		Provider: speakerDeckProviderName,
		EmbedURL: embedURL,
	}
	if payload.Width > 0 {
		w := payload.Width
		result.Width = &w
	}
	if payload.Height > 0 {
		h := payload.Height
		result.Height = &h
	}
	return result, nil
}

func extractSpeakerDeckPlayerURL(htmlSnippet string) (string, error) {
	var rawSrc string
	if m := iframeSrcDoubleQuoteRe.FindStringSubmatch(htmlSnippet); len(m) == 2 {
		rawSrc = m[1]
	} else if m := iframeSrcSingleQuoteRe.FindStringSubmatch(htmlSnippet); len(m) == 2 {
		rawSrc = m[1]
	} else {
		return "", fmt.Errorf("speakerdeck oembed html missing iframe src")
	}

	rawSrc = strings.TrimSpace(rawSrc)
	if strings.HasPrefix(rawSrc, "//") {
		rawSrc = "https:" + rawSrc
	}

	parsed, err := url.Parse(rawSrc)
	if err != nil {
		return "", fmt.Errorf("invalid speakerdeck iframe src: %w", err)
	}
	if parsed.Scheme != "https" {
		return "", fmt.Errorf("unexpected speakerdeck iframe scheme: %q", parsed.Scheme)
	}
	host := strings.ToLower(parsed.Hostname())
	if host != "speakerdeck.com" && host != "www.speakerdeck.com" {
		return "", fmt.Errorf("unexpected speakerdeck iframe host: %q", host)
	}
	trimmedPath := strings.Trim(parsed.Path, "/")
	parts := strings.Split(trimmedPath, "/")
	if len(parts) != 2 || parts[0] != "player" || !speakerDeckPlayerIDRe.MatchString(parts[1]) {
		return "", fmt.Errorf("unexpected speakerdeck iframe path: %q", parsed.Path)
	}

	return fmt.Sprintf("https://speakerdeck.com/player/%s", parts[1]), nil
}
