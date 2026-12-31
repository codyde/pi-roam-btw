# /btw for Pi Roam

Ask a side question without interrupting the chat you are in. Type `/btw why did we pick Postgres?` and a small chat
opens beside your thread. It knows everything the thread knows so far, takes follow-ups, and never writes back to it.

![An aside open beside a session's chat](docs/aside.png)

## Install

From a terminal, while your Pi is running:

```sh
pi-roam plugin install git:github.com/codyde/pi-roam-btw@release
```

Or on Pi's Plugins page, choose **Add plugin** and enter `git:github.com/codyde/pi-roam-btw@release`. It needs Pi Roam 1.12 or
newer.

That works in the Pi Roam Mac app as it is, without npm. It is on npm too, as `npm:@codyde/pi-roam-btw`, for a Pi that
runs on a Node with npm; the Mac app has none, and says "npm isn't available to this Pi".

## Use

- `/btw <question>` opens a new aside, also while the agent is working.
- `/btw` alone brings back the last aside of the thread.
- `/fork-btw [name]` turns the side chat into a session of its own, with its whole history.
- Side chats are listed below their session in the sidebar.

An aside has the same tools as your thread's agent. It is told to change nothing unless you ask, but that is an
instruction, not a lock. How it works, its rules and its limits: [btw/README.md](btw/README.md).

## Develop

Needs Node 26.15.1 or newer, and Chrome or Chromium for the page tests.

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```

To run your copy, install the folder instead (`pi-roam plugin install ~/code/pi-roam-btw`) and press **Apply** on the
Plugins page after each edit.

## License

MIT
