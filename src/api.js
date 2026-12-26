export async function api(path, { method = 'GET', body, signal } = {}) {
  const options = { method, credentials: 'include', headers: {}, signal };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    const error = new Error('Impossible de joindre le serveur FunZone. Vérifie ta connexion.');
    error.status = 0;
    throw error;
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Une erreur est survenue (HTTP ${response.status}).`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}
