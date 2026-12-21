# Daily Note

> One file per day, named by its date: `daily/YYYY-MM-DD.md`. Your Agent writes it at the end of a session, or you write it yourself in two minutes.
>
> A daily is an index, not a document. One line per item. Details live where they belong (memory/, projects/); link to them from here.
>
> This is the format the [Daily Log dashboard](../../dashboard/README.md) reads. Every header field is optional.

---

## Template

Copy from the first `---` to the end into `daily/YYYY-MM-DD.md`.

```markdown
---
date: YYYY-MM-DD
morale:            # 1-5
focus: ""          # the one thing that matters most today
challenge: []      # what is hard right now, e.g. ["Lost the pilot we were counting on"]
---

[Weekday]. [Optional one-line note about the day.]

- ⭐ **[The win of the day]**: [what happened and why it matters]
- **[Item]**: [what happened]
- ⏳ **[Item still in progress]**: [where it stands]
- ⬜ **[Item not started]**: [what is needed first]
```

## How to Fill It In

| Part | Rule |
|------|------|
| `morale` | A number from 1 to 5. Only you can answer this one. The Agent asks, it does not guess |
| `focus` | One thing, not a list. Write it in the morning if you can; it is the line you will read back later |
| `challenge` | Leave it as `[]` on normal days. When something is weighing on you, name it in one sentence and remove it the day it is resolved |
| Items | One line each, as `**Item**: status`. No icon means done. Use ⏳ for in progress, ⬜ for not started, ❌ for did not work out |
| ⭐ | At most one or two a week. It marks a real milestone (first contract, a launch, a hire), not a productive day |

## Rules for the Agent

- When you create or change a daily, ask the founder for `morale` and `challenge` right then. Do not leave them blank for later
- Keep it short. If the same paragraph already exists in a memory or project file, link to it and do not repeat it
- Do not rewrite earlier days. A daily records what was true that day
