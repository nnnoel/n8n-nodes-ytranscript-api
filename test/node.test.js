'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { run, response } = require('./helpers');
const { YTranscript } = require('../dist/nodes/YTranscript/YTranscript.node.js');
const { YTranscriptApi } = require('../dist/credentials/YTranscriptApi.credentials.js');

const BASE = 'https://ytranscript.com/api/v1';

const transcriptBody = {
	video_id: 'dQw4w9WgXcQ',
	lang: 'en',
	whisper: false,
	cached: false,
	units_charged: 1,
	segments: [
		{ text: 'Never gonna', offset: 0, duration: 1000 },
		{ text: 'give you up', offset: 1000, duration: 1200 },
	],
};

const transcriptParams = (overrides = {}) => ({
	resource: 'transcript',
	operation: 'get',
	video: 'dQw4w9WgXcQ',
	includeText: true,
	options: {},
	...overrides,
});

const listed = (n, prefix = 'v') =>
	Array.from({ length: n }, (_, k) => ({ video_id: `${prefix}${k}`, title: `Video ${k}` }));

// ---------------------------------------------------------------------------------------------
// Description

test('description: tool-usable, credential wired, resources and operations', () => {
	const { description } = new YTranscript();
	assert.equal(description.name, 'yTranscript');
	assert.equal(description.usableAsTool, true);
	assert.deepEqual(description.credentials, [{ name: 'yTranscriptApi', required: true }]);
	const resource = description.properties.find((p) => p.name === 'resource');
	assert.deepEqual(resource.options.map((o) => o.value).sort(), [
		'channel',
		'playlist',
		'transcript',
		'video',
	]);
	const notice = description.properties.find((p) => p.name === 'costNotice');
	assert.match(notice.displayName, /transcribed with AI and billed per minute/);
});

test('credential: Bearer header and a free test request that flags unauthorized', () => {
	const credential = new YTranscriptApi();
	assert.equal(credential.name, 'yTranscriptApi');
	assert.equal(credential.properties[0].typeOptions.password, true);
	assert.equal(
		credential.authenticate.properties.headers.Authorization,
		'=Bearer {{$credentials.apiKey}}',
	);
	assert.equal(credential.test.request.baseURL, BASE);
	assert.equal(credential.test.request.url, '/video');
	assert.equal(credential.test.request.ignoreHttpStatusErrors, true);
	assert.deepEqual(
		credential.test.rules.map((r) => [r.type, r.properties.key, r.properties.value]),
		[['responseSuccessBody', 'error.code', 'unauthorized']],
	);
});

// ---------------------------------------------------------------------------------------------
// Transcript > Get

test('transcript: ID goes in videoId, joins text, returns the body as is', async () => {
	const { output, requests } = await run([transcriptParams()], [response(200, transcriptBody)]);
	assert.equal(requests.length, 1);
	const [req] = requests;
	assert.equal(req.credentialType, 'yTranscriptApi');
	assert.equal(req.method, 'GET');
	assert.equal(req.url, `${BASE}/transcript`);
	assert.deepEqual(req.qs, { videoId: 'dQw4w9WgXcQ' });
	assert.equal(req.json, true);
	assert.equal(req.returnFullResponse, true);
	assert.equal(req.ignoreHttpStatusErrors, true);
	assert.equal(req.timeout, 300000);
	assert.equal(output.length, 1);
	assert.deepEqual(output[0].json, { ...transcriptBody, text: 'Never gonna give you up' });
	assert.deepEqual(output[0].pairedItem, { item: 0 });
});

test('transcript: URL goes in url; lang, metadata and max_units are sent', async () => {
	const url = 'https://youtu.be/dQw4w9WgXcQ?t=42';
	const { requests } = await run(
		[
			transcriptParams({
				video: `  ${url} `,
				options: { lang: ' es ', metadata: true, maxUnits: 30 },
			}),
		],
		[response(200, transcriptBody)],
	);
	assert.deepEqual(requests[0].qs, { url, lang: 'es', metadata: 'true', max_units: '30' });
});

test('transcript: options left out or off are not sent; text can be turned off', async () => {
	const { output, requests } = await run(
		[transcriptParams({ includeText: false, options: { lang: '', metadata: false } })],
		[response(200, transcriptBody)],
	);
	assert.deepEqual(requests[0].qs, { videoId: 'dQw4w9WgXcQ' });
	assert.equal('text' in output[0].json, false);
});

test('transcript: empty video is a NodeOperationError and no request is made', async () => {
	const { error, requests } = await run([transcriptParams({ video: '   ' })], []);
	assert.equal(requests.length, 0);
	assert.equal(error.constructor.name, 'NodeOperationError');
	assert.match(error.message, /'Video' is empty/);
});

// ---------------------------------------------------------------------------------------------
// Video > Get Metadata

test('video: GET /video with the video and the body returned', async () => {
	const body = { video_id: 'dQw4w9WgXcQ', title: 'Song', cached: true, units_charged: 1 };
	const { output, requests } = await run(
		[{ resource: 'video', operation: 'getMetadata', video: 'https://www.youtube.com/shorts/abc' }],
		[response(200, body)],
	);
	assert.equal(requests[0].url, `${BASE}/video`);
	assert.deepEqual(requests[0].qs, { url: 'https://www.youtube.com/shorts/abc' });
	assert.deepEqual(output[0].json, body);
});

// ---------------------------------------------------------------------------------------------
// Channel / Playlist > Get Many Videos

test('channel: one item per video, limit sent, filters sent, published_after as a date', async () => {
	const { output, requests } = await run(
		[
			{
				resource: 'channel',
				operation: 'getVideos',
				channel: ' @mkbhd ',
				returnAll: false,
				limit: 3,
				options: { content: 'videos', publishedAfter: '2026-03-05T00:00:00' },
			},
		],
		[response(200, { type: 'channel', videos: listed(3), next_cursor: 'c1', units_charged: 1 })],
	);
	assert.equal(requests.length, 1, 'stops once the limit is reached');
	assert.equal(requests[0].url, `${BASE}/videos`);
	assert.deepEqual(requests[0].qs, {
		channel: '@mkbhd',
		content: 'videos',
		published_after: '2026-03-05',
		limit: 3,
	});
	assert.deepEqual(
		output.map((o) => o.json.video_id),
		['v0', 'v1', 'v2'],
	);
	assert.ok(output.every((o) => o.pairedItem.item === 0));
});

test('playlist: a limit above 500 follows next_cursor and asks only for what is left', async () => {
	const { output, requests } = await run(
		[
			{
				resource: 'playlist',
				operation: 'getVideos',
				playlist: 'PL123',
				returnAll: false,
				limit: 700,
				options: {},
			},
		],
		[
			response(200, { type: 'playlist', videos: listed(500, 'a'), next_cursor: 'c1' }),
			response(200, { type: 'playlist', videos: listed(500, 'b'), next_cursor: 'c2' }),
		],
	);
	assert.deepEqual(requests[0].qs, { playlist: 'PL123', limit: 500 });
	assert.deepEqual(requests[1].qs, { cursor: 'c1', limit: 200 }, 'cursor replaces the filters');
	assert.equal(output.length, 700);
});

test('return all: pages of 500 until next_cursor is null, empty pages included', async () => {
	const { output, requests, unusedReplies } = await run(
		[
			{
				resource: 'playlist',
				operation: 'getVideos',
				playlist: 'PL123',
				returnAll: true,
				options: {},
			},
		],
		[
			response(200, { videos: listed(500, 'a'), next_cursor: 'c1' }),
			response(200, { videos: [], next_cursor: 'c2' }),
			response(200, { videos: listed(42, 'b'), next_cursor: null }),
		],
	);
	assert.equal(unusedReplies, 0);
	assert.deepEqual(
		requests.map((r) => r.qs),
		[
			{ playlist: 'PL123', limit: 500 },
			{ cursor: 'c1', limit: 500 },
			{ cursor: 'c2', limit: 500 },
		],
	);
	assert.equal(output.length, 542);
});

test('return all: stops if the API repeats the same cursor', async () => {
	const { output, requests } = await run(
		[
			{
				resource: 'channel',
				operation: 'getVideos',
				channel: 'UCabc',
				returnAll: true,
				options: {},
			},
		],
		[
			response(200, { videos: listed(1), next_cursor: 'same' }),
			response(200, { videos: listed(1, 'x'), next_cursor: 'same' }),
		],
	);
	assert.equal(requests.length, 2);
	assert.equal(output.length, 2);
});

test('published after: a bad date is a NodeOperationError', async () => {
	const { error, requests } = await run(
		[
			{
				resource: 'channel',
				operation: 'getVideos',
				channel: '@x',
				returnAll: false,
				limit: 5,
				options: { publishedAfter: 'last week' },
			},
		],
		[],
	);
	assert.equal(requests.length, 0);
	assert.equal(error.constructor.name, 'NodeOperationError');
	assert.match(error.message, /'Published After' is not a date/);
});

// ---------------------------------------------------------------------------------------------
// Errors

const apiErrorCases = [
	{
		name: '401 unauthorized',
		reply: response(401, { error: { code: 'unauthorized', message: 'Invalid API key.' } }),
		code: 'unauthorized',
		httpCode: '401',
		description: /API key in your yTranscript API credential.*ytranscript\.com\/developers/,
	},
	{
		name: '402 quota_exceeded',
		reply: response(402, {
			error: {
				code: 'quota_exceeded',
				message: 'Monthly quota of 50 units exhausted.',
				quota: 50,
				used: 50,
				top_up_units: 0,
			},
		}),
		code: 'quota_exceeded',
		httpCode: '402',
		description: /top-up pack or upgrade/,
	},
	{
		name: '404 no_transcript',
		reply: response(404, { error: { code: 'no_transcript', message: 'No transcript available.' } }),
		code: 'no_transcript',
		httpCode: '404',
		description: /private, removed or age-restricted/,
	},
	{
		name: '422 max_units_exceeded with an estimate',
		reply: response(422, {
			error: {
				code: 'max_units_exceeded',
				message: 'Too expensive.',
				max_units: 1,
				estimated_units: 12,
			},
		}),
		code: 'max_units_exceeded',
		httpCode: '422',
		description: /About 12 units are needed\..*Raise 'Max Units'/,
	},
	{
		name: '422 max_units_exceeded without an estimate',
		reply: response(422, {
			error: {
				code: 'max_units_exceeded',
				message: 'Too expensive.',
				max_units: 1,
				estimated_units: null,
			},
		}),
		code: 'max_units_exceeded',
		httpCode: '422',
		description:
			/would cost more than 'Max Units' allows\. AI transcription costs 1 unit per minute/,
	},
	{
		name: '429 rate_limited keeps retry_after_seconds',
		reply: response(429, {
			error: {
				code: 'rate_limited',
				message: 'Rate limit of 60 requests/minute exceeded.',
				retry_after_seconds: 60,
			},
		}),
		code: 'rate_limited',
		httpCode: '429',
		description: /Retry after 60 seconds/,
	},
	{
		name: '503 temporarily_unavailable falls back to the Retry-After header',
		reply: response(
			503,
			{ error: { code: 'temporarily_unavailable', message: 'YouTube is blocking us.' } },
			{ 'Retry-After': '45' },
		),
		code: 'temporarily_unavailable',
		httpCode: '503',
		description: /isn't missing: retry after 45 seconds/,
	},
	{
		name: 'non-JSON 502 becomes fetch_failed',
		reply: response(502, '<html>Bad gateway</html>'),
		code: 'fetch_failed',
		httpCode: '502',
		message: /^Request failed with status 502 \[fetch_failed\]$/,
		description: /Retry the request/,
	},
];

for (const c of apiErrorCases) {
	test(`error: ${c.name} throws NodeApiError with code, message and advice`, async () => {
		const { error } = await run([transcriptParams()], [c.reply]);
		assert.ok(error, 'expected the node to throw');
		assert.equal(error.constructor.name, 'NodeApiError');
		assert.equal(error.httpCode, c.httpCode);
		assert.ok(error.message.endsWith(`[${c.code}]`), error.message);
		if (c.message) assert.match(error.message, c.message);
		assert.match(error.description, c.description);
		assert.equal(error.context.apiError.code, c.code);
		assert.equal(error.context.itemIndex, 0);
	});
}

test('error: network failure is a NodeApiError with network_error', async () => {
	const { error } = await run(
		[transcriptParams()],
		[new Error('getaddrinfo ENOTFOUND ytranscript.com')],
	);
	assert.equal(error.constructor.name, 'NodeApiError');
	// n8n swaps messages with OS error codes for its standard connection message.
	assert.match(error.message, /connection cannot be established/);
	assert.match(error.description, /can reach ytranscript\.com/);
	assert.equal(error.context.apiError.code, 'network_error');
});

test('error: other network failures keep the yTranscript message', async () => {
	const { error } = await run([transcriptParams()], [new Error('socket hang up')]);
	assert.equal(error.constructor.name, 'NodeApiError');
	assert.equal(error.message, 'Could not reach the yTranscript API: socket hang up');
});

test('continueOnFail: failed item becomes an error item, other items still run', async () => {
	const { output, error } = await run(
		[transcriptParams({ video: 'aaaaaaaaaaa' }), transcriptParams({ video: 'bbbbbbbbbbb' })],
		[
			response(429, {
				error: {
					code: 'rate_limited',
					message: 'Rate limit of 60 requests/minute exceeded.',
					retry_after_seconds: 60,
				},
			}),
			response(200, transcriptBody),
		],
		{ continueOnFail: true },
	);
	assert.equal(error, undefined);
	assert.equal(output.length, 2);
	assert.deepEqual(output[0].pairedItem, { item: 0 });
	assert.equal(output[0].json.code, 'rate_limited');
	assert.equal(output[0].json.status, 429);
	assert.equal(output[0].json.retry_after_seconds, 60);
	assert.match(
		output[0].json.error,
		/Rate limit of 60 requests\/minute exceeded\. \[rate_limited\]/,
	);
	assert.match(output[0].json.description, /Retry after 60 seconds/);
	assert.equal(output[1].json.text, 'Never gonna give you up');
});

test('continueOnFail: max_units_exceeded keeps estimated_units', async () => {
	const { output } = await run(
		[transcriptParams({ options: { maxUnits: 1 } })],
		[
			response(422, {
				error: {
					code: 'max_units_exceeded',
					message: 'Too expensive.',
					max_units: 1,
					estimated_units: 9,
				},
			}),
		],
		{ continueOnFail: true },
	);
	assert.equal(output[0].json.code, 'max_units_exceeded');
	assert.equal(output[0].json.estimated_units, 9);
});

test('without continueOnFail, the error carries the failing item index', async () => {
	const { error } = await run(
		[transcriptParams(), transcriptParams()],
		[
			response(200, transcriptBody),
			response(404, { error: { code: 'no_transcript', message: 'No transcript available.' } }),
		],
	);
	assert.equal(error.context.itemIndex, 1);
});
