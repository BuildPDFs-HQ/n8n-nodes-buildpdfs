# Changelog

## 0.1.1

- First release published from GitHub Actions with npm provenance.
- The package no longer ships the build cache file (dist/tsconfig.tsbuildinfo): 97 kB smaller.
- Every request sends `BuildPDFs-Client: n8n/0.1.1`.

## 0.1.0

- BuildPDFs node: Document (Create, Edit, Get, Get Many, Export PDF, Share), Run (Get), Template (Get Many).
- Create and Edit can wait for the run and return the PDF as a file.
- BuildPDFs Trigger: Document Ready, Run Failed, PDF Exported, Document Viewed, with signature checks.
- API key credential (needs a paid BuildPDFs plan).
- As an AI Agent tool: the model writes the prompt and the document ID, Create and Edit wait for the run, and the
  answer is short (document ID, status, editor, share and PDF links). The node never returns a file to an agent.
- Search words (aliases) for the nodes panel; docs link to buildpdfs.com/integrations/n8n.
- Eight workflow templates, including an AI Agent that makes a one-pager and returns the link.
- Every request sends `BuildPDFs-Client: n8n/0.1.0`.
