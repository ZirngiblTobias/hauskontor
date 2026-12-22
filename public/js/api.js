// Alle Aufrufe an den Server laufen über diese eine Funktion.
// Bei Fehlern wird die deutsche Meldung des Servers als Error geworfen.

export async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, // Pflicht für alle schreibenden Anfragen (CSRF-Schutz)
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) {
    let message = `Das hat leider nicht geklappt (HTTP ${res.status}).`;
    try {
      message = (await res.json()).error || message;
    } catch {
      /* Antwort war kein JSON */
    }
    throw new Error(message);
  }
  return res.status === 204 ? null : res.json();
}

export const get = (url) => api(url);
export const post = (url, body = {}) => api(url, { method: 'POST', body });
export const patch = (url, body = {}) => api(url, { method: 'PATCH', body });
export const del = (url) => api(url, { method: 'DELETE' });
