# Workflow templates

Import a file in n8n: Workflows → Import from File. Each template has an **Overview** sticky note with the setup.
`npm test` checks each file against the nodes of this package (operations, parameters, links, no secrets).

| File | Starts from | Does |
|---|---|---|
| `form-to-pdf-email.json` | n8n Form | Designs a guide from the answers, emails it as an attachment; error output sends an apology |
| `sheet-row-to-drive-report.json` | Google Sheets row set to Ready | Report PDF → Google Drive → share link and Drive link written back to the row |
| `weekly-kpi-digest-slack.json` | Every Monday | Postgres numbers as Markdown content → 3-page digest → Slack file |
| `stripe-purchase-personal-guide.json` | Stripe checkout | Drops repeated events, designs a personal guide, emails it |
| `proposal-viewed-slack-alert.json` | BuildPDFs Trigger: Document Viewed | First view of a shared proposal → Slack message |
| `document-ready-or-failed-router.json` | BuildPDFs Trigger: Document Ready / Run Failed | Ready → export PDF → email; failed → Slack alert with the reason |
| `long-run-callback-wait.json` | Manual | Run with a callback URL (`$execution.resumeUrl`) → Wait node → read the run again → export |
| `ai-agent-one-pager.json` | Chat message | AI Agent with two BuildPDFs tools: Create (waits, returns links) and Share → answers with the public link |

Built-in node versions are the ones n8n 2.x accepts (Gmail 2.1, Slack 2.2, If 2.2, Google Sheets 4.5, Google
Drive 3, Wait 1.1, Form Trigger 2.2, Chat Trigger 1.1, AI Agent 2, OpenAI Chat Model 1.2). n8n moves an imported node to its newest version only when the user asks.
Before a submission to the n8n Creator Portal, import the file in a clean n8n, set the credentials, run it once,
and export it again (see `docs/integrations/launch/n8n.md`).

n8n's template rules for community nodes (checked by `npm test`):

- The Overview names the package and its version (`@buildpdfs/n8n-nodes-buildpdfs` 0.1.0) and links the install steps. Change
  the version line in every file when the package version changes, after you test the template on that version.
- No pinned data, no credentials, no ids of your own.
- A **workflow image** goes with each submission, in case the n8n.io preview does not render a community node. The
  images are not made yet: see the owner list in `docs/integrations/launch/n8n.md` (step 10). They go in
  `templates/images/<template name>.png`.
