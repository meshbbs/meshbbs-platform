// "Email me when this repeater goes silent." Nobody gets anything but one
// question until they confirm, every email can end it, and an address can be
// blocked for good.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { SILENT, WANTED, view } from "./map.js";
import { hash } from "./report.js";

const DAY = 86400;
const MOST_EACH = 20;
const EMAIL = /^[^\s@<>"(),:;\\[\]]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("");
/// For a subject or a sentence: nothing that looks like a link or a new line.
const inline = (name) => name.replace(/[^\p{L}\p{M}\p{N} _'-]/gu, " ").replace(/\s+/g, " ").trim() || "Unnamed";

async function name_of(db, repeater, now) {
  return inline((await view(db, now, 1)).repeaters.find((r) => r.id === repeater)?.name ?? repeater.slice(0, 4).toUpperCase());
}

/// Always answers the same, so nobody can find out who is watching what.
export async function ask(env, site, { email, repeater }, now) {
  if (typeof email !== "string" || email.length > 200 || !EMAIL.test(email)) return "That doesn’t look like an email address.";
  if (typeof repeater !== "string" || !/^[0-9a-f]{16}$/.test(repeater)) return "Which repeater?";
  email = email.toLowerCase();
  const db = env.DB;
  const sent = "Almost there: open the email we sent you and confirm. If nothing arrives, look in the spam folder.";
  const [known, blocked, theirs] = await db.batch([
    db.prepare(`SELECT 1 AS yes FROM repeaters r WHERE r.id = ?1 AND ${WANTED} LIMIT 1`).bind(repeater),
    db.prepare("SELECT 1 AS yes FROM blocked WHERE email = ?1").bind(await hash(email)),
    db.prepare("SELECT repeater, created, confirmed FROM watches WHERE email = ?1").bind(email),
  ]);
  if (!known.results.length) return "Which repeater?";
  const rows = theirs.results;
  // One question a day for each address, whoever asks
  const asked = rows.some((w) => !w.confirmed && w.created > now - DAY);
  if (blocked.results.length || asked || rows.length >= MOST_EACH || rows.some((w) => w.repeater === repeater && w.confirmed)) return sent;
  const token = secret();
  const name = await name_of(db, repeater, now);
  await db.batch([
    db.prepare("INSERT OR REPLACE INTO watches (token, email, repeater, created) VALUES (?1, ?2, ?3, ?4)").bind(await hash(token), email, repeater, now),
  ]);
  await env.EMAIL.send({
    to: email,
    from: { email: env.ALERTS_FROM, name: "MeshBBS" },
    subject: `Confirm: alerts about ${name}`,
    text: `Someone, hopefully you, asked for an email when the MeshCore repeater "${name}" goes silent and when it comes back.\n\nYes, tell me:\n${site}/alerts#${token}\n\nIf it wasn't you, do nothing and you won't hear from us about it. To never get email from MeshBBS again, open the link and choose that.\n`,
  });
  return sent;
}

/// What someone chose on the page behind their link.
export async function choose(db, { token, choice }) {
  if (typeof token !== "string" || !/^[0-9a-f]{40}$/.test(token)) return "This link is not complete.";
  const id = await hash(token);
  const [{ results }] = await db.batch([db.prepare("SELECT email, confirmed FROM watches WHERE token = ?1").bind(id)]);
  if (!results.length) return "This link no longer works. The alert has been stopped, or was never confirmed.";
  const { email } = results[0];
  if (choice === "yes") {
    await db.batch([db.prepare("UPDATE watches SET confirmed = 1 WHERE token = ?1").bind(id)]);
    return "Done. You’ll get an email when the repeater goes silent, and another when it is back.";
  }
  if (choice === "stop") {
    await db.batch([db.prepare("DELETE FROM watches WHERE token = ?1").bind(id)]);
    return "Stopped. You won’t get more emails about this repeater.";
  }
  if (choice === "never") {
    await db.batch([
      db.prepare("DELETE FROM watches WHERE email = ?1").bind(email),
      db.prepare("INSERT OR IGNORE INTO blocked (email) VALUES (?1)").bind(await hash(email)),
    ]);
    return "Done. This site will never email you again.";
  }
  return "Choose one of the buttons.";
}

/// Every hour: tell people what changed.
export async function check(env, site, now) {
  const db = env.DB;
  const hour = Math.floor(now / 3600);
  const [silent, , due] = await db.batch([
    db.prepare(SILENT).bind(hour),
    db.prepare("DELETE FROM watches WHERE confirmed = 0 AND created < ?1").bind(now - 2 * DAY),
    // Back means heard again since, not just that nobody is listening
    db
      .prepare(
        `SELECT w.token, w.email, w.repeater, w.told, MAX(r.hour) AS hour FROM watches w JOIN repeaters r ON r.id = w.repeater
         WHERE w.confirmed = 1 AND ${WANTED} GROUP BY w.token`,
      )
      .bind(),
  ]);
  const quiet = new Set(silent.results.map((r) => r.id));
  let sent = 0;
  for (const w of due.results) {
    const gone = quiet.has(w.repeater) && w.told === 0;
    const back = w.told > 0 && w.hour > w.told;
    if (!gone && !back) continue;
    const name = await name_of(db, w.repeater, now);
    // Only the hash is stored, so each email gets a new link
    const token = secret();
    const last = new Date((w.hour + 1) * 3600_000).toISOString().replace("T", " ").slice(0, 16);
    const text = gone
      ? `No board has heard the repeater "${name}" since about ${last} UTC, which is much longer than usual.\n\nIt may have lost power, or the boards that hear it may have. You'll get another email when it is back.`
      : `The repeater "${name}" is back: it was heard again around ${last} UTC.`;
    try {
      await env.EMAIL.send({
        to: w.email,
        from: { email: env.ALERTS_FROM, name: "MeshBBS" },
        subject: gone ? `Silent: ${name}` : `Back: ${name}`,
        text: `${text}\n\nThe map: ${site}/map#${w.repeater}\nStop these emails: ${site}/alerts#${token}\n`,
      });
      await db.batch([db.prepare("UPDATE watches SET token = ?1, told = ?2 WHERE token = ?3").bind(await hash(token), gone ? w.hour : 0, w.token)]);
      sent++;
    } catch (e) {
      // Nothing is marked as told, so the next hour tries again
      console.error(JSON.stringify({ message: "alert not sent", error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return sent;
}
