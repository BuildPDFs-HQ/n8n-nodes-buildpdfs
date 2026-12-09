# @buildpdfs/n8n-nodes-buildpdfs

This is an n8n community node. It lets you use [BuildPDFs](https://buildpdfs.com) in your n8n workflows.

BuildPDFs makes designed, print-ready multi-page PDFs with AI: ebooks, guides, workbooks, proposals, reports. Give
it a prompt (and your notes, data or files) and it writes and lays out the document; you get the PDF, an editor link
and a share link.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) ·
[BuildPDFs Trigger](#buildpdfs-trigger) · [Use with the AI Agent](#use-with-the-ai-agent) · [Usage](#usage) ·
[Cost](#cost) · [Troubleshooting](#troubleshooting) · [Compatibility](#compatibility) · [Development](#development)

## Installation

- **Self-hosted n8n**: Settings → Community Nodes → Install → `@buildpdfs/n8n-nodes-buildpdfs`. See the
  [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).
- **n8n Cloud**: open the nodes panel, search "BuildPDFs" and install it from "More from the community". An owner or
  admin does this once, after n8n has verified the node. If the node does not show, ask the instance owner:
  verified community nodes can be turned off in the n8n Cloud Admin Panel.

## Operations

**BuildPDFs** node

| Resource | Operation | What it does |
|---|---|---|
| Document | Create | Make a document from a prompt, a template, or both. Can wait for the run and return the PDF as a file. |
| Document | Edit | Ask for changes ("add a pricing table on page 3"). Same wait options as Create. |
| Document | Export PDF | Make the PDF and put it in a binary field. |
| Document | Get | A document and its latest run. |
| Document | Get Many | Your documents, last updated first. |
| Document | Get Share Link | The share link with its view and copy counts, or null. It never makes a link. |
| Document | Share | The public share link (made on first use) its view and copy counts. Option: let people make a copy. |
| Run | Get | A run and its status (`running`, `succeeded`, `failed`, `canceled`). |
| Template | Get Many | The templates, with an optional search. |

Create also has a **Template** dropdown, and Options for title, type, **Content** (Markdown, text or HTML that the AI
uses as source material), **Attachments** (https file URLs) and a **Callback URL**.

The node can be used as a tool by the n8n AI Agent. See [Use with the AI Agent](#use-with-the-ai-agent).

## Credentials

To connect, you need a BuildPDFs API key.

1. Sign in to BuildPDFs and open [Settings → API & apps](https://buildpdfs.com/dashboard/settings?tab=api-keys). Make
   a key and name it `n8n`. It starts with `bp_live_`. BuildPDFs shows it once: copy it.
2. In n8n, add a **BuildPDFs API** credential and paste the key. n8n checks it when you save.

Each run uses credits from your BuildPDFs plan. Creating a document from a template without a prompt is free.

## BuildPDFs Trigger

Starts a workflow on:

| Event | When |
|---|---|
| Document Ready (`run.succeeded`) | A run ended well: the document is made or changed |
| Run Failed (`run.failed`) | A run did not finish (the reason is in `data.run.error`) |
| PDF Exported (`document.exported`) | A PDF was made, in BuildPDFs or by a workflow. The event has the file name, pages and size, not a link: use Document > Export PDF for the PDF |
| Document Viewed (`document.viewed`) | Someone opened the share link (at most once per document each 30 minutes). The event has the counts, not the link: use Document > Get Share Link |

When the workflow is activated (or you click "Listen for test event"), the node subscribes n8n's webhook URL in
BuildPDFs and keeps the signing secret. Each delivery is checked with the
[Standard Webhooks](https://www.standardwebhooks.com) signature (`webhook-id`, `webhook-timestamp`,
`webhook-signature`, 5-minute window); a delivery with a wrong signature gets 401 and starts nothing. Deactivating
the workflow deletes the subscription.

- n8n must be reachable at a public **https** address (set `WEBHOOK_URL` on self-hosted n8n, or use a tunnel).
- A delivery can come more than once. Drop repeats by the event `id` if the action must run once.
- Event bodies are thin: ids, facts and links (`data.links`), never a download or share URL.
- Do not rotate the secret of this webhook in BuildPDFs (Settings → API & apps → Webhooks): the node keeps the secret it
  got at activation, so deliveries fail 24 hours later. Deactivate and activate the workflow for a new secret.
- Each listening workflow uses one of your BuildPDFs webhooks (25 per API key, 100 per account).

## Use with the AI Agent

Connect the BuildPDFs node to the **Tool** input of an AI Agent. As a tool, some fields have other defaults, so the
agent gets text it can read, not a file:

| Field | Default as a tool | Default as a normal node |
|---|---|---|
| Prompt (Create, Edit) | Written by the model | Empty (you write it) |
| Document (Edit, Export PDF, Get, Share) | The document ID, from the model | By ID: map `{{ $json.documentId }}` from an earlier node, or pick from the list |
| Wait For (Create, Edit) | **Run to End** | **PDF** (a file in the binary field) |
| Output of Create and Edit | Short: `documentId`, `title`, `editorUrl`, `shareUrl` (if shared), `runId`, `status`, `error` | The same short fields (and `pdfUrl`, `pdfExpiresAt`, `pages` with Wait For: PDF), then `document`, `run` and `export` |
| Wait For: PDF Link, and Export PDF | `pdfUrl` (a signed download link), `pdfExpiresAt`, `pages`. No file | The PDF in a binary field |

To fix a value instead, change the field: the model then does not get that input.

Tips:

- Add a second BuildPDFs tool with **Document → Share**. The agent can then make a document and give back a public
  link that opens without sign-in.
- A run takes 1 to 5 minutes. The agent waits for it. Keep **Max Wait** at 600 seconds or more.
- Tell the agent what you want in its **System Message**, for example: "To make a PDF, use the BuildPDFs create
  tool. Then use the share tool and give the user the link."

The template `templates/ai-agent-one-pager.json` has this setup.

## Usage

### Wait for the PDF in one node

Create and Edit have **Wait For**:

- **PDF** (default): wait for the run, then make the PDF and return it in the binary field `data`. Connect Gmail,
  Google Drive, Slack and so on directly.
- **Run to End**: wait for the run and return it (no file).
- **Nothing**: return at once with the run while it goes on.

The node checks the run after 2 s, then each time 1.5 times longer (at most 15 s between checks) until **Max Wait**
(default 600 s). A failed or canceled run fails the item (use "On Error → Continue" for an error branch). If the time
is up, the item fails with the run ID; the run goes on and you can read it later with Run → Get.

### Long documents: callback URL + Wait node

For a long ebook, or when your n8n plan limits how long an execution may run, do not hold the node:

1. BuildPDFs → Create with **Wait For: Nothing** and Options → **Callback URL** `{{ $execution.resumeUrl }}`.
2. A **Wait** node, Resume: On Webhook Call, HTTP method POST.
3. BuildPDFs → Run → Get with the run ID from step 1, and check `status` is `succeeded`. (The Wait node cannot check
   the callback signature, so read the run again from BuildPDFs before you trust it.)
4. BuildPDFs → Export PDF.

The template `templates/long-run-callback-wait.json` has this flow.

### Templates

`templates/` has eight workflows to import: form → PDF → email, Google Sheets row → report in Drive, weekly KPI
digest to Slack, Stripe buyer guide, proposal-opened alert, ready/failed router, the callback pattern, and an AI
Agent that makes a one-pager and returns the link.

## Cost

Each run (Create or Edit with a prompt) uses credits from your BuildPDFs plan. The cost is known only after the run.
Creating a document from a template without a prompt is free.
See [plans and credits](https://buildpdfs.com/pricing).

## Troubleshooting

| You see | Do this |
|---|---|
| The credential test fails, or `unauthorized` (401) | Copy the key again from [Settings → API & apps](https://buildpdfs.com/dashboard/settings?tab=api-keys). |
| 403 on every call with a good key | BuildPDFs refused access for this account. Check your plan in BuildPDFs Settings. |
| `insufficient_credits` (402) | Buy credits or change your plan in BuildPDFs, then run the item again. |
| `A run is still going… (run_in_progress)` (409) | One run at a time per document. Wait for it (Run → Get), then edit again. |
| "The run is still going after … seconds" | The run goes on. Raise **Max Wait**, or use the callback pattern or the BuildPDFs Trigger. |
| The trigger never starts | n8n must be on a public **https** address. Set `WEBHOOK_URL` on self-hosted n8n. Activate the workflow again after you change it. |
| The trigger stopped after some days | Each delivery that fails is tried again for about 3 days, then the webhook is turned off. Deactivate and activate the workflow. |

## Compatibility

Built and tested with `n8n-workflow` 2.48.3 and `@n8n/node-cli` 0.57.4 (n8n 2.x). Works with your BuildPDFs account.

## Development

Node.js 22. npm, not Bun: the n8n tools and the release flow are npm-first, and this folder is not part of the
pdfgen Bun workspaces.

```bash
npm ci
npm run lint        # n8n-node lint (strict, n8n Cloud rules)
npm run build       # n8n-node build → dist/
npm test            # node:test: signatures, request mapping, node and trigger flows, tool mode, templates
npm run smoke       # after build: loads dist/ from the "n8n" field of package.json, as n8n does
npx @n8n/scan-community-package@0.44.0 .   # the scan n8n runs for verification (local: skips provenance)
npm run dev         # n8n on http://localhost:5678 with this node linked
```

Tests are `.cts` files so that `n8n-node lint` (which lints `**/*.ts` with the n8n Cloud import rules) does not lint
test code that uses `node:test` and `node:assert`.

Every request (and the credential test) sends `BuildPDFs-Client: n8n/<package version>`, so the BuildPDFs
request log names n8n. `nodes/shared/client.ts` holds the value; `test/client.test.cts` fails when it is not the
package version, or (in the BuildPDFs repo) not the contract's `CLIENT_HEADER` / `clientHeaderValue()`. Change it
with the version.

Publishing is from the public mirror `BuildPDFs-HQ/n8n-nodes-buildpdfs` with npm provenance and Trusted Publishing
(no npm token); see `.github/README.md`.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [BuildPDFs and n8n](https://buildpdfs.com/integrations/n8n)
- [Issues](https://github.com/BuildPDFs-HQ/n8n-nodes-buildpdfs/issues) · support@buildpdfs.com

## Version history

See [CHANGELOG.md](CHANGELOG.md).
