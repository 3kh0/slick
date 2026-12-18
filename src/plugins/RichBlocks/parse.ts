import { toMrkDwn } from './mrkdwn.ts';

export function parseBlocks(blocks, type) {
    switch (type[0].toLowerCase()) {
        case "context":
            return [{ type: "context", elements: [{
                type: "mrkdwn", text: toMrkDwn(blocks)
            }]}]
        default:
            return blocks
    }
}
