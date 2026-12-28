-- What the chatbot has used today, so that it can never cost more than planned.
-- who is a hash of an internet address with a random salt. Both are deleted
-- every day. No question or answer is ever stored.
CREATE TABLE chat_days (day INTEGER PRIMARY KEY, salt TEXT NOT NULL, neurons REAL NOT NULL DEFAULT 0);
CREATE TABLE chat_asked (day INTEGER NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID;
