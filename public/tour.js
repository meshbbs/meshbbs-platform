// The tour of the demo: who writes what, and when. What the board answers isn't
// written here, because the real program is running. test/tour.test.mjs checks
// that it says what the captions promise.
// SPDX-License-Identifier: AGPL-3.0-or-later

export const TOUR = [
  { says: "In the MeshCore app, the board is a room. Alice logs in, and gets what she missed.", does: [["range", "bob", false], ["open", "alice"], ["get", "alice", "Kuba", /water tower repeater is back/]] },
  { says: "She just writes. Everyone in the room can read it.", does: [["say", "alice", "Soup is on at six. Come over!"]] },
  { says: "M and a name makes it private. This one is only for Bob, who is out of range.", does: [["say", "alice", "M bob Bring your own spoon."], ["get", "alice", null, /Kept for bob/]] },
  { says: "The power fails and comes back. The board has it all on its storage chip.", does: [["power", false], ["wait", 2500], ["power", true], ["wait", 1200]] },
  { says: "Three hours later, Bob is back. He opens the room, and what he missed comes by itself.", does: [["later", 3], ["range", "bob", true], ["open", "bob"], ["get", "bob", "Alice", /^Soup is on at six/], ["get", "bob", "Alice", /^Private: Bring your own spoon/]] },
  { says: "And when both are there, they just talk.", does: [["open", "alice"], ["say", "bob", "On my way. With a spoon!"], ["get", "alice", "Bob", /On my way/]] },
  { says: "Your turn. Write from either phone, or pull the plug yourself.", does: [] },
];
