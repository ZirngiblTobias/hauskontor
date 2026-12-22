'use strict';

/**
 * Sicherheits-Middleware.
 *
 * securityHeaders(): setzt Browser-Schutzheader (u. a. Content-Security-Policy,
 *   die nur Skripte vom eigenen Server erlaubt).
 * csrfGuard(): schreibende API-Anfragen nur als JSON und nur von der eigenen
 *   Adresse – so kann keine fremde Webseite im Hintergrund etwas auslösen.
 * basicAuth(): optionaler Passwortschutz per HTTP Basic Auth. Aktiv, sobald
 *   AUTH_USER und AUTH_PASSWORD gesetzt sind. Ersetzt KEIN VPN, ist aber eine
 *   zusätzliche Hürde im Heimnetz.
 */

const crypto = require('node:crypto');
const { HttpError } = require('./validation');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // für dynamische Balkenbreiten (style="width:…")
  "img-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function securityHeaders() {
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  };
}

/** Vergleicht zwei Strings in konstanter Zeit (verhindert Timing-Angriffe). */
function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function basicAuth({ user, password, realm = 'Hauskontor' }) {
  return (req, res, next) => {
    if (req.path === '/api/health') return next(); // Docker-Healthcheck ohne Login
    const header = req.headers.authorization || '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const sep = decoded.indexOf(':');
      const givenUser = decoded.slice(0, sep);
      const givenPassword = decoded.slice(sep + 1);
      // Beide Vergleiche immer ausführen (kein Kurzschluss).
      const userOk = safeEqual(givenUser, user);
      const passwordOk = safeEqual(givenPassword, password);
      if (sep > -1 && userOk && passwordOk) return next();
    }
    res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
    res.status(401).json({ error: 'Anmeldung erforderlich.' });
  };
}

/**
 * Schutz gegen Cross-Site-Request-Forgery: Eine fremde Webseite, die du im selben
 * Netz öffnest, könnte sonst per verstecktem Formular Anfragen an Hauskontor
 * schicken (der Browser hängt ein gespeichertes Basic-Auth-Passwort sogar an).
 * Schreibende Anfragen müssen deshalb
 *  - als JSON kommen (Formulare können das nicht, fetch von fremden Seiten nur mit
 *    Erlaubnis, die Hauskontor nie gibt) und
 *  - falls der Browser einen Origin-Header schickt, von derselben Adresse stammen.
 */
function csrfGuard() {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const type = req.headers['content-type'] || '';
    if (!type.startsWith('application/json')) throw new HttpError(415, 'Anfragen müssen JSON senden.');
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        /* ungültig */
      }
      if (host !== req.headers.host) throw new HttpError(403, 'Anfrage von fremder Seite abgelehnt.');
    }
    next();
  };
}

module.exports = { securityHeaders, basicAuth, csrfGuard };
