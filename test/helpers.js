'use strict';

// A minimal stand-in for n8n's IExecuteFunctions: per-item parameters, a recorded and scripted
// httpRequestWithAuthentication, and continueOnFail. Runs the compiled node from dist/.

const { YTranscript } = require('../dist/nodes/YTranscript/YTranscript.node.js');

const NODE = {
	id: 'test-node',
	name: 'yTranscript',
	type: 'n8n-nodes-ytranscript-api.yTranscript',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

/** A full response as httpRequest returns it with returnFullResponse and ignoreHttpStatusErrors. */
function response(statusCode, body, headers = {}) {
	return { statusCode, body, headers };
}

/**
 * @param {object[]} itemParams parameters for each input item
 * @param {Array<object|Error|Function>} replies one per expected request, in order
 * @param {{ continueOnFail?: boolean }} [options]
 */
async function run(itemParams, replies, options = {}) {
	const requests = [];
	const queue = [...replies];
	const context = {
		getInputData: () => itemParams.map(() => ({ json: {} })),
		getNodeParameter(name, itemIndex, fallback) {
			const params = itemParams[itemIndex];
			if (params && Object.prototype.hasOwnProperty.call(params, name)) return params[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`Missing parameter ${name} for item ${itemIndex}`);
		},
		getNode: () => NODE,
		continueOnFail: () => Boolean(options.continueOnFail),
		helpers: {
			async httpRequestWithAuthentication(credentialType, requestOptions) {
				requests.push({ credentialType, ...requestOptions });
				if (queue.length === 0) throw new Error('Unexpected request: ' + requestOptions.url);
				const reply = queue.shift();
				if (reply instanceof Error) throw reply;
				return typeof reply === 'function' ? reply(requestOptions) : reply;
			},
		},
	};

	const node = new YTranscript();
	try {
		const output = await node.execute.call(context);
		return { output: output[0], requests, unusedReplies: queue.length };
	} catch (error) {
		return { error, requests, unusedReplies: queue.length };
	}
}

module.exports = { run, response, NODE };
