# The MeshBBS platform

[meshbbs.org](https://meshbbs.org): tools that help
[MeshCore](https://meshcore.io) networks grow, for the people who run them. It
has the website of the MeshBBS boards, with
[NanoBBS](https://github.com/meshbbs/meshbbs-nano) running in the page, and the
map.

## The map

How the networks are doing, on OpenStreetMap: which links are in
use, which repeaters carry the most traffic, and which have gone silent. The
numbers come from [MicroBBS](https://github.com/meshbbs/meshbbs-micro) boards
whose owners joined.

It shows no messages, no people and nobody's position. A repeater is where its
own announcements say it is.

### How it works

- Every hour each board sends what its radio heard, as a few lines of text.
  [server/report.js](server/report.js) describes them.
- Boards hear the same packets, so for each hour the board that heard the most
  counts. A repeater's name and place are what most boards say.
- **Silent** means for at least twice as long as is usual for that repeater, and
  for 6 hours or more. Packets passing through count as a sign of life, because
  repeaters may announce themselves only every 47 hours. Until a repeater has
  been heard for three days, it takes four days. Hours in which no board was
  listening don't count.
- Anyone can ask for an email when a repeater goes silent and when it is back.
  They have to confirm first, and every email has a link to stop.
- A new board counts from its third report on. To hide one, set `hidden` to 1 in
  the `boards` table.

## Repeaters, hour by hour

A repeater with the firmware of MeshBBS writes down a few numbers for each hour,
like its battery, the airtime and how many messages passed. It has no internet,
so an admin's app fetches them over the radio and sends them here. Each repeater
gets a page whose address nobody can guess.

- [server/hours.js](server/hours.js) is for the app. To join, the repeater has to
  sign a code, which it only does for its admins.
- The app tells the repeater to delete hours only after they arrived here.
- Numbers only: no names of people and no texts.
- **Unlisted or public.** A new page is unlisted: only whoever has its address
  can see it. Its admin can make it public, and then the repeater is on the map
  with its name, its page and the place that it announces. Switching back deletes
  the place here, and whoever opens the map two minutes later doesn't see it any
  more. The address of the page stays the same. To keep a
  repeater off the map, put its key into the `unwanted` table.
- An admin can take a page away at any time, with everything on it. Hours are
  deleted after two years.

`node tools/demo-hours.mjs http://127.0.0.1:8787` invents a repeater to try it.

## Hurtz

A chatbot for boards: a radio operator who never came down from the tower. Each
board can call him something else. Boards send a question to `/api/chat` and get one line of at most 140 bytes, because
that is what fits in one radio message.

- [server/chat.js](server/chat.js) cuts every answer to length itself,
  whatever the model writes.
- A separate, sober question to the model sorts out messages from people who may
  be in danger. They get a fixed text with the emergency number, never a joke.
  If the sorting fails, there is no answer.
- `CHAT_DAILY` in `wrangler.jsonc` is the most it may use in a day, in
  Cloudflare neurons. An answer takes about 20. One internet address gets 6
  answers a minute and 60 a day.
- No question or answer is stored or logged.

## How it's built

`public/nanobbs.wasm` is built by meshbbs-nano, whose README says how.

It is a Cloudflare Worker with a D1 database. `server/` is the Worker and
`public/` the page, with no build step.

## Try it

```sh
wrangler d1 migrations apply meshbbs --local
wrangler dev --port 8787
node tools/demo.mjs http://127.0.0.1:8787    # an invented mesh
node --test 'test/*.test.mjs'
```

## Put it online

```sh
wrangler d1 create meshbbs               # add the id to wrangler.jsonc
wrangler d1 migrations apply meshbbs --remote
wrangler deploy
```

For a copy of your own, change `routes`, `database_id` and `vars` in
`wrangler.jsonc`. Alerts need a domain set up for Cloudflare Email Sending, which
needs the Workers Paid plan. With an empty `ALERTS_FROM` the page doesn't offer
them.

## License

[AGPL-3.0-or-later](LICENSE). Map data © OpenStreetMap contributors. Leaflet is
under the [BSD 2-Clause license](public/leaflet/LICENSE.txt), and the font
Archivo under the [Open Font License](public/font/OFL.txt). An independent
project, not part of MeshCore.
