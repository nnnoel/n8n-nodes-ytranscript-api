import {
	NodeApiError,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestOptions,
	type IN8nHttpFullResponse,
	type INode,
	type JsonObject,
} from 'n8n-workflow';

export const BASE_URL = 'https://ytranscript.com/api/v1';

/**
 * Same as the official JS client: transcribing a captionless video with AI can take several
 * minutes, and a request that times out on our side may still be charged.
 */
export const REQUEST_TIMEOUT_MS = 300_000;

/** The API's largest page for GET /videos. */
export const MAX_PAGE_SIZE = 500;

/** Stops Return All if the API ever kept handing back cursors. Far above any real channel. */
export const MAX_PAGES = 1000;

export type Endpoint = 'transcript' | 'video' | 'videos';

const KEY_URL = 'https://ytranscript.com/developers';

/** The fields of the API's error object: { "error": { "code", "message", ...extra } }. */
export interface ApiErrorDetails extends IDataObject {
	code: string;
	status: number;
	message: string;
	retry_after_seconds?: number;
	estimated_units?: number | null;
	max_units?: number;
	quota?: number;
	used?: number;
}

/**
 * A YouTube video ID or URL, as the API takes it: an 11-character ID goes in videoId, anything
 * else in url (the API parses watch, youtu.be, shorts, embed and live URLs).
 */
export function videoQuery(node: INode, input: string, itemIndex: number): IDataObject {
	const value = input.trim();
	if (!value) {
		throw new NodeOperationError(node, "'Video' is empty", {
			itemIndex,
			description: 'Enter a YouTube video URL or its 11-character video ID.',
		});
	}
	return /^[\w-]{11}$/.test(value) ? { videoId: value } : { url: value };
}

/**
 * The API's published_after takes a date (YYYY-MM-DD, UTC). n8n date fields give an ISO date or
 * date-time; keep the date the user picked instead of shifting it through a time zone.
 */
export function toApiDate(node: INode, value: unknown, itemIndex: number): string {
	const text =
		typeof value === 'string'
			? value.trim()
			: value && typeof (value as { toISO?: unknown }).toISO === 'function'
				? String((value as { toISO: () => string }).toISO())
				: String(value ?? '');
	const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
	if (!match) {
		throw new NodeOperationError(node, `'Published After' is not a date: ${text}`, {
			itemIndex,
			description: 'Pick a date, or enter one in the form YYYY-MM-DD.',
		});
	}
	return match[1];
}

/** All segment text joined with spaces, as the JS client's transcript.text. */
export function joinSegments(segments: unknown): string {
	if (!Array.isArray(segments)) return '';
	return segments
		.map((segment) => (segment as IDataObject)?.text)
		.filter((text): text is string => typeof text === 'string')
		.join(' ');
}

function header(headers: IN8nHttpFullResponse['headers'] | undefined, name: string): unknown {
	if (!headers) return undefined;
	const wanted = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === wanted) return Array.isArray(value) ? value[0] : value;
	}
	return undefined;
}

/** Reads the API's error body the way the JS client does. */
export function parseApiError(response: IN8nHttpFullResponse): ApiErrorDetails {
	const body = response.body as IDataObject | string | undefined;
	const error =
		body && typeof body === 'object' && body.error && typeof body.error === 'object'
			? (body.error as IDataObject)
			: {};
	const code = typeof error.code === 'string' ? error.code : 'fetch_failed';
	const message =
		typeof error.message === 'string'
			? error.message
			: `Request failed with status ${response.statusCode}`;
	const details: ApiErrorDetails = { ...error, code, status: response.statusCode, message };
	const retryAfter = Number(error.retry_after_seconds ?? header(response.headers, 'retry-after'));
	if (Number.isFinite(retryAfter) && retryAfter > 0) details.retry_after_seconds = retryAfter;
	else delete details.retry_after_seconds;
	if (code === 'max_units_exceeded') {
		details.estimated_units =
			typeof error.estimated_units === 'number' ? error.estimated_units : null;
	}
	return details;
}

/** How to fix it, per error code, including the API's retry advice for 429 and 503. */
export function describeApiError(details: ApiErrorDetails): string {
	const wait = details.retry_after_seconds;
	const retryIn = wait ? `Retry after ${wait} seconds.` : 'Retry in a minute.';
	switch (details.code) {
		case 'unauthorized':
			return `Check the API key in your yTranscript API credential. Get a free key at ${KEY_URL}.`;
		case 'quota_exceeded':
			return `Your monthly units are used up and there are no top-up units. Buy a top-up pack or upgrade at ${KEY_URL}, or wait for the monthly reset (UTC).`;
		case 'rate_limited':
			return `Too many requests this minute for your plan. ${retryIn} To space out many items, put a Loop Over Items node with a Wait node in front of this node.`;
		case 'temporarily_unavailable':
			return `YouTube is temporarily blocking yTranscript's servers. The video isn't missing: ${retryIn.charAt(0).toLowerCase()}${retryIn.slice(1)}`;
		case 'max_units_exceeded': {
			// estimated_units is null when max_units is below the AI minimum (no estimate is made) or
			// when the video's length could not be read.
			const estimate =
				typeof details.estimated_units === 'number'
					? `About ${details.estimated_units} units are needed. `
					: '';
			return `The video has no captions and AI transcription would cost more than 'Max Units' allows. ${estimate}AI transcription costs 1 unit per minute of audio, at least 5 and at most 120. Nothing was transcribed or charged. Raise 'Max Units' or remove it.`;
		}
		case 'no_transcript':
			return 'The video may be private, removed or age-restricted, or have no speech. Nothing was charged.';
		case 'not_found':
			return 'The video, channel or playlist may be private or removed, or have no public videos. Nothing was charged.';
		case 'bad_request':
			return "Check the node's parameters. Nothing was charged.";
		case 'fetch_failed':
			return 'Fetching from YouTube failed unexpectedly. Retry the request.';
		default:
			return `yTranscript answered HTTP ${details.status}. Retry the request, or check the status of ytranscript.com.`;
	}
}

export function apiError(node: INode, details: ApiErrorDetails, itemIndex: number): NodeApiError {
	const error = new NodeApiError(node, details as unknown as JsonObject, {
		message: `${details.message} [${details.code}]`,
		description: describeApiError(details),
		httpCode: String(details.status),
		itemIndex,
	});
	error.context.apiError = details;
	return error;
}

/** One authenticated GET to the yTranscript API. Throws NodeApiError with the API's error code. */
export async function yTranscriptApiRequest(
	this: IExecuteFunctions,
	endpoint: Endpoint,
	qs: IDataObject,
	itemIndex: number,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method: 'GET',
		url: `${BASE_URL}/${endpoint}`,
		qs,
		json: true,
		timeout: REQUEST_TIMEOUT_MS,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};

	let response: IN8nHttpFullResponse;
	try {
		response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'yTranscriptApi',
			options,
		)) as IN8nHttpFullResponse;
	} catch (error) {
		// Both constructors hand back an error that is already a NodeApiError or NodeOperationError.
		if (error instanceof NodeApiError)
			throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
		if (error instanceof NodeOperationError) throw new NodeOperationError(this.getNode(), error);
		const details: ApiErrorDetails = {
			code: 'network_error',
			status: 0,
			message: `Could not reach the yTranscript API: ${(error as Error).message}`,
		};
		const networkError = new NodeApiError(this.getNode(), error as JsonObject, {
			message: details.message,
			description:
				'Check that this n8n instance can reach ytranscript.com, then retry. A request that timed out may still have been charged.',
			itemIndex,
		});
		networkError.context.apiError = details;
		throw networkError;
	}

	if (response.statusCode >= 200 && response.statusCode < 300) {
		const body = response.body;
		return body && typeof body === 'object' ? (body as IDataObject) : {};
	}
	throw apiError(this.getNode(), parseApiError(response), itemIndex);
}
