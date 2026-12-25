# Shed

**A terminal for your Computer, in the browser.** Run commands, watch processes
and preview the web server you just started, without leaving the desktop.

![Shed's terminal on the Fernwood Computer: a light shell session in /workspace that lists the project, reads its scripts with jq and searches the source with rg](docs/media/terminal.png)

## Why you'd want it

- **An instant prompt.** Everyday commands such as `ls`, `rg TODO` and
  `jq . package.json` answer at once; anything that needs a real Linux process,
  such as `npm` or an interactive program, opens the full terminal in its place.
- **See what is running.** **Processes** lists what runs, what has exited and
  what is uncertain, and lets you stop one.
- **Preview your dev server.** Expose a port under **Ports** and open the page
  in its own tab.
- **Always the same workspace.** The Computer keeps your files; its container
  can stop and running a command starts it again.
- **Yours to change.** Fork Shed, edit it and install your version beside the
  original.

## Quick start

Shed is one of the starter Apps of
[Oyster](https://github.com/fungi-computer/oyster), the open-source App host you
run yourself. To try it on your own machine you need Node 24.2 or newer and Git:

```sh
npx @fungi.computer/oyster try
```

Open the sign-in link it prints. The desktop opens first; Shed appears in the
launcher once it has built. Shed runs commands in the trial's `computer/`
folder, if the local Computer can start.

On an Oyster deployed to your Cloudflare account (see
[Deploy to Cloudflare](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)):

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx @fungi.computer/oyster install-apps
```

It builds the starter Apps (Tourtois, Bonsai, Shed, Inkcap, Trellis, Prints,
Grove and Settings), shows the permissions they ask for and installs them when
you confirm. Sign in at `$OYSTER_URL/login` with the owner key and open Shed
from the launcher.

## Common tasks

- Type commands at an instant light prompt. Commands that only read (`ls`,
  `rg TODO`, `jq . package.json` and the like) answer there, within 90 seconds.
  Everything else, such as `npm`, `bash install.sh`, `rm` or `cd`, opens the
  full terminal in its place and runs until it ends or you press Ctrl+C.
- Reload the page, or close and reopen Shed in the same tab, and you are back in
  the same shell. What was running there keeps running while the Computer does.
- Search and recall your last 500 prompt commands while Shed is open.
- Open **Processes** to see what is running, what has exited and what is
  uncertain, and stop a running process.
- Open **Ports**, expose the port your dev server listens on, and open its
  preview in a new tab.
- Open **Access** to see which Computer permissions Shed holds.

The Computer is always there as a durable workspace. Its container may be
stopped; running a command starts it again. Processes end when the container
stops and do not come back when it starts. Closing Shed does not stop a process.
While Shed is open, its terminal keeps the Computer awake; the status bar shows
the hourly price and **Stop**.

<img alt="Shed on a phone in the light theme: the light shell prompt in /workspace with the footer controls below" src="docs/media/terminal-phone.png" width="300">

## Where next

Open it from the Tourtois launcher next to your other Apps. The reference below
has the details.

## Reference

### Get it

Shed installs with the other starter Apps. On a deployed Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)),
run:

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx @fungi.computer/oyster install-apps
```

The installer clones this repository and the six others, seeds each on your
Oyster with `git push`, builds them on your Computer and installs them. Sign in
at `$OYSTER_URL/login` with the owner key and open Shed from the Tourtois
desktop. Run `install-apps` again to update; each App keeps its data.

Port previews open on a separate host for each Computer and port. Oyster
requires `OYSTER_PREVIEW_DOMAIN` with wildcard TLS and routing on a different
registrable site from the owner sign-in. Without it, **Ports** still exposes and
removes ports and says that previews are off. Reopen old preview links from the
Ports tray.

### Change it

Every installed App is also a template you can fork on your own Oyster. Fork
Shed into a Bonsai repository and clone it with ordinary `git`:

```sh
curl -X POST -H "Authorization: Bearer $OYSTER_OWNER_KEY" -H 'content-type: application/json' \
  -d '{"appId":"app_shed","name":"my-shed"}' \
  $OYSTER_URL/apps/bonsai/methods/apps.fork
git -c http.extraHeader="Authorization: Bearer $OYSTER_OWNER_KEY" \
  clone $OYSTER_URL/git/bonsai/my-shed.git
```

The reply names your fork's App id and repository. Push your edits, open the
repository in Bonsai and choose **Settings**, then **Build & install** with that
App id and your commit as `git:<sha>`. Install the Release at `shed` to replace
the running Shed, or at a new id to keep both.

To work from GitHub instead, fork this repository and point the installer at
your forks with `--repositories <base URL>` and `--ref <branch or tag>`. The
installer reads every starter App from that base, so fork them all under one
account. The Settings App's repository is called `terrarium`.

### Agent tools

Agents call Shed through Oyster's MCP endpoint, or at
`POST $OYSTER_URL/apps/shed/methods/<name>` with a key; see
[Git, keys and MCP](https://github.com/fungi-computer/oyster#connect-your-agents).

| Method                                    | What it does                                                                                                                                                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `runCommand({command, cwd?, timeoutMs?})` | Runs a shell command for up to 90 seconds. Returns `stdout`, `stderr`, `exitCode`, `stdoutTruncated` and `stderrTruncated` (64 KiB per stream), or `{ error: code }`. A budget refusal also supplies `kind` and `retryAfterMs`. Workflow Git commands use `$FUNGI_GIT_REMOTE`. |
| `listProcesses({})`                       | Lists up to 64 processes on the Computer. Each row says `controllable`: true when you started it, so `stop`, `restart` and `logs` by id accept it. Each row also carries `run`, the same run `observe` returns, with no log position. Starts nothing.                          |
| `listPorts({})`                           | Lists up to 64 forwarded ports. Starts nothing.                                                                                                                                                                                                                                |

Workflows (see [Trellis](https://github.com/fungi-computer/trellis)) and an
outside server holding a key scoped to one Computer use a second set for longer
work:

| Method                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run({command, cwd, requestId?})`           | Starts one process, logs its output under `/workspace/.fungi/runs/`, and waits until it exits. A retry reuses the same process.                                                                                                                                                                                                                                                                                                                                                        |
| `start({command, cwd?, port?, requestId?})` | Starts a process without waiting for it. The same `requestId` with the same input returns the same process; changed input is a `conflict`. A Workflow's own key wins over `requestId`.                                                                                                                                                                                                                                                                                                 |
| `observe({id, cursor?})`                    | Reads one process as a run: `state`, `reason`, times, `outputs` and `cost`, which is always `null` because nothing is metered. A process you stopped reads `cancelled`; one the Computer ended by sleeping reads `failed` with reason `computer_slept`; one the Computer cannot check reads `unknown`. For a process you started it also returns `log: { cursor, size, eof }`: send the `cursor` back to move up to 128 KiB along the log until `eof`, and read the bytes with `logs`. |
| `stop({id})`                                | Stops a process you started. Another caller's process, such as one started in the Shed window, answers `not_found`.                                                                                                                                                                                                                                                                                                                                                                    |
| `logs({id, offset, length})`                | Reads up to 128 KiB of the log of a process you started. `logs({run, ...})` still names a log by the call key.                                                                                                                                                                                                                                                                                                                                                                         |
| `restart({id, requestId})`                  | Stops a process you started and starts its command, directory and port again as a new process whose `parentId` is the old one. It answers pending until the old process has exited; retry with the same `requestId`. A process started before Shed recorded ports cannot be restarted: start it again.                                                                                                                                                                                 |
| `expose({port})`                            | Returns a preview URL for a port that is already exposed.                                                                                                                                                                                                                                                                                                                                                                                                                              |

A key calls these over MCP with no host idempotency key, so it names its own
`requestId`. Revoking the key refuses its next `stop`, `restart` and `logs`
call. Processes it started keep running until the owner stops them.

A workflow step can be given push or read access to one repository. Its command
then finds a credential-free remote in `$FUNGI_GIT_REMOTE`, for example
`git push "$FUNGI_GIT_REMOTE" HEAD:refs/heads/main`. Arguments never choose the
Computer; the host does.

### Build and check

Shed is a React App built with Vite. Its terminal renders with Ghostty and its
controls come from [Caps](https://github.com/fungi-computer/caps).

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

[src/shed-app.tsx](src/shed-app.tsx) owns the selected Computer, permissions and
the process and port lists. [src/light-shell/](src/light-shell/) is the light
prompt, [src/terminal-panel.tsx](src/terminal-panel.tsx) the full terminal, and
[src/computers/ports-tab.tsx](src/computers/ports-tab.tsx) and
[src/computers/processes-tab.tsx](src/computers/processes-tab.tsx) the Ports and
Processes tabs. The agent tools are in [backend/methods.ts](backend/methods.ts),
and [package.json](package.json) declares the permissions the App asks for.

### For maintainers

#### Port previews that are off

When previews are off, Shed shows the Oyster owner a plain title, one sentence
naming the setting to change, and a "Set up previews" action that opens
[port preview setup](https://docs.fungi.computer/guides/run-your-own-oyster/#port-previews).
Other callers see “Previews are off here”. Preview and Ports render the same
Caps `list` EmptyState; neither infers ownership from the Computer or a browser
URL.

#### Local film replay

`TerminalPanel` optionally accepts `onTerminalReady(handle)` after Ghostty and
its font metrics are ready. The typed `TerminalFilmHandle` exposes `write`,
`reset` and `resize` with Ghostty's ordinary signatures, plus
`await handle.paint()` to finish drawing the current buffer to the canvas before
capturing it. The handle follows theme/width renderer replacements and throws
after unmount. Production callers omit the callback; terminal sessions and input
stay owned by Shed. Replay callers should reset, resize, write their frame, then
await `paint()`; a native write callback alone is not a canvas completion
signal.

#### Computer session ownership

`src/computers/session-machine.ts` owns terminal admission, status changes,
retry timing, permission-delivery recovery and failure presentation. React
executes its attachment token and renders its view; Ghostty and Agar/Oyster keep
their renderer and transport handles. Attempt revisions reject late callbacks,
including permission answers and retry timers for an older Computer.

A terminal failure belongs in its panel, including failures after connection; no
toast repeats it. The shared Shed notice broker honors that panel claim through
retries and grant delivery. Hub returns Computer refusals to the App; its mount
toast is for a final App-bridge disconnection, after removing the iframe. These
are separate failures, not competing places to show one cause.

`pnpm run test:merge` runs the real Hub-host consumer and the Ghostty/session
browser proofs, including an OS PTY provided by `script(1)`. It requires the
ordinary Linux PTY utility, not Docker or a shared temporary project directory.
The session-model tests run with `test:unit`.

### License

MIT. See [LICENSE](LICENSE).

## This repository

This repository is generated from the App's directory in the Fungi monorepo
for each release. Its `@fungi.computer` dependencies are pinned to their
published versions and `pnpm-lock.yaml` resolves them from npm, so
`pnpm install --frozen-lockfile` and `pnpm build` work here, and
`oyster install-apps` builds it. The App's tests share fixtures with the
rest of the monorepo, so they run there and are not part of this repository.
