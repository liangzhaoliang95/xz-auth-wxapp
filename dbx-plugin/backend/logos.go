package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const maxLogoDownloadBytes = 5 << 20 // Matches uTools uploads and fits DBX's 8 MiB JSON limit after Base64 encoding.

var nonPublicLogoNetworks = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"),
}

var globalIPv6Network = netip.MustParsePrefix("2000::/3")

func publicLogoIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || (ip.Is6() && !globalIPv6Network.Contains(ip)) {
		return false
	}
	for _, network := range nonPublicLogoNetworks {
		if network.Contains(ip) {
			return false
		}
	}
	return true
}

func validLogoURL(target *url.URL) bool {
	return (target.Scheme == "https" || target.Scheme == "http") && target.Hostname() != "" && target.User == nil
}

func newLogoClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
		if err != nil {
			return nil, err
		}
		// Dial the checked IP directly so another DNS lookup cannot change the destination.
		dialErr := errors.New("no public IP address for Logo host")
		for _, ip := range ips {
			if publicLogoIP(ip) {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return conn, nil
				}
				dialErr = err
			}
		}
		return nil, dialErr
	}
	return &http.Client{
		Timeout:   12 * time.Second,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 || !validLogoURL(req.URL) {
				return http.ErrUseLastResponse
			}
			req.Header.Del("Referer")
			return nil
		},
	}
}

func (p *plugin) loadLogo(rawURL string) result {
	req, err := http.NewRequest(http.MethodGet, strings.TrimSpace(rawURL), nil)
	if err != nil || !validLogoURL(req.URL) {
		return result{}
	}
	req.Header.Set("Cache-Control", "no-cache")
	response, err := p.logoClient.Do(req)
	if err != nil {
		return result{}
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK || response.ContentLength > maxLogoDownloadBytes {
		return result{}
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxLogoDownloadBytes+1))
	if err != nil || len(data) > maxLogoDownloadBytes {
		return result{}
	}
	contentType := logoContentType(data)
	if contentType == "" {
		return result{}
	}
	return result{Data: "data:" + contentType + ";base64," + base64.StdEncoding.EncodeToString(data)}
}

func logoContentType(data []byte) string {
	contentType := http.DetectContentType(data)
	switch contentType {
	case "image/png", "image/jpeg", "image/gif", "image/webp", "image/x-icon", "image/bmp":
		return contentType
	case "text/xml; charset=utf-8", "text/plain; charset=utf-8":
		decoder := xml.NewDecoder(bytes.NewReader(data))
		for {
			token, err := decoder.Token()
			if err != nil {
				return ""
			}
			if element, ok := token.(xml.StartElement); ok {
				if element.Name.Local == "svg" && element.Name.Space == "http://www.w3.org/2000/svg" {
					return "image/svg+xml"
				}
				return ""
			}
		}
	default:
		return ""
	}
}
