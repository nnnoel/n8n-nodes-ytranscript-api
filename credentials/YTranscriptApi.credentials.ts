import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class YTranscriptApi implements ICredentialType {
	name = 'yTranscriptApi';

	displayName = 'yTranscript API';

	icon = {
		light: 'file:../nodes/YTranscript/ytranscript.svg',
		dark: 'file:../nodes/YTranscript/ytranscript.dark.svg',
	} as const;

	documentationUrl = 'https://ytranscript.com/developers';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'e.g. yk_live_...',
			description:
				'Your yTranscript API key, which starts with yk_live_. Get a free key at <a href="https://ytranscript.com/developers" target="_blank">ytranscript.com/developers</a>.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// GET /video without a video is free: the API checks the key first (401 unauthorized when it
	// is missing, invalid or revoked), then answers 400 bad_request, and failed requests cost no
	// units. Status errors are ignored so a valid key's 400 counts as success; the rule below turns
	// the 401 body into a clear message.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://ytranscript.com/api/v1',
			url: '/video',
			method: 'GET',
			ignoreHttpStatusErrors: true,
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'error.code',
					value: 'unauthorized',
					message:
						'The API key is missing, invalid or revoked. Copy it again from ytranscript.com/developers.',
				},
			},
		],
	};
}
