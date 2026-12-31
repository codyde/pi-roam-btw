# By the way

Ask a side question without interrupting the chat you are in. Type `/btw why did we pick Postgres?` in a session's
composer: a small chat opens in a tab beside the thread, answers from everything the thread knows so far, and takes
follow-ups in its own composer.

## For people

- `/btw <question>` starts a new aside, also while the agent is working. The thread is not touched: the question, the
  answers and the tools used in the aside never reach it, and its agent carries on.
- `/btw` alone shows the last aside of this thread again. Closing the tab deletes nothing.
- Each side chat is listed below its session in the sidebar, by its first question: a click opens it, × takes it off the
  list and deletes nothing (`/btw` alone lists the last one again). The newest three show, the rest behind **Show all**.
- `/fork-btw [name]` turns a side chat into a session of its own: the thread's last one, or, typed in a side chat, that
  one. The new session opens with everything the side chat knew, in the same place, with the same model and folder. Its
  name is the one you give, else the side chat's first question. The side chat leaves the sidebar and links to it.
- Mentions, pastes and files work in the question. Wait for files to finish uploading before you send.

## Rules

- An aside is a fork of the conversation as it was when you asked: what the thread does later is unknown to it. When you
  ask in the middle of a round of tool calls, the fork ends right before that round.
- It keeps the thread's model, prompt and tools, so the provider's prompt cache still holds and an aside is cheap to
  start. It is told to answer briefly, not to continue the thread's work, and to change nothing unless asked. That is an
  instruction, not a lock: its agent has the same tools as the thread's.
- It is not a subagent: the main agent doesn't list it and gets no report from it. The thread's Stop leaves it running;
  an aside has a Stop of its own.
- Anyone who may write in the session may start one. Its tab is on your device only, but the side chat
  is stored with the session and listed in the sidebar for everyone who can see the session; whoever may write in the
  session may take it off the list, for everyone. Deleting the session deletes the list too.
- A session made with `/fork-btw` is Private if the one it came from is; who that one was shared with by hand doesn't
  carry over. Making it takes the right to make sessions there.
- The new session gets a copy of what the side chat's agent still reads: after a compaction, its summary and what follows.
  Terminals, subagents and documents stay with the first session. Both agents may work in the same folder. The side
  chat's instruction to change nothing doesn't come along.
- A side chat whose agent is working can't be turned into a session until it answers or is stopped.

## Limits

- The composer gives plugins no hook on its send, so the commands are taken from the Send and Queue keys and the Send button
  (`capture.tsx`, through `data-composer`, `data-message` and `data-composer-send`). Sent from the Send button's
  long-press menu, one reaches the main agent as plain text.
- The sidebar has no place for rows under a session, so they are drawn by its rows' markers (`sidebar.tsx`, through
  `data-coding-item` and `data-coding-pinned-item`).
- It needs a session with tabs beside the chat (the coding app). Elsewhere `/btw` isn't offered.

## Inside

`fork.ts` starts an aside on the session's worker (`Asides`, `contract.ts`); `server.ts` keeps the
sidebar's list (`Subchats`), which `sidebar.tsx` draws without starting a worker; `copy.ts`
reads a side chat's history and writes it into a new session, the server between the two workers; `pane.tsx` is its tab, over the sessions
plugin's `AgentConversation`.
