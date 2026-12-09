# Changelog

## 0.1.2

- Create and Edit: after the wait, the node gets the document again. The output had the document from before the run
  (title "Untitled document", `latestRun.status: "running"`); now it has the real title and the ended run. As an AI
  Agent tool too.
- Create and Edit output starts with the fields to map in the next node: `documentId`, `runId`, `status`, `title`,
  `editorUrl` (and `shareUrl`, `error` when set; `pdfUrl`, `pdfExpiresAt`, `pages` with Wait For: PDF). `document`,
  `run` and `export` stay as they were.
- The Document field (Edit, Export PDF, Get, Get Share Link, Share) starts in **By ID** mode, to map
  `{{ $json.documentId }}` from an earlier node. From List and By URL are still there. Saved workflows keep their mode.
- Share: the Document field is first and there is one Options collection, after it (there were two, before the
  Document field).
- Every request sends `BuildPDFs-Client: n8n/0.1.2`.

## 0.1.1

- First release published from GitHub Actions with npm provenance.
- The package no longer ships the build cache file (dist/tsconfig.tsbuildinfo): 97 kB smaller.
- Every request sends `BuildPDFs-Client: n8n/0.1.1`.

## 0.1.0

- BuildPDFs node: Document (Create, Edit, Get, Get Many, Export PDF, Share), Run (Get), Template (Get Many).
- Create and Edit can wait for the run and return the PDF as a file.
- BuildPDFs Trigger: Document Ready, Run Failed, PDF Exported, Document Viewed, with signature checks.
- API key credential.
- As an AI Agent tool: the model writes the prompt and the document ID, Create and Edit wait for the run, and the
  answer is short (document ID, status, editor, share and PDF links). The node never returns a file to an agent.
- Search words (aliases) for the nodes panel; docs link to buildpdfs.com/integrations/n8n.
- Eight workflow templates, including an AI Agent that makes a one-pager and returns the link.
- Every request sends `BuildPDFs-Client: n8n/0.1.0`.
