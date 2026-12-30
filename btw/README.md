# By the way

Ask a side question without interrupting the chat you are in. Type `/btw why did we pick Postgres?` in a session's
composer: a small chat opens in a tab beside the thread, answers from everything the thread knows so far, and takes
follow-ups in its own composer.

## For people

- `/btw <question>` starts a new aside, also while the agent is working. The thread is not touched: the question, the
  answers and the tools used in the aside never reach it, and its agent carries on.
- `/btw` alone shows the last aside of this thread again. Closing the tab deletes nothing.
- Mentions, pastes and files work in the question. Wait for files to finish uploading before you send.

## Rules

- An aside is a fork of the conversation as it was when you asked: what the thread does later is unknown to it. When you
  ask in the middle of a round of tool calls, the fork ends right before that round.
- It keeps the thread's model, prompt and tools, so the provider's prompt cache still holds and an aside is cheap to
  start. It is told to answer briefly, not to continue the thread's work, and to change nothing unless asked. That is an
  instruction, not a lock: its agent has the same tools as the thread's.
- It is not a subagent: the main agent doesn't list it and gets no report from it. The thread's Stop leaves it running;
  an aside has a Stop of its own.
- Anyone who may write in the session may start one. Its tab shows only on your device, but its content is stored with
  the session, like the rest of it.

## Limits

- The composer gives plugins no hook on its send, so `/btw` is taken from the Send and Queue keys and the Send button
  (`capture.tsx`, through `data-composer`, `data-message` and `data-composer-send`). Sent from the Send button's
  long-press menu, it reaches the main agent as plain text.
- It needs a session with tabs beside the chat (the coding app). Elsewhere `/btw` isn't offered.

## Inside

`fork.ts` starts an aside on the session's worker (`Asides`, `contract.ts`); `pane.tsx` is its tab, over the sessions
plugin's `AgentConversation`.
