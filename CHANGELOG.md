# Changelog

## 0.1.2

- The package's author email is noel@ytranscript.com, an address that receives mail (n8n sends its verification token there).

## 0.1.1

- Published from GitHub Actions through npm trusted publishing: no access token is stored anywhere, and every version carries a provenance statement.
- The README links to the Python and JavaScript clients for the same API.

## 0.1.0

- First release: **Transcript: Get** (captions, or AI transcription for videos without captions, with an optional Max Units cap), **Video: Get Metadata**, and **Channel: Get Many Videos** and **Playlist: Get Many Videos** with pagination.
- **yTranscript API** credential, tested with a request that costs no units.
- Usable as a tool by n8n's AI Agent.
- API errors stop the node with the API's error code, message and a hint on what to do next. With On Error set to Continue, a failed item becomes an output item with the error fields and the other items still run.
