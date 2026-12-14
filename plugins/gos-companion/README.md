# Go's for LearnHarness

A Community plugin for Linux. The lesson tutor and the Practice agent can pose
single-file Go exercises. Open them in Go's and submit directly from its editor.

## Install

Requires a Linux desktop build of LearnHarness with `deliverExternal` and pose
gates, plus a Go's build that supports `gos --learnharness-status`.

From the LearnHarness repository root:

```sh
node plugins/gos-companion/build.mjs
(cd plugins/gos-companion && node ../../scripts/install-plugin-local.mjs "$HOME/.config/LearnHarness/data/plugins")
```

Enable **Go's for LearnHarness** in **Settings → Community plugins**. Also enable
**LearnHarness integration** in Go's. The plugin's settings show the detected executable
and allow an absolute path override. Existing exercise types remain available for
historical sessions under their original plugin. When reconnecting to an active
exercise after restarting LearnHarness, open it again from the lesson or Practice.
