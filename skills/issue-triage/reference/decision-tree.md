# Decision Tree

Full flowchart for processing each issue.

## Pre-Processing Checks (Before Decision Flow)

Before running the main decision tree, check these skip conditions:

```
┌─────────────────────────────────────────────────────────────────┐
│                    PRE-PROCESSING CHECKS                        │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
                    ┌───────────────────────┐
                    │ Is author a bot?      │
                    │ (coderabbitai[bot],   │
                    │  dosubot[bot])        │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ SKIP             │    │
              │ Note and move on │    │
              │ → NEXT ISSUE     │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is there an in-flight │
                    │ PR addressing this?   │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ SKIP             │    │
              │ Note PR number   │    │
              │ → NEXT ISSUE     │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is issue assigned or  │
                    │ has maintainer active?│
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ SKIP             │    │
              │ Being worked on  │    │
              │ → NEXT ISSUE     │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │     CONTINUE TO       │
                    │   MAIN DECISION FLOW  │
                    └───────────────────────┘
```

## Main Decision Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        START: New Issue                         │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
                    ┌───────────────────────┐
                    │ Is this a SECURITY    │
                    │ issue?                │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ ESCALATE         │    │
              │ immediately.     │    │
              │ Do NOT comment   │    │
              │ publicly.        │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is this in the WRONG  │
                    │ REPO?                 │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ TRANSFER         │    │
              │ to correct repo  │    │
              │ See transfer-    │    │
              │ targets.md       │    │
              │ → END            │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is version >3 minor   │
                    │ versions old?         │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ Request version  │    │
              │ verification.    │    │
              │ May still be     │    │
              │ fixed. → PAUSE   │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is the issue          │
                    │ comprehensible?       │
                    └───────────────────────┘
                         │NO           │YES
                         ▼             ▼
              ┌──────────────────┐    │
              │ Request          │    │
              │ clarification.   │    │
              │ → END            │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Does referenced       │
                    │ code/feature exist?   │
                    └───────────────────────┘
                         │NO           │YES
                         ▼             ▼
              ┌──────────────────┐    │
              │ Was it           │    │
              │ deprecated?      │    │
              └──────────────────┘    │
               │YES        │NO        │
               ▼           ▼          │
        ┌──────────┐ ┌──────────┐    │
        │Close with│ │Close as  │    │
        │migration │ │stale/    │    │
        │guide link│ │outdated  │    │
        └──────────┘ └──────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Is this a DUPLICATE?  │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ Close with       │    │
              │ reference to     │    │
              │ original issue   │    │
              │ → END            │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Was this already      │
                    │ FIXED elsewhere?      │
                    └───────────────────────┘
                         │YES          │NO
                         ▼             ▼
              ┌──────────────────┐    │
              │ Close with       │    │
              │ reference to PR  │    │
              │ or commit        │    │
              │ → END            │    │
              └──────────────────┘    │
                                      ▼
                    ┌───────────────────────┐
                    │ Can category be       │
                    │ determined?           │
                    └───────────────────────┘
                         │NO           │YES
                         ▼             ▼
              ┌──────────────────┐ ┌──────────────────┐
              │ Escalate for     │ │ Apply            │
              │ human triage     │ │ appropriate      │
              │ → END            │ │ label            │
              └──────────────────┘ └──────────────────┘
                                           │
                                           ▼
                    ┌───────────────────────┐
                    │ Is enough info        │
                    │ provided?             │
                    └───────────────────────┘
                         │NO           │YES
                         ▼             ▼
              ┌──────────────────┐ ┌──────────────────┐
              │ Request specific │ │ Mark ready for   │
              │ missing info     │ │ prioritization   │
              │ See templates/   │ │ → END            │
              │ responses.md     │ └──────────────────┘
              └──────────────────┘
```

## Sub-Decision: Security Check

Look for these signals:

- Keywords: "vulnerability", "CVE", "security", "XSS", "injection", "auth bypass"
- Stack traces with auth/session code
- Reports of data exposure
- Mentions of exploits

**If any signal present → ESCALATE, do not comment publicly**

## Sub-Decision: Duplicate Check

1. Search closed issues for similar title/keywords
2. Search open issues for same symptoms
3. Check if Dosu already identified duplicates
4. Confidence must be high (>90%) to close as duplicate

## Sub-Decision: Already Fixed Check

1. Search closed PRs for keywords from issue
2. Look for `fixes #X`, `closes #X` that might have missed this
3. Check git log for related file changes since issue opened
4. If found, verify fix actually addresses this issue

## Sub-Decision: Category Assignment

See [categories.md](./categories.md) for full category definitions and signals.

## Sub-Decision: Working as Designed vs Bug

When behavior seems intentional:

```
┌───────────────────────────────────────────────────────────────┐
│ Is this WORKING AS DESIGNED or expected behavior?            │
└───────────────────────────────────────────────────────────────┘
                          │YES
                          ▼
            ┌───────────────────────┐
            │ Is there a WORKAROUND │
            │ mentioned?            │
            └───────────────────────┘
                 │YES          │NO
                 ▼             ▼
    ┌──────────────────┐ ┌──────────────────┐
    │ Is workaround    │ │ Close as wontfix │
    │ the INTENDED     │ │ with explanation │
    │ approach?        │ │ → END            │
    └──────────────────┘ └──────────────────┘
         │YES        │NO
         ▼           ▼
    ┌──────────┐ ┌──────────────────┐
    │Close with│ │ Keep OPEN        │
    │workaround│ │ Workaround is    │
    │→ END     │ │ temporary, bug   │
    └──────────┘ │ still valid      │
                 └──────────────────┘
```

**Close as wontfix when:**

- Behavior is working as designed
- User misunderstanding of expected behavior
- Workaround IS the permanent/intended solution

**Keep open when:**

- Workaround is temporary hack
- Underlying bug still exists
- API/UX improvement still valid

## Sub-Decision: Wrong Repo Check

Signals issue belongs elsewhere:

| Signal                                  | Target Repo       |
| --------------------------------------- | ----------------- |
| Python errors, model loading, execution | Backend (ComfyUI) |
| "ComfyUI-Manager" custom node mentioned | ComfyUI-Manager   |
| Desktop app, Electron, installer        | Desktop           |

**Transfer command:**

```bash
gh issue transfer <number> <target-repo>
```

See [transfer-targets.md](./transfer-targets.md) for full mapping.
