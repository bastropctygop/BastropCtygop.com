/**
 * Restore a Content-Type when the asset store omitted one.
 * Browsers will not treat a nosniff response as HTML, CSS, or JS without it.
 */

const TYPES = {
  css: "text/css; charset=utf-8",
  gif: "image/gif",
  html: "text/html; charset=utf-8",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  png: "image/png",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8",
  webp: "image/webp",
  xml: "application/xml; charset=utf-8",
};

/**
 * @param {string} pathname
 */
export function contentTypeForPath(pathname) {
  const clean = (pathname || "/").split("?")[0];
  const last = clean.split("/").pop() || "";
  if (!last || !last.includes(".")) return "text/html; charset=utf-8";
  const ext = last.slice(last.lastIndexOf(".") + 1).toLowerCase();
  return TYPES[ext] || "";
}

/**
 * @param {Response} response
 * @param {string} pathname
 */
export function withAssetContentType(response, pathname) {
  if (!response || response.headers.get("content-type")) return response;
  const type = contentTypeForPath(pathname);
  if (!type) return response;
  const headers = new Headers(response.headers);
  headers.set("Content-Type", type);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
