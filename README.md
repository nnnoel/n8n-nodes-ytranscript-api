# n8n-nodes-ytranscript-api

An [n8n](https://n8n.io/) community node for the [yTranscript API](https://ytranscript.com/developers). Get the transcript of any YouTube video, including videos without captions (transcribed with AI), plus video metadata and the videos of a channel or playlist.

It works on n8n Cloud and self-hosted n8n, and it can be used as a tool by n8n's AI Agent. YouTube often blocks requests from cloud servers; yTranscript fetches the transcripts for you, so your workflow never calls YouTube directly.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Cost](#cost)
- [Errors and retries](#errors-and-retries)
- [Example workflows](#example-workflows)
- [Compatibility](#compatibility)
- [Resources](#resources)

## Installation

In n8n, go to **Settings > Community nodes**, select **Install**, enter `n8n-nodes-ytranscript-api` and confirm. See n8n's [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

Then add the **yTranscript** node to a workflow from the nodes panel.

## Credentials

1. Get a free API key at [ytranscript.com/developers](https://ytranscript.com/developers). No card is needed. Keys start with `yk_live_`.
2. In n8n, create a **yTranscript API** credential and paste the key into **API Key**.

The node sends the key as `Authorization: Bearer <key>`. Saving the credential checks the key with a request that costs no units.

## Operations

### Transcript: Get

Gets the timed transcript of a video.

| Parameter | Description |
| --- | --- |
| Video | A YouTube video URL (watch, youtu.be, Shorts or live link) or its 11-character video ID. |
| Include Plain Text | On by default. Adds a `text` field with all segment text joined by spaces, next to the timed `segments`. |
| Options > Language | Preferred language code, such as `en`. Defaults to the video's original language. If the video has no captions in that language, it is transcribed with AI in the language actually spoken: check `lang` in the output. |
| Options > Include Metadata | Adds a `metadata` object (title, channel, views, chapters and more) at no extra cost. |
| Options > Max Units | The most the request may cost. `1` means captions only. If AI transcription would cost more, the node stops with `max_units_exceeded` and nothing is charged. |

Output: one item with `video_id`, `lang`, `whisper` (true when transcribed with AI), `cached`, `units_charged`, `segments` (each `{ text, offset, duration }`, in milliseconds), `text`, and, when present, `audio_seconds`, `notice` and `metadata`.

### Video: Get Metadata

Gets a video's title, description, duration, views, likes, publish date, channel, tags, category, chapters and thumbnails. Takes a video URL or ID. To get metadata together with a transcript at no extra cost, use **Transcript: Get** with **Include Metadata** instead.

### Channel: Get Many Videos

Lists a channel's uploads, newest first.

| Parameter | Description |
| --- | --- |
| Channel | An @handle, a channel URL or a channel ID (`UC...`). |
| Return All / Limit | Return every video, or up to **Limit** (default 50). The node follows the API's `next_cursor` across pages. |
| Options > Content | **All Uploads** (default, including Shorts and live streams) or **Regular Videos Only**. |
| Options > Published After | Only videos published on or after this date (UTC). Older videos have estimated dates, so a few from just before the date can be included: check `published_at_exact`. |

### Playlist: Get Many Videos

Lists a playlist's videos in the playlist's own order. Takes a playlist ID or a URL with `list=`, plus **Return All / Limit** and **Published After** as above. Mixes, Watch Later and private playlists are not supported.

Both list operations output one item per video, with `video_id`, `title`, `published_at`, `published_at_exact`, `published_text`, `duration_seconds` and `view_count`.

## Cost

The API is billed in units. The free plan includes 50 units a month.

| Request | Units |
| --- | --- |
| Transcript of a video with captions, or one served from cache | 1 |
| Transcript of a video without captions (AI transcription) | 1 per minute of audio, at least 5, at most 120 |
| Metadata with a transcript (Include Metadata) | 0 extra |
| Video: Get Metadata | 1 |
| Channel or playlist list | 1 per started 100 videos returned, at least 1 |
| Failed requests, and the credential check | 0 |

**Return All** fetches and bills every page, so a channel with 1,000 uploads costs about 10 units. Use **Max Units** to cap what a single transcript can cost. Plans and top-up packs are at [ytranscript.com/developers](https://ytranscript.com/developers).

## Errors and retries

When the API turns a request down, the node stops with the API's error code and message, such as `Rate limit of 10 requests/minute exceeded. [rate_limited]`, and a hint on what to do next.

| Code | Meaning |
| --- | --- |
| `unauthorized` | The API key is missing, invalid or revoked. |
| `quota_exceeded` | The monthly units are used up and there are no top-up units. |
| `rate_limited` | Too many requests this minute for your plan. Retry after `retry_after_seconds`. |
| `max_units_exceeded` | AI transcription would cost more than **Max Units**. Nothing was charged. |
| `no_transcript` | The video is private, removed or age-restricted, or has no speech. |
| `not_found` | The video, channel or playlist doesn't exist, is private or has no public videos. |
| `temporarily_unavailable` | YouTube is temporarily blocking yTranscript. The video isn't missing: retry after `retry_after_seconds`. |
| `fetch_failed` | Fetching from YouTube failed unexpectedly. Retry. |
| `bad_request` | A parameter isn't valid. |

With **Settings > On Error > Continue** (or the legacy **Continue On Fail**), a failed item becomes an output item with `error`, `code`, `status`, `description` and, when the API sends them, `retry_after_seconds` and `estimated_units`, and the other items still run. For large batches, put a **Loop Over Items** node with a **Wait** node in front of the yTranscript node to stay under your plan's requests per minute.

## Example workflows

- **Summarize new videos of a channel**: Schedule Trigger > yTranscript (Channel: Get Many Videos, Limit 5, Published After `{{ $today.minus({ days: 1 }) }}`) > yTranscript (Transcript: Get, Video `{{ $json.video_id }}`) > an AI model node that summarizes `{{ $json.text }}`.
- **Ask questions about a video**: add yTranscript as a tool of an **AI Agent** node, so the agent can fetch a transcript when the user pastes a YouTube link.
- **Archive a playlist**: Manual Trigger > yTranscript (Playlist: Get Many Videos, Return All) > yTranscript (Transcript: Get, Max Units 1 for captions only) > a Data Table, Google Sheets or Notion node.

## Compatibility

- Built for n8n 2.x with the n8n node CLI, against `n8n-workflow` 2.48.
- No runtime dependencies. Requests go through n8n's built-in HTTP helper.
- Transcribing a video without captions can take a few minutes; the node waits up to 5 minutes per request.

## Resources

- [yTranscript API documentation](https://ytranscript.com/developers)
- The same API outside n8n: the [Python client](https://pypi.org/project/ytranscript-api/) and the [JavaScript client](https://www.npmjs.com/package/ytranscript-api)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE)
