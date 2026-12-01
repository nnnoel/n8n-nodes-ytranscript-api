import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeProperties,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';

import {
	joinSegments,
	MAX_PAGE_SIZE,
	MAX_PAGES,
	toApiDate,
	videoQuery,
	yTranscriptApiRequest,
} from './GenericFunctions';

const VIDEO_PLACEHOLDER = 'e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ';

function show(resource: string, operation: string) {
	return { show: { resource: [resource], operation: [operation] } };
}

const operations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['transcript'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get the transcript of a YouTube video, in its spoken or a chosen language',
				action: 'Get a transcript',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['video'] } },
		options: [
			{
				name: 'Get Metadata',
				value: 'getMetadata',
				description:
					"Get a video's title, description, duration, views, channel, tags, chapters and thumbnails",
				action: 'Get video metadata',
			},
		],
		default: 'getMetadata',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['channel'] } },
		options: [
			{
				name: 'Get Many Videos',
				value: 'getVideos',
				description: "Get many videos of a channel's uploads, newest first",
				action: 'Get many videos of a channel',
			},
		],
		default: 'getVideos',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['playlist'] } },
		options: [
			{
				name: 'Get Many Videos',
				value: 'getVideos',
				description: "Get many videos of a playlist, in the playlist's own order",
				action: 'Get many videos of a playlist',
			},
		],
		default: 'getVideos',
	},
];

const transcriptFields: INodeProperties[] = [
	{
		displayName:
			"Videos without captions are transcribed with AI and billed per minute of audio (about 1 unit per minute, at least 5). Videos with captions cost 1 unit. Set 'Max Units' to cap the cost.",
		name: 'costNotice',
		type: 'notice',
		default: '',
		displayOptions: show('transcript', 'get'),
	},
	{
		displayName: 'Video',
		name: 'video',
		type: 'string',
		required: true,
		default: '',
		placeholder: VIDEO_PLACEHOLDER,
		description:
			'A YouTube video URL (watch, youtu.be, Shorts or live link) or its 11-character video ID',
		displayOptions: show('transcript', 'get'),
	},
	{
		displayName: 'Include Plain Text',
		name: 'includeText',
		type: 'boolean',
		default: true,
		description:
			"Whether to add a 'text' field with all segment text joined by spaces, next to the timed segments",
		displayOptions: show('transcript', 'get'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('transcript', 'get'),
		options: [
			{
				displayName: 'Include Metadata',
				name: 'metadata',
				type: 'boolean',
				default: true,
				description:
					"Whether to add the video's metadata (title, channel, views, chapters and more) at no extra cost",
			},
			{
				displayName: 'Language',
				name: 'lang',
				type: 'string',
				default: '',
				placeholder: 'e.g. en',
				description:
					"Preferred language code. Defaults to the video's original language. If the video has no captions in it, it is transcribed with AI in the language actually spoken: check 'lang' in the output.",
			},
			{
				displayName: 'Max Units',
				name: 'maxUnits',
				type: 'number',
				typeOptions: { minValue: 1, numberPrecision: 0 },
				default: 1,
				description:
					'The most this request may cost. 1 means captions only. If AI transcription would cost more, the node stops with max_units_exceeded and nothing is charged.',
			},
		],
	},
];

const videoFields: INodeProperties[] = [
	{
		displayName: 'Video',
		name: 'video',
		type: 'string',
		required: true,
		default: '',
		placeholder: VIDEO_PLACEHOLDER,
		description:
			"A YouTube video URL (watch, youtu.be, Shorts or live link) or its 11-character video ID. Costs 1 unit; to get metadata with a transcript at no extra cost, use Transcript > Get with 'Include Metadata'.",
		displayOptions: show('video', 'getMetadata'),
	},
];

function listFields(resource: 'channel' | 'playlist'): INodeProperties[] {
	const display = show(resource, 'getVideos');
	const publishedAfter: INodeProperties = {
		displayName: 'Published After',
		name: 'publishedAfter',
		type: 'dateTime',
		default: '',
		description:
			resource === 'channel'
				? 'Only videos published on or after this date (UTC). Older videos have estimated dates, so a few from just before it can be included: check published_at_exact.'
				: 'Only videos published on or after this date (UTC). The whole playlist is read and older videos are left out. Older videos have estimated dates: check published_at_exact.',
	};
	const contentOption: INodeProperties = {
		displayName: 'Content',
		name: 'content',
		type: 'options',
		default: 'all',
		options: [
			{
				name: 'All Uploads',
				value: 'all',
				description: 'Every upload, including Shorts and live streams',
			},
			{
				name: 'Regular Videos Only',
				value: 'videos',
				description: 'No Shorts or live streams',
			},
		],
		description: 'Which uploads of the channel to list',
	};

	return [
		{
			displayName:
				"Costs 1 unit per started 100 videos returned (at least 1). With 'Return All', every page is fetched and billed.",
			name: 'listCostNotice',
			type: 'notice',
			default: '',
			displayOptions: display,
		},
		resource === 'channel'
			? {
					displayName: 'Channel',
					name: 'channel',
					type: 'string',
					required: true,
					default: '',
					placeholder: 'e.g. @mkbhd',
					description: 'An @handle, a channel URL or a channel ID (UC...)',
					displayOptions: display,
				}
			: {
					displayName: 'Playlist',
					name: 'playlist',
					type: 'string',
					required: true,
					default: '',
					placeholder: 'e.g. https://www.youtube.com/playlist?list=PL...',
					description:
						'A playlist ID or a URL with list=. Mixes, Watch Later and private playlists are not supported.',
					displayOptions: display,
				},
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: display,
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { ...display.show, returnAll: [false] } },
		},
		{
			displayName: 'Options',
			name: 'options',
			type: 'collection',
			placeholder: 'Add Option',
			default: {},
			displayOptions: display,
			options: resource === 'channel' ? [contentOption, publishedAfter] : [publishedAfter],
		},
	];
}

export class YTranscript implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'yTranscript',
		name: 'yTranscript',
		icon: { light: 'file:ytranscript.svg', dark: 'file:ytranscript.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Get YouTube transcripts (AI transcription for videos without captions), video metadata and channel or playlist videos',
		defaults: {
			name: 'yTranscript',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'yTranscriptApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Channel', value: 'channel' },
					{ name: 'Playlist', value: 'playlist' },
					{ name: 'Transcript', value: 'transcript' },
					{ name: 'Video', value: 'video' },
				],
				default: 'transcript',
			},
			...operations,
			...transcriptFields,
			...videoFields,
			...listFields('channel'),
			...listFields('playlist'),
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource === 'transcript' && operation === 'get') {
					returnData.push({ json: await getTranscript.call(this, i), pairedItem: { item: i } });
				} else if (resource === 'video' && operation === 'getMetadata') {
					const video = this.getNodeParameter('video', i) as string;
					const body = await yTranscriptApiRequest.call(
						this,
						'video',
						videoQuery(this.getNode(), video, i),
						i,
					);
					returnData.push({ json: body, pairedItem: { item: i } });
				} else if (
					(resource === 'channel' || resource === 'playlist') &&
					operation === 'getVideos'
				) {
					const videos = await getVideos.call(this, resource, i);
					for (const video of videos) returnData.push({ json: video, pairedItem: { item: i } });
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation '${operation}' is not supported for '${resource}'`,
						{ itemIndex: i },
					);
				}
			} catch (error) {
				if (this.continueOnFail()) {
					const apiError =
						error instanceof NodeApiError || error instanceof NodeOperationError
							? (error.context.apiError as IDataObject | undefined)
							: undefined;
					returnData.push({
						json: {
							error: (error as Error).message,
							...(apiError
								? {
										code: apiError.code,
										status: apiError.status,
										...(apiError.retry_after_seconds !== undefined
											? { retry_after_seconds: apiError.retry_after_seconds }
											: {}),
										...(apiError.estimated_units !== undefined
											? { estimated_units: apiError.estimated_units }
											: {}),
									}
								: {}),
							...((error as NodeApiError).description
								? { description: (error as NodeApiError).description }
								: {}),
						},
						pairedItem: { item: i },
					});
					continue;
				}
				// Both constructors hand back an error that is already a NodeApiError or NodeOperationError.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

async function getTranscript(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const video = this.getNodeParameter('video', i) as string;
	const includeText = this.getNodeParameter('includeText', i, true) as boolean;
	const options = this.getNodeParameter('options', i, {}) as {
		lang?: string;
		metadata?: boolean;
		maxUnits?: number;
	};

	const qs: IDataObject = videoQuery(this.getNode(), video, i);
	if (options.lang?.trim()) qs.lang = options.lang.trim();
	if (options.metadata) qs.metadata = 'true';
	if (options.maxUnits !== undefined && options.maxUnits !== null) {
		qs.max_units = String(options.maxUnits);
	}

	const body = await yTranscriptApiRequest.call(this, 'transcript', qs, i);
	return includeText ? { ...body, text: joinSegments(body.segments) } : body;
}

async function getVideos(
	this: IExecuteFunctions,
	resource: 'channel' | 'playlist',
	i: number,
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i, 50) as number);
	const options = this.getNodeParameter('options', i, {}) as {
		content?: string;
		publishedAfter?: unknown;
	};

	const first: IDataObject = {};
	if (resource === 'channel') {
		first.channel = (this.getNodeParameter('channel', i) as string).trim();
		if (options.content) first.content = options.content;
	} else {
		first.playlist = (this.getNodeParameter('playlist', i) as string).trim();
	}
	if (options.publishedAfter) {
		first.published_after = toApiDate(this.getNode(), options.publishedAfter, i);
	}

	const videos: IDataObject[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const pageSize = Math.min(MAX_PAGE_SIZE, limit - videos.length);
		// The cursor carries the channel or playlist, content and date, so they are not repeated.
		const qs: IDataObject = cursor ? { cursor, limit: pageSize } : { ...first, limit: pageSize };
		const body = await yTranscriptApiRequest.call(this, 'videos', qs, i);
		if (Array.isArray(body.videos)) videos.push(...(body.videos as IDataObject[]));

		const next = typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : '';
		if (!next || next === cursor || videos.length >= limit) break;
		cursor = next;
	}
	return videos.slice(0, limit);
}
