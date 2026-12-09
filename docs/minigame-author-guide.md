# HTML minigames for Text Answer questions

In the Question Pack Editor, enable **Text answers for all players**, select
**Minigame** under **Answer mode**, and enter one minigame URL. A URL alone is
enough. You can also include question or official
answer text and media. The question mark beside the Text Answer option opens help.

Host the game on an HTTPS origin separate from Cortex Rush. The page must allow
Cortex Rush to embed it. Use the final URL when a redirect changes the origin.
You can include game settings in the URL, such as `?p=3` for a puzzle selector.
When you start a room, the URL is saved with the frozen pack. The game provider can
still update the page at that address.

## Send and receive messages

Send a result when a contestant finishes an attempt or gives up. If you know
where Cortex Rush is deployed, use its origin as the message target. Set
`quizOrigin` to the scheme, hostname, and any nondefault port.

```js
window.parent.postMessage(
  { type: "answer", text: "Solved in 3:42" },
  quizOrigin
);
```

If the game runs across deployments and does not know the quiz origin, use
`"*"` as the message target. This lets any page that embeds the game receive
its result. Use the exact origin when you know it.

```js
window.parent.postMessage(
  { type: "answer", text: "Solved in 3:42" },
  "*"
);
```

`text` must be a string with no line breaks and 1–40 Unicode code points after
trimming. Invalid results leave the previous saved answer intact. With either
target, Cortex Rush checks that the message came from the active iframe window
and its configured game origin. There is no handshake.

Games may listen for these replies. Check that `event.source === window.parent`
and `event.origin === quizOrigin` before acting on them.

| Message | Meaning |
| --- | --- |
| `{ type: "answerSaved" }` | The result committed successfully. |
| `{ type: "answerError", code }` | The result could not be accepted or saved. Codes are `invalid_answer`, `save_failed`, `closed`, and `busy`. |
| `{ type: "freeze" }` | The host closed submissions. Delivery is best effort. |

Add a string `requestId` of up to 64 characters to an `answer` message if you
want to match a save or error reply to an attempt. The latest successfully saved
result replaces the previous answer until the host freezes submissions. The
quiz shows saving and failure feedback, and offers retry for a failed write.
Spectators see the game automatically during answering, and hosts can open it on
demand. Cortex Rush ignores messages from both copies. The quiz shows the URL
only to the host during play.

## Hosting and troubleshooting

### Netlify Free for test packs

Use [Netlify Drop](https://app.netlify.com/drop) to host static minigames for
testing. Upload each game's HTML, JavaScript, and assets together. You can put
multiple games in separate folders on one site. Make the site public and paste
the published HTTPS URL for the game into the quiz pack. Keep any puzzle
parameter, such as `?p=3`, in that URL.

Use Netlify Free only for test packs. For real packs used in live games, choose
hosting with enough capacity for the expected audience. Netlify Free can pause
all sites on the team when its shared monthly usage limit is reached. While
paused, the minigames will fail to load in the quiz. See
[Netlify's project pause policy](https://docs.netlify.com/manage/accounts-and-billing/billing/resume-paused-projects/).

### Troubleshooting

- Use iframe-compatible hosting and check the provider’s framing headers if the
  game displays a blank or blocked page. Contestants can reload the frame.
- The game runs in a sandbox. Popups, parent navigation, downloads, and device
  permissions such as camera and microphone are restricted. Browser storage can
  be limited in third-party frames, so test both desktop and mobile.
- When deploying Cortex Rush outside Firebase Hosting, apply a
  `Content-Security-Policy: frame-ancestors 'none'` header to the quiz. This
  also protects the quiz if an embedded game redirects back to its origin.
- Opening a minigame contacts its provider. The game supplies the result, and the
  host still decides how to score it. Cortex Rush cannot verify how it was earned.
