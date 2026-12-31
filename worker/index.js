/**
 * Serves /api/rss-proxy on Workers deploys.
 *
 * The news page loads headlines in the browser through this route.
 * functions/api/rss-proxy.js is a Cloudflare Pages Function, and an
 * assets-only Worker does not run Pages Functions, so the route 404s
 * unless this Worker handles it.
 */
import { onRequestGet, onRequestOptions } from "../functions/api/rss-proxy.js";
import { handleAdminRequest } from "./admin/router.js";
import { handleScheduled } from "./admin/notify.js";
import { handleContact } from "./contact.js";
import { handleIntake } from "./intake.js";
import { withAssetContentType } from "./asset-type.js";
import { handlePublicEvents, patchEventYearLinks } from "./public-events.js";
import { handleSubscribe } from "./subscribe.js";

const PROXY_PATH = "/api/rss-proxy";
const CONTACT_PATH = "/api/contact";
const SUBSCRIBE_PATH = "/api/subscribe";
const EVENT_REQUEST_PATH = "/api/event-request";
const VOLUNTEER_SIGNUP_PATH = "/api/volunteer-signup";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === CONTACT_PATH) {
      return handleContact(request, env);
    }

    if (path === SUBSCRIBE_PATH) {
      return handleSubscribe(request, env);
    }

    if (path === EVENT_REQUEST_PATH || path === VOLUNTEER_SIGNUP_PATH) {
      return handleIntake(request, env, path);
    }

    if (path === PROXY_PATH) {
      return handleRssProxy(request, url);
    }

    if (isStaffPath(path)) {
      return handleAdminRequest(request, env);
    }

    if (path.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    if (isCalendarPath(path)) {
      return withAssetContentType(await handlePublicEvents(request, env, path), url.pathname);
    }

    if (isSitePage(path)) {
      return withAssetContentType(await patchEventYearLinks(request, env, path), url.pathname);
    }

    return withAssetContentType(await env.ASSETS.fetch(request), url.pathname);
  },

  /**
   * Daily around 8:00 AM Central. Sends nothing unless the staff email switch is on.
   * @param {{ scheduledTime?: number, cron?: string }} controller
   * @param {Record<string, unknown>} env
   */
  async scheduled(controller, env) {
    return handleScheduled(controller, env);
  },
};

/**
 * @param {string} path
 */
function isCalendarPath(path) {
  return path === "/" || path === "/events" || path.startsWith("/events/approved/") || /^\/events\/(?:19|20)\d{2}$/.test(path);
}

/**
 * HTML pages whose header and footer include the year links.
 * @param {string} path
 */
function isSitePage(path) {
  return !path.includes(".") && !path.startsWith("/api") && !path.startsWith("/admin") && path !== "/rsvp" && !path.startsWith("/rsvp/") && path !== "/shift" && path !== "/shift-optout";
}

/**
 * @param {string} path
 */
function isStaffPath(path) {
  return (
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/rsvp" ||
    path === "/shift" ||
    path === "/shift-optout" ||
    path === "/api/admin" ||
    path.startsWith("/api/admin/")
  );
}

/**
 * @param {Request} request
 * @param {URL} url
 */
async function handleRssProxy(request, url) {
  if (request.method === "OPTIONS") {
    return onRequestOptions();
  }

  if (request.method !== "GET") {
    return json({ error: "Method not allowed" }, 405, { Allow: "GET, OPTIONS" });
  }

  const response = await onRequestGet({ request });
  if (response.status >= 400) {
    console.error(
      JSON.stringify({
        message: "rss proxy request failed",
        status: response.status,
        host: feedHost(url.searchParams.get("url")),
      }),
    );
  }
  return response;
}

/**
 * @param {string | null} feedUrl
 */
function feedHost(feedUrl) {
  if (!feedUrl) return null;
  try {
    return new URL(feedUrl).hostname;
  } catch {
    return null;
  }
}

/**
 * @param {Record<string, string>} body
 * @param {number} status
 * @param {Record<string, string>} [extraHeaders]
 */
function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  });
}
