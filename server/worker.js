// The platform's API. Files are served from public/, only the rest arrives here.
// Boards in the field keep calling /api/report and /api/chat for years: never
// move them.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { LARGEST, parse, save } from "./report.js";
import { stations, view } from "./map.js";
import { ask, check, choose } from "./alerts.js";
import { answer, called, forget } from "./chat.js";
import * as hours from "./hours.js";

const SAFE = { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
const say = (text, status = 200, more = {}) => new Response(text + "\n", { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...SAFE, ...more } });

/// Up to `most` bytes, or null. The length people claim is not to be trusted.
async function read(request, most) {
  if (!request.body || Number(request.headers.get("Content-Length") ?? 0) > most) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body) {
    size += part.length;
    if (size > most) return null;
    parts.push(part);
  }
  return await new Blob(parts).text();
}

const from = (request) => ({ key: request.headers.get("CF-Connecting-IP") ?? "local" });

async function report(request, env, now) {
  if (!(await env.REPORTS.limit(from(request))).success) return say("Later, please", 429);
  const text = await read(request, LARGEST);
  if (text === null) return say("Too long", 413);
  const r = parse(text);
  if (!r) return say("Not a report", 400);
  await save(env.DB, r, now);
  return say("OK");
}

async function chat(request, env, now) {
  const text = await read(request, 2000);
  if (text === null) return say("Too long", 413);
  return say(await answer(env, text, from(request).key, /^pl/i.test(request.headers.get("Accept-Language") ?? ""), now, called(request.headers.get("X-Name"))));
}

async function form(request, env, act) {
  // Only from our own page
  if (request.headers.get("Origin") !== new URL(request.url).origin) return say("Please use the page", 403);
  if (!(await env.SIGNUPS.limit(from(request))).success) return say("Too many at once. Try again in a minute.", 429);
  let body;
  try {
    body = JSON.parse((await read(request, 2000)) ?? "");
  } catch {
    return say("Please use the page", 400);
  }
  return say(await act(body ?? {}));
}

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...SAFE } });

/// From the app, which isn't a page, so nothing here looks at cookies or origins.
async function collect(request, env, what, now) {
  if (!(await env.HOURS.limit(from(request))).success) return say("Later, please", 429);
  const text = await read(request, hours.LARGEST);
  if (text === null) return say("Too long", 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {}
  if (typeof body !== "object" || body === null) return say("Not for this", 400);
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const act = {
    code: () => hours.code(env.DB, body, now),
    join: () => hours.join(env.DB, body, now),
    add: () => hours.add(env.DB, token, body, now),
    listing: () => hours.listing(env.DB, token, body),
    leave: () => hours.leave(env.DB, token, body),
  }[what];
  const result = await act();
  if (result === undefined) return say("This app isn't known here any more", 401);
  if (result === false) return say("That page is gone", 410);
  return result === null ? say("Not for this", 400) : json(result);
}

// The same for everyone, so one copy a minute is enough
let map = { until: 0, text: "" };

async function show(env, now) {
  if (now >= map.until) {
    const text = JSON.stringify({ ...(await view(env.DB, now)), stations: await stations(env.DB, now), alerts: Boolean(env.ALERTS_FROM) });
    map = { until: now + 60, text };
  }
  return new Response(map.text, { headers: { "Content-Type": "application/json", ...SAFE, "Cache-Control": "public, max-age=60" } });
}

export default {
  async fetch(request, env) {
    const now = Math.floor(Date.now() / 1000);
    const { pathname, origin } = new URL(request.url);
    const post = request.method === "POST";
    try {
      if (pathname === "/api/map" && !post) return await show(env, now);
      if (pathname === "/api/report" && post) return await report(request, env, now);
      if (pathname === "/api/chat" && post) return await chat(request, env, now);
      const [, what] = pathname.match(/^\/api\/hours\/(code|join|add|listing|leave)$/) ?? [];
      if (what && post) return await collect(request, env, what, now);
      const [, page] = pathname.match(/^\/api\/hours\/([0-9a-f]{20})$/) ?? [];
      if (page && !post) {
        const found = await hours.show(env.DB, page, new URL(request.url).searchParams.get("days"), now);
        return found ? json(found) : say("There is nothing here.", 404);
      }
      if (pathname === "/api/alerts/ask" && post && env.ALERTS_FROM) return await form(request, env, (b) => ask(env, origin, b, now));
      if (pathname === "/api/alerts/choose" && post) return await form(request, env, (b) => choose(env.DB, b));
      return say("There is nothing here.", 404);
    } catch (e) {
      // Whoever has the address of a repeater's page can see it, so that doesn't belong in a log
      console.error(JSON.stringify({ message: "failed", path: pathname.replace(/^(\/api\/hours\/)[0-9a-f]{20}$/, "$1<page>"), error: e instanceof Error ? e.message : String(e) }));
      return say("Something broke here. Please try again later.", 503);
    }
  },

  async scheduled(event, env) {
    const now = Math.floor(event.scheduledTime / 1000);
    await forget(env.DB, now);
    await hours.forget(env.DB, now);
    if (env.ALERTS_FROM && env.SITE) await check(env, env.SITE, now);
  },
};
