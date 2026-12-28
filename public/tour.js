// The tour of the demo: who writes what, and when. What the board answers isn't
// written here, because the real program is running. test/tour.test.mjs checks
// that it says what the captions promise.
// SPDX-License-Identifier: AGPL-3.0-or-later

export const TOUR = [
  {
    says: "Bob is out of range. Alice writes to him anyway.",
    does: [["range", "bob", false], ["say", "alice", "M"], ["say", "alice", "E bob Soup is on at six. Come over!", /Sent|Posted/]],
  },
  { says: "Somebody pulls the plug, and puts it back. The message is on the storage chip.", does: [["power", false], ["wait", 2500], ["power", true], ["wait", 1200]] },
  { says: "Three hours later, Bob is back. He asks for his mail.", does: [["later", 3], ["range", "bob", true], ["say", "bob", "M", /3h: Soup is on at six/]] },
  { says: "He answers. Alice has left in the meantime, and it doesn’t matter.", does: [["range", "alice", false], ["say", "bob", "E alice On my way, with bread.", /Sent|Posted/]] },
  { says: "Rooms are for everybody. Bob goes to the first one and reads what’s new.", does: [["say", "bob", "C 1"], ["say", "bob", "N", /water tower/]] },
  { says: "Your turn. Write from either phone, or pull the plug yourself.", does: [["range", "alice", true]] },
];
