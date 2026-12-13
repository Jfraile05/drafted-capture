# Drafted Capture

**Show Sidekick how the work gets done.**

Drafted Capture is the Chrome extension that turns real browser work into a sequence you can inspect, replay, and label.
Record while you work, mark the steps that belong to a task, then send that example to Sovereign so it can be reviewed and tested as part of a job.

```mermaid
flowchart LR
    W["Work in Chrome"] --> C["Capture<br/>Save steps in order"]
    C --> R["Review panel<br/>Replay and label a task"]
    R -->|"Confirm and send"| S["Sovereign<br/>Review teaching evidence"]
```

[Start recording](#record-and-review) · [Send a task to Sovereign](#send-a-task-to-sovereign) · [Drafted Sovereign](https://github.com/pecchioducharne/drafted-sovereign)

## Record and review

Start in the toolbar and work the way you normally do.
Capture follows the active tab as you switch between sites, saving actions and page context alongside screenshots when available.
One session might contain two different tasks, such as checking a support ticket and updating a tracker.
In the review panel, you can replay the session and mark just the steps for the task you want to share.

1. **Sign in** with your Drafted account, choose a workflow, and start from the toolbar or press `Ctrl+Shift+Y` on Windows and Linux or `Cmd+Shift+Y` on macOS.
2. **Pause or stop** from the recording controls. Stopping saves the session to the browser's local archive.
3. **Review** the timeline in the side panel. Inspect individual steps, replay the session, and label the range that belongs to your task.

![Capture review panel showing an ordered timeline beside a sample flight search](store/sidekick-shot-2-review.png)

## Send a task to Sovereign

[Drafted Sovereign](https://github.com/pecchioducharne/drafted-sovereign) is the teaching and execution side of the same system.
Capture supplies the demonstration.
Sovereign reviews it as evidence, tests the resulting job on fresh cases, and requires approval for a release.

1. Open and pair your private Sovereign workspace at [http://127.0.0.1:8788](http://127.0.0.1:8788/) or [http://localhost:8788](http://localhost:8788/). Keep the tab open with a job ready to accept recordings.
2. In Capture's review panel, open **Use with Sidekick**, choose a labeled segment and its destination job, then confirm and send.
3. Choose **Open in Sidekick Teach** on the receipt to review the saved evidence and verify the outcome. Sending the same unchanged segment to the same paired local job returns the existing evidence.

The transfer contains the selected steps and omits screenshots, sensitive inputs, and URL query strings.
Private jobs accept steps from their approved sites.
The same menu supports browser workspaces and hosted private jobs with a job connection. [Sovereign integration guide](https://github.com/pecchioducharne/drafted-sovereign/tree/main/integrations/drafted-capture)

## Inside the extension

| Component | What it owns |
| --- | --- |
| [Content scripts](src/content/) | Collect actions and page context from frames while recording and show the recording indicator on the page. |
| [Service worker](src/background/) | Coordinates tabs, privacy checks, step assembly, screenshots, and session recovery. One queue limits screenshot calls and deduplicates frames. A saved step can have no screenshot. |
| [Local storage](src/shared/storage/) | Keeps live counters in Chrome session storage and steps, screenshots, and archived sessions in IndexedDB. |
| [Popup and side panel](src/popup/) | Provide recording controls and stats in the popup, with inspection, replay, and task labels in the [review panel](src/panel/). |
| [Sovereign handoff](src/enterprise/) | Prepares the selected segment, checks destination scope, and returns the receipt to the reviewer. |
| [Project sync](src/offscreen/) | Uploads eligible contributor recordings through a durable queue that can retry after failures and browser restarts. |

## Privacy and project sync

Capture starts when you start a session, and recording is visible in the page indicator.
It masks detected sensitive content before storage and can hide all typed values.
Sensitive screens pause recording until you choose whether to continue.
Incognito and uninspectable screens produce no saved frames. [Privacy rules and deployment](docs/privacy-policy.md)

Eligible contributor sessions can sync to Drafted according to your account, selected workflow, and build configuration.
For local Generalist practice, set `upload` to `false` in [`src/config/local-workflow.json`](src/config/local-workflow.json) before building.
Sovereign transfers use **Use with Sidekick** and require confirmation for each selected segment.
The contributor dashboard shows estimated earnings based on active recording time and the workflow rate saved at start. [Project assignment and sync setup](docs/workflow-assignments.md)

## Build from source

From the repository root, use Node.js 22 and Chrome 116 or newer.

```sh
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dist/`.
Use `npm run dev` for a watch build.
Reload the extension after service worker changes and refresh the page under capture after content script changes.

Run `npm test`, `npm run typecheck`, and `npm run lint` for local checks. [Message and recording contracts](CONTRACT.md)

Proprietary. Drafted Inc.
