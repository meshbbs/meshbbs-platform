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

`public/nanobbs.wasm` and `public/get/` are built by meshbbs-nano, whose README
says how.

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
