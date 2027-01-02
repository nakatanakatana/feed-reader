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

	"github.com/nakatanakatana/feed-reader/store"
)

const (
	speakerDeckProviderName    = "speakerdeck"
	speakerDeckOEmbedEndpoint  = "https://speakerdeck.com/oembed.json"
	docswellProviderName       = "docswell"
	docswellOEmbedEndpoint     = "https://www.docswell.com/service/oembed"
	googleSlidesProviderName   = "google_slides"
	googleSlidesDefaultBaseURL = "https://docs.google.com"
	defaultEmbedTimeout        = 5 * time.Second
	maxOEmbedResponseBytes     = 1 << 20 // 1 MiB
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
			Transport: &userAgentTransport{
				base: http.DefaultTransport,
				ua:   UserAgent,
			},
		}
	}
	return &RegistryEmbedResolver{
		client:    client,
		providers: providers,
	}
}

// NewDefaultEmbedResolver creates an EmbedResolver configured with the built-in providers.
func NewDefaultEmbedResolver() *RegistryEmbedResolver {
	return NewRegistryEmbedResolver(
		nil,
		NewSpeakerDeckEmbedProvider(),
		NewDocswellEmbedProvider(),
		NewGoogleSlidesEmbedProvider(),
	)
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
	dataSrcDoubleQuoteRe   = regexp.MustCompile(`(?i)\bdata-src="([^"]+)"`)
	dataSrcSingleQuoteRe   = regexp.MustCompile(`(?i)\bdata-src='([^']+)'`)
	embedIDRe              = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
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
	if len(parts) != 2 || parts[0] != "player" || !embedIDRe.MatchString(parts[1]) {
		return "", fmt.Errorf("unexpected speakerdeck iframe path: %q", parsed.Path)
	}

	return fmt.Sprintf("https://speakerdeck.com/player/%s", parts[1]), nil
}

// DocswellEmbedProvider resolves Docswell presentation embeds via oEmbed.
type DocswellEmbedProvider struct {
	endpoint string
}

// NewDocswellEmbedProvider creates a DocswellEmbedProvider using the production oEmbed endpoint.
func NewDocswellEmbedProvider() *DocswellEmbedProvider {
	return &DocswellEmbedProvider{endpoint: docswellOEmbedEndpoint}
}

// NewDocswellEmbedProviderWithEndpoint creates a DocswellEmbedProvider with a custom endpoint (for testing).
func NewDocswellEmbedProviderWithEndpoint(endpoint string) *DocswellEmbedProvider {
	return &DocswellEmbedProvider{endpoint: endpoint}
}

func (p *DocswellEmbedProvider) Name() string {
	return docswellProviderName
}

func (p *DocswellEmbedProvider) Matches(u *url.URL) bool {
	if u == nil {
		return false
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host != "docswell.com" && host != "www.docswell.com" {
		return false
	}
	_, _, ok := parseDocswellPresentationPath(u.Path)
	return ok
}

func parseDocswellPresentationPath(rawPath string) (user string, slideSlug string, ok bool) {
	trimmed := strings.Trim(rawPath, "/")
	if trimmed == "" {
		return "", "", false
	}
	parts := strings.Split(trimmed, "/")
	if len(parts) != 3 || strings.ToLower(parts[0]) != "s" || parts[1] == "" || parts[2] == "" {
		return "", "", false
	}
	return parts[1], parts[2], true
}

func (p *DocswellEmbedProvider) Resolve(ctx context.Context, client *http.Client, itemURL string) (*store.ItemEmbedInput, error) {
	parsed, err := url.Parse(strings.TrimSpace(itemURL))
	if err != nil {
		return nil, fmt.Errorf("invalid docswell url: %w", err)
	}
	user, slideSlug, ok := parseDocswellPresentationPath(parsed.Path)
	if !ok {
		return nil, nil
	}

	canonicalURL := fmt.Sprintf("https://www.docswell.com/s/%s/%s", user, slideSlug)
	endpointURL, err := url.Parse(p.endpoint)
	if err != nil {
		return nil, fmt.Errorf("invalid docswell oembed endpoint: %w", err)
	}
	q := endpointURL.Query()
	q.Set("url", canonicalURL)
	endpointURL.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpointURL.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("build docswell oembed request: %w", err)
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch docswell oembed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("docswell oembed returned status %d", resp.StatusCode)
	}

	var payload oEmbedResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxOEmbedResponseBytes)).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode docswell oembed: %w", err)
	}

	embedURL, err := extractDocswellEmbedURL(payload.HTML)
	if err != nil {
		return nil, err
	}

	result := &store.ItemEmbedInput{
		Provider: docswellProviderName,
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

func extractDocswellEmbedURL(htmlSnippet string) (string, error) {
	var rawSrc string
	for _, re := range []*regexp.Regexp{
		iframeSrcDoubleQuoteRe,
		iframeSrcSingleQuoteRe,
		dataSrcDoubleQuoteRe,
		dataSrcSingleQuoteRe,
	} {
		if m := re.FindStringSubmatch(htmlSnippet); len(m) == 2 {
			rawSrc = m[1]
			break
		}
	}
	if rawSrc == "" {
		return "", fmt.Errorf("docswell oembed html missing embed src")
	}

	rawSrc = strings.TrimSpace(rawSrc)
	if strings.HasPrefix(rawSrc, "//") {
		rawSrc = "https:" + rawSrc
	}

	parsed, err := url.Parse(rawSrc)
	if err != nil {
		return "", fmt.Errorf("invalid docswell embed src: %w", err)
	}
	if parsed.Scheme != "https" {
		return "", fmt.Errorf("unexpected docswell embed scheme: %q", parsed.Scheme)
	}
	host := strings.ToLower(parsed.Hostname())
	if host != "docswell.com" && host != "www.docswell.com" {
		return "", fmt.Errorf("unexpected docswell embed host: %q", host)
	}
	trimmedPath := strings.Trim(parsed.Path, "/")
	parts := strings.Split(trimmedPath, "/")
	if len(parts) != 3 || parts[0] != "slide" || !embedIDRe.MatchString(parts[1]) || parts[2] != "embed" {
		return "", fmt.Errorf("unexpected docswell embed path: %q", parsed.Path)
	}

	return fmt.Sprintf("https://www.docswell.com/slide/%s/embed", parts[1]), nil
}

// GoogleSlidesEmbedProvider resolves public Google Slides presentation embeds.
type GoogleSlidesEmbedProvider struct {
	baseURL string
}

// NewGoogleSlidesEmbedProvider creates a GoogleSlidesEmbedProvider using docs.google.com.
func NewGoogleSlidesEmbedProvider() *GoogleSlidesEmbedProvider {
	return &GoogleSlidesEmbedProvider{baseURL: googleSlidesDefaultBaseURL}
}

// NewGoogleSlidesEmbedProviderWithBaseURL creates a GoogleSlidesEmbedProvider with a custom base URL (for testing).
func NewGoogleSlidesEmbedProviderWithBaseURL(baseURL string) *GoogleSlidesEmbedProvider {
	return &GoogleSlidesEmbedProvider{baseURL: baseURL}
}

func (p *GoogleSlidesEmbedProvider) Name() string {
	return googleSlidesProviderName
}

var (
	googleSlidesStandardActions = map[string]struct{}{
		"edit":          {},
		"view":          {},
		"present":       {},
		"preview":       {},
		"embed":         {},
		"pub":           {},
		"htmlpresent":   {},
		"mobilepresent": {},
	}
	googleSlidesPublishedActions = map[string]struct{}{
		"pub":      {},
		"embed":    {},
		"pubembed": {},
	}
	digitsOnlyRe = regexp.MustCompile(`^[0-9]+$`)
)

func (p *GoogleSlidesEmbedProvider) Matches(u *url.URL) bool {
	if u == nil {
		return false
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	if strings.ToLower(u.Hostname()) != "docs.google.com" {
		return false
	}
	_, ok := parseGoogleSlidesPresentationPath(u.Path)
	return ok
}

func parseGoogleSlidesPresentationPath(rawPath string) (embedPath string, ok bool) {
	trimmed := strings.Trim(rawPath, "/")
	if trimmed == "" {
		return "", false
	}
	parts := strings.Split(trimmed, "/")
	if len(parts) < 3 || parts[0] != "presentation" {
		return "", false
	}

	rest := parts[1:]
	if len(rest) >= 3 && rest[0] == "u" && digitsOnlyRe.MatchString(rest[1]) {
		rest = rest[2:]
	}

	if len(rest) < 2 || rest[0] != "d" {
		return "", false
	}

	if rest[1] == "e" {
		if len(rest) != 4 {
			return "", false
		}
		pubID := rest[2]
		if !embedIDRe.MatchString(pubID) {
			return "", false
		}
		if _, allowed := googleSlidesPublishedActions[strings.ToLower(rest[3])]; !allowed {
			return "", false
		}
		return fmt.Sprintf("/presentation/d/e/%s/embed", pubID), true
	}

	if len(rest) != 2 && len(rest) != 3 {
		return "", false
	}
	presID := rest[1]
	if !embedIDRe.MatchString(presID) {
		return "", false
	}
	if len(rest) == 3 {
		if _, allowed := googleSlidesStandardActions[strings.ToLower(rest[2])]; !allowed {
			return "", false
		}
	}
	return fmt.Sprintf("/presentation/d/%s/embed", presID), true
}

func (p *GoogleSlidesEmbedProvider) Resolve(ctx context.Context, client *http.Client, itemURL string) (*store.ItemEmbedInput, error) {
	parsed, err := url.Parse(strings.TrimSpace(itemURL))
	if err != nil {
		return nil, fmt.Errorf("invalid google slides url: %w", err)
	}
	embedPath, ok := parseGoogleSlidesPresentationPath(parsed.Path)
	if !ok {
		return nil, nil
	}

	checkURL := strings.TrimRight(p.baseURL, "/") + embedPath
	checkParsed, err := url.Parse(checkURL)
	if err != nil {
		return nil, fmt.Errorf("invalid google slides check url: %w", err)
	}
	expectedHost := strings.ToLower(checkParsed.Hostname())

	checkClient := *client
	checkClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return http.ErrUseLastResponse
		}
		if strings.ToLower(req.URL.Hostname()) != expectedHost {
			return http.ErrUseLastResponse
		}
		return nil
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, checkURL, nil)
	if err != nil {
		return nil, fmt.Errorf("build google slides visibility request: %w", err)
	}

	resp, err := checkClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("check google slides visibility: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode >= http.StatusMultipleChoices && resp.StatusCode < http.StatusBadRequest {
		return nil, nil
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("google slides visibility check returned status %d", resp.StatusCode)
	}
	if resp.Request != nil && strings.ToLower(resp.Request.URL.Hostname()) != expectedHost {
		return nil, nil
	}

	xfo := strings.ToUpper(strings.TrimSpace(resp.Header.Get("X-Frame-Options")))
	if xfo == "DENY" || xfo == "SAMEORIGIN" {
		return nil, nil
	}

	return &store.ItemEmbedInput{
		Provider: googleSlidesProviderName,
		EmbedURL: googleSlidesDefaultBaseURL + embedPath,
	}, nil
}
