const WORDS = ['australian', 'aussie', 'australia'];
const SEPARATORS = ['_', '-'];
// Also keeps a resend from adding a second suffix.
const AUSSIE = /aussie|australia/i;

export function aussieName(name: string, exists: (name: string) => boolean): string {
  if (AUSSIE.test(name)) return name;
  for (const word of WORDS) {
    for (const separator of SEPARATORS) {
      for (const candidate of [`${name}${separator}${word}`, `${word}${separator}${name}`]) {
        if (exists(candidate)) return candidate;
      }
    }
  }
  return name;
}

type Node = Record<string, any>;

function mapNode(node: Node, exists: (name: string) => boolean): Node {
  if (node?.type === 'emoji' && typeof node.name === 'string') {
    const name = aussieName(node.name, exists);
    if (name === node.name) return node;
    // a custom emoji has no unicode or skin tone
    return node.style ? { type: 'emoji', name, style: node.style } : { type: 'emoji', name };
  }
  if (!Array.isArray(node?.elements)) return node;
  let changed = false;
  const elements = node.elements.map((child: Node) => {
    const next = mapNode(child, exists);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, elements } : node;
}

export function aussieBlocks<T extends Node>(blocks: T[], exists: (name: string) => boolean): T[] {
  let changed = false;
  const out = blocks.map((block) => {
    const next = block?.type === 'rich_text' ? (mapNode(block, exists) as T) : block;
    if (next !== block) changed = true;
    return next;
  });
  return changed ? out : blocks;
}
