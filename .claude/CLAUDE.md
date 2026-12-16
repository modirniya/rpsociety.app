# Notes for coding agents

## Search indexing
- Do not request indexing in Google Search Console, and do not ask the maintainer to. A daily job compares
  the live pages with the version it last saw and asks for the ones that changed. You normally do nothing.
- If a change is urgent (a search result shows something false or harmful, or a launch), add this line to
  the commit message that reaches `main`, and keep it if the commits are squashed:
  `Reindex-Urgent: https://rpsociety.app/<page> <short reason>`
  Use it rarely: it goes ahead of every other page.
