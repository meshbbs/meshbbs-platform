// The tour of the demo: who writes what, and when. What the board answers isn't
// written here, because the real program is running. test/tour.test.mjs checks
// that it says what the captions promise.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Times faster than on the air, so that it's over in half a minute. */
export const SPEED = 3;
/** Milliseconds it takes to read a caption. No step is shorter. */
export const reading = (says) => 1100 + says.length * 42;

export const TOUR = [
  { says: "In the MeshCore app, the board is a room. Alice just writes to everyone.", does: [["range", "bob", false], ["open", "alice"], ["say", "alice", "Soup is on at six. Come over!"]] },
  { says: "M and a name makes it private. Bob is out of range, so it waits.", does: [["say", "alice", "M bob Bring your own spoon."], ["get", "alice", null, /Kept for bob/]] },
  { says: "The power fails. The board still has it all.", does: [["power", false], ["mesh"], ["wait", 1200], ["power", true]] },
  { says: "Three hours later, Bob opens the room. What he missed comes by itself.", does: [["later", 3], ["range", "bob", true], ["open", "bob"], ["get", "bob", "Alice", /^Soup is on at six/], ["get", "bob", "Alice", /^Private: Bring your own spoon/]] },
  { says: "And when both are there, they just talk.", does: [["join", "alice"], ["say", "bob", "On my way. With a spoon!"], ["write", "alice", "Great, see you soon!"], ["get", "bob", "Alice", /^Great, see you soon/]] },
  { says: "Your turn. Write as Alice or Bob, or pull the plug yourself.", does: [] },
];
