# Internal documentation

Internal-only materials for team operations. **Never** link these from the public website, public README navigation, public API, or marketplace listing.

Allowed content categories:

- Campaign strategy and timing
- Submission checklists
- Award analysis (if any)
- Internal demo notes
- Implementation plans and design direction notes
- Phase planning details that mention non-public constraints

## Structure

```text
docs/internal/
├── README.md
├── IMPLEMENTATION_PLAN.md
├── DESIGN_DIRECTION.md
├── PHASE_8_MANUAL_TEST.md
├── PHASE_9_PLAN.md
├── PHASE_9_SMOKE_TEST.md
├── PHASE_9_LAUNCH_CHECKLIST.md
├── CAMPAIGN_STRATEGY.md      (later)
├── SUBMISSION_CHECKLIST.md   (later)
├── AWARD_ANALYSIS.md         (later)
└── DEMO_NOTES.md             (later)
```

Related internal locations (not under this folder):

- `reports/` — phase reports
- `submission-checklist/`
- `launch-notes/internal/`

## Deployment rule

Build and deploy pipelines must exclude this directory from public static hosting and search indexing.
