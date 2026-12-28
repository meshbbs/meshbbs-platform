// The tour of the demo: who writes what, and when. What the board answers isn't
// written here, because the real program is running. test/tour.test.mjs checks
// that it says what the captions promise.
// SPDX-License-Identifier: AGPL-3.0-or-later

export const TOUR = [
  { says: "In the MeshCore app, the board is a room. Alice opens it and logs in.", does: [["range", "bob", false], ["open", "alice"]] },
  { says: "She writes something for everyone. E puts it on the board.", does: [["say", "alice", "E Soup is on at six. Come over!", /Posted/]] },
  { says: "M is for private mail. This one is only for Bob, who is out of range.", does: [["say", "alice", "M"], ["say", "alice", "E bob Bring your own spoon.", /Posted/]] },
  { says: "The power fails and comes back. The board has it all on its storage chip.", does: [["power", false], ["wait", 2500], ["power", true], ["wait", 1200]] },
  { says: "Three hours later, Bob is back. N shows him what he missed.", does: [["later", 3], ["range", "bob", true], ["open", "bob"], ["say", "bob", "N", /3h: Soup is on at six/]] },
  { says: "And M has his mail. He didn’t miss a thing.", does: [["say", "bob", "M", /3h: Bring your own spoon/]] },
  { says: "Your turn. Write from either phone, or pull the plug yourself.", does: [] },
];
